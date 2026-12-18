import { Controller, Get, Inject, NotFoundException, Param, Query, Res } from '@nestjs/common';
import sharp from 'sharp';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { verifySignedFileKey } from '@validate/core';
import type { ObjectStorage } from '@validate/adapters';
import { Public } from '../auth/decorators';
import { loadConfig } from '../common/config';
import { STORAGE } from '../infra/infra.module';

/**
 * Serves private files for signed URLs only (≤ 5 minutes, HMAC). The URL is
 * issued — and audited — by an authenticated endpoint after its own permission check.
 */
@ApiTags('files')
@Public()
@Controller('files')
export class FilesController {
  private readonly secret = loadConfig().fileUrlSecret;
  constructor(@Inject(STORAGE) private readonly storage: ObjectStorage) {}

  @Get(':signed')
  async get(@Param('signed') signed: string, @Query('max') max: string | undefined, @Query('top') top: string | undefined, @Query('up') up: string | undefined, @Query('ocr') ocr: string | undefined, @Res() res: Response) {
    const key = verifySignedFileKey(this.secret, signed);
    if (!key) throw new NotFoundException();
    const f = await this.storage.get(key).catch(() => { throw new NotFoundException(); });
    // ?max=N: a smaller JPEG copy for the AI model (fewer image tokens = faster); the original is untouched
    // ?ocr=1: a clean grey copy for text recognition: the green channel turns red print (the NID number) dark,
    // contrast stretched, about 1800 px wide (small photos enlarged)
    if (ocr === '1' && f.contentType.startsWith('image/')) {
      const g = await sharp(f.body).rotate().extractChannel('green').normalize().resize({ width: 1800, height: 1800, fit: 'inside', kernel: 'lanczos3' }).png().toBuffer();
      Object.assign(f, { body: g, contentType: 'image/png' });
    }
    const m = Number(max);
    // ?top=P (20-100): only the top P% of the image, e.g. the address lines on the back of an NID card,
    // so the model sees that text bigger than in the whole photo
    const t = Number(top);
    if (m >= 256 && m <= 4096 && f.contentType.startsWith('image/')) {
      let img = sharp(await sharp(f.body).rotate().toBuffer());
      if (t >= 20 && t < 100) {
        const { width = 0, height = 0 } = await img.metadata();
        if (width && height) img = sharp(await img.extract({ left: 0, top: 0, width, height: Math.max(1, Math.round(height * t / 100)) }).toBuffer());
      }
      // ?up=1: enlarge a small photo (e.g. a screenshot of an NID) to ~1100 px and sharpen it, so small text is easier to read
      const meta = await img.metadata();
      const long = Math.max(meta.width ?? 0, meta.height ?? 0);
      const small = up === '1' && long > 0 && long < 1000
        ? await img.resize({ width: Math.min(m, 1100), height: Math.min(m, 1100), fit: 'inside', kernel: 'lanczos3' }).sharpen({ sigma: 0.8 }).jpeg({ quality: 92 }).toBuffer()
        : await img.resize({ width: m, height: m, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
      Object.assign(f, { body: small, contentType: 'image/jpeg' });
    }
    res.setHeader('content-type', f.contentType);
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy', "default-src 'none'; sandbox");
    res.setHeader('cross-origin-resource-policy', 'cross-origin');
    res.setHeader('content-disposition', f.contentType === 'application/pdf' ? 'inline; filename="document.pdf"' : 'inline');
    res.end(f.body);
  }
}
