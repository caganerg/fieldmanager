import { formatWeight, formatYield } from "@/lib/harvest";
import {
  MAX_ID,
  compareDays,
  isoDay,
  nameKey,
  oneOf,
  quantity,
  readText,
  sanitizeRecords,
} from "@/lib/records";
import { t } from "@/lib/translations";

/**
 * Sowing records: which seed went into a field, when, and how much of it.
 *
 * The field itself holds one crop and one sowing date, and next season's are
 * typed over them. These records are what stays: the rotation of a parcel, the
 * variety a harvest came from (`HarvestLog.sowingId`), and the fields a seed
 * lot was sown on when something turns out to be wrong with it.
 *
 * Like a harvest, a record keeps the total weight and the area, and the rate in
 * kg/da is worked out from the two (`yieldPerDecare`), so it cannot say two
 * things that disagree. The area is the record's own: two varieties side by
 * side in one parcel are two records.
 *
 * Isomorphic like the other record modules: no `node:fs`, no Leaflet.
 */

/**
 * The class on the seed's label. `farmSaved` is the grower's own seed, which
 * has no label; a record that does not say has a blank one.
 */
export const SEED_CLASSES = [
  "certified1",
  "certified2",
  "original",
  "elite",
  "standard",
  "farmSaved",
] as const;
export type SeedClass = (typeof SEED_CLASSES)[number];

export interface SowingLog {
  id: string;
  fieldId: string;
  /** Denormalised so the record still reads correctly after a rename or delete. */
  fieldName: string;
  /** The day it was sown, `YYYY-MM-DD`. */
  date: string;
  crop: string;
  /** Free text: the national variety list changes every year. */
  variety: string;
  seedClass: SeedClass | "";
  /** The lot or certificate number, as printed on the label. */
  lotNo: string;
  /** The sown area in square metres. */
  areaSqm: number;
  /** The weight of seed that went into it, in kilograms; 0 when not recorded. */
  seedKg: number;
}

// Ceilings, not expectations; see `harvest.ts`.
const MAX_NAME = 128;
const MAX_LOT = 64;
const MAX_AREA_SQM = 1e9;
const MAX_SEED_KG = 1e10;
const LOCALE = "tr-TR";

export function sanitizeSowingLogs(value: unknown): SowingLog[] {
  return sanitizeRecords(value, (source, id) => ({
    id,
    fieldId: readText(source.fieldId, MAX_ID),
    fieldName: readText(source.fieldName, MAX_NAME),
    date: isoDay(source.date),
    crop: readText(source.crop, MAX_NAME),
    variety: readText(source.variety, MAX_NAME),
    seedClass: oneOf<SeedClass | "">(source.seedClass, SEED_CLASSES, ""),
    lotNo: readText(source.lotNo, MAX_LOT),
    areaSqm: quantity(source.areaSqm, MAX_AREA_SQM),
    seedKg: quantity(source.seedKg, MAX_SEED_KG),
  }));
}

export function seedClassLabel(seedClass: SeedClass | ""): string {
  return seedClass === "" ? "" : t.sowing.classes[seedClass];
}

/** Newest first; records without a usable date go to the bottom. */
export function byNewestSowing(a: SowingLog, b: SowingLog): number {
  return compareDays(a.date, b.date, "newest");
}

/** A field's own sowings, newest first: its rotation. */
export function sowingsForField(logs: SowingLog[], fieldId: string): SowingLog[] {
  return logs.filter((log) => log.fieldId === fieldId).sort(byNewestSowing);
}

/** What the seed's label and the stand aimed at say, for `seedRate`. */
export interface SeedRateInput {
  /** Seeds aimed at per square metre. */
  seedsPerSqm: number;
  /** Thousand-grain weight, in grams. */
  thousandGrainG: number;
  purityPercent: number;
  germinationPercent: number;
}

/**
 * The seed to sow, in kg/da, or null while a figure is missing or cannot be
 * one: a percentage over a hundred is a slip of the hand, not good seed.
 *
 * Seeds per m² times the weight of one is grams per m², which is kg per decare
 * as it stands; dividing by the share that is pure and germinates adds the
 * seed that will not come up. Losses in the field are not in it.
 */
