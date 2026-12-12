// Shared helpers for export-db.mjs, import-db.mjs and verify-db.mjs.
//
// Environment (read from .env.local, then .env):
//   DIRECT_URL          source: direct (non-pooled) connection to Supabase
//   DATABASE_URL_LOCAL  target: the local PostgreSQL database
//   PG_BIN              optional folder holding pg_dump/psql (portable
//                       PostgreSQL), e.g. D:\PORTABLE\pgsql\bin

import { existsSync } from "node:fs";
import path from "node:path";
import { config as loadEnv } from "dotenv";

// dotenv never overrides a variable that is already set, so the first file wins.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) {
    loadEnv({ path: file, quiet: true });
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Query parameters understood by Prisma / node-postgres but rejected by libpq.
const NON_LIBPQ_PARAMS = [
  "schema",
  "pgbouncer",
  "connection_limit",
  "pool_timeout",
  "ssl",
  "rejectUnauthorized",
];

export function fail(message) {
  console.error(message);
  process.exit(1);
}

export function sourceUrl() {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;

  if (!url) {
    fail("Set DIRECT_URL (or DATABASE_URL) in .env.local.");
  }

  return url;
}

/**
 * The import target. Deliberately never falls back to DIRECT_URL, and refuses
 * any non-local host, so an import cannot write into the production database.
 */
export function localTargetUrl() {
  const url = process.env.DATABASE_URL_LOCAL;

  if (!url) {
    fail("Set DATABASE_URL_LOCAL in .env.local.");
  }

  if (!LOCAL_HOSTS.has(new URL(url).hostname)) {
    fail("DATABASE_URL_LOCAL must point at localhost / 127.0.0.1.");
  }

  return url;
}

export function describe(url) {
  const parsed = new URL(url);
  return `${parsed.hostname}:${parsed.port || 5432}${parsed.pathname}`;
}

/**
 * Connection string plus environment for a libpq tool. The password travels in
 * PGPASSWORD so it does not show up in the process list.
 */
export function libpqConnection(url) {
  const parsed = new URL(url);
  const password = decodeURIComponent(parsed.password);

  parsed.password = "";
  for (const name of NON_LIBPQ_PARAMS) {
    parsed.searchParams.delete(name);
  }

  return {
    url: parsed.toString(),
    env: { ...process.env, PGPASSWORD: password },
  };
}

export function pgTool(name) {
  const file = process.platform === "win32" ? `${name}.exe` : name;
  return process.env.PG_BIN ? path.join(process.env.PG_BIN, file) : name;
}
