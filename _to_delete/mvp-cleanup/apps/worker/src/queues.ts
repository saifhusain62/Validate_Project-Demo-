import type { JobsOptions } from 'bullmq';

export const QUEUES = {
  MALWARE_SCAN: 'malware-scan',
  AI_CHECK: 'ai-check',
  IDENTITY_CHECK: 'identity-check',
  NOTIFICATION: 'notification',
  CONSENT_REMINDER: 'consent-reminder', // days 2 and 5
  PDF_REPORT: 'pdf-report',
  SLA_TIMER: 'sla-timer',
  ISSUER_FOLLOW_UP: 'issuer-follow-up',
  RETENTION: 'retention', // nightly
  DEAD_LETTER: 'dead-letter',
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/** Job payloads carry IDs only — never personal data. Workers load data under RLS. */
export interface JobData { orgId: string; caseId?: string; documentId?: string; idempotencyKey: string }

/** External calls retry 3 times with exponential backoff, then go to the dead-letter queue (build plan). */
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: 24 * 3600, count: 1000 },
  removeOnFail: { age: 30 * 24 * 3600 },
};

/** jobId = idempotencyKey → enqueuing the same work twice is a no-op */
export const jobOptions = (data: JobData): JobsOptions => ({ ...DEFAULT_JOB_OPTIONS, jobId: data.idempotencyKey });
