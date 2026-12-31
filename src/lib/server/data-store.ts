import path from "node:path";

import type { Database } from "bun:sqlite";

import {
  DATA_VERSION,
  missingSlices,
  sanitizeData,
  type FieldData,
  type StoredDocument,
} from "@/lib/field-data";
import { dataDir, openDatabase, type Migration } from "@/lib/server/sqlite";

/**
 * Field data lives in a SQLite database on the machine the app is installed on.
 *
 * The client still reads and writes the document whole, so a save replaces every
 * slice that differs inside one transaction. What the tables add is that the revision check
 * and the write are one atomic step, and that a record is a row a future
 * per-record endpoint can touch on its own.
 *
 * Only ever import this from a route handler or another server module.
 */

const FILE_NAME = "fieldmanager.db";

/**
 * Append-only; see `openDatabase`. Exported for the test that starts from a file
 * an earlier version left behind.
 *
 * Every slice carries `position` because the document's arrays are ordered and
 * the client draws them in array order: the activity log is newest-first by
 * position, and nothing sorts it on the way to the screen. Sorting by timestamp
 * instead is not the same thing, since two entries can share a millisecond.
 *
 * There are no foreign keys between slices on purpose. A record keeps its
 * `field_id` and `field_name` after the field is deleted — that denormalisation
 * is how it still reads correctly — and a field may name a group that is gone.
 */
