import { sanitizeHarvestLogs, type HarvestLog } from "@/lib/harvest";
import { sanitizeIrrigationLogs, type IrrigationLog } from "@/lib/irrigation";
import { sanitizeProtectionLogs, type ProtectionLog } from "@/lib/protection";
import {
  MAX_ID,
  asRecord,
  compareDays,
  isoDay,
  nameKey,
  oneOf,
  readText,
  sanitizeRecords,
} from "@/lib/records";
import { sanitizeAnalyses, type SoilAnalysis } from "@/lib/soil";
import { sanitizeSowingLogs, type SowingLog } from "@/lib/sowing";
import {
  ACTIVITY_LIMIT,
  ACTIVITY_TYPES,
  type ActivityItem,
  type ActivityType,
} from "@/lib/team";

/**
 * Shape of the document the server keeps on disk, and the validation that
 * everything crossing the wire goes through.
 *
 * This module is deliberately isomorphic — no `node:fs`, no Leaflet — so the
 * API route, the store and the browser can all agree on one definition. Dates
 * are ISO strings here; the client revives them into `Date` objects, because
 * JSON has no date type and a round trip must not quietly change what a field
 * holds.
 */

export const DATA_VERSION = 1;

// Ceilings, not expectations. They keep a malformed or hostile payload from
// filling the disk on a server that has no authentication in front of it.
const MAX_TEXT = 200;
const MAX_NAME = 128;
const LIMITS = {
  fields: 2000,
  groups: 500,
  coordinates: 5000,
  soilAnalyses: 5000,
  irrigationLogs: 10000,
  fertilizerLogs: 10000,
  fertilizerTypes: 500,
  protectionLogs: 10000,
  sowingLogs: 10000,
  harvestLogs: 10000,
  activities: ACTIVITY_LIMIT,
} as const;

export interface StoredField {
  id: string;
  name: string;
  coordinates: [number, number][];
  cropType?: string;
  plantDate?: string;
  harvestDate?: string;
  groupId?: string;
  color?: string;
}

export interface StoredGroup {
  id: string;
  name: string;
}

export interface FertilizerLog {
  id: string;
  /**
   * The field the record belongs to. Empty only on a record written before
   * records carried one, where no single field had its name.
   */
  fieldId: string;
  /** The name the field had when this was written; it outlives the field. */
  fieldName: string;
  date: string;
  type: string;
  amount: string;
}

/**
 * The fertilisers every farm is offered. Product names, not translated copy: a
 * bag of DAP is labelled 18-46-0 wherever it is sold, and the grades are what
 * the dosage is read against. They are fixed here rather than stored, so they
 * cannot be deleted and a fresh installation has them from its first start.
 */
export const FERTILIZER_PRESETS: readonly string[] = [
  "Üre (%46 N)",
  "DAP (18-46-0)",
  "NPK 15-15-15",
  "Amonyum Sülfat",
  "Potasyum Nitrat",
  "Sıvı / Yaprak Gübresi",
];

/**
 * A fertiliser the farm added beside the presets. A record keeps the name it
 * was written with as text, not this id, so renaming or deleting a type leaves
 * what was applied in the past saying what it said.
 */
export interface FertilizerType {
  id: string;
  name: string;
}

/** The key two fertiliser names are the same product under. */
export function fertilizerTypeKey(name: string): string {
  return nameKey(name);
}

/**
 * The type on the list that a spoken name means, or undefined when none does.
 *
 * "Üre" is "Üre (%46 N)": what is in brackets only states the grade. "NPK" is
 * not "NPK 15-15-15", and "Amonyum" is not "Amonyum Sülfat", because there the
 * rest of the name is which product it is. Two that fit are neither.
 */
export function matchFertilizerType(name: string, types: readonly string[]): string | undefined {
  const wanted = fertilizerTypeKey(name);
  if (wanted === "") return undefined;
  const exact = types.find((type) => fertilizerTypeKey(type) === wanted);
  if (exact) return exact;
  const graded = types.filter((type) => fertilizerTypeKey(type).startsWith(`${wanted} (`));
  return graded.length === 1 ? graded[0] : undefined;
}

/** The parts of the document the app actually edits. */
export interface FieldData {
  fields: StoredField[];
  groups: StoredGroup[];
  soilAnalyses: SoilAnalysis[];
  irrigationLogs: IrrigationLog[];
  fertilizerLogs: FertilizerLog[];
  fertilizerTypes: FertilizerType[];
  protectionLogs: ProtectionLog[];
  sowingLogs: SowingLog[];
  harvestLogs: HarvestLog[];
  activities: ActivityItem[];
}

export interface StoredDocument extends FieldData {
  version: number;
  /** Bumped on every accepted write, so a stale client can be told to reload. */
  revision: number;
  updatedAt: string;
}

export function emptyData(): FieldData {
  return {
    fields: [],
    groups: [],
    soilAnalyses: [],
    irrigationLogs: [],
    fertilizerLogs: [],
    fertilizerTypes: [],
    protectionLogs: [],
    sowingLogs: [],
    harvestLogs: [],
    activities: [],
  };
}

/** Optional strings collapse to `undefined` so they stay out of the JSON. */
function optionalText(value: unknown, max: number): string | undefined {
  const result = readText(value, max);
  return result === "" ? undefined : result;
}

/** Keeps only values a `Date` can actually be built from. */
function optionalDate(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
}

