import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, expect, test } from "bun:test";

import { emptyData } from "@/lib/field-data";
import { readDocument, saveData } from "@/lib/server/data-store";
import { createSaveQueue, type SaveOutcome } from "@/lib/save-queue";

const SOON = 1;
const settle = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

/** A `send` whose requests finish only when the test says so. */
function controlled() {
  const calls: { value: string; urgent: boolean; finish: (outcome: SaveOutcome) => void }[] = [];
  const queue = createSaveQueue<string>({ delayMs: SOON });
  queue.connect(
    (value, { urgent }) => new Promise((resolve) => calls.push({ value, urgent, finish: resolve }))
  );
  return { calls, queue };
}

test("edits inside the delay become one request carrying the last of them", async () => {
  const { calls, queue } = controlled();
  queue.offer("a");
  queue.offer("b");
  await settle();
  expect(calls.map((call) => call.value)).toEqual(["b"]);
});

test("nothing is sent while a request is in flight", async () => {
  const { calls, queue } = controlled();
  queue.offer("a");
  await settle();
  queue.offer("b");
  await settle();
  queue.flush();
  await settle();
  expect(calls.map((call) => call.value)).toEqual(["a"]);
});

test("what was edited meanwhile goes next, and only the newest of it", async () => {
  const { calls, queue } = controlled();
  queue.offer("a");
  await settle();
  queue.offer("b");
  queue.offer("c");
  await settle();

  calls[0].finish("saved");
  await settle();
  expect(calls.map((call) => call.value)).toEqual(["a", "c"]);

  calls[1].finish("saved");
  await settle();
  expect(queue.hasUnsaved()).toBe(false);
});

test("a failure keeps the edits, and a flush sends them again", async () => {
  const { calls, queue } = controlled();
  queue.offer("a");
  await settle();
  calls[0].finish("failed");
  await settle();
  expect(queue.hasUnsaved()).toBe(true);
  expect(calls).toHaveLength(1);

  queue.flush();
  await settle();
  expect(calls.map((call) => call.value)).toEqual(["a", "a"]);
});

test("a failure does not bring back something older than the latest edit", async () => {
  const { calls, queue } = controlled();
  queue.offer("a");
  await settle();
  queue.offer("b");
  await settle();
  calls[0].finish("failed");
  await settle();
  queue.flush();
  await settle();
  expect(calls[1].value).toBe("b");
});

test("adopting the server's document drops what was waiting", async () => {
  const { calls, queue } = controlled();
  queue.offer("a");
  await settle();
  queue.offer("b");
  await settle();
  calls[0].finish("adopted");
  await settle();
  expect(calls).toHaveLength(1);
  expect(queue.hasUnsaved()).toBe(false);
});

test("a flush skips the delay and says when the page is going away", async () => {
  const { calls, queue } = controlled();
  queue.offer("a");
  queue.flush({ urgent: true });
  await settle(0);
  expect(calls.map((call) => [call.value, call.urgent])).toEqual([["a", true]]);
  await settle();
  expect(calls).toHaveLength(1);
});

test("unsaved covers both a waiting edit and a request still in flight", async () => {
  const { calls, queue } = controlled();
  expect(queue.hasUnsaved()).toBe(false);
  queue.offer("a");
  expect(queue.hasUnsaved()).toBe(true);
  await settle();
  expect(queue.hasUnsaved()).toBe(true);
  calls[0].finish("saved");
  await settle();
  expect(queue.hasUnsaved()).toBe(false);
});

test("clearing forgets what was waiting", async () => {
  const { calls, queue } = controlled();
  queue.offer("a");
  queue.clear();
  await settle();
  expect(calls).toHaveLength(0);
  expect(queue.hasUnsaved()).toBe(false);
});

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

test("a slow connection no longer conflicts with itself, against the real store", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-queue-"));
  directories.push(directory);
  process.env.FIELDMANAGER_DATA_DIR = directory;

  let revision = 0;
  const statuses: boolean[] = [];
  const queue = createSaveQueue<string[]>({ delayMs: SOON });
  queue.connect(async (ids) => {
    await settle(20); // the request is slower than the person is typing
    const result = await saveData(
      { ...emptyData(), groups: ids.map((id) => ({ id, name: "" })) },
      revision
    );
    statuses.push(result.ok);
    revision = result.ok ? result.revision : result.document.revision;
    return result.ok ? "saved" : "adopted";
  });

  queue.offer(["first"]);
  await settle(5);
  queue.offer(["first", "second"]);
  await settle(5);
  queue.offer(["first", "second", "third"]);
  await settle(80);

  expect(statuses).toEqual([true, true]);
  const stored = await readDocument();
  expect(stored.groups.map((group) => group.id)).toEqual(["first", "second", "third"]);
});
