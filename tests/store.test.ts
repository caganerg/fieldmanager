import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";

import { emptyData, sanitizeData, type StoredDocument } from "@/lib/field-data";
import {
  accountForToken,
  authenticate,
  changeOwnPassword,
  createAccount,
  createSession,
  deleteAccount,
  ensureReady,
  listAccounts,
  sessionTokenHash,
  updateAccount,
} from "@/lib/server/auth-store";
import {
  IncompleteDataError,
  MIGRATIONS,
  readDocument,
  saveData,
} from "@/lib/server/data-store";

/**
 * The two stores against real databases, one fresh directory per test. These
 * pin what the routes rely on and the fixtures cannot reach: order, the revision
 * check, and the rules that keep an installation from locking itself out.
 */

let directory: string;
const environment = { ...process.env };

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-test-"));
  process.env.FIELDMANAGER_DATA_DIR = directory;
  delete process.env.FIELDMANAGER_ADMIN_PASSWORD;
});

afterEach(() => {
  process.env = { ...environment };
  rmSync(directory, { recursive: true, force: true });
});

const square: [number, number][] = [
  [38.795949742794036, 35.4],
  [38.8, 35.4],
  [38.8, 35.5],
];

function farm() {
  return {
    fields: [
      { id: "z", name: "Last alphabetically, first in the list", coordinates: square },
      {
        id: "a",
        name: "Full",
        coordinates: square,
        cropType: "Wheat",
        plantDate: "2026-03-01T00:00:00.000Z",
        harvestDate: "2026-07-01T00:00:00.000Z",
        groupId: "g1",
        color: "#22c55e",
      },
    ],
    groups: [{ id: "g2", name: "Second id, first place" }, { id: "g1", name: "North" }],
    soilAnalyses: [
      {
        id: "s1", fieldId: "a", fieldName: "Full", sampleDate: "2026-02-01", depth: "0-30",
        lab: "Lab", texture: "Loam", notes: "n", ph: "7.2", ec: "1", lime: "2",
        organicMatter: "1.4", phosphorus: "3", potassium: "4", nitrogen: "0.1", iron: "1",
        zinc: "2", manganese: "3", copper: "4",
      },
    ],
    irrigationLogs: [
      {
        id: "i1", fieldId: "a", fieldName: "Full", date: "2026-05-01", areaSqm: 1234.5,
        waterM3: 20, method: "drip", nextDate: "",
      },
    ],
    fertilizerLogs: [
      { id: "f1", fieldId: "a", fieldName: "Full", date: "2026-04-01", type: "DAP", amount: "20" },
    ],
    fertilizerTypes: [
      { id: "t2", name: "Second id, first place" },
      { id: "t1", name: "Kompost" },
    ],
    protectionLogs: [
      {
        id: "p1", fieldId: "a", fieldName: "Full", status: "planned", date: "2026-06-01",
        method: "chemical", agent: "Sulphur", target: "Mildew", dose: "100 ml/da", notes: "",
        crop: "Wheat", applicator: "Ada", waitDays: 0, registry: "pending",
      },
      {
        id: "p2", fieldId: "a", fieldName: "Full", status: "applied", date: "2026-05-01",
        method: "chemical", agent: "Copper", target: "", dose: "", notes: "",
        crop: "", applicator: "", registry: "",
      },
    ],
    sowingLogs: [
      {
        id: "w1", fieldId: "a", fieldName: "Full", date: "2025-10-12", crop: "Wheat",
        variety: "Bezostaja 1", seedClass: "certified1", lotNo: "TR.38", areaSqm: 12345.6,
        seedKg: 246.9,
      },
    ],
    harvestLogs: [
      {
        id: "h1", fieldId: "a", fieldName: "Full", date: "2026-07-02", crop: "Wheat",
        areaSqm: 12345.6, totalKg: 5555.52, sowingId: "w1", variety: "Bezostaja 1",
      },
    ],
    activities: [
      { id: "new", user: "Ada", action: "Newest first, by position", timestamp: 2, type: "default" },
      { id: "old", user: "Ada", action: "Same millisecond would tie", timestamp: 2, type: "default" },
    ],
  };
}

