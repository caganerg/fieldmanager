import protectionRules from "../../shared/plant-protection-rules.json";
import { addDays, daysBetween } from "@/lib/irrigation";
import {
  compareDays,
  isoDay,
  nameKey,
  oneOf,
  readText,
  sanitizeRecords,
  todayIso,
} from "@/lib/records";
import { t } from "@/lib/translations";

/**
 * Crop protection records: what was put on a field to deal with a pest, when,
 * and by which of the two approaches.
 *
 * The type and its sanitiser live here rather than in `field-data.ts` for the
 * same reason the soil and irrigation ones do — the module owns its own shape
 * and the shared document just composes them. Nothing here touches `node:fs` or
 * Leaflet, so the API route, the store and the browser all validate against
 * this file.
 */

export const PROTECTION_METHODS = ["biological", "chemical"] as const;
export type ProtectionMethod = (typeof PROTECTION_METHODS)[number];

export const PROTECTION_STATUSES = ["planned", "applied"] as const;
export type ProtectionStatus = (typeof PROTECTION_STATUSES)[number];

/**
 * Where a treatment stands with the Ministry's grower's register (Üretici Kayıt
 * Defteri): still to be entered there, or entered. Blank is not tracked, which
 * is what every record written before this was kept says, so an update does not
 * open on a list of overdue ones.
 */
export const REGISTRY_STATES = ["pending", "entered"] as const;
export type RegistryState = (typeof REGISTRY_STATES)[number];

export interface ProtectionLog {
  id: string;
  fieldId: string;
  // Denormalised so a record still reads correctly after its field is renamed
  // or deleted; the id is what links it back while the field still exists.
  fieldName: string;
  /**
   * Whether the treatment has happened or is still due.
   *
   * It is a state on one record rather than two lists, because a plan becomes
   * an application without becoming a different thing: the field, the product,
   * the target and the dose are all decided when it is planned, and carrying it
   * out changes only whether it has happened.
   */
  status: ProtectionStatus;
  /**
   * The day of the treatment, as `YYYY-MM-DD` — the day it was carried out, or
   * the day it is planned for. Which one it means is what `status` says.
   */
  date: string;
  method: ProtectionMethod;
  /**
   * What was applied, in the grower's own words — a product name for a chemical
   * treatment, the released beneficial for a biological one.
   *
   * It is one field rather than two because it answers one question, and the
   * method already says how to read it. Two mutually exclusive columns would
   * mean every record carrying a blank one, and a form that hides half of
   * itself. Free text is deliberate: pesticide registrations differ by country
   * and change every season, and a list compiled here would be wrong somewhere
   * from the day it was written.
   */
  agent: string;
  /** The pest or disease being treated. */
  target: string;
  /**
   * Free text as well, because the units are not comparable: a pesticide is
   * dosed in ml or g per decare, a beneficial is released in individuals or
   * cards per decare. Storing a number would mean picking one and mangling the
   * other.
   */
  dose: string;
  notes: string;
  /** What was growing, kept as text: the wait on a label is the crop's as well as the product's. */
  crop: string;
  /** Who carried it out, as the register asks. */
  applicator: string;
  /**
   * The days the label asks for between this treatment and the harvest. Absent
   * is not recorded, and 0 is a wait some labels give: reading one as the other
   * would call a field safe on the strength of a blank.
   */
  waitDays?: number;
  registry: RegistryState | "";
}

const MAX_TEXT = 200;
const MAX_NAME = 128;
export const MAX_WAIT_DAYS = 1000;

/** Whole days; a part of a day is a day, since cutting it would shorten the wait. */
function waitDays(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return Math.min(Math.ceil(value), MAX_WAIT_DAYS);
}

/** The wait typed into a form: a blank is none, and so is what is no number. */
export function typedWaitDays(text: string): number | undefined {
  const typed = text.trim();
  return typed === "" ? undefined : waitDays(Number(typed.replace(",", ".")));
}

/**
 * An unreadable method falls back to chemical. There is no neutral third state
 * to fall back to, and of the two that is both the commoner treatment and the
 * one whose record matters more — a residue question is asked of sprays, not of
 * released predators.
 */
function normalizeMethod(value: unknown): ProtectionMethod {
  return value === "biological" ? "biological" : "chemical";
}

/**
 * An unreadable status falls back to applied. Of the two mistakes, reading a
 * real application as merely planned is the dangerous one: it invites a second
 * spray of something already sprayed.
 */
function normalizeStatus(value: unknown): ProtectionStatus {
  return value === "planned" ? "planned" : "applied";
}

