import { dateOf, dayOf } from "@/lib/records";
import type { FieldPolygon } from "@/lib/workspace";

/** The side panel's form for a field, as it is typed: every value is text. */
export interface FieldForm {
  name: string;
  cropType: string;
  plantDate: string;
  harvestDate: string;
  /** Empty for a field outside every group. */
  groupId: string;
  /** Empty for a field with no colour of its own. */
  color: string;
}

export const EMPTY_FIELD_FORM: FieldForm = {
  name: "",
  cropType: "",
  plantDate: "",
  harvestDate: "",
  groupId: "",
  color: "",
};

/** The form a field opens with. */
export function formFrom(field: FieldPolygon): FieldForm {
  return {
    name: field.name,
    cropType: field.cropType ?? "",
    plantDate: dayOf(field.plantDate),
    harvestDate: dayOf(field.harvestDate),
    groupId: field.groupId ?? "",
    color: field.color ?? "",
  };
}

/** What the form says about a field: everything but its id and its outline. */
export type FieldValues = Omit<FieldPolygon, "id" | "coordinates">;

export function valuesFrom(form: FieldForm): FieldValues {
  return {
    name: form.name,
    cropType: form.cropType,
    plantDate: dateOf(form.plantDate),
    harvestDate: dateOf(form.harvestDate),
    groupId: form.groupId || undefined,
    color: form.color || undefined,
  };
}

/**
 * The form after its field changed underneath it. The form is a copy, and a
 * sowing record, an undo or another session changes the field: left alone, the
 * next save would put the old values back. Only what changed is taken over, so
 * something typed and not saved yet stays.
 */
export function formAfterChange(
  form: FieldForm,
  before: FieldPolygon,
  after: FieldPolygon
): FieldForm {
  const from = formFrom(before);
  const to = formFrom(after);
  const next = { ...form };
  for (const key of Object.keys(to) as (keyof FieldForm)[]) {
    if (from[key] !== to[key]) next[key] = to[key];
  }
  return next;
}
