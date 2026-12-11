import { BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';

/** In-memory multipart upload, one file, hard size cap. Contents are type-checked by magic bytes later. */
export const SingleFile = (maxBytes: number) =>
  FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: maxBytes, files: 1, fields: 10 } });

export function requireFile(f: Express.Multer.File | undefined): Express.Multer.File {
  if (!f?.buffer?.length) throw new BadRequestException('Attach a file in the "file" field');
  return f;
}
