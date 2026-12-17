import { Queue, Worker, type Job } from 'bullmq';
import { QUEUES, redisConnection, type JobData, type QueueName } from '@validate/core';
import { AI_DECISION_USER_ID } from '@validate/shared';
import { createContext, log } from './context';
import { aiCheck, aiCheckGaveUp, identityCheck, malwareScan, refreshBatch, requeueStuckAiChecks } from './pipeline';
import { notifyRefusal, sendLink } from './notify';
import { generateReport } from './report';
import { scheduledTick } from './scheduled';

const ctx = createContext(); // refuses mock providers in production

// The approver recorded on AI decisions (AI_DECISION_MODE=auto), so screens and reports can name it.
// It has no sign-in: no identity-provider account, and the dev sign-in refuses it.
void ctx.db((tx) => tx.user.upsert({
  where: { id: AI_DECISION_USER_ID },
  update: {},
  create: { id: AI_DECISION_USER_ID, authUserId: 'system:ai-decision', orgId: null, role: 'ANALYST', name: 'AI model (automatic)', email: 'ai-decision@validate.system', status: 'active' },
})).catch((e) => log({ worker: 'ai-user', error: (e as Error).message }));
log({ worker: 'config', aiProvider: process.env.AI_PROVIDER ?? 'default', aiDecisionMode: ctx.cfg.aiDecisionMode, aiAutoMinConfidence: ctx.cfg.aiAutoMinConfidence });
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
  // A local AI model reads one certificate at a time and can take a minute: run AI jobs one by one
  // with a long lock so a slow answer is not mistaken for a stalled job and run twice.
  const isAi = queue === QUEUES.AI_CHECK;
  const w = new Worker<JobData>(queue, handler, {
    connection,
    concurrency: queue === QUEUES.SCHEDULED || isAi ? 1 : 4,
    ...(isAi ? { lockDuration: 5 * 60_000 } : {}),
  });
  w.on('failed', async (job, err) => {
    log({ queue, jobId: job?.id, error: err.name, message: err.message.slice(0, 200), attempt: job?.attemptsMade });
    // Out of retries → dead-letter queue, visible on the Relyn admin dashboard
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      await deadLetter.add(queue, { ...job.data, failedQueue: queue, error: err.name } as JobData, { jobId: `dlq_${job.id}` });
      if (queue === QUEUES.AI_CHECK && job.data.caseId) await aiCheckGaveUp(ctx, job.data.caseId, err.message).catch((e) => log({ queue, error: (e as Error).message }));
    }
  });
}

// Repeatable tick: SLA timers, follow-ups, reminders, retention
const scheduled = new Queue(QUEUES.SCHEDULED, { connection });
scheduled.upsertJobScheduler('tick', { every: Number(process.env.SCHEDULER_EVERY_MS ?? 5 * 60_000) }, { name: 'tick', data: { orgId: 'system', idempotencyKey: 'tick' } })
  .then(() => log({ worker: 'started', queues: Object.keys(handlers) }));

// Self-heal: re-queue AI checks that never produced a result (e.g. the model was offline or the worker restarted)
const sweep = () => requeueStuckAiChecks(ctx).catch((e) => log({ job: 'ai-requeue', error: (e as Error).message }));
setTimeout(sweep, 15_000);
setInterval(sweep, 2 * 60_000);

const shutdown = async () => { await ctx.jobs.close(); await ctx.prisma.$disconnect(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
