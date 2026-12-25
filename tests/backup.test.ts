import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, test } from "bun:test";

import { ensureReady } from "@/lib/server/auth-store";
import { readDocument } from "@/lib/server/data-store";

/** A backup holds password hashes, so nobody else on the machine may read it. */

let directory: string;
const environment = { ...process.env };

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-backup-"));
  process.env.FIELDMANAGER_DATA_DIR = path.join(directory, "data");
});

afterEach(() => {
  process.env = { ...environment };
  rmSync(directory, { recursive: true, force: true });
});

test("both databases are copied, readable by their owner only", async () => {
  await ensureReady();
  await readDocument();
  const target = path.join(directory, "backups");
  const run = Bun.spawnSync(["bun", "scripts/backup.ts", target], {
    cwd: path.join(import.meta.dir, ".."),
    // The usual umask, under which a new file is readable by everybody.
    env: { ...process.env },
  });
  expect(run.exitCode).toBe(0);
  expect(statSync(target).mode & 0o777).toBe(0o700);
  const files = readdirSync(target);
  expect(files).toHaveLength(2);
  for (const file of files) expect(statSync(path.join(target, file)).mode & 0o777).toBe(0o600);
});
