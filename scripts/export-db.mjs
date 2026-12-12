// Exports the app's tables (the `public` schema: structure + data) from the
// database at DIRECT_URL to a plain-SQL dump. Read-only for the source.
//
// Usage:
//   npm run db:export                  -> writes db-export-<timestamp>.sql
//   npm run db:export -- out.sql       -> writes to a specific file
//
// See db-common.mjs for the environment variables. The dump contains real user
// data and password hashes: never commit it.

import { spawnSync } from "node:child_process";
import { describe, fail, libpqConnection, pgTool, sourceUrl } from "./db-common.mjs";

const source = sourceUrl();
const outFile =
  process.argv[2] ?? `db-export-${new Date().toISOString().replace(/[:.]/g, "-")}.sql`;
const { url, env } = libpqConnection(source);

console.log(`Exporting ${describe(source)} to ${outFile} ...`);

// `--schema=public` leaves out Supabase's own schemas, extensions and event
// triggers, which cannot be restored into a plain PostgreSQL.
// No `shell: true`: a shell would reinterpret `&`, `?` in the connection string.
const result = spawnSync(
  pgTool("pg_dump"),
  [
    url,
    "--schema=public",
    "--no-owner",
    "--no-privileges",
    "--no-publications",
    "--no-subscriptions",
    "--file",
    outFile,
  ],
  { stdio: "inherit", env },
);

if (result.error) {
  fail(`Could not run pg_dump (set PG_BIN or add it to PATH): ${result.error.message}`);
}

process.exit(result.status ?? 1);
