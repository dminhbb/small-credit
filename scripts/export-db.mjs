// Exports the database at DATABASE_URL to a plain-SQL dump file (via
// pg_dump), so it can be loaded into another PostgreSQL instance — a native
// local install, or a portable-build target machine — with import-db.mjs.
//
// Usage:
//   npm run db:export                  -> writes db-export-<timestamp>.sql
//   npm run db:export -- out.sql       -> writes to a specific file
//
// Requires the PostgreSQL client tools (pg_dump) installed and on PATH.
// --no-owner/--no-privileges keep the dump portable across Postgres
// installs where the source roles (e.g. Supabase's) don't exist.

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

// Prefer DIRECT_URL when present: pg_dump/psql need a direct (non-pooled)
// connection. Supabase's default DATABASE_URL is often a PgBouncer pooler
// URL (`pgbouncer=true`, port 6543) which libpq-based tools reject outright.
const databaseUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error("DATABASE_URL is not set (check your .env / .env.local).");
  process.exit(1);
}

if (databaseUrl.includes("pgbouncer=true") && !process.env.DIRECT_URL) {
  console.warn(
    "Warning: DATABASE_URL looks like a pooled (PgBouncer) connection string.\n" +
      "pg_dump usually fails against it. In Supabase, copy the 'Direct connection'\n" +
      "string (port 5432, no pgbouncer=true) into DIRECT_URL in .env.local and re-run.",
  );
}

const outFile =
  process.argv[2] ?? `db-export-${new Date().toISOString().replace(/[:.]/g, "-")}.sql`;

console.log(`Exporting database to ${outFile} ...`);

// No `shell: true` here on purpose: the connection string can contain `&`,
// `?`, etc. which a shell (cmd.exe in particular) would reinterpret.
// pg_dump/psql are plain executables, so spawning them directly is both
// safer and correct on Windows/macOS/Linux alike.
const result = spawnSync(
  "pg_dump",
  [databaseUrl, "--no-owner", "--no-privileges", "-f", outFile],
  { stdio: "inherit" },
);

if (result.error) {
  console.error(
    "Could not run pg_dump. Install the PostgreSQL client tools and make sure pg_dump is on PATH.",
  );
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 0);
