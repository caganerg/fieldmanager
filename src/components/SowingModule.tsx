"use client";

import { useState } from "react";

import { useFieldData } from "@/components/FieldDataProvider";
import {
  AskAssistantButton,
  FieldSelect,
  FormNeedsField,
  InputField,
  ROW_CLASS,
  RecordList,
  RowDeleteButton,
  RowFigure,
  draftOf,
  useModuleField,
  without,
  type ModuleProps,
} from "@/components/RecordControls";
import SowingEntry, { type SowingDraft } from "@/components/SowingEntry";
import { formatDay, formatDecares, formatSeedKg, formatSeedRate } from "@/lib/format";
import { cropWithVariety, yieldPerDecare } from "@/lib/harvest";
import type { SowingDraftProposal } from "@/lib/record-draft";
import { searchSowings, seedClassLabel, sowingsForField, type SowingLog } from "@/lib/sowing";
import { t } from "@/lib/translations";
import type { FieldPolygon } from "@/lib/workspace";

/** What the draft said; the rest keeps the form's defaults. */
function statedValues(draft: SowingDraftProposal): Partial<SowingDraft> {
  return {
    mode: draft.mode,
    ...(draft.date && { date: draft.date }),
    ...(draft.crop && { crop: draft.crop }),
    ...(draft.variety && { variety: draft.variety }),
    ...(draft.seedClass && { seedClass: draft.seedClass }),
    ...(draft.lotNo && { lotNo: draft.lotNo }),
    ...(draft.areaSqm > 0 && { area: String(draft.areaSqm) }),
    ...(draft.amount > 0 && { amount: String(draft.amount) }),
  };
}

export default function SowingModule(props: ModuleProps) {
  const { sowingLogs, setSowingLogs } = useFieldData();
  const draft = draftOf(props.draft, "sowing");
  const { fields, field, fieldId, chooseField, hasDraft } = useModuleField({ ...props, draft });

  return (
    <>
      <AskAssistantButton topic="sowing" fieldId={fieldId} />
      <FieldSelect value={fieldId} onChange={chooseField} />

      {field ? (
        <SowingEntry
          key={field.id}
          field={field}
          initial={draft && hasDraft ? statedValues(draft) : undefined}
        />
      ) : (
        <FormNeedsField fields={fields} />
      )}

      <RecordList
        title={t.sowing.historyTitle}
        items={sowingsForField(sowingLogs, fieldId)}
        itemKey={(log) => log.id}
        empty={t.sowing.empty}
      >
        {(log) => <SowingRow log={log} onDelete={() => setSowingLogs(without(log.id))} />}
      </RecordList>

      {sowingLogs.length > 0 && <SowingSearch logs={sowingLogs} fields={fields} />}
    </>
  );
}

/** Which fields a lot or a variety went into, across the farm. */
function SowingSearch({ logs, fields }: { logs: SowingLog[]; fields: FieldPolygon[] }) {
  const [query, setQuery] = useState("");
  return (
    <div className="space-y-2">
      <InputField
        type="search"
        label={t.sowing.searchTitle}
        placeholder={t.sowing.searchPlaceholder}
        value={query}
        onChange={setQuery}
      />
      {query.trim() !== "" && (
        <RecordList
          items={findSowings(logs, fields, query)}
          itemKey={(log) => log.id}
          empty={t.sowing.searchEmpty}
        >
          {(log) => <SowingRow log={log} fieldName={log.fieldName || "—"} />}
        </RecordList>
      )}
    </div>
  );
}

/** Searched under the name a field has now, where the record's own is older. */
function findSowings(logs: SowingLog[], fields: FieldPolygon[], query: string): SowingLog[] {
  const names = new Map(fields.map((field) => [field.id, field.name]));
  return searchSowings(
    logs.map((log) => ({ ...log, fieldName: names.get(log.fieldId) ?? log.fieldName })),
    query
  );
}

/** One sowing; `fieldName` is given where the list covers the whole farm. */
function SowingRow({
  log,
  fieldName,
  onDelete,
}: {
  log: SowingLog;
  fieldName?: string;
  onDelete?: () => void;
}) {
  const rate = yieldPerDecare(log.seedKg, log.areaSqm);
  const day = formatDay(log.date);
  const detail = [
    fieldName !== undefined && day,
    seedClassLabel(log.seedClass),
    log.lotNo && t.sowing.lotShort.replace("{lot}", log.lotNo),
    formatDecares(log.areaSqm),
  ];
  return (
    <div className={ROW_CLASS}>
      <div className="min-w-0">
        <div className="truncate">
          <span className="font-semibold text-zinc-800 dark:text-zinc-200">{fieldName ?? (day || "—")}</span>
          <span className="text-zinc-600 dark:text-zinc-300 ml-2">{cropWithVariety(log)}</span>
        </div>
        <div className="text-[11px] text-zinc-400 truncate">{detail.filter(Boolean).join(" · ")}</div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {rate !== null && (
          <span className="flex flex-col items-end">
            <RowFigure>{formatSeedRate(rate)}</RowFigure>
            <span className="text-[11px] text-zinc-400">{formatSeedKg(log.seedKg)}</span>
          </span>
        )}
        {onDelete && <RowDeleteButton label={t.sowing.delete} onClick={onDelete} />}
      </div>
    </div>
  );
}