test("a fresh database reads as an empty document at revision 0", async () => {
  const document = await readDocument();
  expect(document.revision).toBe(0);
  expect(document.fields).toEqual([]);
  expect(Number.isNaN(Date.parse(document.updatedAt))).toBe(false);
});

test("a document comes back exactly as it was sanitised, arrays in order", async () => {
  const result = await saveData(farm(), 0);
  expect(result).toEqual({ ok: true, revision: 1 });

  const stored: Partial<StoredDocument> = await readDocument();
  delete stored.version;
  delete stored.revision;
  delete stored.updatedAt;
  // JSON both ways, because an absent optional must be absent and not a null.
  expect(JSON.stringify(stored)).toBe(JSON.stringify(sanitizeData(farm())));
  expect(stored.fields?.map((field) => field.id)).toEqual(["z", "a"]);
  expect(Object.keys(stored.fields?.[0] ?? {})).not.toContain("cropType");
});

test("order comes from position, not from when a row was written", async () => {
  await saveData(farm(), 0);
  // Rows happen to be stored in position order after a whole-document save, so
  // without this the query would pass with its ORDER BY deleted.
  new Database(path.join(directory, "fieldmanager.db")).run(
    "UPDATE activities SET position = 1 - position"
  );
  expect((await readDocument()).activities.map((entry) => entry.id)).toEqual(["old", "new"]);
});

test("a save replaces records rather than adding to them", async () => {
  await saveData(farm(), 0);
  await saveData({ ...farm(), fields: [], irrigationLogs: [] }, 1);
  const document = await readDocument();
  expect(document.fields).toEqual([]);
  expect(document.irrigationLogs).toEqual([]);
  expect(document.groups).toHaveLength(2);
});

test("a stale revision writes nothing and hands back the current document", async () => {
  await saveData(farm(), 0);
  const stale = await saveData({ ...emptyData(), groups: [{ id: "lost", name: "Lost" }] }, 0);
  if (stale.ok) throw new Error("a stale save was taken");
  expect(stale.document.revision).toBe(1);
  expect(stale.document.groups.map((group) => group.id)).toEqual(["g2", "g1"]);
  expect((await readDocument()).revision).toBe(1);
});

test("a save with a slice left out is refused, and erases nothing", async () => {
  await saveData(farm(), 0);

  // A save replaces every slice, so each of these would have emptied what it
  // left out — the first four, the whole farm.
  const withoutFields: Record<string, unknown> = farm();
  delete withoutFields.fields;
  const incomplete = [undefined, null, [], {}, withoutFields, { ...farm(), groups: null }];
  for (const data of incomplete) {
    await expect(saveData(data, 1)).rejects.toBeInstanceOf(IncompleteDataError);
  }
  await expect(saveData(withoutFields, 1)).rejects.toThrow("fields");

  const stored = await readDocument();
  expect(stored.revision).toBe(1);
  expect(stored.fields.map((field) => field.id)).toEqual(["z", "a"]);
  expect(stored.groups.map((group) => group.id)).toEqual(["g2", "g1"]);
  expect(stored.activities).toHaveLength(2);
});

test("emptying a slice on purpose is still a save", async () => {
  await saveData(farm(), 0);
  expect((await saveData(emptyData(), 1)).ok).toBe(true);
  const document = await readDocument();
  expect(document.fields).toEqual([]);
  expect(document.revision).toBe(2);
});

test("of concurrent saves from one revision, exactly one wins", async () => {
  const results = await Promise.all(
    [1, 2, 3, 4].map((n) =>
      saveData({ ...emptyData(), groups: [{ id: `g${n}`, name: "" }] }, 0)
    )
  );
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  expect((await readDocument()).revision).toBe(1);
});

