import { Queue, Worker, type Job } from 'bullmq';
import { QUEUES, redisConnection, type JobData, type QueueName } from '@validate/core';
import { createContext, log } from './context';
import { aiCheck, identityCheck, malwareScan, refreshBatch } from './pipeline';
import { notifyRefusal, sendLink } from './notify';
import { generateReport } from './report';
import { scheduledTick } from './scheduled';

const ctx = createContext(); // refuses mock providers in production
const connection = redisConnection();
const deadLetter = new Queue(QUEUES.DEAD_LETTER, { connection });

/**
 * The worker is the ONLY part of the system that calls outside services
 * (AI, KYC, SMS, email, storage scans, PDF). Handlers are idempotent: checks,
 * reports and usage records have unique keys, so a retried job cannot double-write.
 */
const handlers: Record<Exclude<QueueName, 'dead-letter'>, (job: Job<JobData>) => Promise<void>> = {
  [QUEUES.MALWARE_SCAN]: (j) => malwareScan(ctx, j.data.documentId!),
  [QUEUES.AI_CHECK]: (j) => aiCheck(ctx, j.data.caseId!),
  [QUEUES.IDENTITY_CHECK]: (j) => identityCheck(ctx, j.data.caseId!),
  [QUEUES.PDF_REPORT]: (j) => generateReport(ctx, j.data.caseId!),
  [QUEUES.SCHEDULED]: () => scheduledTick(ctx),
  [QUEUES.NOTIFICATION]: async (j) => {
    const k = j.data.kind;
    if ((k === 'consent_invite' || k === 'reupload_request' || k === 'reminder') && j.data.consentLinkId) return sendLink(ctx, j.data.consentLinkId, k);
    if (k === 'hr_consent_refused' && j.data.caseId) return notifyRefusal(ctx, j.data.caseId);
    if (k === 'batch_progress' && j.data.caseId) return ctx.db((tx) => refreshBatch(tx, j.data.caseId!));
  },
};

for (const [queue, handler] of Object.entries(handlers)) {
  const w = new Worker<JobData>(queue, handler, { connection, concurrency: queue === QUEUES.SCHEDULED ? 1 : 4 });
  w.on('failed', async (job, err) => {
    log({ queue, jobId: job?.id, error: err.name, message: err.message.slice(0, 200), attempt: job?.attemptsMade });
    // Out of retries → dead-letter queue, visible on the Relyn admin dashboard
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      await deadLetter.add(queue, { ...job.data, failedQueue: queue, error: err.name } as JobData, { jobId: `dlq_${job.id}` });
    }
  });
}

// Repeatable tick: SLA timers, follow-ups, reminders, retention
const scheduled = new Queue(QUEUES.SCHEDULED, { connection });
scheduled.upsertJobScheduler('tick', { every: Number(process.env.SCHEDULER_EVERY_MS ?? 5 * 60_000) }, { name: 'tick', data: { orgId: 'system', idempotencyKey: 'tick' } })
  .then(() => log({ worker: 'started', queues: Object.keys(handlers) }));

const shutdown = async () => { await ctx.jobs.close(); await ctx.prisma.$disconnect(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
