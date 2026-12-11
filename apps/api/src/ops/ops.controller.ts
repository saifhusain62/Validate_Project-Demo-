import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { approvalSchema, CASE_STATES, cursorQuerySchema, proposalSchema } from '@validate/shared';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodPipe } from '../common/zod.pipe';
import { SingleFile } from '../common/upload';
import { page } from '../common/actor';
import { PrismaService } from '../prisma/prisma.service';
import { FilesService } from '../infra/files.service';
import { viewKey } from '../documents/intake';
import { OpsService } from './ops.service';

const queueSchema = cursorQuerySchema.extend({
  state: z.enum(CASE_STATES).optional(),
  all: z.enum(['true', 'false']).optional(),
  orgId: z.string().uuid().optional(),
  issuerId: z.string().uuid().optional(),
  overdue: z.enum(['true', 'false']).optional(),
  mine: z.enum(['true', 'false']).optional(),
});
const noteSchema = z.object({ note: z.string().trim().min(5).max(2000) });
const createReqSchema = z.object({ issuerId: z.string().uuid().optional(), channel: z.enum(['eapostille', 'email', 'portal', 'letter', 'visit']).optional() });
const updateReqSchema = z.object({
  action: z.enum(['sent', 'response', 'close', 'follow_up']),
  issuerReference: z.string().trim().max(120).optional(), result: z.enum(['confirmed', 'not_found', 'mismatch']).optional(),
  note: z.string().trim().max(2000).optional(), feePaidBdt: z.coerce.number().int().min(0).max(1_000_000).optional(), paymentRef: z.string().trim().max(120).optional(),
});
const bulkSchema = z.object({ caseIds: z.array(z.string().uuid()).min(1).max(1000), issuerReference: z.string().trim().max(120).optional() });
const evidenceSchema = z.object({ type: z.enum(['issuer_letter', 'issuer_email', 'portal_screenshot', 'eapostille_record', 'note']), note: z.string().trim().max(4000).optional() });

/** Relyn analyst operations (build plan: /v1/ops/*). */
@ApiTags('ops')
@ApiBearerAuth()
@Controller('ops')
export class OpsController {
  constructor(private readonly prisma: PrismaService, private readonly ops: OpsService, private readonly files: FilesService) {}

  @Get('queue')
  @RequirePermissions('ops:queue')
  queue(@CurrentUser() u: Principal, @Query(new ZodPipe(queueSchema)) q: z.infer<typeof queueSchema>) {
    return this.prisma.relyn(async (tx) => {
      const items = await tx.verificationCase.findMany({
        where: {
          state: q.state ?? (q.all === 'false' ? { in: ['AI_CHECK', 'IN_REVIEW', 'ISSUER_PENDING', 'OUTCOME_PROPOSED'] } : undefined),
          orgId: q.orgId,
          certificate: q.issuerId ? { issuerId: q.issuerId } : undefined,
          slaDueAt: q.overdue === 'true' ? { lte: new Date() } : undefined,
          proposedBy: q.mine === 'true' ? u.userId : undefined,
        },
        orderBy: [{ slaDueAt: 'asc' }, { id: 'asc' }],
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
        select: {
          id: true, orgId: true, state: true, slaDueAt: true, outcome: true, proposedBy: true, updatedAt: true,
          certificate: { select: { level: true, passingYear: true, issuerRaw: true, issuer: { select: { nameEn: true } }, subject: { select: { employeeRef: true, fullName: true, nidLast4: true, organization: { select: { name: true } } } },
            documents: { where: { scanStatus: 'clean', uploadedByType: { in: ['employee', 'hr_operator'] } }, orderBy: { uploadedAt: 'desc' }, take: 1, select: { mime: true, storageKey: true } },
            checks: { where: { type: 'ai_document' }, orderBy: { createdAt: 'desc' }, take: 1, select: { score: true, flags: true, status: true } } } },
        },
      });
      const counts = await tx.verificationCase.groupBy({ by: ['state'], _count: true, where: { state: { notIn: ['FINAL', 'CONSENT_REFUSED', 'WITHDRAWN'] } } });
      const overdue = await tx.verificationCase.count({ where: { state: { in: ['IN_REVIEW', 'ISSUER_PENDING', 'OUTCOME_PROPOSED'] }, slaDueAt: { lte: new Date() } } });
      const orgs = await tx.organization.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
      const paged = page(items, q.limit);
      return {
        ...paged,
        items: paged.items.map(({ certificate: { documents, ...cert }, ...rest }) => {
          const doc = documents[0];
          return {
            ...rest,
            certificate: cert,
            previewUrl: doc ? this.files.signedUrl(viewKey(doc.storageKey, doc.mime)) : null,
            previewMime: doc?.mime ?? null,
          };
        }),
        counts: Object.fromEntries(counts.map((c) => [c.state, c._count])), overdue, orgs,
      };
    });
  }

