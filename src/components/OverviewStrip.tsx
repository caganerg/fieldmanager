"use client";

import { useFieldData } from "@/components/FieldDataProvider";
import type { FieldPolygon } from "@/lib/workspace";
import { formatDayAndMonth, formatDecares } from "@/lib/format";
import { buildOverview } from "@/lib/overview";
import { t } from "@/lib/translations";

function Figure({ label, value, late = false }: { label: string; value: string; late?: boolean }) {
  return (
    <div className="flex items-baseline gap-1.5 whitespace-nowrap">
      <span className="text-zinc-500 dark:text-zinc-400">{label}</span>
      <span
        className={`font-medium ${late ? "text-rose-700 dark:text-rose-400" : "text-zinc-900 dark:text-zinc-100"}`}
      >
        {value}
      </span>
    </div>
  );
}

export default function OverviewStrip({ fields }: { fields: FieldPolygon[] }) {
  const { fields: farm, irrigationLogs, protectionLogs } = useFieldData();
  if (fields.length === 0) return null;

  const overview = buildOverview(fields, irrigationLogs, protectionLogs, {
    wholeFarm: fields.length === farm.length,
  });
  const next = overview.nextIrrigation;

  return (
    <div className="flex h-9 shrink-0 items-center gap-6 overflow-x-auto border-b bg-white px-6 text-xs dark:bg-zinc-900">
      <Figure label={t.overview.parcels} value={String(overview.fieldCount)} />
      <Figure label={t.overview.area} value={formatDecares(overview.totalAreaSqm)} />
      <Figure label={t.overview.plannedTreatments} value={String(overview.plannedTreatments)} />
      {/* Only for a farm that keeps the register: elsewhere it would say 0 for good. */}
      {overview.registryPending > 0 && (
        <Figure
          label={t.overview.registry}
          late={overview.registryOverdue > 0}
          value={
            overview.registryOverdue > 0
              ? t.overview.registryOverdue
                  .replace("{n}", String(overview.registryPending))
                  .replace("{late}", String(overview.registryOverdue))
              : String(overview.registryPending)
          }
        />
      )}
      <Figure
        label={t.overview.nextIrrigation}
        value={next ? `${formatDayAndMonth(next.date)} · ${next.fieldName}` : t.overview.none}
      />
    </div>
  );
}
