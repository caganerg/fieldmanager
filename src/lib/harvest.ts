import { t } from "@/lib/translations";

/**
 * Harvest records: what came off a field, when, and over how much of it.
 *
 * Like the irrigation records, the module owns its shape and its sanitiser and
 * the shared document only composes them; nothing here touches `node:fs` or
 * Leaflet, so the route, the store and the browser validate against this file.
 *
 * A record keeps the total weight and the harvested area, and the yield is
 * worked out from the two rather than stored beside them. People enter it
 * either way — "450 kg/da" off the combine's display, or "5 600 kg" off the
 * weighbridge ticket — and storing one figure that the other is derived from is
 * what keeps a record from saying two things that do not agree. The area is
 * kept on the record, not read from the field, because a parcel redrawn next
 * year must not change what last year's harvest yielded.
 */

export interface HarvestLog {
  id: string;
  fieldId: string;
  /** Denormalised so the record still reads correctly after a rename or delete. */
  fieldName: string;
  /** The day it was harvested, `YYYY-MM-DD`. */
  date: string;
  /** What was harvested — the field's crop at the time, kept as text. */
  crop: string;
  /** The harvested area in square metres. */
  areaSqm: number;
  /** The weight that came off it, in kilograms. */
  totalKg: number;
}

/** How a person states the amount: per decare, or the whole weight. */
export const HARVEST_ENTRY_MODES = ["perDecare", "total"] as const;
export type HarvestEntryMode = (typeof HARVEST_ENTRY_MODES)[number];

// Ceilings, not expectations: 10⁹ m² is 100 000 ha, and 10¹⁰ kg is ten million
// tonnes — both far past one parcel, there to keep junk out of the arithmetic.
const MAX_AREA_SQM = 1e9;
const MAX_TOTAL_KG = 1e10;
const SQM_PER_DECARE = 1000;
const LOCALE = "tr-TR";

function readString(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function isoDay(value: unknown): string {
  if (typeof value !== "string") return "";
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  return Number.isNaN(Date.parse(day)) ? "" : day;
}

function quantity(value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(value, max);
}

export function sanitizeHarvestLogs(value: unknown): HarvestLog[] {
  if (!Array.isArray(value)) return [];
  const result: HarvestLog[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const source = entry as Record<string, unknown>;
    if (typeof source.id !== "string" || source.id === "") continue;
    result.push({
      id: source.id.slice(0, 64),
      fieldId: readString(source.fieldId, 64),
      fieldName: readString(source.fieldName, 128),
      date: isoDay(source.date),
      crop: readString(source.crop, 128),
      areaSqm: quantity(source.areaSqm, MAX_AREA_SQM),
      totalKg: quantity(source.totalKg, MAX_TOTAL_KG),
    });
  }
  return result;
}

/** Kilograms per decare; null when either side is missing. */
export function yieldPerDecare(totalKg: number, areaSqm: number): number | null {
  if (!(totalKg > 0) || !(areaSqm > 0)) return null;
  return totalKg / (areaSqm / SQM_PER_DECARE);
}

/**
 * The total weight a figure stands for, whichever way it was entered: a yield
 * per decare is multiplied out over the area, a total is taken as it is.
 */
export function totalKgFor(mode: HarvestEntryMode, amount: number, areaSqm: number): number {
  if (!(amount > 0)) return 0;
  if (mode === "total") return amount;
  return areaSqm > 0 ? amount * (areaSqm / SQM_PER_DECARE) : 0;
}

export function formatYield(kgPerDecare: number): string {
  return `${kgPerDecare.toLocaleString(LOCALE, { maximumFractionDigits: 1 })} ${t.harvest.yieldUnit}`;
}

/** A weight, in tonnes once it is large enough for kilograms to be hard to read. */
export function formatWeight(kg: number): string {
  if (kg >= 10_000) {
    return `${(kg / 1000).toLocaleString(LOCALE, { maximumFractionDigits: 2 })} t`;
  }
  return `${kg.toLocaleString(LOCALE, { maximumFractionDigits: 1 })} kg`;
}

/** Newest first; records without a usable date go to the bottom. */
export function byNewestHarvest(a: HarvestLog, b: HarvestLog): number {
  const left = Date.parse(a.date);
  const right = Date.parse(b.date);
  if (Number.isNaN(left) && Number.isNaN(right)) return 0;
  if (Number.isNaN(left)) return 1;
  if (Number.isNaN(right)) return -1;
  return right - left;
}

export interface FieldHarvestSummary {
  logs: HarvestLog[];
  last: HarvestLog | undefined;
  totalKg: number;
  totalAreaSqm: number;
  /** Every harvest's weight over every harvest's area: the field's average yield. */
  averageYield: number | null;
}

export function summarizeHarvests(logs: HarvestLog[], fieldId: string): FieldHarvestSummary {
  const fieldLogs = logs.filter((log) => log.fieldId === fieldId).sort(byNewestHarvest);
  const totalKg = fieldLogs.reduce((sum, log) => sum + log.totalKg, 0);
  const totalAreaSqm = fieldLogs.reduce((sum, log) => sum + log.areaSqm, 0);
  return {
    logs: fieldLogs,
    last: fieldLogs[0],
    totalKg,
    totalAreaSqm,
    averageYield: yieldPerDecare(totalKg, totalAreaSqm),
  };
}

/** The form state. Figures stay as strings: a blank input is not a zero. */
export interface HarvestDraft {
  date: string;
  crop: string;
  area: string;
  mode: HarvestEntryMode;
  amount: string;
}

/** Reads a number out of a form field; blank and junk alike are none. */
export function draftNumber(value: string): number {
  const parsed = parseFloat(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}
