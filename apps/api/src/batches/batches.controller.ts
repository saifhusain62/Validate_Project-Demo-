import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { cursorQuerySchema } from '@validate/shared';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodPipe } from '../common/zod.pipe';
import { requireFile, SingleFile } from '../common/upload';
import { BatchesService } from './batches.service';
import { templateCsv } from './parse';

const createSchema = z.object({ name: z.string().trim().min(2).max(120), targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const subjectsQuery = cursorQuerySchema.extend({ search: z.string().trim().max(80).optional() });

/** Customer batches (M2): create → upload list → review validation → (scans ZIP) → submit. */
@ApiTags('batches')
@ApiBearerAuth()
@Controller('batches')
export class BatchesController {
  constructor(private readonly batches: BatchesService) {}

  @Get('template.csv')
  @RequirePermissions('batch:create')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="validate-batch-template.csv"')
  template() { return '﻿' + templateCsv(); }

  @Post()
  @RequirePermissions('batch:create')
  create(@CurrentUser() u: Principal, @Body(new ZodPipe(createSchema)) b: z.infer<typeof createSchema>) { return this.batches.create(u, b); }

  @Get()
  @RequirePermissions('batch:read')
  list(@CurrentUser() u: Principal, @Query(new ZodPipe(cursorQuerySchema)) q: z.infer<typeof cursorQuerySchema>) { return this.batches.list(u, q); }

  @Get(':id')
  @RequirePermissions('batch:read')
  get(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.batches.get(u, id); }

  @Post(':id/upload')
  @RequirePermissions('batch:create')
  @UseInterceptors(SingleFile(15 * 1024 * 1024))
  upload(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() f?: Express.Multer.File) {
    return this.batches.upload(u, id, requireFile(f));
  }

  @Get(':id/validation')
  @RequirePermissions('batch:read')
  validation(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.batches.validation(u, id); }

  @Get(':id/validation.csv')
  @RequirePermissions('batch:read')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="validation-report.csv"')
  validationCsv(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.batches.validationCsv(u, id); }

  @Post(':id/documents')
  @RequirePermissions('batch:create')
  @UseInterceptors(SingleFile(200 * 1024 * 1024))
  documents(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() f?: Express.Multer.File) {
    return this.batches.uploadZip(u, id, requireFile(f).buffer);
  }

  @Post(':id/submit')
  @RequirePermissions('batch:create')
  submit(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body?: { consentOnFile?: unknown }) {
    return this.batches.submit(u, id, { consentOnFile: body?.consentOnFile === true });
  }

  @Get(':id/subjects')
  @RequirePermissions('batch:read')
  subjects(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(subjectsQuery)) q: z.infer<typeof subjectsQuery>) {
    return this.batches.subjects(u, id, q);
  }

  @Get(':id/export.csv')
  @RequirePermissions('export:results')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="batch-results.csv"')
  async export(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return '﻿' + (await this.batches.exportCsv(u, id)); }
}
