import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CASE_STATES } from '@validate/shared';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodPipe } from '../common/zod.pipe';
import { UsersService } from '../users/users.service';
import { inviteSchema } from '../users/users.controller';
import { AdminService } from './admin.service';

const orgCreate = z.object({
  name: z.string().trim().min(2).max(150), type: z.enum(['bank', 'nbfi', 'corporate']), pricePerCheckBdt: z.coerce.number().int().min(0).max(100_000),
  plan: z.string().trim().max(40).optional(), adminEmail: z.string().email(), adminName: z.string().trim().min(2).max(120),
});
const orgUpdate = z.object({ name: z.string().trim().min(2).max(150).optional(), pricePerCheckBdt: z.coerce.number().int().min(0).max(100_000).optional(), plan: z.string().trim().max(40).optional(), status: z.enum(['active', 'suspended', 'closed']).optional() });
const issuerBody = z.object({
  nameEn: z.string().trim().min(2).max(200), nameBn: z.string().trim().max(200).optional(), aliases: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  type: z.enum(['education_board', 'public_university', 'private_university', 'professional_body', 'foreign', 'other']),
  channel: z.enum(['eapostille', 'email', 'portal', 'letter', 'visit']), contact: z.string().trim().max(500).optional(),
  feeBdt: z.coerce.number().int().min(0).max(100_000).default(0), avgResponseDays: z.coerce.number().int().min(1).max(365).default(14), active: z.boolean().default(true),
});
const settingsBody = z.object({
  aiReviewThreshold: z.number().int().min(1).max(100).optional(),
  nameMatchThreshold: z.number().min(0.5).max(1).optional(),
  slaHours: z.record(z.enum(CASE_STATES), z.number().int().min(1).max(24 * 90)).optional(),
  vatPercent: z.number().min(0).max(50).optional(),
  consentTextVersion: z.string().max(10).optional(),
  documentRetentionMonths: z.number().int().min(1).max(120).optional(),
});
const staffInvite = inviteSchema.extend({ role: z.enum(['ANALYST', 'RELYN_ADMIN']) });
const periodBody = z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
const paidBody = z.object({ reference: z.string().trim().min(2).max(120) });
const fraudBody = z.object({ type: z.enum(['fake_institution', 'template_hash', 'repeat_subject']), data: z.record(z.string().max(100), z.union([z.string().max(300), z.number()])), sourceCaseId: z.string().uuid().optional() });

/** Relyn admin (M10) and billing (M9). */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService, private readonly users: UsersService) {}

  @Get('organizations') @RequirePermissions('admin:organizations')
  orgs() { return this.admin.organizations(); }

  @Post('organizations') @RequirePermissions('admin:organizations')
  createOrg(@CurrentUser() u: Principal, @Body(new ZodPipe(orgCreate)) b: z.infer<typeof orgCreate>) { return this.admin.createOrganization(u, b); }

  @Patch('organizations/:id') @RequirePermissions('admin:organizations', 'admin:pricing')
  updateOrg(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(orgUpdate)) b: z.infer<typeof orgUpdate>) { return this.admin.updateOrganization(u, id, b); }

  @Get('organizations/:id/users') @RequirePermissions('admin:organizations')
  orgUsers(@Param('id', ParseUUIDPipe) id: string) { return this.admin.orgUsers(id); }

  @Post('organizations/:id/users') @RequirePermissions('admin:organizations')
  inviteOrgUser(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(inviteSchema)) b: z.infer<typeof inviteSchema>) { return this.users.invite(u, { ...b, orgId: id }); }

  @Get('staff') @RequirePermissions('admin:analysts')
  staff() { return this.admin.staff(); }

  @Post('staff') @RequirePermissions('admin:analysts')
  inviteStaff(@CurrentUser() u: Principal, @Body(new ZodPipe(staffInvite)) b: z.infer<typeof staffInvite>) { return this.users.invite(u, { ...b, orgId: null }); }

  @Patch('users/:id/deactivate') @RequirePermissions('admin:analysts')
  deactivate(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.users.deactivate(u, id); }

  @Get('issuers') @RequirePermissions('admin:issuers')
  issuers() { return this.admin.issuers(); }

  @Post('issuers') @RequirePermissions('admin:issuers')
  createIssuer(@CurrentUser() u: Principal, @Body(new ZodPipe(issuerBody)) b: z.infer<typeof issuerBody>) { return this.admin.createIssuer(u, b); }

  @Patch('issuers/:id') @RequirePermissions('admin:issuers')
  updateIssuer(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(issuerBody.partial())) b: Partial<z.infer<typeof issuerBody>>) { return this.admin.updateIssuer(u, id, b); }

  @Get('settings') @RequirePermissions('admin:settings')
  settings() { return this.admin.settings(); }

  @Put('settings') @RequirePermissions('admin:settings')
  updateSettings(@CurrentUser() u: Principal, @Body(new ZodPipe(settingsBody)) b: z.infer<typeof settingsBody>) { return this.admin.updateSettings(u, b); }

  @Get('health') @RequirePermissions('admin:health')
  health() { return this.admin.health(); }

  @Get('fraud-patterns') @RequirePermissions('admin:settings')
  fraud() { return this.admin.fraudPatterns(); }

  @Post('fraud-patterns') @RequirePermissions('admin:settings')
  createFraud(@CurrentUser() u: Principal, @Body(new ZodPipe(fraudBody)) b: z.infer<typeof fraudBody>) { return this.admin.createFraudPattern(u, b); }

  @Get('invoices') @RequirePermissions('admin:pricing')
  invoices() { return this.admin.invoices(); }

  @Post('invoices/generate') @RequirePermissions('admin:pricing')
  generate(@CurrentUser() u: Principal, @Body(new ZodPipe(periodBody)) b: z.infer<typeof periodBody>) { return this.admin.generateInvoices(u, b.period); }

  @Patch('invoices/:id/paid') @RequirePermissions('admin:pricing')
  paid(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(paidBody)) b: z.infer<typeof paidBody>) { return this.admin.markPaid(u, id, b.reference); }
}