export const MIGRATIONS: readonly Migration[] = [
  `
  CREATE TABLE document (
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    revision   INTEGER NOT NULL,
    updated_at TEXT    NOT NULL
  );
  INSERT INTO document (id, revision, updated_at)
    VALUES (1, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

  CREATE TABLE fields (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL,
    name TEXT NOT NULL,
    coordinates TEXT NOT NULL,
    crop_type TEXT, plant_date TEXT, harvest_date TEXT, group_id TEXT, color TEXT
  );
  CREATE TABLE field_groups (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL,
    name TEXT NOT NULL
  );
  CREATE TABLE soil_analyses (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL,
    field_id TEXT NOT NULL, field_name TEXT NOT NULL,
    sample_date TEXT NOT NULL, depth TEXT NOT NULL, lab TEXT NOT NULL,
    texture TEXT NOT NULL, notes TEXT NOT NULL,
    ph TEXT NOT NULL, ec TEXT NOT NULL, lime TEXT NOT NULL,
    organic_matter TEXT NOT NULL, phosphorus TEXT NOT NULL,
    potassium TEXT NOT NULL, nitrogen TEXT NOT NULL,
    iron TEXT NOT NULL, zinc TEXT NOT NULL,
    manganese TEXT NOT NULL, copper TEXT NOT NULL
  );
  CREATE TABLE irrigation_logs (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL,
    field_id TEXT NOT NULL, field_name TEXT NOT NULL,
    date TEXT NOT NULL,
    area_sqm REAL NOT NULL, water_m3 REAL NOT NULL,
    method TEXT NOT NULL, next_date TEXT NOT NULL
  );
  CREATE TABLE fertilizer_logs (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL,
    field_name TEXT NOT NULL,
    date TEXT NOT NULL, type TEXT NOT NULL, amount TEXT NOT NULL
  );
  CREATE TABLE protection_logs (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL,
    field_id TEXT NOT NULL, field_name TEXT NOT NULL,
    status TEXT NOT NULL, date TEXT NOT NULL, method TEXT NOT NULL,
    agent TEXT NOT NULL, target TEXT NOT NULL,
    dose TEXT NOT NULL, notes TEXT NOT NULL
  );
  CREATE TABLE activities (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL,
    user TEXT NOT NULL, action TEXT NOT NULL,
    timestamp REAL NOT NULL, type TEXT
  );
  `,
  // Fertilisation records were the one slice that named its field and nothing
  // else. A record is given the id of the field it names when exactly one field
  // has that name; where none or several do there is no telling which was
  // meant, and it stays empty rather than guessed.
  //
  // A function because it can be asked to run twice (see `openDatabase`): the
  // column may be there already, and so may ids, which are left alone. What a
  // return to 1.0.0 wrote in between has none, and gets one here.
  (db) => {
    const columns = db.query("PRAGMA table_info(fertilizer_logs)").all() as { name: string }[];
    if (!columns.some((column) => column.name === "field_id")) {
      db.run("ALTER TABLE fertilizer_logs ADD COLUMN field_id TEXT NOT NULL DEFAULT ''");
    }
    db.run(`
      UPDATE fertilizer_logs
         SET field_id = (SELECT id FROM fields WHERE fields.name = fertilizer_logs.field_name)
       WHERE field_id = ''
         AND (SELECT COUNT(*) FROM fields WHERE fields.name = fertilizer_logs.field_name) = 1
    `);
  },
  // The fertilisers a farm adds beside the presets. IF NOT EXISTS because this
  // step can be asked to run twice; a version that predates it never writes the
  // table, so what it holds survives the trip back and forward.
  `
  CREATE TABLE IF NOT EXISTS fertilizer_types (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL,
    name TEXT NOT NULL
  );
  `,
  // Installation settings an administrator makes in the app: the assistant's
  // model and effort so far. Not a slice of the document, because the document
  // is rewritten by every editor's save and these are not an editor's to change;
  // here so that `bun run backup` keeps them with the farm.
  `
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // Harvest records. IF NOT EXISTS for the same reason as the two above: a
  // version that predates the table never writes it, so it survives a trip back.
  `
  CREATE TABLE IF NOT EXISTS harvest_logs (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL,
    field_id TEXT NOT NULL, field_name TEXT NOT NULL,
    date TEXT NOT NULL, crop TEXT NOT NULL,
    area_sqm REAL NOT NULL, total_kg REAL NOT NULL
  );
  `,
  // Sowing records, and the sowing a harvest grew from. The two columns have a
  // default because a version that predates them still writes harvests without.
  (db) => {
    db.run(`
      CREATE TABLE IF NOT EXISTS sowing_logs (
        id TEXT PRIMARY KEY, position INTEGER NOT NULL,
        field_id TEXT NOT NULL, field_name TEXT NOT NULL,
        date TEXT NOT NULL, crop TEXT NOT NULL, variety TEXT NOT NULL,
        seed_class TEXT NOT NULL, lot_no TEXT NOT NULL,
        area_sqm REAL NOT NULL, seed_kg REAL NOT NULL
      )
    `);
    const columns = db.query("PRAGMA table_info(harvest_logs)").all() as { name: string }[];
    for (const name of ["sowing_id", "variety"]) {
      if (columns.some((column) => column.name === name)) continue;
      db.run(`ALTER TABLE harvest_logs ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
    }
  },
  // The wait before harvest and the grower's register on a treatment. The wait
  // may be NULL, which is not recorded: 0 is a wait a label can give. The rest
  // have a default because a version that predates them writes records without.
  (db) => {
    const columns = db.query("PRAGMA table_info(protection_logs)").all() as { name: string }[];
    const added = {
      crop: "TEXT NOT NULL DEFAULT ''",
      applicator: "TEXT NOT NULL DEFAULT ''",
      wait_days: "INTEGER",
      registry: "TEXT NOT NULL DEFAULT ''",
    };
    for (const [name, type] of Object.entries(added)) {
      if (columns.some((column) => column.name === name)) continue;
      db.run(`ALTER TABLE protection_logs ADD COLUMN ${name} ${type}`);
    }
  },
];

interface Slice<K extends keyof FieldData> {
  key: K;
  table: string;
  /** Property names; the column is the same name in snake case. */
  properties: readonly Extract<keyof FieldData[K][number], string>[];
}

