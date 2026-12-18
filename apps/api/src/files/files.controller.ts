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
  async get(@Param('signed') signed: string, @Query('max') max: string | undefined, @Query('top') top: string | undefined, @Res() res: Response) {
    const key = verifySignedFileKey(this.secret, signed);
    if (!key) throw new NotFoundException();
    const f = await this.storage.get(key).catch(() => { throw new NotFoundException(); });
    // ?max=N: a smaller JPEG copy for the AI model (fewer image tokens = faster); the original is untouched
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
      const small = await img.resize({ width: m, height: m, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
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
