// Applies prisma/sql/rls.sql with the owner connection. Uses `pg` (simple query
// protocol) because the file holds many statements and DO blocks.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Client } = require('pg');

(async () => {
  const connectionString = process.env.DATABASE_MIGRATION_URL;
  if (!connectionString) throw new Error('DATABASE_MIGRATION_URL is required');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(readFileSync(join(__dirname, '..', 'prisma', 'sql', 'rls.sql'), 'utf8'));
    console.log('RLS policies, append-only audit, immutable documents and four-eyes constraints applied.');
  } finally {
    await client.end();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
