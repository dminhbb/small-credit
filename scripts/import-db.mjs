// Imports a SQL dump (from export-db.mjs, or one of the repo's
// backup_*.sql files) into the database at DATABASE_URL. Intended for
// loading data into a fresh, empty native PostgreSQL install — for local
// dev or a portable-build target machine.
//
// Usage:
//   npm run db:import -- path/to/dump.sql
//
// Requires the PostgreSQL client tools (psql) installed and on PATH, and an
// empty target database (the dump includes CREATE TABLE statements).

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { config as loadEnv } from "dotenv";

// Prefer .env.local (Next.js convention, what `npm run dev` actually uses),
// falling back to .env. dotenv never overrides a var that's already set, so
// loading both in this order is safe.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) {
    loadEnv({ path: file });
  }
}

// See export-db.mjs for why DIRECT_URL is preferred over a pooled DATABASE_URL.
const databaseUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
const dumpFile = process.argv[2];

if (!databaseUrl) {
  console.error("DATABASE_URL is not set (check your .env / .env.local).");
  process.exit(1);
}

if (databaseUrl.includes("pgbouncer=true") && !process.env.DIRECT_URL) {
  console.warn(
    "Warning: DATABASE_URL looks like a pooled (PgBouncer) connection string.\n" +
      "psql usually fails against it. In Supabase, copy the 'Direct connection'\n" +
      "string (port 5432, no pgbouncer=true) into DIRECT_URL in .env.local and re-run.",
  );
}

if (!dumpFile) {
  console.error("Usage: npm run db:import -- <path-to-dump.sql>");
  process.exit(1);
}

if (!existsSync(dumpFile)) {
  console.error(`Dump file not found: ${dumpFile}`);
  process.exit(1);
}

console.log(`Importing ${dumpFile} into the database at DATABASE_URL ...`);
console.log("The target database is expected to be empty (fresh install).");

// No `shell: true` here on purpose — see export-db.mjs for why.
const result = spawnSync("psql", [databaseUrl, "-v", "ON_ERROR_STOP=1", "-f", dumpFile], {
  stdio: "inherit",
});

if (result.error) {
  console.error(
    "Could not run psql. Install the PostgreSQL client tools and make sure psql is on PATH.",
  );
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 0);
