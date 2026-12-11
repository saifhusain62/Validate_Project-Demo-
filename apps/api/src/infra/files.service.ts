import { Injectable } from '@nestjs/common';
import { signFileKey } from '@validate/core';
import { loadConfig } from '../common/config';

/** Issues 5-minute signed URLs for private files (served by GET /v1/files/:signed). */
@Injectable()
export class FilesService {
  private readonly cfg = loadConfig();
  signedUrl(key: string, ttlSeconds = 300): string {
    return `${this.cfg.apiPublicUrl}/v1/files/${signFileKey(this.cfg.fileUrlSecret, key, ttlSeconds)}`;
  }
}
