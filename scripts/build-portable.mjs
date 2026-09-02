// Packages a portable build of the app: runs `next build` (with
// `output: "standalone"` set in next.config.ts) and then copies the extra
// files Next.js deliberately leaves out of .next/standalone (public assets,
// static chunks, Prisma schema) so the folder can be zipped and moved to
// another machine.
//
// Usage: npm run build:portable
// On the target machine:
//   1. Install Node.js (same major version used to build) and unzip the folder.
//   2. Create a .env file next to server.js with DATABASE_URL and,
//      optionally, AUTH_BACKUP_PASSWORD_* (auth is self-hosted — no
//      external service credentials needed).
//   3. Run: node server.js   (listens on PORT, default 3000)
//
// Prisma CLI is NOT bundled here. Before starting the portable server,
// prepare the target's native PostgreSQL database either by:
//   - running `npx prisma migrate deploy` (empty schema, no data), or
//   - running `npm run db:import -- dump.sql` (schema + data, see
//     scripts/import-db.mjs and "How to Run.md")
// from a machine with the dev toolchain, pointed at the target DATABASE_URL.

import { cp, mkdir, access } from "node:fs/promises";
import { constants } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const standaloneDir = path.join(rootDir, ".next", "standalone");

async function exists(targetPath) {
  try {
    await access(targetPath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function run(command, args) {
  console.log(`> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", cwd: rootDir, shell: true });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

async function copyIfExists(from, to, label) {
  if (!(await exists(from))) {
    console.warn(`- skip ${label}: not found at ${from}`);
    return;
  }

  await mkdir(path.dirname(to), { recursive: true });
  await cp(from, to, { recursive: true });
  console.log(`- copied ${label}`);
}

run("npx", ["next", "build"]);

if (!(await exists(standaloneDir))) {
  console.error(
    'Expected .next/standalone to exist after build. Is `output: "standalone"` set in next.config.ts?',
  );
  process.exit(1);
}

await copyIfExists(path.join(rootDir, "public"), path.join(standaloneDir, "public"), "public/");
await copyIfExists(
  path.join(rootDir, ".next", "static"),
  path.join(standaloneDir, ".next", "static"),
  ".next/static",
);
// Kept alongside the server so `prisma migrate deploy` can be run against it
// later without needing the rest of the source tree.
await copyIfExists(path.join(rootDir, "prisma"), path.join(standaloneDir, "prisma"), "prisma/");
await copyIfExists(
  path.join(rootDir, ".env.example"),
  path.join(standaloneDir, ".env.example"),
  ".env.example",
);

console.log(`\nPortable build ready at: ${path.relative(rootDir, standaloneDir)}`);
console.log("Copy that folder to the target machine, add a .env file, then run: node server.js");
