import type { AiAdapter } from './types';

/** Real AI adapter: calls the internal FastAPI service. Used by the worker only. */
export class HttpAiAdapter implements AiAdapter {
  constructor(private readonly baseUrl: string, private readonly token: string, private readonly timeoutMs = 30_000) {}

  async analyse(input: { storageKey: string; fileUrl: string }) {
    const res = await fetch(`${this.baseUrl}/analyse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ storage_key: input.storageKey, file_url: input.fileUrl }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`AI service HTTP ${res.status}`);
    const body = (await res.json()) as { score: number; flags: string[]; model_version: string; quality: 'ok' | 'low'; is_mock?: boolean };
    if (!(body.score >= 0 && body.score <= 100)) throw new Error('AI service returned an invalid score');
    return { provider: 'relyn-ai', isMock: Boolean(body.is_mock), score: body.score, flags: body.flags, modelVersion: body.model_version, quality: body.quality };
  }
}
