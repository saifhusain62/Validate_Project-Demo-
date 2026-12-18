import { BadRequestException, Controller, Get, NotFoundException, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, normalize, sep } from 'node:path';
import sharp from 'sharp';
import { OllamaAiAdapter, readNidCard, rereadNidNumber } from '@validate/adapters';
import { queueStatus, QUEUES } from '@validate/core';
import { loadConfig } from '../common/config';
import { Public } from './decorators';

/**
 * LOCAL DEVELOPMENT ONLY (AUTH_MODE=dev): run the local AI model on one sample image from
 * the project's test-data/employee-uploads folder and show what it decided and how long it took.
 * Lets you try the model without going through a whole batch. Not available in production.
 */
@ApiTags('dev')
@Controller('dev')
export class DevAiController {
  private readonly cfg = loadConfig();

  /** Local dev only: what the AI queue is doing (waiting / running / failed with reasons). */
  @Get('queue-status')
  @Public()
  async queues() {
    if (this.cfg.auth.mode !== 'dev' || this.cfg.env === 'production') throw new NotFoundException();
    return { aiCheck: await queueStatus(QUEUES.AI_CHECK), malwareScan: await queueStatus(QUEUES.MALWARE_SCAN), identity: await queueStatus(QUEUES.IDENTITY_CHECK), kyc: await queueStatus(QUEUES.KYC_CHECK) };
  }

  /** Local dev only: read a sample NID (front + back inside test-data) and show the raw answer and timings (?max=px, ?predict=tokens). */
  @Get('nid-test')
  @Public()
  @Throttle({ ip: { limit: 10, ttl: 60_000 } })
  async nidTest(@Query() q: Record<string, string | undefined>) {
    if (this.cfg.auth.mode !== 'dev' || this.cfg.env === 'production') throw new NotFoundException();
    const root = findTestData();
    const pick = (rel?: string) => {
      const full = root && rel ? join(root, normalize(rel).replace(/^([/\\]|\.\.[/\\])+/, '')) : '';
      if (!root || !full.startsWith(root + sep) || !existsSync(full)) throw new BadRequestException('Pass ?front=kyc-test-set/K-01-front.jpg&back=kyc-test-set/K-01-back.jpg');
      return full;
    };
    const max = Number(q.max ?? 1024) || 1024;
    const t0 = Date.now();
    const images = await Promise.all([pick(q.front), pick(q.back)].map((f) => sharp(readFileSync(f)).rotate().resize(max, max, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer()));
    const resizeMs = Date.now() - t0;
    const base = (process.env.OLLAMA_URL ?? 'http://localhost:11434').replace(/\/$/, '');
    const model = q.model ?? process.env.OLLAMA_MODEL ?? 'qwen3-vl:4b';
    const t = Number(q.top ?? 60);
    const backTop = t >= 20 && t < 100 ? await (async () => { const b = sharp(readFileSync(pick(q.back))).rotate(); const { width = 0, height = 0 } = await sharp(await b.toBuffer()).metadata(); return sharp(await sharp(readFileSync(pick(q.back))).rotate().toBuffer()).extract({ left: 0, top: 0, width, height: Math.round(height * t / 100) }).resize(max, max, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer(); })() : undefined;
    const reading = await readNidCard(base, model, images, 240_000, backTop ? [images[0]!, backTop] : undefined);
    const t1 = Date.now();
    reading.nidNumberRecheck = await rereadNidNumber(base, model, images[0]!);
    return { max, resizeMs, readMs: reading.ms, recheckMs: Date.now() - t1, reading };
  }

  @Get('ai-test')
  @Public()
  @Throttle({ ip: { limit: 10, ttl: 60_000 } })
  async test(@Query() q: Record<string, string | undefined>) {
    if (this.cfg.auth.mode !== 'dev' || this.cfg.env === 'production') throw new NotFoundException();
    // ?file=<name> in test-data/employee-uploads, or a path inside test-data such as fraud-test-set/scans/F-01.jpg
    const root = findTestData();
    const rel = normalize(q.file ?? '').replace(/^([/\\]|\.\.[/\\])+/, '');
    const full = root && rel ? (rel.includes('/') || rel.includes(sep) ? join(root, rel) : join(root, 'employee-uploads', basename(rel))) : '';
    if (!root || !full.startsWith(root + sep) || !existsSync(full)) throw new BadRequestException('Pass ?file=<image> from test-data/employee-uploads, or a path inside test-data');
    const file = basename(full);
    const ai = new OllamaAiAdapter((process.env.OLLAMA_URL ?? 'http://localhost:11434').replace(/\/$/, ''), q.model ?? process.env.OLLAMA_MODEL ?? 'qwen3-vl:4b');
    const bytes = readFileSync(full);
    const contentType = /\.png$/i.test(file) ? 'image/png' : /\.pdf$/i.test(file) ? 'application/pdf' : 'image/jpeg';
    const expected = q.name ? {
      name: q.name, level: q.level ?? '', issuer: q.issuer ?? '', roll: q.roll ?? null, registration: q.reg ?? null,
      year: Number(q.year ?? 0), result: q.result ?? null,
    } : undefined;
    const r = await ai.analyse({ storageKey: `dev-test/${file}`, fileUrl: '', expected, image: { bytes, contentType } });
    return { file, model: r.modelVersion, score: r.score, flags: r.flags, quality: r.quality, decision: r.decision };
  }
}

function findTestData(): string | null {
  for (let d = __dirname; d !== dirname(d); d = dirname(d)) {
    const p = join(d, 'test-data');
    if (existsSync(join(p, 'employee-uploads')) || existsSync(join(p, 'fraud-test-set'))) return p;
  }
  return null;
}

