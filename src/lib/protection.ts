import { compareDays, isoDay, readText, sanitizeRecords } from "@/lib/records";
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
}

const MAX_TEXT = 200;
const MAX_NAME = 128;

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

/** The form state. */
export type ProtectionDraft = Omit<ProtectionLog, "id" | "fieldName">;

export function createDraft(fieldId: string): ProtectionDraft {
  return {
    fieldId,
    date: new Date().toISOString().slice(0, 10),
    status: "applied",
    method: "chemical",
    agent: "",
    target: "",
    dose: "",
    notes: "",
  };
}
