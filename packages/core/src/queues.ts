import { Queue, type ConnectionOptions, type JobsOptions } from 'bullmq';

export const QUEUES = {
  MALWARE_SCAN: 'malware-scan',
  AI_CHECK: 'ai-check',
  IDENTITY_CHECK: 'identity-check',
  NOTIFICATION: 'notification',
  PDF_REPORT: 'pdf-report',
  KYC_CHECK: 'kyc-check', // new-customer NID check (accountant module)
  SCHEDULED: 'scheduled', // repeatable: SLA timer, consent reminders, follow-ups, retention
  DEAD_LETTER: 'dead-letter',
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/** Job payloads carry IDs only — never personal data or tokens. */
export interface JobData {
  orgId: string;
  caseId?: string;
  documentId?: string;
  consentLinkId?: string;
  kycId?: string;
  kind?: string;
  idempotencyKey: string;
}

/** External calls retry 3 times with exponential backoff, then go to the dead-letter queue. */
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 3_000 },
  removeOnComplete: { age: 24 * 3600, count: 1000 },
  removeOnFail: { age: 30 * 24 * 3600 },
};

export function redisConnection(url = process.env.REDIS_URL ?? 'redis://localhost:6379'): ConnectionOptions {
  const u = new URL(url);
  return { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null };
}

/** Thin producer used by the API (never calls outside services itself). */
export class JobProducer {
  private readonly queues = new Map<QueueName, Queue>();
  constructor(private readonly connection: ConnectionOptions) {}

  async add(queue: QueueName, data: JobData, opts: JobsOptions = {}) {
    let q = this.queues.get(queue);
    if (!q) { q = new Queue(queue, { connection: this.connection }); this.queues.set(queue, q); }
    // jobId = idempotencyKey → the same work enqueued twice is a no-op
    await q.add(queue, data, { ...DEFAULT_JOB_OPTIONS, jobId: data.idempotencyKey.replace(/:/g, '_'), ...opts });
  }

  async counts() {
    const out: Record<string, Record<string, number>> = {};
    for (const name of Object.values(QUEUES)) {
      const q = this.queues.get(name) ?? new Queue(name, { connection: this.connection });
      this.queues.set(name, q);
      out[name] = await q.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed');
    }
    return out;
  }

  async close() { await Promise.all([...this.queues.values()].map((q) => q.close())); }
}

/** Local dev diagnostics: how many jobs wait / run / failed on a queue, with the latest failure reasons. */
export async function queueStatus(name: QueueName | 'dead-letter', connection: ConnectionOptions = redisConnection()) {
  const q = new Queue(name, { connection });
  try {
    const counts = await q.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed', 'prioritized');
    const failed = (await q.getFailed(0, 4)).map((j) => ({ id: j.id, caseId: (j.data as JobData)?.caseId, attempts: j.attemptsMade, reason: (j.failedReason ?? '').slice(0, 300), at: j.finishedOn ? new Date(j.finishedOn).toISOString() : null }));
    const active = (await q.getActive(0, 2)).map((j) => ({ id: j.id, caseId: (j.data as JobData)?.caseId, startedAt: j.processedOn ? new Date(j.processedOn).toISOString() : null }));
    const delayed = (await q.getDelayed(0, 2)).map((j) => ({ id: j.id, attempts: j.attemptsMade, reason: (j.failedReason ?? '').slice(0, 300), runsAt: new Date(j.timestamp + (j.opts.delay ?? 0)).toISOString() }));
    const waiting = (await q.getWaiting(0, 2)).map((j) => ({ id: j.id, addedAt: new Date(j.timestamp).toISOString() }));
    const ws = await q.getWorkers();
    const workers = ws.map((w) => ({ name: w.name, age: w.age, idle: w.idle, addr: w.addr }));
    return { queue: name, workers, counts, active, waiting, delayed, failed };
  } finally { await q.close(); }
}