const SLICES = [
  {
    key: "fields",
    table: "fields",
    properties: ["id", "name", "coordinates", "cropType", "plantDate", "harvestDate", "groupId", "color"],
  } satisfies Slice<"fields">,
  { key: "groups", table: "field_groups", properties: ["id", "name"] } satisfies Slice<"groups">,
  {
    key: "soilAnalyses",
    table: "soil_analyses",
    properties: [
      "id", "fieldId", "fieldName", "sampleDate", "depth", "lab", "texture", "notes", "ph", "ec",
      "lime", "organicMatter", "phosphorus", "potassium", "nitrogen", "iron", "zinc", "manganese",
      "copper",
    ],
  } satisfies Slice<"soilAnalyses">,
  {
    key: "irrigationLogs",
    table: "irrigation_logs",
    properties: ["id", "fieldId", "fieldName", "date", "areaSqm", "waterM3", "method", "nextDate"],
  } satisfies Slice<"irrigationLogs">,
  {
    key: "fertilizerLogs",
    table: "fertilizer_logs",
    properties: ["id", "fieldId", "fieldName", "date", "type", "amount"],
  } satisfies Slice<"fertilizerLogs">,
  {
    key: "fertilizerTypes",
    table: "fertilizer_types",
    properties: ["id", "name"],
  } satisfies Slice<"fertilizerTypes">,
  {
    key: "protectionLogs",
    table: "protection_logs",
    properties: [
      "id", "fieldId", "fieldName", "status", "date", "method", "agent", "target", "dose", "notes",
      "crop", "applicator", "waitDays", "registry",
    ],
  } satisfies Slice<"protectionLogs">,
  {
    key: "sowingLogs",
    table: "sowing_logs",
    properties: [
      "id", "fieldId", "fieldName", "date", "crop", "variety", "seedClass", "lotNo", "areaSqm",
      "seedKg",
    ],
  } satisfies Slice<"sowingLogs">,
  {
    key: "harvestLogs",
    table: "harvest_logs",
    properties: [
      "id", "fieldId", "fieldName", "date", "crop", "areaSqm", "totalKg", "sowingId", "variety",
    ],
  } satisfies Slice<"harvestLogs">,
  {
    key: "activities",
    table: "activities",
    properties: ["id", "user", "action", "timestamp", "type"],
  } satisfies Slice<"activities">,
] as const;

/** The polygon is read and written whole, so it stays one value. */
const JSON_PROPERTY = "coordinates";

