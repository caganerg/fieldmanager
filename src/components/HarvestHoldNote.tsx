"use client";

import { useFieldData } from "@/components/FieldDataProvider";
import { formatDay } from "@/lib/format";
import { harvestHold, seasonStart } from "@/lib/protection";
import { dayOf, todayIso } from "@/lib/records";
import { sowingsForField } from "@/lib/sowing";
import { t } from "@/lib/translations";
import type { FieldPolygon } from "@/lib/workspace";

/** The wait still running on a field, or what is not known about it. */
export function useHarvestHold(field: FieldPolygon, day: string) {
  const { protectionLogs, sowingLogs } = useFieldData();
  const sowingDays = [
    dayOf(field.plantDate),
    ...sowingsForField(sowingLogs, field.id).map((log) => log.date),
  ];
  return harvestHold(protectionLogs, {
    fieldId: field.id,
    day,
    seasonStart: seasonStart(sowingDays, day),
  });
}

interface HarvestHoldNoteProps {
  field: FieldPolygon;
  /** The day the harvest is meant for; blank when there is none. */
  day: string;
  /**
   * Beside the expected harvest, where the day is a plan: what was sprayed since
   * counts too, and the wait is worth saying while it runs, whatever the plan.
   */
  expected?: boolean;
}

/**
 * Whether the treatments on a field let it be harvested on a day. It warns and
 * stops nothing: a harvest that was brought in early still has to be recorded.
 */
export default function HarvestHoldNote({ field, day, expected = false }: HarvestHoldNoteProps) {
  const today = todayIso();
  const { log, until, unknown } = useHarvestHold(field, expected && day < today ? today : day);

  // An expected day from before the treatment is last season's, not a mistake,
  // and one that has gone by no longer matters once the wait has run out.
  const isEarly =
    log !== undefined &&
    day !== "" &&
    until > day &&
    (!expected || (day >= log.date && until > today));
  const isRunning = log !== undefined && (isEarly || (expected && until > today));
  if (!isRunning && unknown.length === 0) return null;

  return (
    <div role="status" className="space-y-1 text-[11px]">
      {isRunning && (
        <p className={isEarly ? "text-rose-600 dark:text-rose-400" : "text-zinc-500 dark:text-zinc-400"}>
          {isEarly && `${t.protection.harvestTooEarly} `}
          {t.protection.holdUntil.replace("{agent}", log.agent).replace("{date}", formatDay(until))}
        </p>
      )}
      {unknown.length > 0 && (
        <p className="text-amber-700 dark:text-amber-400">
          {t.protection.holdUnknown.replace("{n}", String(unknown.length))}
        </p>
      )}
    </div>
  );
}
