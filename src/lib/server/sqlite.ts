import { closeSync, mkdirSync, openSync } from "node:fs";
import path from "node:path";

import { Database } from "bun:sqlite";

/**
 * Opening the two databases the server keeps.
 *
 * `bun:sqlite` rather than a package because Bun is the runtime here anyway
 * (see AGENTS.md): it is one dependency fewer, and no native module to build on
 * a machine that has no Node.
 *
 * Calls into it are synchronous, and that is what the stores lean on: a
 * transaction runs to the end without yielding, so nothing can land between its
 * check and its write. Only do fast work inside one — `scrypt` belongs outside.
 *
 * Only ever import this from a route handler or another server module.
 *
 * `FIELDMANAGER_DATA_DIR` picks the directory; it defaults to `./data` next to
 * the project so a fresh clone works with no configuration at all.
 */

export function dataDir(): string {
  const configured = (process.env.FIELDMANAGER_DATA_DIR || "").trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), "data");
}

/**
 * Kept on `globalThis` because every route is bundled on its own and the dev
 * server reloads modules: a variable here would mean one connection per route
 * and another per edit. Keyed by path so that pointing `FIELDMANAGER_DATA_DIR`
 * somewhere else opens a different database rather than the previous one.
 */
const connections: Map<string, Database> = ((
  globalThis as { __fieldManagerDatabases?: Map<string, Database> }
).__fieldManagerDatabases ??= new Map());

/**
 * One step of a schema. SQL where SQL is enough; a function where the step has
 * to look before it acts, because SQLite cannot add a column only if it is
 * missing.
 */
export type Migration = string | ((db: Database) => void);

function connect(file: string, migrations: readonly Migration[]): Database {
  mkdirSync(path.dirname(file), { recursive: true });
  // Created here rather than by SQLite, which would leave it world-readable
  // until a chmod caught up. The -wal and -shm files take their mode from it.
  closeSync(openSync(file, "a", 0o600));

  const db = new Database(file);
  db.run("PRAGMA journal_mode = WAL");
  db.run("PRAGMA synchronous = NORMAL");
  db.run("PRAGMA foreign_keys = ON");
  db.run("PRAGMA busy_timeout = 5000");

  const { user_version: applied } = db.query("PRAGMA user_version").get() as {
    user_version: number;
  };
  db.transaction(() => {
    for (const migration of migrations.slice(applied)) {
      if (typeof migration === "string") db.run(migration);
      else migration(db);
    }
    // Only ever forwards. A file that a later version has taken further must not
    // be marked as older by this one: the later version would then run its
    // migrations again on a file that already has them.
    // PRAGMA takes no bound parameters; the value is an array length.
    if (applied < migrations.length) db.run(`PRAGMA user_version = ${migrations.length}`);
  }).immediate();

  return db;
}

/**
 * The database in `fileName`, created and migrated on first use.
 *
 * `migrations` is append-only: a step's index is the schema version it moves the
 * file to, and `PRAGMA user_version` records how far a file has got. Versions
 * up to 1.0.0 set that number to their own count whatever it was, so a step
 * added after them can be asked to run twice — on a file that went back to such
 * a version and forward again — and has to leave a file it has already changed
 * as it is.
 *
 * Opened on the first request rather than on import, because `next build`
 * imports every route to learn about it and must not create files.
 */
export function openDatabase(fileName: string, migrations: readonly Migration[]): Database {
  const file = path.join(dataDir(), fileName);
  const open = connections.get(file);
  if (open) return open;

  try {
    const db = connect(file, migrations);
    connections.set(file, db);
    return db;
  } catch (error) {
    // Refuse rather than start over. SQLite's own message does not say which
    // file it means, and the operator is the only one who can act on this.
    const detail = error instanceof Error ? error.message : "unknown error";
    throw new Error(`Veritabanı açılamadı: ${file}: ${detail}`);
  }
}
