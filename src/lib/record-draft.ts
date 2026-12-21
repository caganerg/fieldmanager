import { IRRIGATION_METHODS, type IrrigationMethod } from "@/lib/irrigation";
import {
  PROTECTION_METHODS,
  PROTECTION_STATUSES,
  type ProtectionMethod,
  type ProtectionStatus,
} from "@/lib/protection";
import type { HarvestEntryMode } from "@/lib/harvest";
import type { AiMessage } from "@/lib/ai";
import { asRecord, isoDay, MAX_ID, nameKey, quantity, readText } from "@/lib/records";
import { SEED_CLASSES, type SeedClass } from "@/lib/sowing";

/**
 * Records the assistant proposes, and nothing more than proposes.
 *
 * Somebody tells the assistant "we watered the north field for two hours
 * today"; the answer comes back with a draft, and the draft opens the
 * irrigation form filled in. The person reads it and presses save, or does not.
 * The assistant never writes to the document: a record is a measurement, and a
 * model that typed the wrong dose into the log would leave a wrong record that
 * looks like every right one. The form is where the checks are, and a person
 * is who signs it.
 *
 * The model is asked to append a fenced block per record (`record-draft`, one
 * JSON object each) rather than to call a tool. Tool calling is spelled
 * differently by every vendor and not at all by some Ollama models; a block in
 * the text is the one shape all four adapters already carry. The route takes
 * the blocks out of the reply, reads them through `parseRecordDrafts`, and
 * sends them beside the text.
 *
 * Isomorphic like `ai.ts`: the route parses with it and the browser renders
 * against the same types.
 */

export const DRAFT_KINDS = ["irrigation", "fertilizer", "protection", "harvest", "sowing"] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

/** The fenced block's language tag; the system prompt shows it to the model. */
export const DRAFT_FENCE = "record-draft";

/** One answer that drafts more than this is not a report of a day's work. */
export const MAX_DRAFTS = 5;

/**
 * Every value the model did not give is blank — `""`, `0` or `null` — and a
 * blank leaves the form's own default in place: the whole parcel for an area,
 * today for a date, the first method on the list. A guess would be worse than
 * a default, because it reads as something the person said.
 */
interface DraftBase {
  /** Empty when no field could be told apart; the form then asks. */
  fieldId: string;
  /** The field's name as it is now, for the card; empty with no field. */
  fieldName: string;
  date: string;
}

export interface IrrigationDraftProposal extends DraftBase {
  kind: "irrigation";
  areaSqm: number;
  waterM3: number;
  method: IrrigationMethod | null;
  nextDate: string;
}

export interface FertilizerDraftProposal extends DraftBase {
  kind: "fertilizer";
  /** As the person said it; the form matches it against the type list. */
  type: string;
  /** kg per decare, the unit the form records in. */
  amountKgPerDa: number;
}

export interface ProtectionDraftProposal extends DraftBase {
  kind: "protection";
  status: ProtectionStatus | null;
  method: ProtectionMethod | null;
  agent: string;
  target: string;
  dose: string;
  notes: string;
}

export interface HarvestDraftProposal extends DraftBase {
  kind: "harvest";
  crop: string;
  areaSqm: number;
  /** Which figure the person gave, as the harvest form asks for it. */
  mode: HarvestEntryMode;
  amount: number;
}

export interface SowingDraftProposal extends DraftBase {
  kind: "sowing";
  crop: string;
  variety: string;
  seedClass: SeedClass | null;
  lotNo: string;
  areaSqm: number;
  /** Which figure the person gave: a rate per decare or the whole weight. */
  mode: HarvestEntryMode;
  amount: number;
}

export type RecordDraft =
  | IrrigationDraftProposal
  | FertilizerDraftProposal
  | ProtectionDraftProposal
  | HarvestDraftProposal
  | SowingDraftProposal;

/** A turn of the thread as the dialog holds it: the text, and any drafts it came with. */
export interface ThreadMessage extends AiMessage {
  drafts?: RecordDraft[];
}

// The same ceilings the records themselves keep.
const MAX_AREA_SQM = 1e9;
const MAX_WATER_M3 = 1e9;
const MAX_TOTAL_KG = 1e10;
const MAX_KG_PER_DA = 1e6;
const MAX_NAME = 128;

