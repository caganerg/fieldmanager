import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

import { Database } from "bun:sqlite";

import { dataDir } from "@/lib/server/sqlite";

/**
 * Copies both databases into a directory, safely while the app is running:
 * `bun run backup ~/backups`.
 *
 * Not `cp`. In WAL mode the newest writes sit in the `-wal` file beside the
 * database, so a copy of the `.db` alone is an older state, and copying the two
 * separately can catch them out of step. `VACUUM INTO` writes one consistent,
 * self-contained file.
 *
 * A backup of the account database holds password hashes, so these are made as
 * private as the originals.
 */

const destination = process.argv[2];
if (!destination) {
  console.error("Usage: bun run backup <directory>");
  process.exit(1);
}

// Before anything is written: SQLite creates the copy itself, and a chmod
// afterwards would leave the hashes readable for as long as the copy takes.
process.umask(0o077);
mkdirSync(destination, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

for (const name of ["fieldmanager", "fieldmanager-auth"]) {
  const source = path.join(dataDir(), `${name}.db`);
  if (!existsSync(source)) {
    console.error(`Nothing to back up at ${source}.`);
    process.exit(1);
  }
  const target = path.resolve(destination, `${name}-${stamp}.db`);
  const db = new Database(source, { readonly: true });
  try {
    db.run("VACUUM INTO ?", [target]);
  } finally {
    db.close();
  }
  console.info(`Backed up ${source} to ${target}`);
}
