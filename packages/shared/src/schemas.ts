import { z } from 'zod';
import { PROPOSABLE_OUTCOMES } from './reason-codes';

/** Bangladesh NID: 10, 13 or 17 digits */
export const nidSchema = z.string().regex(/^(\d{10}|\d{13}|\d{17})$/, 'NID must be 10, 13 or 17 digits');
/** BD mobile: 01XXXXXXXXX, optional +88 */
export const bdPhoneSchema = z.string().regex(/^(\+?88)?01[3-9]\d{8}$/, 'Invalid Bangladesh mobile number');

export const CERTIFICATE_LEVELS = ['SSC', 'HSC', 'diploma', 'bachelor', 'master', 'professional'] as const;

/** One row of the batch template (build plan, M2). */
export const employeeRowSchema = z.object({
  employeeRef: z.string().trim().min(1).max(50),
  fullName: z.string().trim().min(2).max(150),
  nameBn: z.string().trim().max(150).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  nid: nidSchema,
  mobile: bdPhoneSchema,
  department: z.string().trim().max(100).optional(),
  certificateLevel: z.enum(CERTIFICATE_LEVELS),
  issuer: z.string().trim().min(2).max(200),
  rollNo: z.string().trim().max(50).optional(),
  registrationNo: z.string().trim().max(50).optional(),
  passingYear: z.coerce.number().int().min(1950).max(2100),
  result: z.string().trim().max(50).optional(),
});
export type EmployeeRow = z.infer<typeof employeeRowSchema>;

export const proposalSchema = z.object({
  outcome: z.enum(PROPOSABLE_OUTCOMES),
  reason: z.string().min(1).max(64),
  note: z.string().trim().min(10).max(4000),
  evidenceIds: z.array(z.string().uuid()).max(50).default([]),
});
export const approvalSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(4000).optional() });

/** Cursor pagination (build plan: "List endpoints use cursor pagination"). */
export const cursorQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const ALLOWED_UPLOAD_MIME = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const CONSENT_LINK_TTL_DAYS = 7;
export const SIGNED_URL_TTL_SECONDS = 300; // 5 minutes
export const NAME_MATCH_REVIEW_THRESHOLD = 0.85; // below 85% similarity → review