function sanitizeCoordinates(value: unknown): [number, number][] {
  if (!Array.isArray(value)) return [];
  const result: [number, number][] = [];
  for (const entry of value.slice(0, LIMITS.coordinates)) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const lat = Number(entry[0]);
    const lng = Number(entry[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    result.push([lat, lng]);
  }
  return result;
}

export function sanitizeFields(value: unknown): StoredField[] {
  return sanitizeRecords(
    value,
    (source, id) => {
      const coordinates = sanitizeCoordinates(source.coordinates);
      // Fewer than three corners is not a polygon; the map cannot draw it and the
      // area calculation would return zero, so the record is worse than useless.
      if (coordinates.length < 3) return null;
      return {
        id,
        name: readText(source.name, MAX_NAME),
        coordinates,
        cropType: optionalText(source.cropType, MAX_NAME),
        plantDate: optionalDate(source.plantDate),
        harvestDate: optionalDate(source.harvestDate),
        groupId: optionalText(source.groupId, MAX_ID),
        color: optionalText(source.color, 32),
      };
    },
    LIMITS.fields
  );
}

export function sanitizeGroups(value: unknown): StoredGroup[] {
  return sanitizeRecords(
    value,
    (source, id) => ({ id, name: readText(source.name, MAX_NAME) }),
    LIMITS.groups
  );
}

export function sanitizeFertilizerLogs(value: unknown): FertilizerLog[] {
  return sanitizeRecords(
    value,
    (source, id) => ({
      id,
      fieldId: readText(source.fieldId, MAX_ID),
      fieldName: readText(source.fieldName, MAX_NAME),
      date: isoDay(source.date),
      type: readText(source.type, MAX_NAME),
      amount: readText(source.amount, 32),
    }),
    LIMITS.fertilizerLogs
  );
}

/**
 * The fertilisers the farm added. A type with no name, one that repeats a
 * preset, or one that repeats an earlier entry is dropped — whatever its case
 * or spacing, since "üre (%46 n)" in the list beside "Üre (%46 N)" would split
 * one product's records under two names. Names are stored trimmed.
 */
export function sanitizeFertilizerTypes(value: unknown): FertilizerType[] {
  const seen = new Set(FERTILIZER_PRESETS.map(fertilizerTypeKey));
  return sanitizeRecords(
    value,
    (source, id) => {
      const name = readText(source.name, MAX_NAME).trim().replace(/\s+/g, " ");
      const key = fertilizerTypeKey(name);
      if (key === "" || seen.has(key)) return null;
      seen.add(key);
      return { id, name };
    },
    LIMITS.fertilizerTypes
  );
}

/**
 * The fertilisation records that belong to a field, in the order they are kept.
 *
 * By id, like every other record. A record used to carry only the field's name,
 * so renaming the field orphaned its records and two fields of one name shared
 * theirs. The name is still what a record with no id is matched on: it was
 * written before the id existed and the migration found no single field for it,
 * and dropping it from every field would lose it from the one it was meant for.
 */
export function fertilizerLogsForField(
  logs: FertilizerLog[],
  field: { id: string; name: string }
): FertilizerLog[] {
  return logs.filter((log) =>
    log.fieldId ? log.fieldId === field.id : log.fieldName === field.name
  );
}

/**
 * Newest first; records without a usable date sort to the bottom. The list is
 * kept in the order it was entered, which is not the order it was applied in
 * once somebody enters last month's.
 */
export function byNewestFertilizer(a: FertilizerLog, b: FertilizerLog): number {
  return compareDays(a.date, b.date, "newest");
}

export function sanitizeActivities(value: unknown): ActivityItem[] {
  return sanitizeRecords(
    value,
    (source, id) => {
      const timestamp = Number(source.timestamp);
      return {
        id,
        user: readText(source.user, MAX_NAME),
        action: readText(source.action, MAX_TEXT),
        timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
        type: oneOf<ActivityType>(source.type, ACTIVITY_TYPES, "default"),
      };
    },
    LIMITS.activities
  );
}

/**
 * The slices a save could not be made from: absent, or not a list.
 *
 * `sanitizeData` reads anything it cannot use as empty, which is right for a
 * record and wrong for a whole slice. A save replaces every slice, so a document
 * that arrived without its fields would be stored as a farm with none. This is
 * what tells "the farm has no fields" from "the request did not say".
 */
export function missingSlices(value: unknown): (keyof FieldData)[] {
  const source = asRecord(value);
  return (Object.keys(emptyData()) as (keyof FieldData)[]).filter(
    (key) => !Array.isArray(source?.[key])
  );
}

export function sanitizeData(value: unknown): FieldData {
  const source = asRecord(value);
  if (!source) return emptyData();
  return {
    fields: sanitizeFields(source.fields),
    groups: sanitizeGroups(source.groups),
    soilAnalyses: sanitizeAnalyses(source.soilAnalyses).slice(0, LIMITS.soilAnalyses),
    irrigationLogs: sanitizeIrrigationLogs(source.irrigationLogs).slice(0, LIMITS.irrigationLogs),
    fertilizerLogs: sanitizeFertilizerLogs(source.fertilizerLogs),
    fertilizerTypes: sanitizeFertilizerTypes(source.fertilizerTypes),
    protectionLogs: sanitizeProtectionLogs(source.protectionLogs).slice(0, LIMITS.protectionLogs),
    sowingLogs: sanitizeSowingLogs(source.sowingLogs).slice(0, LIMITS.sowingLogs),
    harvestLogs: sanitizeHarvestLogs(source.harvestLogs).slice(0, LIMITS.harvestLogs),
    activities: sanitizeActivities(source.activities),
  };
}

export type { HarvestLog, IrrigationLog, ProtectionLog, SoilAnalysis, SowingLog };
