import { afterEach, expect, test } from "bun:test";

import { FIELD_COLOR_DEFAULT, harvestColor } from "@/lib/map-constants";

const today = "2026-06-10";
// A harvest date is a day, kept as UTC midnight.
const inDays = (days: number) => new Date(Date.UTC(2026, 5, 10 + days));
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
afterEach(() => {
  Bun.env.TZ = zone;
});
const SOON = "#b08d2e";
const DUE = "#b4532a";

test("a parcel with no harvest date stays the house green", () => {
  expect(harvestColor(undefined, today)).toBe(FIELD_COLOR_DEFAULT);
});

test("the colour follows how close the harvest is", () => {
  expect(harvestColor(inDays(16), today)).toBe(FIELD_COLOR_DEFAULT);
  expect(harvestColor(inDays(15), today)).toBe(SOON);
  expect(harvestColor(inDays(1), today)).toBe(SOON);
  expect(harvestColor(inDays(0), today)).toBe(DUE);
  expect(harvestColor(inDays(-3), today)).toBe(DUE);
});

test("the day is the same one west of Greenwich", () => {
  Bun.env.TZ = "America/New_York";
  expect(new Date(Date.UTC(2026, 5, 11)).getDate()).toBe(10);
  expect(harvestColor(inDays(1), today)).toBe(SOON);
  expect(harvestColor(inDays(16), today)).toBe(FIELD_COLOR_DEFAULT);
});

test("a date that cannot be read is no date", () => {
  expect(harvestColor(new Date("yarın"), today)).toBe(FIELD_COLOR_DEFAULT);
});
