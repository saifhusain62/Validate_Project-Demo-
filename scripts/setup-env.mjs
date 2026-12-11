// Creates .env from .env.example with fresh random keys and secrets (never overwrites existing values).
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const example = readFileSync('.env.example', 'utf8');
const current = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
const have = new Set([...current.matchAll(/^([A-Z0-9_]+)=/gm)].map((m) => m[1]));
const fill = (v) => v
  .replace('REPLACE_WITH_BASE64_32_BYTES', () => randomBytes(32).toString('base64'))
  .replace('REPLACE_WITH_RANDOM_SECRET', () => randomBytes(24).toString('hex'));

const key = randomBytes(32).toString('base64');
const added = [];
for (const line of example.split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m || have.has(m[1])) continue;
  let value = fill(m[2]);
  if (m[1] === 'FIELD_ENCRYPTION_KEYS') value = `k1:${key}`;
  if (m[1] === 'BLIND_INDEX_KEY') value = randomBytes(32).toString('base64');
  added.push(`${m[1]}=${value}`);
}
if (added.length) writeFileSync('.env', `${current.trimEnd()}\n${current ? '\n# Added by pnpm setup\n' : ''}${added.join('\n')}\n`.trimStart());
console.log(added.length ? `.env: added ${added.length} value(s): ${added.map((a) => a.split('=')[0]).join(', ')}` : '.env is complete.');
