/** Integration tests need Postgres (migrated + rls.sql applied) — run `pnpm infra:up && pnpm db:migrate` first. */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.int-spec.ts'],
};
