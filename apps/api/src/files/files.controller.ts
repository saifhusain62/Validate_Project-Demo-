import { Controller, Get, Inject, NotFoundException, Param, Res } from '@nestjs/common';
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
  async get(@Param('signed') signed: string, @Res() res: Response) {
    const key = verifySignedFileKey(this.secret, signed);
    if (!key) throw new NotFoundException();
    const f = await this.storage.get(key).catch(() => { throw new NotFoundException(); });
    res.setHeader('content-type', f.contentType);
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy', "default-src 'none'; sandbox");
    res.setHeader('cross-origin-resource-policy', 'cross-origin');
    res.setHeader('content-disposition', f.contentType === 'application/pdf' ? 'inline; filename="document.pdf"' : 'inline');
    res.end(f.body);
  }
}