function nullable<T extends string>(value: unknown, options: readonly T[]): T | null {
  return typeof value === "string" && (options as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

interface FieldRef {
  id: string;
  name: string;
}

/**
 * The field a draft is for: the id the model was shown, or failing that a name
 * exactly one field has, or failing that the field the question was asked
 * about. A name two fields share picks neither, because a record under the
 * wrong one of two "Kuzey"s is the error this would be making for somebody.
 */
function resolveField(source: Record<string, unknown>, fields: FieldRef[], fallbackId: string): FieldRef | null {
  const id = readText(source.fieldId, MAX_ID);
  const byId = id ? fields.find((field) => field.id === id) : undefined;
  if (byId) return byId;

  const name = nameKey(readText(source.field ?? source.fieldName, MAX_NAME));
  if (name) {
    const matches = fields.filter((field) => nameKey(field.name) === name);
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) return null;
  }
  return fields.find((field) => field.id === fallbackId) ?? null;
}

function readDraft(value: unknown, fields: FieldRef[], fallbackId: string): RecordDraft | null {
  const source = asRecord(value);
  if (!source) return null;
  const kind = nullable(source.kind, DRAFT_KINDS);
  if (!kind) return null;

  const field = resolveField(source, fields, fallbackId);
  const base: DraftBase = {
    fieldId: field?.id ?? "",
    fieldName: field?.name ?? "",
    date: isoDay(source.date),
  };

  switch (kind) {
    case "irrigation":
      return {
        kind,
        ...base,
        areaSqm: quantity(source.areaSqm, MAX_AREA_SQM),
        waterM3: quantity(source.waterM3, MAX_WATER_M3),
        method: nullable(source.method, IRRIGATION_METHODS),
        nextDate: isoDay(source.nextDate),
      };
    case "fertilizer":
      return {
        kind,
        ...base,
        type: readText(source.type, MAX_NAME).trim(),
        amountKgPerDa: quantity(source.amountKgPerDa, MAX_KG_PER_DA),
      };
    case "protection":
      return {
        kind,
        ...base,
        status: nullable(source.status, PROTECTION_STATUSES),
        method: nullable(source.method, PROTECTION_METHODS),
        agent: readText(source.agent, MAX_NAME).trim(),
        target: readText(source.target, MAX_NAME).trim(),
        dose: readText(source.dose, 64).trim(),
        notes: readText(source.notes, 200).trim(),
      };
    case "harvest": {
      // The weight wins when both were given: it is what the weighbridge
      // printed, and the yield is worked out from it.
      const totalKg = quantity(source.totalKg, MAX_TOTAL_KG);
      const perDecare = quantity(source.yieldKgPerDa, MAX_KG_PER_DA);
      return {
        kind,
        ...base,
        crop: readText(source.crop, MAX_NAME).trim(),
        areaSqm: quantity(source.areaSqm, MAX_AREA_SQM),
        mode: totalKg > 0 ? "total" : "perDecare",
        amount: totalKg > 0 ? totalKg : perDecare,
      };
    }
    case "sowing": {
      // The weight wins here too: it is what came out of the bags.
      const seedKg = quantity(source.seedKg, MAX_TOTAL_KG);
      const perDecare = quantity(source.seedKgPerDa, MAX_KG_PER_DA);
      return {
        kind,
        ...base,
        crop: readText(source.crop, MAX_NAME).trim(),
        variety: readText(source.variety, MAX_NAME).trim(),
        seedClass: nullable(source.seedClass, SEED_CLASSES),
        lotNo: readText(source.lotNo, 64).trim(),
        areaSqm: quantity(source.areaSqm, MAX_AREA_SQM),
        mode: seedKg > 0 ? "total" : "perDecare",
        amount: seedKg > 0 ? seedKg : perDecare,
      };
    }
  }
}

const FENCE_PATTERN = new RegExp("```" + DRAFT_FENCE + "[^\\n]*\\n?([\\s\\S]*?)```", "g");

/**
 * Takes the draft blocks out of a reply and reads them.
 *
 * A block that is not JSON, or not a kind this app records, is dropped and
 * still taken out of the text — a half-written block is no use to read. The
 * text is what is left, trimmed. A block may hold one object or a list.
 */
export function parseRecordDrafts(
  reply: string,
  fields: FieldRef[],
  fallbackFieldId = ""
): { text: string; drafts: RecordDraft[] } {
  const drafts: RecordDraft[] = [];
  const text = reply.replace(FENCE_PATTERN, (_block, body: string) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      return "";
    }
    for (const entry of Array.isArray(parsed) ? parsed : [parsed]) {
      const draft = readDraft(entry, fields, fallbackFieldId);
      if (draft && drafts.length < MAX_DRAFTS) drafts.push(draft);
    }
    return "";
  });
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), drafts };
}

/**
 * Puts the drafts back on a thread that was just sanitised.
 *
 * `sanitizeMessages` rebuilds every turn as plain text, so the drafts an
 * earlier answer came with would vanish on the next question. It only ever
 * drops turns from the front and merges *user* turns, so the assistant turns
 * it keeps are the last ones of the old thread, in order, word for word, and
 * matching them from the end is enough.
 */
export function carryDrafts(previous: ThreadMessage[], next: AiMessage[]): ThreadMessage[] {
  const result: ThreadMessage[] = next.map((message) => ({ ...message }));
  let from = previous.length - 1;
  for (let index = result.length - 1; index >= 0; index -= 1) {
    if (result[index].role !== "assistant") continue;
    while (from >= 0 && previous[from].role !== "assistant") from -= 1;
    if (from < 0) break;
    const old = previous[from];
    if (old.content === result[index].content && old.drafts) result[index].drafts = old.drafts;
    from -= 1;
  }
  return result;
}