export function sanitizeProtectionLogs(value: unknown): ProtectionLog[] {
  return sanitizeRecords(value, (source, id) => ({
    id,
    fieldId: readText(source.fieldId, 64),
    fieldName: readText(source.fieldName, MAX_NAME),
    status: normalizeStatus(source.status),
    date: isoDay(source.date),
    method: normalizeMethod(source.method),
    agent: readText(source.agent, MAX_NAME),
    target: readText(source.target, MAX_NAME),
    dose: readText(source.dose, 64),
    notes: readText(source.notes, MAX_TEXT),
    crop: readText(source.crop, MAX_NAME),
    applicator: readText(source.applicator, MAX_NAME),
    waitDays: waitDays(source.waitDays),
    registry: oneOf<RegistryState | "">(source.registry, REGISTRY_STATES, ""),
  }));
}

export function methodLabel(method: ProtectionMethod): string {
  return t.protection.methods[method];
}

export function statusLabel(status: ProtectionStatus): string {
  return t.protection.statuses[status];
}

/** The date field means a different day in each state, so it is labelled so. */
export function dateLabel(status: ProtectionStatus): string {
  return status === "planned" ? t.protection.plannedDate : t.protection.date;
}

/** What the "what was applied" field is called, which is method-dependent. */
export function agentLabel(method: ProtectionMethod): string {
  return method === "biological" ? t.protection.agentBiological : t.protection.agentChemical;
}

export function agentPlaceholder(method: ProtectionMethod): string {
  return method === "biological"
    ? t.protection.agentBiologicalPlaceholder
    : t.protection.agentChemicalPlaceholder;
}

export function dosePlaceholder(method: ProtectionMethod): string {
  return method === "biological"
    ? t.protection.doseBiologicalPlaceholder
    : t.protection.doseChemicalPlaceholder;
}

export function methodBadgeClass(method: ProtectionMethod): string {
  return method === "biological"
    ? "bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300"
    : "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300";
}

/** Newest first; records without a usable date sort to the bottom. */
export function byNewestTreatment(a: ProtectionLog, b: ProtectionLog): number {
  return compareDays(a.date, b.date, "newest");
}

/** Soonest first; records without a usable date sort to the bottom. */
export function bySoonestPlanned(a: ProtectionLog, b: ProtectionLog): number {
  return compareDays(a.date, b.date, "soonest");
}

/**
 * Every treatment recorded for one field, newest first. A blank id matches
 * nothing on purpose: it is what an empty field list leaves in a form, not a
 * field whose history should be shown.
 */
export function treatmentsForField(logs: ProtectionLog[], fieldId: string): ProtectionLog[] {
  if (fieldId === "") return [];
  return logs.filter((log) => log.fieldId === fieldId).sort(byNewestTreatment);
}

export interface ProtectionSplit {
  planned: ProtectionLog[];
  applied: ProtectionLog[];
}

/**
 * The two states, each in the order that state is read in.
 *
 * A plan is about the future, so the nearest one matters most and they run
 * soonest first; a record of what was done is about the past, so the most
 * recent matters most and they run newest first. One mixed list ordered either
 * way buries half of itself.
 */
export function splitByStatus(logs: ProtectionLog[]): ProtectionSplit {
  return {
    planned: logs.filter((log) => log.status === "planned").sort(bySoonestPlanned),
    applied: logs.filter((log) => log.status === "applied").sort(byNewestTreatment),
  };
}

// ---------------------------------------------------- the wait before harvest

/**
 * The first day the crop may be harvested after this treatment; blank when the
 * day or the wait is not recorded. The wait is counted in whole days, so a
 * treatment on the 1st with 14 days allows the harvest on the 15th.
 */
export function clearDay(log: { date: string; waitDays?: number }): string {
  return log.waitDays === undefined ? "" : addDays(log.date, log.waitDays);
}

export interface HarvestHold {
  /** The treatment that holds the harvest longest, when one has a wait recorded. */
  log: ProtectionLog | undefined;
  /** The first day that one allows; blank without one. */
  until: string;
  /**
   * Treatments that do not say when the harvest may follow: this season's
   * chemical ones without a wait, and any that has a wait and no day to count from.
   */
  unknown: ProtectionLog[];
}

/**
 * What the treatments carried out on a field say about harvesting it on `day`.
 *
 * Only what was done by that day counts: a harvest is not held by a spray that
 * came after it, and a plan has not happened. A missing wait is never read as
 * none, but it is asked about for this season alone (`seasonStart`), or every
 * record from before waits were kept would be a warning nobody can use. A wait
 * that is known runs out by itself and needs no such limit.
 */
