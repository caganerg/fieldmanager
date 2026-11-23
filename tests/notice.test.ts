import { expect, test } from "bun:test";

import { createNotice } from "@/lib/use-notice";

/**
 * The short message the team panel and the Users page show after a change.
 * Each message used to start a timer of its own, so a second one shown soon
 * after the first was cleared by the first one's timer, early.
 */

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function record() {
  const seen: (string | null)[] = [];
  return { seen, onChange: (message: string | null) => seen.push(message) };
}

test("a message clears itself once its time is up", async () => {
  const { seen, onChange } = record();
  const notice = createNotice(onChange, 40);
  notice.show("saved");
  expect(seen).toEqual(["saved"]);
  await sleep(70);
  expect(seen).toEqual(["saved", null]);
});

test("a second message gets its full time, not what was left of the first", async () => {
  const { seen, onChange } = record();
  const notice = createNotice(onChange, 80);
  notice.show("first");
  await sleep(50);
  notice.show("second");
  // The first message's time is up here; the second's is not.
  await sleep(50);
  expect(seen).toEqual(["first", "second"]);
  await sleep(60);
  expect(seen).toEqual(["first", "second", null]);
});

test("dismissing clears at once, and nothing fires after stopping", async () => {
  const { seen, onChange } = record();
  const notice = createNotice(onChange, 40);
  notice.show("one");
  notice.dismiss();
  expect(seen).toEqual(["one", null]);
  notice.show("two");
  notice.stop();
  await sleep(70);
  expect(seen).toEqual(["one", null, "two"]);
});
