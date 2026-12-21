"use client";

import { useMemo } from "react";
import { Trash2, TrendingUp } from "lucide-react";
import { t } from "@/lib/translations";
import { formatDay } from "@/lib/utils";
import {
  cropWithVariety,
  formatWeight,
  formatYield,
  summarizeHarvests,
  yieldPerDecare,
} from "@/lib/harvest";
import { type FieldPolygon } from "@/components/Map";
import { useFieldData } from "@/components/FieldDataProvider";
import HarvestEntry from "@/components/HarvestEntry";

// The panel is narrow and shares its column with the field's form; the module
// dialog has the full history.
const RECENT_LIMIT = 3;

/**
 * The yield section of the side panel, under the expected harvest date: what
 * the field gave last time and on average, and a short form for the next one.
 */
export default function FieldHarvestPanel({ field }: { field: FieldPolygon }) {
  const { harvestLogs, setHarvestLogs, canEdit } = useFieldData();
  const summary = useMemo(() => summarizeHarvests(harvestLogs, field.id), [harvestLogs, field.id]);
  const lastYield = summary.last ? yieldPerDecare(summary.last.totalKg, summary.last.areaSqm) : null;

  return (
    <section className="space-y-3 border-y border-zinc-200 dark:border-zinc-800 py-3">
      <h3 className="text-sm font-medium flex items-center gap-1.5 text-zinc-900 dark:text-zinc-100">
        <TrendingUp className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
        {t.harvest.title}
      </h3>

      {summary.last && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="min-w-0">
            <div className="text-zinc-500 dark:text-zinc-400">{t.harvest.lastYield}</div>
            <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {lastYield === null ? "—" : formatYield(lastYield)}
            </div>
            <div className="text-[11px] text-zinc-400 truncate">
              {formatDay(summary.last.date) || "—"} · {formatWeight(summary.last.totalKg)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-zinc-500 dark:text-zinc-400">{t.harvest.averageYield}</div>
            <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {summary.averageYield === null ? "—" : formatYield(summary.averageYield)}
            </div>
            <div className="text-[11px] text-zinc-400 truncate">
              {t.harvest.harvestCount.replace("{n}", String(summary.logs.length))}
            </div>
          </div>
        </div>
      )}

      <HarvestEntry key={field.id} field={field} compact />

      {summary.logs.length > 0 && (
        <ul className="space-y-1 text-xs">
          {summary.logs.slice(0, RECENT_LIMIT).map((log) => {
            const value = yieldPerDecare(log.totalKg, log.areaSqm);
            return (
              <li key={log.id} className="group flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400 truncate">
                  {formatDay(log.date) || "—"}
                  {(log.crop || log.variety) && ` · ${cropWithVariety(log)}`}
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    {value === null ? "—" : formatYield(value)}
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setHarvestLogs((prev) => prev.filter((item) => item.id !== log.id))}
                      title={t.harvest.delete}
                      aria-label={t.harvest.delete}
                      className="p-0.5 rounded text-zinc-300 dark:text-zinc-600 hover:text-rose-500 dark:hover:text-rose-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