export function harvestHold(
  logs: ProtectionLog[],
  { fieldId, day, seasonStart }: { fieldId: string; day: string; seasonStart: string }
): HarvestHold {
  const hold: HarvestHold = { log: undefined, until: "", unknown: [] };
  if (fieldId === "") return hold;
  for (const log of logs) {
    if (log.fieldId !== fieldId || log.status !== "applied" || log.date > day) continue;
    const clear = clearDay(log);
    if (clear === "") {
      const isUnknown =
        log.waitDays !== undefined ||
        (log.method === "chemical" && (log.date === "" || log.date >= seasonStart));
      if (isUnknown) hold.unknown.push(log);
    } else if (clear > hold.until) {
      hold.until = clear;
      hold.log = log;
    }
  }
  hold.unknown.sort(byNewestTreatment);
  return hold;
}

const YEAR_DAYS = 365;

/**
 * When the crop standing on `day` was started: the field's latest sowing by
 * then, or a year back for a field that has none, such as an orchard.
 */
export function seasonStart(sowingDays: string[], day: string): string {
  const sown = sowingDays.filter((sowing) => sowing !== "" && sowing <= day);
  return sown.length > 0 ? sown.reduce((a, b) => (a > b ? a : b)) : addDays(day, -YEAR_DAYS);
}

// ------------------------------------------------------- the grower's register

/** What the regulation allows, and where it says so. */
export const REGISTRY_RULE = { days: protectionRules.registryDays, source: protectionRules.source };

export function registryDeadline(log: { date: string }): string {
  return addDays(log.date, REGISTRY_RULE.days);
}

/**
 * The treatments that still have to be entered in the register, the one whose
 * time runs out first at the top. Only what was carried out: a plan has nothing
 * to enter yet. A field that has been deleted keeps its records here, because
 * what was sprayed still has to be entered, and a row can be marked as done.
 */
export function pendingRegistry(logs: ProtectionLog[]): ProtectionLog[] {
  return logs
    .filter((log) => log.status === "applied" && log.registry === "pending")
    .sort(bySoonestPlanned);
}

/** How many of those are past their day. */
export function overdueRegistry(pending: ProtectionLog[], today: string): number {
  return pending.filter((log) => (daysBetween(today, registryDeadline(log)) ?? 0) < 0).length;
}

// --------------------------------------------------- what the last record says

function newestWhere(
  logs: ProtectionLog[],
  matches: (log: ProtectionLog) => boolean
): ProtectionLog | undefined {
  return logs.filter(matches).sort(byNewestTreatment)[0];
}

/**
 * The wait last recorded for the same product on the same crop. Both have to be
 * named: one product's label gives another wait for another crop. It is offered
 * beside the empty input and not filled in: a label changes, and a figure nobody
 * typed would be saved as one somebody had read.
 */
export function lastWaitDays(logs: ProtectionLog[], agent: string, crop: string): number | undefined {
  const product = nameKey(agent);
  const grown = nameKey(crop);
  if (product === "" || grown === "") return undefined;
  return newestWhere(
    logs,
    (log) =>
      log.waitDays !== undefined && nameKey(log.agent) === product && nameKey(log.crop) === grown
  )?.waitDays;
}

/**
 * Whether a new record of this crop starts out as one to enter: it does when the
 * crop's last one was. Which crops the register is compulsory for is published
 * by the Ministry and changes, so it is the person who says it, once per crop.
 * By method as well, or one release of a beneficial that nobody tracks would
 * turn the reminder off for the sprays after it. A plan does not count: it is
 * often the newest record, and was made before there was anything to enter.
 */
export function defaultRegistry(
  logs: ProtectionLog[],
  { crop, method }: { crop: string; method: ProtectionMethod }
): RegistryState | "" {
  const grown = nameKey(crop);
  if (grown === "") return "";
  const last = newestWhere(
    logs,
    (log) => log.status === "applied" && log.method === method && nameKey(log.crop) === grown
  );
  return last && last.registry !== "" ? "pending" : "";
}

/**
 * Whether a treatment could not have been carried out on this day: one still to
 * come, or no day at all, since a date input lets a year of five digits through.
 */
export function isImpossibleDay(day: string, today: string): boolean {
  return day !== "" && (isoDay(day) !== day || day > today);
}

/** The day a plan was carried out, to start from: the planned one, unless it is still ahead. */
export function carriedOutDay(plannedDay: string, today: string): string {
  return plannedDay !== "" && plannedDay < today ? plannedDay : today;
}

// ------------------------------------------------------------------- the form

/**
 * The form state. The wait is the text that was typed: a blank is not a zero. The
 * register is null until somebody says, and then follows the crop's last record.
 */
export type ProtectionDraft = Omit<ProtectionLog, "id" | "fieldName" | "waitDays" | "registry"> & {
  wait: string;
  registry: RegistryState | "" | null;
};

export function createDraft(fieldId: string, crop: string): ProtectionDraft {
  return {
    fieldId,
    date: todayIso(),
    status: "applied",
    method: "chemical",
    agent: "",
    target: "",
    dose: "",
    notes: "",
    crop,
    applicator: "",
    wait: "",
    registry: null,
  };
}
