import { expect, test } from "bun:test";

import { placePinned, sanitizePinned } from "@/lib/use-pinned-tools";

const known = new Set(["weather", "soil", "yield"]);

test("a stored layout is cut to the tools there are, each once", () => {
  expect(sanitizePinned(["soil", "gone", "soil", 3, "yield"], known, [])).toEqual(["soil", "yield"]);
  expect(sanitizePinned([], known, ["weather"])).toEqual([]);
  expect(sanitizePinned("soil", known, ["weather"])).toEqual(["weather"]);
});

test("a tool lands in the slot it was dropped on", () => {
  const pinned = ["a", "b", "c"];
  expect(placePinned(pinned, "x")).toEqual(["a", "b", "c", "x"]);
  expect(placePinned(pinned, "x", 1)).toEqual(["a", "x", "b", "c"]);
  // Moved right: its own slot closes behind it.
  expect(placePinned(pinned, "a", 2)).toEqual(["b", "a", "c"]);
  expect(placePinned(pinned, "c", 0)).toEqual(["c", "a", "b"]);
  expect(placePinned(pinned, "b", 1)).toEqual(pinned);
  expect(placePinned(pinned, "x", 99)).toEqual(["a", "b", "c", "x"]);
});