export function seedRate({
  seedsPerSqm,
  thousandGrainG,
  purityPercent,
  germinationPercent,
}: SeedRateInput): number | null {
  if (!(seedsPerSqm > 0) || !(thousandGrainG > 0)) return null;
  if (!(purityPercent > 0) || purityPercent > 100) return null;
  if (!(germinationPercent > 0) || germinationPercent > 100) return null;
  const viable = (purityPercent / 100) * (germinationPercent / 100);
  return (seedsPerSqm * thousandGrainG) / 1000 / viable;
}

// Vegetable seed is sown in grams per decare, where one decimal of a kilogram
// is most of the figure.
const SMALL_KG = 10;

export function formatSeedKg(kg: number): string {
  if (kg >= SMALL_KG) return formatWeight(kg);
  return `${kg.toLocaleString(LOCALE, { maximumFractionDigits: 3 })} kg`;
}

export function formatSeedRate(kgPerDecare: number): string {
  if (kgPerDecare >= SMALL_KG) return formatYield(kgPerDecare);
  return `${kgPerDecare.toLocaleString(LOCALE, { maximumFractionDigits: 3 })} ${t.harvest.yieldUnit}`;
}

// Longer than any winter cereal stands, shorter than two seasons.
const MAX_SEASON_DAYS = 400;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * The sowing a harvest most likely came from, or null when that is a guess.
 *
 * It has to be the same crop, sown before the harvest and within a season of
 * it. When two varieties fit — a parcel split between them — neither is picked:
 * a yield put under the wrong variety is what the comparison cannot recover
 * from, and the person choosing knows which half they cut.
 */
export function sowingForHarvest(
  sowings: SowingLog[],
  harvest: { fieldId: string; crop: string; date: string }
): SowingLog | null {
  const crop = nameKey(harvest.crop);
  const harvested = Date.parse(harvest.date);
  if (crop === "" || Number.isNaN(harvested)) return null;

  const candidates = sowingsForField(sowings, harvest.fieldId).filter((log) => {
    const days = (harvested - Date.parse(log.date)) / MS_PER_DAY;
    return nameKey(log.crop) === crop && days >= 0 && days <= MAX_SEASON_DAYS;
  });
  const varieties = new Set(candidates.map((log) => nameKey(log.variety)));
  return varieties.size === 1 ? candidates[0] : null;
}

/** The records a lot number, a variety, a crop or a field name turns up in. */
export function searchSowings(logs: SowingLog[], query: string): SowingLog[] {
  const wanted = nameKey(query);
  if (wanted === "") return [];
  return logs
    .filter((log) =>
      [log.lotNo, log.variety, log.crop, log.fieldName].some((text) => nameKey(text).includes(wanted))
    )
    .sort(byNewestSowing);
}

/** What recording a sowing changes on the field it was sown on. */
export interface FieldSowingUpdate {
  cropType: string;
  plantDate: string;
  /** The expected harvest is not after this sowing, so it was last season's. */
  clearHarvest: boolean;
}

/**
 * The field's own crop and sowing date, brought up to a new record, or null
 * when there is nothing to bring: they say so already, or the field was sown
 * again since and this is an older season being filled in. Days are
 * `YYYY-MM-DD`, or blank.
 */
export function fieldAfterSowing(
  field: { cropType: string; plantDate: string; harvestDate: string },
  sowing: { crop: string; date: string }
): FieldSowingUpdate | null {
  if (!sowing.crop || !sowing.date || field.plantDate > sowing.date) return null;
  const sameCrop = nameKey(field.cropType) === nameKey(sowing.crop);
  const clearHarvest = field.harvestDate !== "" && field.harvestDate <= sowing.date;
  if (sameCrop && field.plantDate === sowing.date && !clearHarvest) return null;
  return {
    cropType: sameCrop ? field.cropType : sowing.crop,
    plantDate: sowing.date,
    clearHarvest,
  };
}
