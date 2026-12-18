import { inflateSync } from 'node:zlib';
import sharp from 'sharp';

/**
 * Pull the pictures out of a PDF, biggest first in page order (no PDF renderer needed).
 * A scanned NID or a phone "scan to PDF" is a PDF that wraps one or two photos; those photos are what the
 * model reads. Handles JPEG (DCTDecode) and plain/PNG-predicted Flate images in RGB or grey, 8 bits.
 * A PDF made of text only (no picture) returns an empty list; the caller asks for a photo or scan instead.
 */
export async function pdfImages(pdf: Buffer, max = 2): Promise<Buffer[]> {
  const src = pdf.toString('latin1');
  const found: Array<{ at: number; area: number; img: Buffer }> = [];
  // every "stream" keyword; its dictionary is the text since the nearest "obj" before it (handles nested << >>)
  const streamRe = />>\s*stream\r?\n/g;
  for (let m = streamRe.exec(src); m; m = streamRe.exec(src)) {
    const objAt = src.lastIndexOf(' obj', m.index);
    if (objAt < 0) continue;
    const dict = src.slice(objAt, m.index + 2);
    if (!/\/Subtype\s*\/Image/.test(dict)) continue;
    const start = m.index + m[0].length;
    const len = Number(dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/)?.[1] ?? NaN);
    const end = Number.isFinite(len) && src.slice(start + len, start + len + 20).includes('endstream') ? start + len : src.indexOf('endstream', start);
    if (end < 0) continue;
    let data: Buffer = pdf.subarray(start, end);
    if (/\/ASCII85Decode|\/A85/.test(dict)) data = ascii85(data);
    const w = Number(dict.match(/\/Width\s+(\d+)/)?.[1]), h = Number(dict.match(/\/Height\s+(\d+)/)?.[1]);
    if (!w || !h || w * h < 200 * 120) continue; // icons, logos
    try {
      let img: Buffer | null = null;
      if (/\/DCTDecode/.test(dict)) img = await sharp(data).rotate().jpeg({ quality: 92 }).toBuffer();
      else if (/\/FlateDecode/.test(dict) && /\/BitsPerComponent\s+8/.test(dict)) {
        const ch = /\/DeviceGray/.test(dict) ? 1 : /\/DeviceRGB/.test(dict) ? 3 : 0;
        if (!ch) continue;
        let raw: Buffer = inflateSync(data);
        if (/\/Predictor\s+1[0-5]/.test(dict)) raw = unPng(raw, w, ch);
        if (raw.length < w * h * ch) continue;
        img = await sharp(raw.subarray(0, w * h * ch), { raw: { width: w, height: h, channels: ch as 1 | 3 } }).jpeg({ quality: 92 }).toBuffer();
      }
      if (img) found.push({ at: objAt, area: w * h, img });
    } catch { /* not a picture we can read: skip */ }
  }
  // the biggest pictures (the card sides), kept in the order they appear in the file
  return found.sort((a, b) => b.area - a.area).slice(0, max).sort((a, b) => a.at - b.at).map((f) => f.img);
}

/** Undo PNG row filters (PDF /Predictor 10-15). */
function unPng(buf: Buffer, w: number, ch: number): Buffer {
  const row = w * ch, out = Buffer.alloc((buf.length / (row + 1)) * row | 0);
  let prev = Buffer.alloc(row);
  for (let r = 0, i = 0; i + row < buf.length + 1 && (r + 1) * row <= out.length; r++, i += row + 1) {
    const type = buf[i]!, line = buf.subarray(i + 1, i + 1 + row), cur = out.subarray(r * row, (r + 1) * row);
    for (let x = 0; x < row; x++) {
      const a = x >= ch ? cur[x - ch]! : 0, b = prev[x]!, c = x >= ch ? prev[x - ch]! : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : type === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      cur[x] = (line[x]! + pred) & 0xff;
    }
    prev = cur;
  }
  return out;
}

/** ASCII85 (used by some PDF writers around the real image data). */
function ascii85(b: Buffer): Buffer {
  const s = b.toString('latin1').replace(/^<~/, '').replace(/~>[\s\S]*$/, '').replace(/\s+/g, '');
  const out: number[] = [];
  let group: number[] = [];
  for (const ch of s) {
    if (ch === 'z' && !group.length) { out.push(0, 0, 0, 0); continue; }
    group.push(ch.charCodeAt(0) - 33);
    if (group.length === 5) { let v = 0; for (const g of group) v = v * 85 + g; out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); group = []; }
  }
  if (group.length) {
    const n = group.length; while (group.length < 5) group.push(84);
    let v = 0; for (const g of group) v = v * 85 + g;
    out.push(...[(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].slice(0, n - 1));
  }
  return Buffer.from(out);
}
