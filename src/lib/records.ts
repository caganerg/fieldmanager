/**
 * The building blocks the record modules validate and order with.
 *
 * Fields, groups, the soil, irrigation, crop protection and harvest records,
 * the fertiliser log and types and the activity log all arrive in a request
 * body that may hold anything, and each module used to carry its own copy of
 * these. Isomorphic like the modules that use it: no `node:fs`, no Leaflet, so
 * the route, the store and the browser validate against the same lines.
 */

/** The longest id any record keeps. */
export const MAX_ID = 64;

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** A string, cut to `max`; anything else is blank. */
export function readText(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/**
 * The key two typed names are the same thing under: case and spacing ignored,
 * with Turkish casing.
 */
export function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");
}

/** Keeps plain calendar days only; anything else becomes "no date". */
export function isoDay(value: unknown): string {
  if (typeof value !== "string") return "";
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  return Number.isNaN(Date.parse(day)) ? "" : day;
}

/** A measured quantity, capped at `max`; anything else reads as not recorded. */
export function quantity(value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(value, max);
}

/**
 * Constrains a stored string to a known set. The fallback is explicit on
 * purpose: an unrecognised role must land on the least privileged option, not
 * on whichever one happens to be listed first.
 */
export function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === "string" && (options as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/**
 * The entries of a list that are objects with an id, each built by `build`,
 * which may also return null to drop one. The id is cut to `MAX_ID` before
 * `build` sees it. `limit` counts the list as it arrived, before anything was
 * dropped; a module whose ceiling is applied afterwards leaves it out and lets
 * `sanitizeData` cut the result.
 */
export function sanitizeRecords<T>(
  value: unknown,
  build: (source: Record<string, unknown>, id: string) => T | null,
  limit = Infinity
): T[] {
  if (!Array.isArray(value)) return [];
  const result: T[] = [];
  for (const entry of value.slice(0, limit)) {
    const source = asRecord(entry);
    if (!source || typeof source.id !== "string" || source.id === "") continue;
    const record = build(source, source.id.slice(0, MAX_ID));
    if (record !== null) result.push(record);
  }
  return result;
}

/**
 * Local calendar day. `toISOString` alone would answer with the UTC day, which
 * is the wrong one for part of every evening east of Greenwich — and "today"
 * has to mean the farmer's today.
 */
export function toIsoDay(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function todayIso(): string {
  return toIsoDay(new Date());
}

/**
 * A field keeps its two days as dates, at UTC midnight, and a form as
 * `YYYY-MM-DD`; these are the way between them. A date input lets through a
 * year of five digits, which no date can be made of, and that is no day either.
 */
export function dayOf(date: Date | undefined): string {
  return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}

export function dateOf(day: string): Date | undefined {
  const parsed = Date.parse(day);
  return Number.isNaN(parsed) ? undefined : new Date(parsed);
}

/**
 * Orders two days, newest or soonest first. A day that cannot be read goes to
 * the bottom either way, since a record without a date is the least useful one
 * to see first.
 */
export function compareDays(a: string, b: string, order: "newest" | "soonest"): number {
  const left = Date.parse(a);
  const right = Date.parse(b);
  if (Number.isNaN(left) && Number.isNaN(right)) return 0;
  if (Number.isNaN(left)) return 1;
  if (Number.isNaN(right)) return -1;
  return order === "newest" ? right - left : left - right;
}

/** Reads a number out of a form field; blank and junk alike are none. */
export function draftNumber(value: string): number {
  const parsed = parseFloat(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}
