import { expect, test } from "bun:test";

import { upcomingPlans, type IrrigationLog } from "@/lib/irrigation";
import { buildOverview } from "@/lib/overview";
import type { ProtectionLog } from "@/lib/protection";

const square: [number, number][] = [[38, 35], [38.01, 35], [38.01, 35.01], [38, 35.01]];
const fields = [
  { id: "a", name: "Kuzey", coordinates: square },
  { id: "b", name: "Güney", coordinates: square },
];

const watering = (fieldId: string, date: string, nextDate: string) =>
  ({ id: `${fieldId}${date}`, fieldId, fieldName: fieldId, date, areaSqm: 1, waterM3: 1, method: "drip", nextDate }) as IrrigationLog;
const treatment = (fieldId: string, status: "planned" | "applied") =>
  ({ id: `${fieldId}${status}`, fieldId, status, date: "2026-06-01" }) as ProtectionLog;

test("the figures add up the fields on screen", () => {
  const overview = buildOverview(fields, [], []);
  expect(overview.fieldCount).toBe(2);
  expect(overview.totalAreaSqm).toBeGreaterThan(0);
  expect(overview.plannedTreatments).toBe(0);
  expect(overview.nextIrrigation).toBeUndefined();
});

test("a treatment counts only while it is still planned", () => {
  const logs = [treatment("a", "planned"), treatment("a", "applied")];
  expect(buildOverview(fields, [], logs).plannedTreatments).toBe(1);
});

test("the next watering is the soonest, and only the newest plan of a field counts", () => {
  const logs = [
    watering("a", "2026-05-01", "2026-05-02"), // superseded by the record below
    watering("a", "2026-05-10", "2026-05-20"),
    watering("b", "2026-05-01", "2026-05-15"),
  ];
  expect(buildOverview(fields, logs, []).nextIrrigation).toMatchObject({ fieldId: "b", date: "2026-05-15" });
});

test("a selected group narrows everything, not just the parcels", () => {
  const onlyA = [fields[0]];
  const overview = buildOverview(
    onlyA,
    [watering("b", "2026-05-01", "2026-05-15")],
    [treatment("b", "planned")]
  );
  expect(overview.fieldCount).toBe(1);
  expect(overview.plannedTreatments).toBe(0);
  expect(overview.nextIrrigation).toBeUndefined();
});

test("a plan is shown under the name its field has now, and not once the field is gone", () => {
  const logs = [
    watering("a", "2026-05-01", "2026-05-15"),
    watering("deleted", "2026-04-01", "2026-04-10"),
  ];
  expect(upcomingPlans(logs, fields)).toEqual([
    { fieldId: "a", fieldName: "Kuzey", date: "2026-05-15" },
  ]);
});

test("what waits for the register is counted for the fields on screen, and what is late", () => {
  const pending = (fieldId: string, date: string) =>
    ({ id: `${fieldId}${date}`, fieldId, status: "applied", date, registry: "pending" }) as ProtectionLog;
  const logs = [pending("a", "2026-06-01"), pending("a", "2026-06-04"), pending("b", "2026-05-01")];
  const today = "2026-06-05";
  expect(buildOverview([fields[0]], [], logs, { today })).toMatchObject({
    registryPending: 2,
    registryOverdue: 1,
  });
  // A deleted field's still has to be entered, and no group has it.
  const withDeleted = [...logs, pending("gone", "2026-05-01")];
  expect(buildOverview(fields, [], withDeleted, { today, wholeFarm: true }).registryPending).toBe(4);
  expect(buildOverview([fields[0]], [], withDeleted, { today }).registryPending).toBe(2);
});
