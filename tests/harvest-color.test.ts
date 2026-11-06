import { expect, test } from "bun:test";

import { FIELD_COLOR_DEFAULT, harvestColor } from "@/lib/map-constants";

const today = new Date(2026, 5, 10);
const inDays = (days: number) => new Date(2026, 5, 10 + days, 14, 30);
const SOON = "#b08d2e";
const DUE = "#b4532a";

test("a parcel with no harvest date stays the house green", () => {
  expect(harvestColor(undefined, today.getTime())).toBe(FIELD_COLOR_DEFAULT);
});

test("the colour follows how close the harvest is", () => {
  expect(harvestColor(inDays(16), today.getTime())).toBe(FIELD_COLOR_DEFAULT);
  expect(harvestColor(inDays(15), today.getTime())).toBe(SOON);
  expect(harvestColor(inDays(1), today.getTime())).toBe(SOON);
  expect(harvestColor(inDays(0), today.getTime())).toBe(DUE);
  expect(harvestColor(inDays(-3), today.getTime())).toBe(DUE);
});
