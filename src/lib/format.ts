import { t } from "@/lib/translations";

/**
 * Figures and days the way they are written here: 1.234,5 and 01.03.2026.
 *
 * The formatters are made once. `toLocaleString` makes a new one on every call,
 * and a map label, a register line and a history row each ask for several.
 * Isomorphic, because the assistant's prompt writes its figures with these too.
 */

const LOCALE = "tr-TR";

const byDigits = [0, 1, 2, 3].map(
  (digits) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits })
);
const twoDecimals = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** A bare figure with at most `digits` decimals. */
export function formatNumber(value: number, digits: 0 | 1 | 2 | 3 = 1): string {
  return byDigits[digits].format(value);
}

export function formatArea(sqm: number): string {
  return `${formatNumber(Math.round(sqm), 0)} m²`;
}

export function formatDecares(sqm: number): string {
  return `${twoDecimals.format(sqm / 1000)} ${t.irrigation.decareShort}`;
}

export function formatWater(m3: number): string {
  return `${formatNumber(m3)} m³`;
}

export function formatYield(kgPerDecare: number): string {
  return `${formatNumber(kgPerDecare)} ${t.harvest.yieldUnit}`;
}

/** A weight, in tonnes once it is large enough for kilograms to be hard to read. */
export function formatWeight(kg: number): string {
  if (kg >= 10_000) return `${formatNumber(kg / 1000, 2)} t`;
  return `${formatNumber(kg)} kg`;
}

// Vegetable seed is sown in grams per decare, where one decimal of a kilogram
// is most of the figure.
const SMALL_KG = 10;

export function formatSeedKg(kg: number): string {
  return kg >= SMALL_KG ? formatWeight(kg) : `${formatNumber(kg, 3)} kg`;
}

export function formatSeedRate(kgPerDecare: number): string {
  if (kgPerDecare >= SMALL_KG) return formatYield(kgPerDecare);
  return `${formatNumber(kgPerDecare, 3)} ${t.harvest.yieldUnit}`;
}

const dayFormat = new Intl.DateTimeFormat(LOCALE, {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

const dayAndMonth = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long", timeZone: "UTC" });

/** A stored day without its year: "3 Mart". */
export function formatDayAndMonth(iso: string): string {
  return dayAndMonth.format(new Date(iso));
}

const shortDate = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric" });
const mediumDate = new Intl.DateTimeFormat(LOCALE, { year: "numeric", month: "short", day: "numeric" });
const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: "short" });

/** A moment, by the clock here: "3 Mar". */
export function formatShortDate(moment: number): string {
  return shortDate.format(moment);
}

/** A stored timestamp, by the clock here: "3 Mar 2026"; blank when it is none. */
export function formatMoment(timestamp: string | undefined): string {
  const parsed = Date.parse(timestamp ?? "");
  return Number.isNaN(parsed) ? "" : mediumDate.format(parsed);
}

export function formatWeekday(date: Date): string {
  return weekday.format(date);
}

/** A stored `YYYY-MM-DD` the way it is written here: 01.03.2026. */
export function formatDay(iso: string): string {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? iso : dayFormat.format(parsed);
}