test("a repeated id costs the repeat, not the save", async () => {
  const { ok } = await saveData(
    {
      ...emptyData(),
      groups: [{ id: "same", name: "First" }, { id: "same", name: "Second" }, { id: "b", name: "" }],
    },
    0
  );
  expect(ok).toBe(true);
  expect((await readDocument()).groups).toEqual([{ id: "same", name: "First" }, { id: "b", name: "" }]);
});

/** Leaves a mark a rewrite of the groups would remove, from outside the app. */
function markGroups(revision?: number) {
  const outside = new Database(path.join(directory, "fieldmanager.db"));
  outside.run("UPDATE field_groups SET name = 'marked'");
  if (revision !== undefined) outside.run(`UPDATE document SET revision = ${revision}`);
  outside.close();
}
const groupNames = async () => (await readDocument()).groups.map((group) => group.name);

test("a save writes the slices that changed and leaves the others alone", async () => {
  await saveData(farm(), 0);
  const outside = new Database(path.join(directory, "fieldmanager.db"));
  outside.run("CREATE TABLE cleared (slice TEXT)");
  for (const table of ["field_groups", "irrigation_logs"]) {
    outside.run(
      `CREATE TRIGGER t_${table} AFTER DELETE ON ${table} BEGIN INSERT INTO cleared VALUES ('${table}'); END`
    );
  }
  const cleared = () =>
    (outside.query("SELECT DISTINCT slice FROM cleared ORDER BY slice").all() as { slice: string }[])
      .map((row) => row.slice);
  // Setting this up was somebody else's write, so the first save after it
  // trusts nothing and rewrites both.
  await saveData(farm(), 1);
  expect(cleared()).toEqual(["field_groups", "irrigation_logs"]);
  const before = outside.query("SELECT count(*) AS n FROM cleared WHERE slice = 'field_groups'");
  const { n } = before.get() as { n: number };

  const edited = farm();
  edited.irrigationLogs[0].waterM3 = 35;
  edited.fields[0].coordinates = [...square].reverse();
  expect(await saveData(edited, 2)).toEqual({ ok: true, revision: 3 });
  expect(before.get()).toEqual({ n });
  outside.close();

  const document = await readDocument();
  expect(document.irrigationLogs[0].waterM3).toBe(35);
  expect(document.fields[0].coordinates[0]).toEqual([38.8, 35.5]);
  expect(document.groups).toEqual(sanitizeData(farm()).groups);
});

test("a write from outside that keeps the revision is not mistaken for the last save", async () => {
  await saveData(farm(), 0);
  markGroups();
  expect((await saveData(farm(), 1)).ok).toBe(true);
  expect(await groupNames()).toEqual(["Second id, first place", "North"]);
});

test("a save that follows somebody else's writes every slice", async () => {
  // Another process wrote in between, so what this one last wrote says nothing
  // about what is stored now.
  await saveData(farm(), 0);
  markGroups(2);
  expect((await saveData(farm(), 2)).ok).toBe(true);
  expect(await groupNames()).toEqual(["Second id, first place", "North"]);
});

test("a save that could not be finished is not taken for one that was", async () => {
  await saveData(farm(), 0);
  const outside = new Database(path.join(directory, "fieldmanager.db"));
  outside.run(
    "CREATE TRIGGER refuse BEFORE INSERT ON activities BEGIN SELECT RAISE(ABORT, 'disk full'); END"
  );
  const renamed = { ...farm(), groups: [{ id: "g1", name: "Renamed" }], activities: [] };
  await expect(
    saveData({ ...renamed, activities: farm().activities.slice(1) }, 1)
  ).rejects.toThrow("disk full");
  outside.run("DROP TRIGGER refuse");
  outside.close();
  expect(await groupNames()).toEqual(["Second id, first place", "North"]);

  // The same groups again: they were never stored, so they are not skipped.
  expect(await saveData(renamed, 1)).toEqual({ ok: true, revision: 2 });
  expect(await groupNames()).toEqual(["Renamed"]);
});

