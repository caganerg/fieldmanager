"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, TrendingUp } from "lucide-react";
import { t } from "@/lib/translations";
import { formatDay } from "@/lib/utils";
import { formatArea, formatDecares } from "@/lib/irrigation";
import {
  byNewestHarvest,
  cropWithVariety,
  formatWeight,
  formatYield,
  summarizeHarvests,
  varietyYields,
  yieldPerDecare,
  type HarvestDraft,
  type HarvestLog,
} from "@/lib/harvest";
import { type FieldPolygon } from "@/components/Map";
import { useFieldData } from "@/components/FieldDataProvider";
import { AskAssistantButton, FieldSelect, RowDeleteButton, draftFieldId, type DraftProps } from "@/components/RecordControls";
import HarvestEntry from "@/components/HarvestEntry";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

interface HarvestDialogProps extends DraftProps {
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
  draft: proposal,
  onDraftApplied,
}: HarvestDialogProps) {
  const { harvestLogs: logs, setHarvestLogs: setLogs, canEdit } = useFieldData();
  const [fieldId, setFieldId] = useState("");
  // The assistant's draft, held for the entry form of the field it names. The
  // count keys the form, so a second draft for the same field starts it afresh
  // rather than landing on whatever the first left behind.
  const [harvestDraft, setHarvestDraft] = useState<{
    count: number;
    fieldId: string;
    initial: Partial<HarvestDraft>;
  } | null>(null);

  // Each opening aims at whatever field is selected now.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setFieldId(selectedFieldId || fields[0]?.id || "");
  }

  // A draft that named no field waits for one to be picked, and is then its.
  const chooseField = (id: string) => {
    setFieldId(id);
    setHarvestDraft((prev) => (prev?.fieldId === "" ? { ...prev, fieldId: id } : prev));
  };

  // It arrives with the opening and is applied after it, so it wins.
  useEffect(() => {
    if (proposal?.kind !== "harvest") return;
    const target = draftFieldId(proposal, fields);
    const initial: Partial<HarvestDraft> = { mode: proposal.mode };
    if (proposal.date) initial.date = proposal.date;
    if (proposal.crop) initial.crop = proposal.crop;
    if (proposal.areaSqm > 0) initial.area = String(proposal.areaSqm);
    if (proposal.amount > 0) initial.amount = String(proposal.amount);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFieldId(target);
    setHarvestDraft((prev) => ({ count: (prev?.count ?? 0) + 1, fieldId: target, initial }));
    onDraftApplied?.();
  }, [proposal, fields, onDraftApplied]);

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

  const varieties = useMemo(() => varietyYields(logs), [logs]);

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
          <AskAssistantButton topic="harvest" fieldId={fieldId} fields={fields} />

          <div className="space-y-1">
            <Label className="text-xs text-zinc-600 dark:text-zinc-400">{t.logField}</Label>
            <FieldSelect fields={fields} value={fieldId} onChange={chooseField} />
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
                  {(summary.last.crop || summary.last.variety) && ` · ${cropWithVariety(summary.last)}`}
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
            <HarvestEntry
              key={`${field.id}:${harvestDraft?.count ?? 0}`}
              field={field}
              initial={harvestDraft?.fieldId === field.id ? harvestDraft.initial : undefined}
            />
          ) : (
            <p className="p-4 text-center text-[11px] text-rose-600 dark:text-rose-400 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
              {fields.length > 0 ? t.logNeedsPick : t.harvest.needsField}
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
                    onClick={() => chooseField(log.fieldId)}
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
                        {(log.crop || log.variety) && ` · ${cropWithVariety(log)}`}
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

          {varieties.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                {t.harvest.varietyTitle}
              </h4>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {varieties.map((item) => (
                  <div
                    key={`${item.crop}:${item.variety}`}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-zinc-50/50 dark:bg-zinc-900/50 text-xs"
                  >
                    <span className="min-w-0 truncate">
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">{item.variety}</span>
                      {item.crop && <span className="text-zinc-400 ml-2">{item.crop}</span>}
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-zinc-400">
                        {t.harvest.varietyBasis
                          .replace("{harvests}", String(item.harvests))
                          .replace("{fields}", String(item.fields))}
                      </span>
                      <span className="font-medium text-brand-600 dark:text-brand-400">
                        {formatYield(item.yield)}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-zinc-400">{t.harvest.varietyNote}</p>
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
                          {[cropWithVariety(log), formatDecares(log.areaSqm)].filter(Boolean).join(" · ")}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-zinc-500 dark:text-zinc-400">{formatWeight(log.totalKg)}</span>
                        <span className="font-medium text-brand-600 dark:text-brand-400">
                          {value === null ? "—" : formatYield(value)}
                        </span>
                        {canEdit && (
                          <RowDeleteButton label={t.harvest.delete} onClick={() => setLogs((prev) => prev.filter((item) => item.id !== log.id))} />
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