  @Get('cases/:id')
  @RequirePermissions('ops:queue')
  detail(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.ops.detail(u, id); }

  @Post('cases/:id/ai-check')
  @RequirePermissions('ops:propose')
  runAiCheck(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.ops.runAiCheck(u, id); }

  @Post('cases/:id/clear')
  @RequirePermissions('ops:propose')
  clear(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(noteSchema)) b: z.infer<typeof noteSchema>) { return this.ops.clear(u, id, b.note); }

  @Post('cases/:id/reupload-request')
  @RequirePermissions('ops:propose')
  reupload(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(noteSchema)) b: z.infer<typeof noteSchema>) { return this.ops.requestReupload(u, id, b.note); }

  @Post('cases/:id/issuer-requests')
  @RequirePermissions('ops:issuer_request')
  createRequest(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(createReqSchema)) b: z.infer<typeof createReqSchema>) { return this.ops.createIssuerRequest(u, id, b); }

  @Patch('issuer-requests/:id')
  @RequirePermissions('ops:issuer_request')
  updateRequest(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateReqSchema)) b: z.infer<typeof updateReqSchema>) { return this.ops.updateIssuerRequest(u, id, b); }

  @Get('issuer-requests/:id/letter')
  @RequirePermissions('ops:issuer_request')
  @Header('content-type', 'text/plain; charset=utf-8')
  letter(@Param('id', ParseUUIDPipe) id: string) { return this.ops.letter(id); }

  @Get('issuer-options')
  @RequirePermissions('ops:issuer_request')
  issuerOptions() { return this.prisma.relyn((tx) => tx.issuer.findMany({ where: { active: true }, select: { id: true, nameEn: true }, orderBy: { nameEn: 'asc' } })); }

  @Get('issuer-queue')
  @RequirePermissions('ops:issuer_request')
  issuerQueue() { return this.ops.issuerQueue(); }

  @Post('issuer-queue/:issuerId/bulk-letter')
  @RequirePermissions('ops:issuer_request')
  bulk(@CurrentUser() u: Principal, @Param('issuerId', ParseUUIDPipe) issuerId: string, @Body(new ZodPipe(bulkSchema)) b: z.infer<typeof bulkSchema>) { return this.ops.bulkLetter(u, issuerId, b.caseIds, b.issuerReference); }

  @Post('cases/:id/evidence')
  @RequirePermissions('ops:evidence')
  @UseInterceptors(SingleFile(10 * 1024 * 1024))
  evidence(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(evidenceSchema)) b: z.infer<typeof evidenceSchema>, @UploadedFile() f?: Express.Multer.File) {
    return this.ops.addEvidence(u, id, { ...b, file: f?.buffer });
  }

  /** Propose an outcome with a reason code, note and evidence. */
  @Post('cases/:id/proposal')
  @RequirePermissions('ops:propose')
  propose(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(proposalSchema)) b: z.infer<typeof proposalSchema>) {
    return this.ops.propose(u, id, b);
  }

  /** A DIFFERENT analyst approves (→ FINAL, report generated) or rejects (→ back to review). */
  @Post('cases/:id/approval')
  @RequirePermissions('ops:approve')
  approve(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(approvalSchema)) b: z.infer<typeof approvalSchema>) {
    return this.ops.approve(u, id, b.approve, b.note);
  }
}
