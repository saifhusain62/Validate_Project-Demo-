import { BadRequestException, Controller, Get, NotFoundException, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { OllamaAiAdapter } from '@validate/adapters';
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

  @Get('ai-test')
  @Public()
  @Throttle({ ip: { limit: 10, ttl: 60_000 } })
  async test(@Query() q: Record<string, string | undefined>) {
    if (this.cfg.auth.mode !== 'dev' || this.cfg.env === 'production') throw new NotFoundException();
    const dir = findUploads();
    const file = basename(q.file ?? '');
    if (!dir || !file || !existsSync(join(dir, file))) throw new BadRequestException(`Put the image in test-data/employee-uploads and pass ?file=<name>`);
    const ai = new OllamaAiAdapter((process.env.OLLAMA_URL ?? 'http://localhost:11434').replace(/\/$/, ''), q.model ?? process.env.OLLAMA_MODEL ?? 'qwen3-vl:4b');
    const bytes = readFileSync(join(dir, file));
    const contentType = /\.png$/i.test(file) ? 'image/png' : /\.pdf$/i.test(file) ? 'application/pdf' : 'image/jpeg';
    const expected = q.name ? {
      name: q.name, level: q.level ?? '', issuer: q.issuer ?? '', roll: q.roll ?? null, registration: q.reg ?? null,
      year: Number(q.year ?? 0), result: q.result ?? null,
    } : undefined;
    const r = await ai.analyse({ storageKey: `dev-test/${file}`, fileUrl: '', expected, image: { bytes, contentType } });
    return { file, model: r.modelVersion, score: r.score, flags: r.flags, quality: r.quality, decision: r.decision };
  }
}

function findUploads(): string | null {
  for (let d = __dirname; d !== dirname(d); d = dirname(d)) {
    const p = join(d, 'test-data', 'employee-uploads');
    if (existsSync(p)) return p;
  }
  return null;
}
