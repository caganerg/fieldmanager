import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";

import { createDraft as createIrrigationDraft } from "@/lib/irrigation";
import { createDraft as createProtectionDraft } from "@/lib/protection";
import { todayIso } from "@/lib/records";
import { createDraft as createSoilDraft } from "@/lib/soil";

/**
 * "Today" is the farmer's today. A form that opens on a new record starts on
 * the local calendar day, and between midnight and three in the morning in
 * Turkey the UTC day is still yesterday — which is what the soil and crop
 * protection forms, and the fertilisation form, used to start on.
 */

// Through `Bun.env` rather than `process.env`: other files replace
// `process.env` with a copy to restore it, and a TZ set on the copy no longer
// reaches the clock.
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

beforeEach(() => {
  Bun.env.TZ = "Europe/Istanbul";
  // 01:30 on 2 March in Istanbul, 22:30 on 1 March in UTC.
  setSystemTime(new Date("2026-03-01T22:30:00Z"));
});

afterEach(() => {
  setSystemTime();
  Bun.env.TZ = zone;
});

test("today is the local calendar day, not the UTC one", () => {
  expect(todayIso()).toBe("2026-03-02");
});

test("every module's new record starts on the local day", () => {
  expect(createSoilDraft("f1").sampleDate).toBe("2026-03-02");
  expect(createProtectionDraft("f1", "").date).toBe("2026-03-02");
  expect(createIrrigationDraft("f1", 0).date).toBe("2026-03-02");
});
