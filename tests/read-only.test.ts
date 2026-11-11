import { expect, test } from "bun:test";

import { settersFor } from "@/lib/read-only";

/**
 * What a read-only session is handed in place of the document's setters. The
 * server refuses a viewer's writes, so an edit that changed the screen would be
 * showing something that is not stored and never will be.
 */

function slices() {
  const calls: string[] = [];
  return {
    calls,
    setters: {
      setFields: (value: string) => void calls.push(`fields:${value}`),
      setGroups: (value: string) => void calls.push(`groups:${value}`),
    },
  };
}

test("an account that may edit gets the setters themselves", () => {
  const { calls, setters } = slices();
  const handed = settersFor(true, setters);
  expect(handed.setFields).toBe(setters.setFields);
  expect(handed.setGroups).toBe(setters.setGroups);
  handed.setFields("a");
  expect(calls).toEqual(["fields:a"]);
});

test("a read-only account's edits reach nothing", () => {
  const { calls, setters } = slices();
  const handed = settersFor(false, setters);
  expect(Object.keys(handed)).toEqual(["setFields", "setGroups"]);
  handed.setFields("a");
  handed.setGroups("b");
  expect(calls).toEqual([]);
});

test("what a read-only account is handed does not change between renders", () => {
  // A component may list a setter as a dependency; one that was new on every
  // render would run that effect every time.
  const { setters } = slices();
  expect(settersFor(false, setters).setFields).toBe(settersFor(false, setters).setFields);
});
