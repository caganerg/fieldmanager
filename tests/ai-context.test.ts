import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, test } from "bun:test";

import { emptyData } from "@/lib/field-data";
import { buildSystemPrompt } from "@/lib/server/ai-context";
import { saveData } from "@/lib/server/data-store";

/**
 * What the model is told about the farm, built from a real database. A dosage
 * answer is only as good as the applications it is read against, so which
 * records count as a field's own is the thing worth pinning.
 */

let directory: string;
const environment = { ...process.env };

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-context-"));
  process.env.FIELDMANAGER_DATA_DIR = directory;
});

afterEach(() => {
  process.env = { ...environment };
  rmSync(directory, { recursive: true, force: true });
});

const square: [number, number][] = [
  [38.72, 35.48],
  [38.721, 35.48],
  [38.721, 35.482],
];

test("a fertilisation question reads the field's own applications, by id", async () => {
  await saveData(
    {
      ...emptyData(),
      fields: [
        // Renamed since its first application was recorded…
        { id: "f1", name: "Yeni Ad", coordinates: square },
        // …and this one has taken the name it used to have.
        { id: "f2", name: "Eski Ad", coordinates: square },
      ],
      fertilizerLogs: [
        { id: "l1", fieldId: "f1", fieldName: "Eski Ad", date: "2026-04-01", type: "DAP (18-46-0)", amount: "20 kg/da" },
        { id: "l2", fieldId: "f2", fieldName: "Eski Ad", date: "2026-04-02", type: "Üre (%46 N)", amount: "15 kg/da" },
        // From before records carried an id: the name is all there is to go on.
        { id: "l3", fieldId: "", fieldName: "Yeni Ad", date: "2026-04-03", type: "NPK 15-15-15", amount: "30 kg/da" },
      ],
    },
    0
  );

  const renamed = await buildSystemPrompt("fertilizer", "f1");
  expect(renamed).toContain("DAP (18-46-0)");
  expect(renamed).toContain("NPK 15-15-15");
  expect(renamed).not.toContain("Üre (%46 N)");
  // The record is described under the name the field has now.
  expect(renamed).not.toContain("Eski Ad");

  const other = await buildSystemPrompt("fertilizer", "f2");
  expect(other).toContain("Üre (%46 N)");
  expect(other).not.toContain("DAP (18-46-0)");
  expect(other).not.toContain("NPK 15-15-15");

  // With no field chosen every application is listed, each under its field's
  // current name.
  const farm = await buildSystemPrompt("fertilizer", "");
  expect(farm).toContain("DAP (18-46-0), 20 kg/da — Yeni Ad");
  expect(farm).toContain("Üre (%46 N), 15 kg/da — Eski Ad");
});

test("a yield question reads the field's harvests, with the yield worked out", async () => {
  await saveData(
    {
      ...emptyData(),
      fields: [
        { id: "f1", name: "Kuzey", coordinates: square, cropType: "Buğday" },
        { id: "f2", name: "Güney", coordinates: square },
      ],
      harvestLogs: [
        { id: "h1", fieldId: "f1", fieldName: "Kuzey", date: "2025-07-01", crop: "Buğday", areaSqm: 12000, totalKg: 4800 },
        { id: "h2", fieldId: "f1", fieldName: "Kuzey", date: "2026-07-02", crop: "Buğday", areaSqm: 12000, totalKg: 5400 },
        { id: "h3", fieldId: "f2", fieldName: "Güney", date: "2026-07-03", crop: "Arpa", areaSqm: 10000, totalKg: 3000 },
      ],
      fertilizerLogs: [
        { id: "l1", fieldId: "f1", fieldName: "Kuzey", date: "2026-04-01", type: "DAP (18-46-0)", amount: "20 kg/da" },
      ],
    },
    0
  );

  const prompt = await buildSystemPrompt("harvest", "f1");
  // Weight, area and the yield the two make, newest first.
  expect(prompt).toContain("- 2026-07-02: Buğday, 5.400 kg from 12 da, = 450 kg/da");
  expect(prompt).toContain("- 2025-07-01: Buğday, 4.800 kg from 12 da, = 400 kg/da");
  expect(prompt.indexOf("2026-07-02")).toBeLessThan(prompt.indexOf("2025-07-01"));
  // What went into the field before the harvest is part of the answer.
  expect(prompt).toContain("DAP (18-46-0)");
  // Another field's harvest is not.
  expect(prompt).not.toContain("Arpa");

  // A dosage question sees the yields it is aimed at.
  expect(await buildSystemPrompt("fertilizer", "f1")).toContain("= 450 kg/da");
  // A soil question does not.
  expect(await buildSystemPrompt("soil", "f1")).not.toContain("kg/da");

  // The register carries one clause per field, not the records.
  const general = await buildSystemPrompt("general", "");
  expect(general).toContain("last yield: 450 kg/da (2026-07-02), average 425 kg/da over 2 harvests");
  expect(general).toContain("last yield: 300 kg/da (2026-07-03)");
  expect(general).toContain("- harvest records: 3");
  expect(general).not.toContain("4.800 kg");
});

test("drafting is explained only to an account that may save, with the ids and the day", async () => {
  await saveData(
    {
      ...emptyData(),
      fields: [
        { id: "f1", name: "Kuzey", coordinates: square },
        { id: "f2", name: "Güney", coordinates: square },
      ],
    },
    0
  );

  const viewer = await buildSystemPrompt("general", "");
  expect(viewer).not.toContain("DRAFTING RECORDS");
  expect(viewer).not.toContain("record-draft");

  const editor = await buildSystemPrompt("general", "", { drafts: true, today: "2026-12-12" });
  expect(editor).toContain("DRAFTING RECORDS");
  expect(editor).toContain("```record-draft");
  expect(editor).toContain("You cannot save anything.");
  expect(editor).toContain("Today is 2026-12-12.");
  expect(editor).toContain("- f1: Kuzey");
  expect(editor).toContain("- f2: Güney");
});
