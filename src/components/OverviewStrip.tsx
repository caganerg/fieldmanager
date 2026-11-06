"use client";

import { useFieldData } from "@/components/FieldDataProvider";
import { type FieldPolygon } from "@/components/Map";
import { formatDecares } from "@/lib/irrigation";
import { buildOverview } from "@/lib/overview";
import { t } from "@/lib/translations";

const dayFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-1.5 whitespace-nowrap">
      <span className="text-zinc-500 dark:text-zinc-400">{label}</span>
      <span className="font-medium text-zinc-900 dark:text-zinc-100">{value}</span>
    </div>
  );
}

export default function OverviewStrip({ fields }: { fields: FieldPolygon[] }) {
  const { irrigationLogs, protectionLogs } = useFieldData();
  if (fields.length === 0) return null;

  const overview = buildOverview(fields, irrigationLogs, protectionLogs);
  const next = overview.nextIrrigation;

  return (
    <div className="flex h-9 shrink-0 items-center gap-6 overflow-x-auto border-b bg-white px-6 text-xs dark:bg-zinc-900">
      <Figure label={t.overview.parcels} value={String(overview.fieldCount)} />
      <Figure label={t.overview.area} value={formatDecares(overview.totalAreaSqm)} />
      <Figure label={t.overview.plannedTreatments} value={String(overview.plannedTreatments)} />
      <Figure
        label={t.overview.nextIrrigation}
        value={next ? `${dayFormat.format(new Date(next.date))} · ${next.fieldName}` : t.overview.none}
      />
    </div>
  );
}
