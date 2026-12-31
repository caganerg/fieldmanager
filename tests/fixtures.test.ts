import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { scryptSync, timingSafeEqual } from "node:crypto";

import { expect, test } from "bun:test";

import { sanitizeMessages } from "@/lib/ai";
import { normalizeUsername, validatePassword, validateUsername } from "@/lib/auth";
import {
  fertilizerLogsForField,
  matchFertilizerType,
  missingSlices,
  sanitizeData,
  type FertilizerLog,
} from "@/lib/field-data";
import { getPolygonArea } from "@/lib/geo";
import {
  sanitizeHarvestLogs,
  totalKgFor,
  varietyYields,
  yieldPerDecare,
  type HarvestEntryMode,
  type HarvestLog,
} from "@/lib/harvest";
import { methodLabel as irrigationMethodLabel, type IrrigationMethod } from "@/lib/irrigation";
import {
  carriedOutDay,
  defaultRegistry,
  harvestHold,
  isImpossibleDay,
  lastWaitDays,
  methodLabel as protectionMethodLabel,
  overdueRegistry,
  pendingRegistry,
  registryDeadline,
  sanitizeProtectionLogs,
  seasonStart,
  type ProtectionLog,
  type ProtectionMethod,
} from "@/lib/protection";
import { parseRecordDrafts } from "@/lib/record-draft";
import { parseReply } from "@/lib/reply-text";
import { rateMeasurement, soilParameter, type SoilMeasurementKey } from "@/lib/soil";
import {
  fieldAfterSowing,
  sanitizeSowingLogs,
  seedRate,
  sowingForHarvest,
  type SeedRateInput,
  type SowingLog,
} from "@/lib/sowing";

/**
 * The fixtures in `shared/fixtures`: input-and-expected pairs for the
 * sanitisers, the validators and the soil bands. A new edge case becomes a
 * fixture.
 *
 * A fixture names the function it exercises, and a name this runner does not
 * know is a failure rather than a skip — a fixture nobody runs is worse than no
 * fixture, because it reads like coverage.
 */

const FIXTURES = path.join(import.meta.dir, "..", "shared", "fixtures");

interface Fixture {
  function: string;
  tolerance?: number;
  cases: Record<string, unknown>[];
}

function apply(fn: string, input: unknown): unknown {
  switch (fn) {
    case "sanitizeData":
      return sanitizeData(input);
    case "missingSlices":
      return missingSlices(input);
    case "fertilizerLogsForField": {
      const { logs, field } = input as { logs: FertilizerLog[]; field: { id: string; name: string } };
      return fertilizerLogsForField(logs, field);
    }
    case "sanitizeHarvestLogs":
      return sanitizeHarvestLogs(input);
    case "harvestYield": {
      const { mode, amount, areaSqm } = input as {
        mode: HarvestEntryMode;
        amount: number;
        areaSqm: number;
      };
      const totalKg = totalKgFor(mode, amount, areaSqm);
      return { totalKg, yield: yieldPerDecare(totalKg, areaSqm) };
    }
    case "matchFertilizerType": {
      const { name, types } = input as { name: string; types: string[] };
      return matchFertilizerType(name, types) ?? null;
    }
    case "parseReply":
      return parseReply(input as string);
    case "varietyYields":
      return varietyYields(input as HarvestLog[]);
    case "sanitizeSowingLogs":
      return sanitizeSowingLogs(input);
    case "seedRate":
      return seedRate(input as SeedRateInput);
    case "sowingForHarvest": {
      const { sowings, harvest } = input as {
        sowings: SowingLog[];
        harvest: { fieldId: string; crop: string; date: string };
      };
      return sowingForHarvest(sowings, harvest)?.id ?? null;
    }
    case "fieldAfterSowing": {
      const { field, sowing } = input as {
        field: Parameters<typeof fieldAfterSowing>[0];
        sowing: Parameters<typeof fieldAfterSowing>[1];
      };
      return fieldAfterSowing(field, sowing);
    }
    case "sanitizeProtectionLogs":
      return sanitizeProtectionLogs(input);
    case "harvestHold": {
      const { logs, ...asked } = input as { logs: ProtectionLog[] } & Parameters<typeof harvestHold>[1];
      const { until, log, unknown } = harvestHold(logs, asked);
      return { until, log: log?.id ?? null, unknown: unknown.map((entry) => entry.id) };
    }
    case "seasonStart": {
      const { sowingDays, day } = input as { sowingDays: string[]; day: string };
      return seasonStart(sowingDays, day);
    }
    case "pendingRegistry": {
      const { logs, today } = input as { logs: ProtectionLog[]; today: string };
      const pending = pendingRegistry(logs);
      return {
        deadlines: pending.map((log) => [log.id, registryDeadline(log)]),
        overdue: overdueRegistry(pending, today),
      };
    }
    case "defaultRegistry": {
      const { logs, crop, method } = input as {
        logs: ProtectionLog[];
        crop: string;
        method: ProtectionMethod;
      };
      return defaultRegistry(logs, { crop, method });
    }
    case "lastWaitDays": {
      const { logs, agent, crop } = input as { logs: ProtectionLog[]; agent: string; crop: string };
      return lastWaitDays(logs, agent, crop) ?? null;
    }
    case "isImpossibleDay": {
      const { day, today } = input as { day: string; today: string };
      return isImpossibleDay(day, today);
    }
    case "carriedOutDay": {
      const { planned, today } = input as { planned: string; today: string };
      return carriedOutDay(planned, today);
    }
    case "sanitizeMessages":
      return sanitizeMessages(input);
    case "parseRecordDrafts": {
      const { reply, fields, fallbackFieldId } = input as {
        reply: string;
        fields: { id: string; name: string }[];
        fallbackFieldId?: string;
      };
      return parseRecordDrafts(reply, fields, fallbackFieldId);
    }
    case "normalizeUsername":
      return normalizeUsername(input);
    case "validateUsername":
      return validateUsername(typeof input === "string" ? input : "");
    case "validatePassword":
      return validatePassword(typeof input === "string" ? input : "");
    case "polygonArea":
      return getPolygonArea(input as [number, number][]);
    case "rateMeasurement": {
      const { key, value } = input as { key: SoilMeasurementKey; value: string };
      return rateMeasurement(soilParameter(key), value);
    }
    case "methodLabel": {
      const { kind, method } = input as { kind: string; method: string };
      return kind === "irrigation"
        ? irrigationMethodLabel(method as IrrigationMethod)
        : protectionMethodLabel(method as ProtectionMethod);
    }
    default:
      throw new Error(
        `no runner for the fixture function \`${fn}\`: implement it here, or the fixture ` +
          `is only pretending to be covered`
      );
  }
}

