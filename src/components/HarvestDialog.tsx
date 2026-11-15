"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, MessageSquareText, Trash2, TrendingUp } from "lucide-react";
import { t } from "@/lib/translations";
import { formatDay } from "@/lib/utils";
import { formatArea, formatDecares } from "@/lib/irrigation";
import {
  byNewestHarvest,
  formatWeight,
  formatYield,
  summarizeHarvests,
  yieldPerDecare,
  type HarvestLog,
} from "@/lib/harvest";
import { type FieldPolygon } from "@/components/Map";
import { useFieldData } from "@/components/FieldDataProvider";
import HarvestEntry from "@/components/HarvestEntry";
import { useAssistant } from "@/components/AssistantProvider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

const SELECT_CLASS =
  "w-full text-xs rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 py-1.5 text-zinc-800 dark:text-zinc-200 outline-none disabled:opacity-60";

interface HarvestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: FieldPolygon[];
  selectedFieldId: string | null;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 px-2 py-1.5 min-w-0">
      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">{label}</div>
      <div className="text-sm font-bold text-zinc-800 dark:text-zinc-100 truncate">{value}</div>
      {hint && <div className="text-[10px] text-zinc-400 truncate">{hint}</div>}
    </div>
  );
}

export default function HarvestDialog({
  open,
  onOpenChange,
  fields,
  selectedFieldId,
}: HarvestDialogProps) {
  const { harvestLogs: logs, setHarvestLogs: setLogs, canEdit } = useFieldData();
  const { openAssistant } = useAssistant();
  const [fieldId, setFieldId] = useState("");

  // Each opening aims at whatever field is selected now.
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFieldId(selectedFieldId || fields[0]?.id || "");
  }, [open, selectedFieldId, fields]);

  const field = fields.find((item) => item.id === fieldId);
  const summary = useMemo(() => summarizeHarvests(logs, fieldId), [logs, fieldId]);
  const lastYield = summary.last ? yieldPerDecare(summary.last.totalKg, summary.last.areaSqm) : null;

  // The newest harvest of every field still on the map, best yield first.
  const farm = useMemo(() => {
    const onMap = new Set(fields.map((item) => item.id));
    const newest = new Map<string, HarvestLog>();
    for (const log of [...logs].sort(byNewestHarvest)) {
      if (onMap.has(log.fieldId) && !newest.has(log.fieldId)) newest.set(log.fieldId, log);
    }
    return [...newest.values()]
      .map((log) => ({ log, value: yieldPerDecare(log.totalKg, log.areaSqm) }))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  }, [logs, fields]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-brand-600 dark:text-brand-400">
            <TrendingUp className="w-5 h-5" />
            {t.featureYield}
          </DialogTitle>
          <DialogDescription>{t.featureYieldDesc}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* The same assistant the tool bar opens, pointed at this field's
              harvests and what went into the field before them. */}
          <button
            type="button"
            onClick={() =>
              openAssistant({ topic: "harvest", fieldId, fieldName: field?.name ?? "" })
            }
            className="w-full flex items-center justify-center gap-1.5 text-[11px] font-medium py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-900/60 bg-zinc-50/60 dark:bg-zinc-950/30 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-950/60 transition-colors cursor-pointer"
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            {t.assistant.ask}
          </button>

          <div className="space-y-1">
            <Label className="text-xs text-zinc-600 dark:text-zinc-400">{t.logField}</Label>
            <select
              className={SELECT_CLASS}
              value={fieldId}
              disabled={fields.length === 0}
              onChange={(event) => setFieldId(event.target.value)}
            >
              {fields.length > 0 ? (
                fields.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))
              ) : (
                <option value="">{t.logNoFields}</option>
              )}
            </select>
          </div>

          {summary.last && (
            <div className="p-3 rounded-xl border border-brand-100 dark:border-brand-900/50 bg-brand-50/60 dark:bg-brand-950/30">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-bold uppercase tracking-wide text-brand-800 dark:text-brand-300">
                  {t.harvest.lastTitle}
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                  <CalendarClock className="w-3 h-3" />
                  {formatDay(summary.last.date) || "—"}
                  {summary.last.crop && ` · ${summary.last.crop}`}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Stat
                  label={t.harvest.lastYield}
                  value={lastYield === null ? "—" : formatYield(lastYield)}
                  hint={formatWeight(summary.last.totalKg)}
                />
                <Stat
                  label={t.harvest.area}
                  value={formatDecares(summary.last.areaSqm)}
                  hint={formatArea(summary.last.areaSqm)}
                />
                <Stat
                  label={t.harvest.averageYield}
                  value={summary.averageYield === null ? "—" : formatYield(summary.averageYield)}
                  hint={t.harvest.harvestCount.replace("{n}", String(summary.logs.length))}
                />
                <Stat label={t.harvest.totalHarvested} value={formatWeight(summary.totalKg)} />
              </div>
            </div>
          )}

          {field ? (
            <HarvestEntry key={field.id} field={field} />
          ) : (
            <p className="p-4 text-center text-[11px] text-rose-600 dark:text-rose-400 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
              {t.harvest.needsField}
            </p>
          )}

          {farm.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                {t.harvest.farmTitle}
              </h4>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {farm.map(({ log, value }) => (
                  <button
                    key={log.fieldId}
                    type="button"
                    onClick={() => setFieldId(log.fieldId)}
                    className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-lg border text-xs text-left cursor-pointer ${
                      log.fieldId === fieldId
                        ? "border-brand-300 dark:border-brand-700 bg-brand-50/60 dark:bg-brand-950/30"
                        : "bg-zinc-50/50 dark:bg-zinc-900/50 hover:border-zinc-300 dark:hover:border-zinc-700"
                    }`}
                  >
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                      {fields.find((item) => item.id === log.fieldId)?.name ?? log.fieldName}
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-zinc-400">
                        {formatDay(log.date)}
                        {log.crop && ` · ${log.crop}`}
                      </span>
                      <span className="font-medium text-brand-600 dark:text-brand-400">
                        {value === null ? "—" : formatYield(value)}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
              {t.harvest.historyTitle}
            </h4>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {summary.logs.length === 0 ? (
                <div className="p-4 text-center text-xs text-zinc-400 bg-zinc-50/50 dark:bg-zinc-900/50 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
                  {t.harvest.empty}
                </div>
              ) : (
                summary.logs.map((log) => {
                  const value = yieldPerDecare(log.totalKg, log.areaSqm);
                  return (
                    <div
                      key={log.id}
                      className="group flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-zinc-50/50 dark:bg-zinc-900/50 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                          {formatDay(log.date) || "—"}
                        </span>
                        <span className="text-zinc-400 ml-2 truncate">
                          {[log.crop, formatDecares(log.areaSqm)].filter(Boolean).join(" · ")}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-zinc-500 dark:text-zinc-400">{formatWeight(log.totalKg)}</span>
                        <span className="font-medium text-brand-600 dark:text-brand-400">
                          {value === null ? "—" : formatYield(value)}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setLogs((prev) => prev.filter((item) => item.id !== log.id))}
                            title={t.harvest.delete}
                            aria-label={t.harvest.delete}
                            className="p-1 rounded-md text-zinc-300 dark:text-zinc-600 hover:text-rose-500 dark:hover:text-rose-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
