import { expect, test } from "bun:test";

import { formAfterChange, formFrom, valuesFrom } from "@/lib/field-form";
import { emptyData } from "@/lib/field-data";
import {
  EMPTY_WORKSPACE,
  openWorkspace,
  toFieldData,
  workspaceSetters,
  type FieldPolygon,
  type Workspace,
} from "@/lib/workspace";

const field: FieldPolygon = {
  id: "fld-1",
  name: "Kuzey",
  coordinates: [
    [38.72, 35.48],
    [38.721, 35.48],
    [38.721, 35.482],
  ],
  cropType: "Buğday",
};
const activity = { id: "act-1", user: "Ç", action: "x", timestamp: 1, type: "default" as const };

test("the browser's document has every slice of the stored one", () => {
  // A slice missing here is one every save leaves out, which the server refuses.
  expect(Object.keys(EMPTY_WORKSPACE).sort()).toEqual(Object.keys(emptyData()).sort());
  expect(Object.keys(toFieldData(EMPTY_WORKSPACE)).sort()).toEqual(Object.keys(emptyData()).sort());
});

test("a document with activity opens as it is, and is not written back", () => {
  const stored: Workspace = { ...EMPTY_WORKSPACE, fields: [field], activities: [activity] };
  const opened = openWorkspace(stored, { fields: [], groups: [] });
  expect(opened).toEqual({ workspace: stored, changed: false });
});

test("a field drawn while the document was loading is carried over once", () => {
  const stored: Workspace = { ...EMPTY_WORKSPACE, fields: [field], activities: [activity] };
  const drawn = { ...field, id: "fld-2", name: "Güney" };
  const opened = openWorkspace(stored, { fields: [field, drawn], groups: [] });
  expect(opened.changed).toBe(true);
  expect(opened.workspace.fields.map((entry) => entry.id)).toEqual(["fld-1", "fld-2"]);
});

test("a setter changes its own slice, and nothing when the slice stays as it was", () => {
  let state: Workspace = { ...EMPTY_WORKSPACE, activities: [activity] };
  const setters = workspaceSetters((action) => {
    state = typeof action === "function" ? action(state) : action;
  });
  const before = state;
  setters.setFields((fields) => fields);
  expect(state).toBe(before);
  setters.setFields([field]);
  expect(state.fields).toEqual([field]);
  expect(state.activities).toBe(before.activities);
});

test("the form takes over what changed under it and keeps what was typed", () => {
  const typed = { ...formFrom(field), name: "Kuzey tarla" };
  const after = { ...field, cropType: "Arpa", plantDate: new Date("2026-10-12T00:00:00.000Z") };
  expect(formAfterChange(typed, field, after)).toEqual({
    ...typed,
    cropType: "Arpa",
    plantDate: "2026-10-12",
  });
});

test("a day the form cannot read is no day rather than an error at the next save", () => {
  const values = valuesFrom({ ...formFrom(field), plantDate: "12345-99-99" });
  const data = toFieldData({ ...EMPTY_WORKSPACE, fields: [{ ...field, ...values }] });
  expect(data.fields[0].plantDate).toBeUndefined();
});
