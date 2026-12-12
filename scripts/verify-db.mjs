// Compares the source (DIRECT_URL) with the local copy (DATABASE_URL_LOCAL):
// row count of every table and the sum of every numeric column. Read-only.
//
// Usage:
//   npm run db:verify
//
// Exits with code 1 if anything differs. Run it right after an import, before
// either database is used again.

import pg from "pg";
import { describe, localTargetUrl, sourceUrl } from "./db-common.mjs";

async function snapshot(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();

  try {
    // One consistent, read-only view across all tables.
    await client.query("begin isolation level repeatable read read only");

    const { rows: tables } = await client.query(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    const { rows: columns } = await client.query(
      `select table_name, column_name from information_schema.columns
       where table_schema = 'public' and data_type = 'numeric'`,
    );
    const values = new Map();

    for (const { table_name: table } of tables) {
      const sums = columns
        .filter((column) => column.table_name === table)
        .map((column) => column.column_name);
      const select = ["count(*)::text as rows"]
        .concat(sums.map((name) => `coalesce(sum("${name}"), 0)::text as "sum(${name})"`))
        .join(", ");
      const { rows } = await client.query(`select ${select} from public."${table}"`);

      for (const [metric, value] of Object.entries(rows[0])) {
        values.set(`${table}.${metric}`, value);
      }
    }

    await client.query("rollback");
    return values;
  } finally {
    await client.end();
  }
}

const source = sourceUrl();
const target = localTargetUrl();

console.log(`source: ${describe(source)}\ntarget: ${describe(target)}\n`);

const [expected, actual] = await Promise.all([snapshot(source), snapshot(target)]);
const keys = [...new Set([...expected.keys(), ...actual.keys()])].sort();
let differences = 0;

for (const key of keys) {
  const same = expected.get(key) === actual.get(key);
  differences += same ? 0 : 1;
  console.log(
    `${same ? "OK  " : "DIFF"} ${key.padEnd(48)} ${expected.get(key) ?? "-"}` +
      (same ? "" : `  ->  ${actual.get(key) ?? "-"}`),
  );
}

console.log(`\n${keys.length} checks, ${differences} difference(s).`);
process.exit(differences === 0 ? 0 : 1);