test("a database from before fertilisation records carried a field id gains one", async () => {
  // The file as the first schema left it: a record named its field and nothing
  // else, so renaming the field orphaned it.
  const file = path.join(directory, "fieldmanager.db");
  const old = new Database(file);
  old.run(MIGRATIONS[0] as string);
  old.run("PRAGMA user_version = 1");
  const field = old.query("INSERT INTO fields (id, position, name, coordinates) VALUES (?, ?, ?, ?)");
  field.run("f1", 0, "Dere Kenarı", JSON.stringify(square));
  field.run("f2", 1, "İkiz", JSON.stringify(square));
  field.run("f3", 2, "İkiz", JSON.stringify(square));
  const log = old.query(
    `INSERT INTO fertilizer_logs (id, position, field_name, date, type, amount)
     VALUES (?, ?, ?, '2026-04-01', 'DAP', '20 kg/da')`
  );
  log.run("one", 0, "Dere Kenarı"); // exactly one field of that name
  log.run("twins", 1, "İkiz"); // two, and nothing says which
  log.run("gone", 2, "Silinmiş"); // none
  old.close();

  const document = await readDocument();
  expect(document.fertilizerLogs.map((entry) => [entry.id, entry.fieldId, entry.fieldName])).toEqual([
    ["one", "f1", "Dere Kenarı"],
    ["twins", "", "İkiz"],
    ["gone", "", "Silinmiş"],
  ]);
  expect(document.fertilizerLogs[0]).toEqual({
    id: "one", fieldId: "f1", fieldName: "Dere Kenarı", date: "2026-04-01", type: "DAP", amount: "20 kg/da",
  });
  expect(document.fields.map((entry) => entry.id)).toEqual(["f1", "f2", "f3"]);
  expect(document.revision).toBe(0);
});

test("a treatment from before waits were kept has none, and one of 0 days is not that", async () => {
  // The file as 1.2.0 left it: every step but the last.
  const file = path.join(directory, "fieldmanager.db");
  const old = new Database(file);
  const step = MIGRATIONS.findIndex((migration) => String(migration).includes("wait_days"));
  expect(step).toBeGreaterThan(0);
  for (const migration of MIGRATIONS.slice(0, step)) {
    if (typeof migration === "string") old.run(migration);
    else migration(old);
  }
  old.run(`PRAGMA user_version = ${step}`);
  old.run(`INSERT INTO protection_logs
    (id, position, field_id, field_name, status, date, method, agent, target, dose, notes)
    VALUES ('old', 0, 'f1', 'Kuzey', 'applied', '2026-04-01', 'chemical', 'Kükürt', '', '', '')`);
  old.close();

  const [before] = (await readDocument()).protectionLogs;
  expect(before).toEqual({
    id: "old", fieldId: "f1", fieldName: "Kuzey", status: "applied", date: "2026-04-01",
    method: "chemical", agent: "Kükürt", target: "", dose: "", notes: "",
    crop: "", applicator: "", registry: "",
  });
  await saveData({ ...emptyData(), protectionLogs: [{ ...before, waitDays: 0 }] }, 0);
  expect((await readDocument()).protectionLogs[0].waitDays).toBe(0);

  // Asked for again, as after a trip back a version: it leaves what is there.
  const again = new Database(file);
  (MIGRATIONS[step] as (db: Database) => void)(again);
  again.close();
  expect((await readDocument()).protectionLogs[0].waitDays).toBe(0);
});

