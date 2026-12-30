import type { Dispatch, SetStateAction } from "react";

import type { FieldData, StoredDocument, StoredField, StoredGroup } from "@/lib/field-data";
import { defaultActivity } from "@/lib/team";

/**
 * The farm's document as the browser holds it, and the way to and from the
 * shape it is stored in.
 *
 * It is one value rather than one per slice, because everything that happens to
 * it happens to the whole: it is loaded, saved, adopted and undone as a
 * document, and one action usually touches several slices. Deleting a field
 * also writes the activity that says it was deleted, and stepping back over the
 * one but not the other would leave the log claiming something that is on
 * screen again.
 *
 * The types come from `field-data.ts`, whose code stays on the server: importing
 * a value from there would ship every sanitiser to the browser.
 */

/** A field, with its days as dates: JSON has no date type and the app wants one. */
export interface FieldPolygon extends Omit<StoredField, "plantDate" | "harvestDate"> {
  plantDate?: Date;
  harvestDate?: Date;
}

export type FieldGroup = StoredGroup;

export type Workspace = Omit<FieldData, "fields"> & { fields: FieldPolygon[] };

/** `setFields`, `setIrrigationLogs` and so on: one for each slice. */
export type WorkspaceSetters = {
  [K in keyof Workspace as `set${Capitalize<K>}`]: Dispatch<SetStateAction<Workspace[K]>>;
};

export const EMPTY_WORKSPACE: Workspace = {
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

/**
 * A setter per slice, each changing its slice of the one state. They behave as
 * React's own do: several called for one action are one change, and one that
 * leaves its slice as it was is no change at all.
 */
export function workspaceSetters(update: Dispatch<SetStateAction<Workspace>>): WorkspaceSetters {
  const setterFor =
    <K extends keyof Workspace>(key: K): Dispatch<SetStateAction<Workspace[K]>> =>
    (action) =>
      update((current) => {
        const next = typeof action === "function" ? action(current[key]) : action;
        return Object.is(next, current[key]) ? current : { ...current, [key]: next };
      });
  return Object.fromEntries(
    (Object.keys(EMPTY_WORKSPACE) as (keyof Workspace)[]).map((key) => [
      `set${key[0].toUpperCase()}${key.slice(1)}`,
      setterFor(key),
    ])
  ) as unknown as WorkspaceSetters;
}

function toFieldPolygon(stored: StoredField): FieldPolygon {
  return {
    ...stored,
    plantDate: stored.plantDate ? new Date(stored.plantDate) : undefined,
    harvestDate: stored.harvestDate ? new Date(stored.harvestDate) : undefined,
  };
}

function toStoredField(field: FieldPolygon): StoredField {
  const iso = (date: Date | undefined) =>
    date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
  return {
    ...field,
    cropType: field.cropType || undefined,
    plantDate: iso(field.plantDate),
    harvestDate: iso(field.harvestDate),
    groupId: field.groupId || undefined,
    color: field.color || undefined,
  };
}

/** The document the server sent, without what is about its storage. */
export function fromDocument(document: StoredDocument): Workspace {
  return {
    fields: document.fields.map(toFieldPolygon),
    groups: document.groups,
    soilAnalyses: document.soilAnalyses,
    irrigationLogs: document.irrigationLogs,
    fertilizerLogs: document.fertilizerLogs,
    fertilizerTypes: document.fertilizerTypes,
    protectionLogs: document.protectionLogs,
    // A document from before these slices existed has none; the server always
    // sends them now, but a tab can outlive a deploy.
    sowingLogs: document.sowingLogs ?? [],
    harvestLogs: document.harvestLogs ?? [],
    activities: document.activities,
  };
}

export function toFieldData(workspace: Workspace): FieldData {
  return { ...workspace, fields: workspace.fields.map(toStoredField) };
}

/** What of `local` has no counterpart on the server. */
function missingFrom<T extends { id: string }>(stored: T[], local: T[]): T[] {
  const known = new Set(stored.map((entry) => entry.id));
  return local.filter((entry) => !known.has(entry.id));
}

/**
 * The first document a tab shows, from what the server sent and what was drawn
 * while the request was still in flight. A field or group drawn before the
 * document arrived is carried over instead of dropped, so the load is never
 * destructive. A fresh workspace has no activity at all, and gets its first
 * entry so that it is never a blank screen.
 *
 * `changed` says whether the result differs from what the server holds, which
 * is what decides if loading should be followed by a write.
 */
export function openWorkspace(
  stored: Workspace,
  local: Pick<Workspace, "fields" | "groups">
): { workspace: Workspace; changed: boolean } {
  const fields = missingFrom(stored.fields, local.fields);
  const groups = missingFrom(stored.groups, local.groups);
  const fresh = stored.activities.length === 0;
  if (fields.length === 0 && groups.length === 0 && !fresh) {
    return { workspace: stored, changed: false };
  }
  return {
    workspace: {
      ...stored,
      fields: [...stored.fields, ...fields],
      groups: [...stored.groups, ...groups],
      activities: fresh ? [defaultActivity()] : stored.activities,
    },
    changed: true,
  };
}