/**
 * Deep equality with three concessions, each deliberate: the key *order* of an
 * object is compared as well as its contents, because the file on disk is what
 * is being pinned; a fixture may ask for a timestamp near now rather than a
 * fixed one; and a fixture may set a tolerance, which is what the area
 * calculation needs because `sin` need not agree in the last bit across
 * runtimes.
 */
function compare(expected: unknown, actual: unknown, tolerance: number | undefined, at: string): void {
  if (expected === "~now") {
    const parsed = typeof actual === "string" ? Date.parse(actual) : NaN;
    if (Number.isNaN(parsed) || Math.abs(parsed - Date.now()) >= 60_000) {
      throw new Error(`${at}: ${JSON.stringify(actual)} is not a timestamp within a minute of now`);
    }
    return;
  }
  if (expected === "~nowMs") {
    if (typeof actual !== "number" || Math.abs(actual - Date.now()) >= 60_000) {
      throw new Error(`${at}: ${JSON.stringify(actual)} is not a time within a minute of now`);
    }
    return;
  }

  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) throw new Error(`${at}: expected an array`);
    if (expected.length !== actual.length) {
      throw new Error(`${at}: expected ${expected.length} entries, found ${actual.length}`);
    }
    expected.forEach((entry, index) => compare(entry, actual[index], tolerance, `${at}[${index}]`));
    return;
  }

  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object" || Array.isArray(actual)) {
      throw new Error(`${at}: expected an object`);
    }
    const expectedKeys = Object.keys(expected as Record<string, unknown>);
    const actualKeys = Object.keys(actual as Record<string, unknown>);
    if (expectedKeys.length !== actualKeys.length) {
      throw new Error(`${at}: expected keys ${expectedKeys.join(", ")}, found ${actualKeys.join(", ")}`);
    }
    expectedKeys.forEach((key, index) => {
      if (key !== actualKeys[index]) {
        throw new Error(`${at}: expected the key \`${key}\`, found \`${actualKeys[index]}\``);
      }
      compare(
        (expected as Record<string, unknown>)[key],
        (actual as Record<string, unknown>)[key],
        tolerance,
        `${at}.${key}`
      );
    });
    return;
  }

  if (typeof expected === "number" && typeof actual === "number" && tolerance !== undefined) {
    const scale = Math.max(Math.abs(expected), 1);
    if (Math.abs(expected - actual) > tolerance * scale) {
      throw new Error(`${at}: ${actual} is not within ${tolerance} of ${expected}`);
    }
    return;
  }

  if (expected !== actual) {
    throw new Error(`${at}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(actual)}`);
  }
}

/** Verification only: the fixture pins the format of hashes already on disk. */
function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltPart, hashPart] = stored.split("$");
  if (scheme !== "scrypt" || !saltPart || !hashPart) return false;
  const expected = Buffer.from(hashPart, "base64");
  const derived = scryptSync(password, Buffer.from(saltPart, "base64"), expected.length);
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

const files = readdirSync(FIXTURES)
  .filter((name) => name.endsWith(".json"))
  .sort();

test("there are fixtures to run", () => {
  expect(files.length).toBeGreaterThan(0);
});

for (const file of files) {
  const fixture = JSON.parse(readFileSync(path.join(FIXTURES, file), "utf8")) as Fixture;

  if (fixture.function === "scrypt") {
    // Changing the parameters would lock every account out of an installation
    // at once. `rustHash` came from an independent scrypt implementation, so a
    // change that happened to agree with itself still fails here.
    for (const entry of fixture.cases) {
      const { name, password, wrongPassword, nodeHash, rustHash } = entry as Record<string, string>;
      test(`${file} — ${name}`, () => {
        for (const stored of [nodeHash, rustHash]) {
          expect(verifyPassword(password, stored)).toBe(true);
          expect(verifyPassword(wrongPassword, stored)).toBe(false);
        }
      });
    }
    continue;
  }

  for (const entry of fixture.cases) {
    const { name, input, expected } = entry as { name: string; input: unknown; expected: unknown };
    test(`${file} — ${name}`, () => {
      // Through JSON first, so that an optional left as `undefined` is absent
      // here exactly as it is absent from the file.
      const actual = JSON.parse(JSON.stringify(apply(fixture.function, input) ?? null));
      compare(expected, actual, fixture.tolerance, fixture.function);
    });
  }
}