test("going back a version and forward again does not break the database", async () => {
  // What 1.0.0 leaves behind when it is run against a migrated file: it writes
  // records without the new column's value and turns the version back to 1, so
  // the migration is asked to run a second time.
  const file = path.join(directory, "fieldmanager.db");
  const old = new Database(file);
  old.run(MIGRATIONS[0] as string);
  old.run("ALTER TABLE fertilizer_logs ADD COLUMN field_id TEXT NOT NULL DEFAULT ''");
  old.run("PRAGMA user_version = 1");
  old
    .query("INSERT INTO fields (id, position, name, coordinates) VALUES ('f1', 0, 'Dere Kenarı', ?)")
    .run(JSON.stringify(square));
  old.run(
    `INSERT INTO fertilizer_logs (id, position, field_id, field_name, date, type, amount) VALUES
       ('kept', 0, 'f9', 'Dere Kenarı', '2026-04-01', 'DAP', '20 kg/da'),
       ('written-by-the-old-version', 1, '', 'Dere Kenarı', '2026-04-02', 'DAP', '20 kg/da')`
  );
  old.close();

  const document = await readDocument();
  expect(document.fertilizerLogs.map((entry) => [entry.id, entry.fieldId])).toEqual([
    // An id that is already there is not second-guessed from the name.
    ["kept", "f9"],
    ["written-by-the-old-version", "f1"],
  ]);
});

test("added fertiliser types survive a trip back to a version that predates them", async () => {
  // A file migrated this far, then opened by 1.0.0: it turns the version back
  // and never touches the table, so every step after the first runs again.
  const file = path.join(directory, "fieldmanager.db");
  const db = new Database(file);
  for (const migration of MIGRATIONS) {
    if (typeof migration === "string") db.run(migration);
    else migration(db);
  }
  db.run("INSERT INTO fertilizer_types (id, position, name) VALUES ('t1', 0, 'Kompost')");
  db.run("PRAGMA user_version = 1");
  db.close();

  const document = await readDocument();
  expect(document.fertilizerTypes).toEqual([{ id: "t1", name: "Kompost" }]);
});

test("a harvest from before sowings were recorded keeps its figures and names none", async () => {
  // 1.1.0's file: every step but the last one.
  const file = path.join(directory, "fieldmanager.db");
  const db = new Database(file);
  const before = MIGRATIONS.slice(0, 5);
  for (const migration of before) {
    if (typeof migration === "string") db.run(migration);
    else migration(db);
  }
  db.run(
    `INSERT INTO harvest_logs (id, position, field_id, field_name, date, crop, area_sqm, total_kg)
     VALUES ('h1', 0, 'f1', 'Kuzey', '2026-07-02', 'Buğday', 12000, 5400)`
  );
  db.run(`PRAGMA user_version = ${before.length}`);
  db.close();

  const document = await readDocument();
  expect(document.sowingLogs).toEqual([]);
  expect(document.harvestLogs).toEqual([
    {
      id: "h1", fieldId: "f1", fieldName: "Kuzey", date: "2026-07-02", crop: "Buğday",
      areaSqm: 12000, totalKg: 5400, sowingId: "", variety: "",
    },
  ]);
});

test("the sowing step can be run twice and keeps what is there", async () => {
  await saveData(farm(), 0);
  const db = new Database(path.join(directory, "fieldmanager.db"));
  const step = MIGRATIONS[5];
  if (typeof step === "string") throw new Error("the sowing step has to look before it adds");
  step(db);
  db.close();
  const document = await readDocument();
  expect(document.sowingLogs).toHaveLength(1);
  expect(document.harvestLogs[0].variety).toBe("Bezostaja 1");
});

test("opening a database does not turn its version back", async () => {
  // A file a later version has migrated further than this one knows about.
  const file = path.join(directory, "fieldmanager.db");
  const newer = new Database(file);
  for (const migration of MIGRATIONS) {
    if (typeof migration === "string") newer.run(migration);
    else migration(newer);
  }
  newer.run("PRAGMA user_version = 99");
  newer.close();

  await readDocument();
  const { user_version: version } = new Database(file, { readonly: true })
    .query("PRAGMA user_version")
    .get() as { user_version: number };
  expect(version).toBe(99);
});

