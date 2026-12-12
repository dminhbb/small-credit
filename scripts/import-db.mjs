// Loads a dump made by export-db.mjs into the local database at
// DATABASE_URL_LOCAL. The target must be empty. Everything runs in one
// transaction, so a failed import leaves the database untouched.
//
// Usage:
//   npm run db:import -- path/to/dump.sql
//
// See db-common.mjs for the environment variables.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, fail, libpqConnection, localTargetUrl, pgTool } from "./db-common.mjs";

const dumpFile = process.argv[2];

if (!dumpFile) {
  fail("Usage: npm run db:import -- <path-to-dump.sql>");
}

if (!existsSync(dumpFile)) {
  fail(`Dump file not found: ${dumpFile}`);
}

const target = localTargetUrl();
const { url, env } = libpqConnection(target);
const psql = pgTool("psql");
const baseArgs = [url, "--no-psqlrc", "--set", "ON_ERROR_STOP=1"];

const check = spawnSync(
  psql,
  [
    ...baseArgs,
    "--tuples-only",
    "--no-align",
    "--command",
    "select count(*) from information_schema.tables where table_schema = 'public'",
  ],
  { env, encoding: "utf8" },
);

if (check.error || check.status !== 0) {
  fail(`Could not query the target database: ${check.error?.message ?? check.stderr}`);
}

if (check.stdout.trim() !== "0") {
  fail(`${describe(target)} already has tables. Import needs an empty database.`);
}

// The `public` schema already exists in every new database, so the statements
// that recreate it would abort the import.
const sql = readFileSync(dumpFile, "utf8").replace(
  /^(CREATE SCHEMA public;|COMMENT ON SCHEMA public IS .*;)\r?$/gm,
  "",
);
const preparedFile = path.join(tmpdir(), `db-import-${process.pid}.sql`);
writeFileSync(preparedFile, sql);

console.log(`Importing ${dumpFile} into ${describe(target)} ...`);

let result;
try {
  result = spawnSync(
    psql,
    [...baseArgs, "--quiet", "--single-transaction", "--file", preparedFile],
    { stdio: "inherit", env },
  );
} finally {
  rmSync(preparedFile, { force: true });
}

if (result.error) {
  fail(`Could not run psql (set PG_BIN or add it to PATH): ${result.error.message}`);
}

process.exit(result.status ?? 1);
