"use client";

import { CalendarClock } from "lucide-react";

import { useFieldData } from "@/components/FieldDataProvider";
import HarvestEntry from "@/components/HarvestEntry";
import {
  AskAssistantButton,
  FieldSelect,
  FormNeedsField,
  RecordList,
  RecordRow,
  RowDeleteButton,
  RowFigure,
  STAT_GRID,
  Stat,
  SummaryCard,
  draftOf,
  useModuleField,
  without,
  type ModuleProps,
} from "@/components/RecordControls";
import { formatArea, formatDay, formatDecares, formatWeight, formatYield } from "@/lib/format";
import {
  byNewestHarvest,
  cropWithVariety,
  summarizeHarvests,
  varietyYields,
  yieldPerDecare,
  type FieldHarvestSummary,
  type HarvestDraft,
  type HarvestLog,
} from "@/lib/harvest";
import type { HarvestDraftProposal } from "@/lib/record-draft";
import { t } from "@/lib/translations";
import type { FieldPolygon } from "@/lib/workspace";

/** What the draft said; the rest keeps the form's defaults. */
function statedValues(draft: HarvestDraftProposal): Partial<HarvestDraft> {
  return {
    mode: draft.mode,
    ...(draft.date && { date: draft.date }),
    ...(draft.crop && { crop: draft.crop }),
    ...(draft.areaSqm > 0 && { area: String(draft.areaSqm) }),
    ...(draft.amount > 0 && { amount: String(draft.amount) }),
  };
}

function yieldText(log: HarvestLog): string {
  const value = yieldPerDecare(log.totalKg, log.areaSqm);
  return value === null ? "—" : formatYield(value);
}

/** The newest harvest of every field still on the map, best yield first. */
function latestByField(logs: HarvestLog[], fields: FieldPolygon[]) {
  const names = new Map(fields.map((field) => [field.id, field.name]));
  const newest = new Map<string, HarvestLog>();
  for (const log of logs) {
    if (!names.has(log.fieldId)) continue;
    const current = newest.get(log.fieldId);
    if (!current || byNewestHarvest(log, current) < 0) newest.set(log.fieldId, log);
  }
  return [...newest.values()]
    .map((log) => ({
      log,
      name: names.get(log.fieldId) || log.fieldName,
      value: yieldPerDecare(log.totalKg, log.areaSqm) ?? 0,
    }))
    .sort((a, b) => b.value - a.value);
}

export default function HarvestModule(props: ModuleProps) {
  const { harvestLogs, setHarvestLogs } = useFieldData();
  const draft = draftOf(props.draft, "harvest");
  const { fields, field, fieldId, chooseField, hasDraft } = useModuleField({ ...props, draft });

  const summary = summarizeHarvests(harvestLogs, fieldId);
  const farm = latestByField(harvestLogs, fields);
  const varieties = varietyYields(harvestLogs);

  return (
    <>
      <AskAssistantButton topic="harvest" fieldId={fieldId} />
      <FieldSelect value={fieldId} onChange={chooseField} />
      <Standing summary={summary} />

      {field ? (
        <HarvestEntry
          key={field.id}
          field={field}
          initial={draft && hasDraft ? statedValues(draft) : undefined}
        />
      ) : (
        <FormNeedsField fields={fields} />
      )}

      {farm.length > 0 && (
        <RecordList
          title={t.harvest.farmTitle}
          height="short"
          items={farm}
          itemKey={({ log }) => log.fieldId}
        >
          {({ log, name }) => (
            <button
              type="button"
              onClick={() => chooseField(log.fieldId)}
              className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-lg border text-xs text-left cursor-pointer ${
                log.fieldId === fieldId
                  ? "border-brand-300 dark:border-brand-700 bg-brand-50/60 dark:bg-brand-950/30"
                  : "bg-zinc-50/50 dark:bg-zinc-900/50 hover:border-zinc-300 dark:hover:border-zinc-700"
              }`}
            >
              <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">{name}</span>
              <span className="flex items-center gap-2 shrink-0">
                <span className="text-zinc-400">
                  {[formatDay(log.date), cropWithVariety(log)].filter(Boolean).join(" · ")}
                </span>
                <RowFigure>{yieldText(log)}</RowFigure>
              </span>
            </button>
          )}
        </RecordList>
      )}

      {varieties.length > 0 && (
        <RecordList
          title={t.harvest.varietyTitle}
          height="short"
          items={varieties}
          itemKey={(item) => `${item.crop}:${item.variety}`}
          footnote={t.harvest.varietyNote}
        >
          {(item) => (
            <RecordRow title={item.variety} detail={item.crop}>
              <span className="text-zinc-400">
                {t.harvest.varietyBasis
                  .replace("{harvests}", String(item.harvests))
                  .replace("{fields}", String(item.fields))}
              </span>
              <RowFigure>{formatYield(item.yield)}</RowFigure>
            </RecordRow>
          )}
        </RecordList>
      )}

      <RecordList
        title={t.harvest.historyTitle}
        items={summary.logs}
        itemKey={(log) => log.id}
        empty={t.harvest.empty}
      >
        {(log) => (
          <RecordRow
            title={formatDay(log.date) || "—"}
            detail={[cropWithVariety(log), formatDecares(log.areaSqm)].filter(Boolean).join(" · ")}
          >
            <span className="text-zinc-500 dark:text-zinc-400">{formatWeight(log.totalKg)}</span>
            <RowFigure>{yieldText(log)}</RowFigure>
            <RowDeleteButton label={t.harvest.delete} onClick={() => setHarvestLogs(without(log.id))} />
          </RecordRow>
        )}
      </RecordList>
    </>
  );
}

function Standing({ summary: { last, logs, totalKg, averageYield } }: { summary: FieldHarvestSummary }) {
  if (!last) return null;
  return (
    <SummaryCard
      title={t.harvest.lastTitle}
      aside={
        <span className="flex items-center gap-1">
          <CalendarClock className="w-3 h-3" />
          {[formatDay(last.date) || "—", cropWithVariety(last)].filter(Boolean).join(" · ")}
        </span>
      }
    >
      <div className={STAT_GRID}>
        <Stat label={t.harvest.lastYield} value={yieldText(last)} hint={formatWeight(last.totalKg)} />
        <Stat
          label={t.harvest.area}
          value={formatDecares(last.areaSqm)}
          hint={formatArea(last.areaSqm)}
        />
        <Stat
          label={t.harvest.averageYield}
          value={averageYield === null ? "—" : formatYield(averageYield)}
          hint={t.harvest.harvestCount.replace("{n}", String(logs.length))}
        />
        <Stat label={t.harvest.totalHarvested} value={formatWeight(totalKg)} />
      </div>
    </SummaryCard>
  );
}
