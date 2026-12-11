import { BadRequestException } from '@nestjs/common';
import { randomUUID, createHash } from 'node:crypto';
import sharp from 'sharp';
import type { ObjectStorage } from '@validate/adapters';
import { MAX_UPLOAD_BYTES } from '@validate/shared';

const MAGIC: Array<{ mime: string; ext: string; test: (b: Buffer) => boolean }> = [
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
];

/** Detects the real type from the bytes; the client's declared type and filename are ignored. */
export function sniff(body: Buffer) {
  if (!body.length) throw new BadRequestException('Empty file');
  if (body.length > MAX_UPLOAD_BYTES) throw new BadRequestException('File larger than 10 MB');
  const t = MAGIC.find((m) => m.test(body));
  if (!t) throw new BadRequestException('Only PDF, JPG or PNG files are accepted');
  return t;
}

export function pdfPageCount(body: Buffer): number {
  const m = body.toString('latin1').match(/\/Type\s*\/Page[^s]/g);
  return Math.max(1, m?.length ?? 1);
}

/**
 * Stores the ORIGINAL (kept for forensics / the AI check) and, for images, a
 * re-encoded DELIVERED copy with metadata and any embedded payload stripped.
 * Analysts and customers only ever see the delivered copy.
 */
export async function storeDocument(storage: ObjectStorage, orgId: string, body: Buffer) {
  const t = sniff(body);
  const id = randomUUID();
  const base = `orgs/${orgId}/documents/${id}`;
  const storageKey = `${base}/original.${t.ext}`;
  await storage.put(storageKey, body, t.mime);
  let pages = 1;
  if (t.mime === 'application/pdf') pages = pdfPageCount(body);
  else {
    let delivered: Buffer;
    try {
      delivered = await sharp(body, { limitInputPixels: 60_000_000 }).rotate().jpeg({ quality: 85 }).toBuffer(); // strips EXIF/ICC/text chunks
    } catch {
      throw new BadRequestException('The image could not be read; please upload a clearer photo');
    }
    await storage.put(`${base}/delivered.jpg`, delivered, 'image/jpeg');
  }
  return { id, storageKey, mime: t.mime, sizeBytes: body.length, pages, sha256: createHash('sha256').update(body).digest('hex') };
}

/** Key of the copy that people may view. */
export const viewKey = (storageKey: string, mime: string) => (mime.startsWith('image/') ? storageKey.replace(/original\.\w+$/, 'delivered.jpg') : storageKey);