function columnName(property: string): string {
  // `waterM3` is `water_m3`, not `water_m_3`: only letters start a word.
  return property.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/**
 * The statements each slice is read and written with. A column is read back
 * under its property's name, so a row is already the record it was written from.
 */
const TABLES = SLICES.map(({ key, table, properties }) => ({
  key,
  properties: properties as readonly string[],
  select: `SELECT ${properties
    .map((property) => `"${columnName(property)}" AS "${property}"`)
    .join(", ")} FROM ${table} ORDER BY position`,
  clear: `DELETE FROM ${table}`,
  // Sanitising does not remove repeated ids, and a client bug that sends one
  // should cost that repeat rather than refuse the whole farm's save.
  insert: `INSERT INTO ${table} (position, ${properties
    .map((property) => `"${columnName(property)}"`)
    .join(", ")}) VALUES (?, ${properties.map(() => "?").join(", ")})
    ON CONFLICT (id) DO NOTHING`,
}));

function database() {
  return openDatabase(FILE_NAME, MIGRATIONS);
}

type Row = Record<string, unknown>;

function toRecord(row: Row): Row {
  for (const property in row) {
    // A NULL is an optional that was empty, and those stay out of the JSON.
    if (row[property] === null) delete row[property];
    else if (property === JSON_PROPERTY) row[property] = JSON.parse(row[property] as string);
  }
  return row;
}

function toParameter(record: Row, property: string): string | number | null {
  const value = record[property];
  if (value === undefined) return null;
  return property === JSON_PROPERTY ? JSON.stringify(value) : (value as string | number);
}

function currentRevision(): number {
  const { revision } = database().query("SELECT revision FROM document WHERE id = 1").get() as {
    revision: number;
  };
  return revision;
}

function readAll(): StoredDocument {
  const db = database();
  const { revision, updated_at: updatedAt } = db
    .query("SELECT revision, updated_at FROM document WHERE id = 1")
    .get() as { revision: number; updated_at: string };

  const document: Row = { version: DATA_VERSION, revision, updatedAt };
  for (const { key, select } of TABLES) {
    document[key] = (db.query(select).all() as Row[]).map(toRecord);
  }
  return document as unknown as StoredDocument;
}

/**
 * The stored document. Each call builds its own, so a caller may do what it
 * likes with the result.
 */
export async function readDocument(): Promise<StoredDocument> {
  return database().transaction(readAll).deferred();
}

/**
 * Only the revision: one row, where `readDocument` reads every record. It is
 * what an open tab asks for every few seconds to learn whether anybody else has
 * saved.
 */
export async function readRevision(): Promise<number> {
  return currentRevision();
}

/** The fields by id and name alone, for a caller that only has to match one. */
export async function readFieldNames(): Promise<{ id: string; name: string }[]> {
  return database().query("SELECT id, name FROM fields ORDER BY position").all() as {
    id: string;
    name: string;
  }[];
}

/**
 * What the last save through a connection wrote, and the revision that made.
 *
 * A save carries the whole document, and one action changes one or two of its
 * ten slices; the others are written again as they were. While nobody has written
 * since, the tables hold exactly this, so a slice that equals it can be left
 * alone. A first save, and one that follows somebody else's, finds nothing it can
 * use and writes them all.
 *
 * The revision alone does not say that nobody has: a repair by hand need not
 * move it, and a restored backup can arrive at the same number again.
 * `data_version` moves with every commit of another connection, and not with
 * this one's own.
 */
const written = new WeakMap<
  Database,
  { revision: number; dataVersion: number; data: FieldData }
>();

function dataVersion(db: Database): number {
  return (db.query("PRAGMA data_version").get() as { data_version: number }).data_version;
}

function replaceSlices(db: Database, data: FieldData, stored: FieldData | undefined): void {
  for (const { key, properties, clear, insert } of TABLES) {
    if (stored && Bun.deepEquals(data[key], stored[key])) continue;
    db.run(clear);
    const statement = db.query(insert);
    (data[key] as object[]).forEach((record, position) => {
      statement.run(
        position,
        ...properties.map((property) => toParameter(record as Row, property))
      );
    });
  }
}

/** One stored setting, parsed, or null when it was never set. */
export async function readSetting(key: string): Promise<unknown> {
  const row = database().query("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | null;
  if (!row) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

/** Stores a setting; null removes it. Does not touch the document's revision. */
export async function writeSetting(key: string, value: unknown): Promise<void> {
  const db = database();
  if (value === null) {
    db.query("DELETE FROM settings WHERE key = ?").run(key);
    return;
  }
  db.query(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value"
  ).run(key, JSON.stringify(value));
}

export type SaveResult =
  | { ok: true; revision: number }
  /** Somebody else wrote first; this is what they left. */
  | { ok: false; document: StoredDocument };

/**
 * Thrown for a save that left a slice out. Its message reaches the screen, so
 * it is in the interface's language and says that nothing was lost.
 */
export class IncompleteDataError extends Error {
  constructor(readonly missing: readonly string[]) {
    super(`Kayıt eksik geldi (${missing.join(", ")}); hiçbir şey değiştirilmedi.`);
    this.name = "IncompleteDataError";
  }
}

/**
 * Replaces the stored data. `baseRevision` is the revision the caller read
 * before editing; if the database has moved on since, nothing is written and the
 * current document comes back so the caller can reconcile. A save that is taken
 * answers with the new revision alone: the caller already has what it sent.
 *
 * The data has to be the whole document. Every slice is replaced, so one that is
 * missing would be replaced with nothing; that is refused here, before anything
 * is deleted, rather than left to each caller to remember.
 */
export async function saveData(data: unknown, baseRevision: number): Promise<SaveResult> {
  const missing = missingSlices(data);
  if (missing.length > 0) throw new IncompleteDataError(missing);

  const sanitized = sanitizeData(data);
  const db = database();
  // IMMEDIATE takes the write lock before the revision is read, so the check
  // cannot be overtaken by another writer.
  let version = 0;
  const result = db
    .transaction((): SaveResult => {
      if (currentRevision() !== baseRevision) return { ok: false, document: readAll() };

      version = dataVersion(db);
      const last = written.get(db);
      const untouched = last?.revision === baseRevision && last.dataVersion === version;
      replaceSlices(db, sanitized, untouched ? last.data : undefined);
      const revision = baseRevision + 1;
      db.query("UPDATE document SET revision = ?, updated_at = ? WHERE id = 1").run(
        revision,
        new Date().toISOString()
      );
      return { ok: true, revision };
    })
    .immediate();
  // Only once it is committed: a write that was rolled back is not what is stored.
  if (result.ok) {
    written.set(db, { revision: result.revision, dataVersion: version, data: sanitized });
  }
  return result;
}

/** Where the data is being kept, for start-up logging and error messages. */
export function dataFileLocation(): string {
  return path.join(dataDir(), FILE_NAME);
}

export type { FieldData, StoredDocument };
