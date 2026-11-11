import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, expect, test } from "bun:test";

import { emptyData, type StoredDocument } from "@/lib/field-data";
import { createFreshnessCheck, type FreshnessSource } from "@/lib/freshness";
import { readDocument, readRevision, saveData } from "@/lib/server/data-store";

const settle = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

/** A tab holding `revision`, and a server that answers with `newer`. */
function tab(overrides: Partial<FreshnessSource<string>> = {}) {
  const state = { revision: 1, unsaved: false, asked: [] as number[], adopted: [] as string[] };
  const source: FreshnessSource<string> = {
    revision: () => state.revision,
    hasUnsaved: () => state.unsaved,
    fetchNewer: async (revision) => {
      state.asked.push(revision);
      return null;
    },
    adopt: (document) => {
      state.adopted.push(document);
    },
    ...overrides,
  };
  return { state, check: createFreshnessCheck(source) };
}

test("when nothing has changed, nothing is adopted", async () => {
  const { state, check } = tab();
  expect(await check()).toBe("current");
  expect(state.asked).toEqual([1]);
  expect(state.adopted).toEqual([]);
});

test("what another session saved is adopted", async () => {
  const { state, check } = tab({ fetchNewer: async () => "theirs" });
  expect(await check()).toBe("adopted");
  expect(state.adopted).toEqual(["theirs"]);
});

test("with edits still unsaved, the server is not even asked", async () => {
  const { state, check } = tab();
  state.unsaved = true;
  expect(await check()).toBe("skipped");
  expect(state.asked).toEqual([]);
});

test("an edit made while the answer was on its way keeps the answer out", async () => {
  // Adopting here would hand the held edit the new revision, and the save that
  // follows would overwrite what the other session wrote instead of meeting a
  // 409.
  const { state, check } = tab({
    fetchNewer: async () => {
      await settle();
      return "theirs";
    },
  });
  const pending = check();
  state.unsaved = true;
  expect(await pending).toBe("skipped");
  expect(state.adopted).toEqual([]);
});

test("a save of this tab's own that landed meanwhile keeps the answer out", async () => {
  const { state, check } = tab({
    fetchNewer: async () => {
      await settle();
      return "an answer about revision 1";
    },
  });
  const pending = check();
  state.revision = 2;
  expect(await pending).toBe("skipped");
  expect(state.adopted).toEqual([]);
});

test("one question at a time", async () => {
  let asked = 0;
  const { check } = tab({
    fetchNewer: async () => {
      asked += 1;
      await settle();
      return null;
    },
  });
  const [first, second] = await Promise.all([check(), check()]);
  expect([first, second]).toEqual(["current", "skipped"]);
  expect(asked).toBe(1);
  expect(await check()).toBe("current");
});

test("a check that fails is quiet, and the next one still runs", async () => {
  let online = false;
  const { state, check } = tab({
    fetchNewer: async () => {
      if (!online) throw new Error("offline");
      return "theirs";
    },
  });
  expect(await check()).toBe("failed");
  expect(state.adopted).toEqual([]);
  online = true;
  expect(await check()).toBe("adopted");
});

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

test("a tab left open no longer loses its next edit, against the real store", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-fresh-"));
  directories.push(directory);
  process.env.FIELDMANAGER_DATA_DIR = directory;

  const group = (id: string) => ({ id, name: "" });

  // This tab loads the farm, then somebody else saves.
  await saveData({ ...emptyData(), groups: [group("morning")] }, 0);
  let held: StoredDocument = await readDocument();
  await saveData({ ...emptyData(), groups: [group("morning"), group("theirs")] }, held.revision);

  const check = createFreshnessCheck<StoredDocument>({
    revision: () => held.revision,
    hasUnsaved: () => false,
    // What the route does with `?since=`.
    fetchNewer: async (revision) => ((await readRevision()) === revision ? null : readDocument()),
    adopt: (document) => {
      held = document;
    },
  });
  expect(await check()).toBe("adopted");
  expect(await check()).toBe("current");

  // The edit this tab makes next is built on what it adopted, so it is accepted
  // and the other session's group is still there.
  const mine = await saveData({ ...held, groups: [...held.groups, group("mine")] }, held.revision);
  expect(mine.ok).toBe(true);
  expect((await readDocument()).groups.map((entry) => entry.id)).toEqual(["morning", "theirs", "mine"]);
});
