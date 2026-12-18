import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, UploadedFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodPipe } from '../common/zod.pipe';
import { requireFile, SingleFile } from '../common/upload';
import { KycService } from './kyc.service';

const createSchema = z.object({
  fullName: z.string().trim().min(3, 'Enter the full name').max(120),
  nid: z.string().trim().transform((s) => s.replace(/\D/g, '')).refine((s) => [10, 13, 17].includes(s.length), 'NID must have 10, 13 or 17 digits'),
  phone: z.string().trim().transform((s) => s.replace(/[\s-]/g, '').replace(/^\+?88/, '')).refine((s) => /^01[3-9]\d{8}$/.test(s), 'Enter a Bangladeshi mobile number (01XXXXXXXXX)'),
  address: z.string().trim().min(8, 'Enter the full address').max(400),
});
const statusQuery = z.object({ status: z.string().max(30).optional() });
const sideQuery = z.object({ side: z.enum(['front', 'back']) });
const decisionSchema = z.object({ decision: z.enum(['verified', 'rejected']), note: z.string().trim().min(3, 'Write a short note').max(1000) });

/** Bank accountant: new-customer details → NID card → automatic match → police verification. */
@ApiTags('kyc')
@ApiBearerAuth()
@Controller('kyc')
export class KycController {
  constructor(private readonly kyc: KycService) {}

  @Post()
  @RequirePermissions('kyc:create')
  create(@CurrentUser() u: Principal, @Body(new ZodPipe(createSchema)) b: z.infer<typeof createSchema>) { return this.kyc.create(u, b); }

  @Get()
  @RequirePermissions('kyc:read')
  list(@CurrentUser() u: Principal, @Query(new ZodPipe(statusQuery)) q: z.infer<typeof statusQuery>) { return this.kyc.list(u, q.status); }

  @Get(':id')
  @RequirePermissions('kyc:read')
  get(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.kyc.get(u, id); }

  /** One box: two pictures, one picture with both sides, or a PDF. */
  @Post(':id/nid-files')
  @RequirePermissions('kyc:create')
  @UseInterceptors(FilesInterceptor('files', 2, { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 2, fields: 10 } }))
  uploadFiles(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @UploadedFiles() files?: Express.Multer.File[]) {
    return this.kyc.uploadNidFiles(u, id, (files ?? []).filter((f) => f.buffer?.length));
  }

  @Post(':id/nid')
  @RequirePermissions('kyc:create')
  @UseInterceptors(SingleFile(10 * 1024 * 1024))
  upload(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(sideQuery)) q: z.infer<typeof sideQuery>, @UploadedFile() f?: Express.Multer.File) {
    return this.kyc.uploadNid(u, id, q.side, requireFile(f));
  }

  @Post(':id/check')
  @RequirePermissions('kyc:create')
  check(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.kyc.check(u, id); }

  @Delete(':id')
  @RequirePermissions('kyc:create')
  remove(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.kyc.remove(u, id); }

  @Post(':id/confirm')
  @RequirePermissions('kyc:create')
  confirm(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() b: { note?: string }) { return this.kyc.confirmManually(u, id, String(b?.note ?? '')); }

  @Post(':id/send-to-police')
  @RequirePermissions('kyc:send_police')
  send(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.kyc.sendToPolice(u, id); }
}

/** Police verifiers: applications banks sent for verification, with the NID card images. */
@ApiTags('police')
@ApiBearerAuth()
@Controller('police')
export class PoliceController {
  constructor(private readonly kyc: KycService) {}

  @Get('applications')
  @RequirePermissions('police:review')
  list(@Query(new ZodPipe(statusQuery)) q: z.infer<typeof statusQuery>) { return this.kyc.policeList(q.status); }

  @Get('applications/:id')
  @RequirePermissions('police:review')
  get(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.kyc.policeGet(u, id); }

  @Post('applications/:id/decision')
  @RequirePermissions('police:review')
  decide(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decisionSchema)) b: z.infer<typeof decisionSchema>) {
    return this.kyc.policeDecide(u, id, b.decision, b.note);
  }
}