test("a document handed out can be changed without touching the next one", async () => {
  await saveData(farm(), 0);
  const first = await readDocument();
  first.fields.reverse();
  expect((await readDocument()).fields[0].id).toBe("z");
});

test("the databases are private to the user the app runs as", async () => {
  await saveData(farm(), 0);
  await ensureReady();
  for (const name of ["fieldmanager.db", "fieldmanager-auth.db"]) {
    expect(statSync(path.join(directory, name)).mode & 0o777).toBe(0o600);
    expect(statSync(path.join(directory, `${name}-wal`)).mode & 0o777).toBe(0o600);
  }
});

test("a file that is not a database is refused and named, not replaced", async () => {
  const file = path.join(directory, "fieldmanager.db");
  writeFileSync(file, "this is not a database, and it is the operator's to look at");
  await expect(readDocument()).rejects.toThrow(file);
  expect(await Bun.file(file).text()).toContain("operator's");
});

test("password hashes never enter the field database", async () => {
  await ensureReady();
  await saveData(farm(), 0);
  const tables = new Database(path.join(directory, "fieldmanager.db"))
    .query("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all() as { name: string }[];
  expect(tables.map((table) => table.name)).not.toContain("accounts");
});

test("the first start seeds one administrator on the documented default", async () => {
  await Promise.all([ensureReady(), ensureReady(), ensureReady()]);
  const accounts = await listAccounts(true);
  expect(accounts).toHaveLength(1);
  expect(accounts[0].role).toBe("admin");
  expect(accounts[0].mustChangePassword).toBe(true);
  expect(await authenticate("admin", "admin")).not.toBeNull();
});

test("FIELDMANAGER_ADMIN_PASSWORD replaces the default and the prompt", async () => {
  process.env.FIELDMANAGER_ADMIN_PASSWORD = "a-long-chosen-password";
  const account = await authenticate("admin", "a-long-chosen-password");
  expect(account?.mustChangePassword).toBe(false);
  expect(await authenticate("admin", "admin")).toBeNull();
});

test("a failed sign-in does not say which half was wrong", async () => {
  await ensureReady();
  expect(await authenticate("admin", "wrong")).toBeNull();
  expect(await authenticate("nobody", "admin")).toBeNull();
});

test("no public account carries a hash, and the short form hides the login details", async () => {
  await ensureReady();
  const [short] = await listAccounts(false);
  const [full] = await listAccounts(true);
  expect(JSON.stringify([short, full])).not.toContain("scrypt");
  expect(short).not.toHaveProperty("lastLoginAt");
  expect(short).not.toHaveProperty("mustChangePassword");
  expect(full).toHaveProperty("mustChangePassword");
});

test("a username is unique, and any number of people can have none", async () => {
  await ensureReady();
  const person = { name: "Field hand", role: "viewer" as const };
  expect((await createAccount(person)).ok).toBe(true);
  expect((await createAccount(person)).ok).toBe(true);

  const taken = await createAccount({ ...person, username: "admin", password: "long-enough-pw" });
  expect(taken).toMatchObject({ ok: false, status: 409 });
  expect(await listAccounts()).toHaveLength(3);
});

test("the last administrator cannot be demoted or deleted", async () => {
  await ensureReady();
  const [admin] = await listAccounts();
  expect(await updateAccount(admin.id, { role: "viewer" })).toMatchObject({ ok: false, status: 409 });
  expect(await deleteAccount(admin.id)).toMatchObject({ ok: false, status: 409 });

  const second = await createAccount({ name: "Second", role: "admin" });
  expect(second.ok).toBe(true);
  expect((await updateAccount(admin.id, { role: "viewer" })).ok).toBe(true);
});

test("an update that fails changes nothing", async () => {
  await ensureReady();
  const created = await createAccount({ name: "Before", role: "viewer" });
  if (!created.ok) throw new Error("not created");
  const result = await updateAccount(created.value.id, { name: "After", password: "long-enough-pw" });
  expect(result).toMatchObject({ ok: false, status: 400 });
  expect((await listAccounts()).find((a) => a.id === created.value.id)?.name).toBe("Before");
});

async function signedIn() {
  await ensureReady();
  const [admin] = await listAccounts();
  return { admin, one: await createSession(admin.id), two: await createSession(admin.id) };
}

test("a session resolves to its account, and records the sign-in", async () => {
  const { admin, one } = await signedIn();
  const account = await accountForToken(one.token);
  expect(account?.id).toBe(admin.id);
  expect(account?.lastLoginAt).toBeString();
  expect(await accountForToken("not-a-token")).toBeNull();
});

test("the token itself is never what is stored", async () => {
  const { one } = await signedIn();
  const rows = new Database(path.join(directory, "fieldmanager-auth.db"))
    .query("SELECT token_hash FROM sessions")
    .all() as { token_hash: string }[];
  const hashes = rows.map((row) => row.token_hash);
  expect(hashes).toContain(sessionTokenHash(one.token));
  expect(hashes).not.toContain(one.token);
});

test("an expired session is refused, and cleared by the next sign-in", async () => {
  const { admin, one } = await signedIn();
  const file = path.join(directory, "fieldmanager-auth.db");
  const db = new Database(file);
  db.run("UPDATE sessions SET expires_at = 1 WHERE token_hash = ?", [sessionTokenHash(one.token)]);
  expect(await accountForToken(one.token)).toBeNull();

  await createSession(admin.id);
  const { count } = db.query("SELECT COUNT(*) AS count FROM sessions").get() as { count: number };
  expect(count).toBe(2);
});

test("resetting a password ends that account's sessions", async () => {
  const { admin, one, two } = await signedIn();
  expect((await updateAccount(admin.id, { password: "a-brand-new-password" })).ok).toBe(true);
  expect(await accountForToken(one.token)).toBeNull();
  expect(await accountForToken(two.token)).toBeNull();
  expect(await authenticate("admin", "a-brand-new-password")).not.toBeNull();
});

test("changing your own password keeps this browser and signs out the others", async () => {
  const { admin, one, two } = await signedIn();
  const keep = sessionTokenHash(one.token);

  expect(await changeOwnPassword(admin.id, "wrong", "a-brand-new-password", keep)).toMatchObject({
    ok: false,
    status: 403,
  });
  expect(await accountForToken(two.token)).not.toBeNull();

  const changed = await changeOwnPassword(admin.id, "admin", "a-brand-new-password", keep);
  expect(changed.ok).toBe(true);
  expect(await accountForToken(one.token)).not.toBeNull();
  expect(await accountForToken(two.token)).toBeNull();
  expect((await accountForToken(one.token))?.mustChangePassword).toBe(false);
});

test("taking a username away takes the login and its sessions with it", async () => {
  await ensureReady();
  const created = await createAccount({
    name: "Leaving", role: "operator", username: "leaving", password: "long-enough-pw",
  });
  if (!created.ok) throw new Error("not created");
  const session = await createSession(created.value.id);

  const result = await updateAccount(created.value.id, { username: "" });
  expect(result.ok && result.value.hasLogin).toBe(false);
  expect(await accountForToken(session.token)).toBeNull();
  expect(await authenticate("leaving", "long-enough-pw")).toBeNull();
});

test("deleting an account deletes its sessions", async () => {
  await ensureReady();
  const created = await createAccount({
    name: "Gone", role: "viewer", username: "gone", password: "long-enough-pw",
  });
  if (!created.ok) throw new Error("not created");
  const session = await createSession(created.value.id);
  expect((await deleteAccount(created.value.id)).ok).toBe(true);
  expect(await accountForToken(session.token)).toBeNull();
  const { count } = new Database(path.join(directory, "fieldmanager-auth.db"))
    .query("SELECT COUNT(*) AS count FROM sessions")
    .get() as { count: number };
  expect(count).toBe(0);
});
