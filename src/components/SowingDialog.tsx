"use client";

import { useEffect, useMemo, useState } from "react";
import { Sprout } from "lucide-react";
import { t } from "@/lib/translations";
import { formatDay } from "@/lib/utils";
import { formatDecares } from "@/lib/irrigation";
import { cropWithVariety, yieldPerDecare } from "@/lib/harvest";
import {
  formatSeedKg,
  formatSeedRate,
  searchSowings,
  seedClassLabel,
  sowingsForField,
  type SowingLog,
} from "@/lib/sowing";
import { type FieldPolygon } from "@/components/Map";
import { useFieldData } from "@/components/FieldDataProvider";
import { AskAssistantButton, FieldSelect, RowDeleteButton, draftFieldId, type DraftProps } from "@/components/RecordControls";
import SowingEntry, { type SowingDraft } from "@/components/SowingEntry";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface SowingDialogProps extends DraftProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: FieldPolygon[];
  selectedFieldId: string | null;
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
  const detail = [
    seedClassLabel(log.seedClass),
    log.lotNo && t.sowing.lotShort.replace("{lot}", log.lotNo),
    formatDecares(log.areaSqm),
  ].filter(Boolean);
  return (
    <div className="group flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-zinc-50/50 dark:bg-zinc-900/50 text-xs">
      <div className="min-w-0">
        <div className="truncate">
          <span className="font-semibold text-zinc-800 dark:text-zinc-200">
            {fieldName ?? (formatDay(log.date) || "—")}
          </span>
          <span className="text-zinc-600 dark:text-zinc-300 ml-2">{cropWithVariety(log)}</span>
        </div>
        <div className="text-[11px] text-zinc-400 truncate">
          {(fieldName === undefined ? detail : [formatDay(log.date), ...detail]).join(" · ")}
        </div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {rate !== null && (
          <span className="text-right">
            <span className="block font-medium text-brand-600 dark:text-brand-400">{formatSeedRate(rate)}</span>
            <span className="block text-[11px] text-zinc-400">{formatSeedKg(log.seedKg)}</span>
          </span>
        )}
        {onDelete && <RowDeleteButton label={t.sowing.delete} onClick={onDelete} />}
      </div>
    </div>
  );
}

const EMPTY_CLASS =
  "p-4 text-center text-xs text-zinc-400 bg-zinc-50/50 dark:bg-zinc-900/50 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800";

export default function SowingDialog({
  open,
  onOpenChange,
  fields,
  selectedFieldId,
  draft: proposal,
  onDraftApplied,
}: SowingDialogProps) {
  const { sowingLogs: logs, setSowingLogs: setLogs, canEdit } = useFieldData();
  const [chosenId, setChosenId] = useState("");
  const [query, setQuery] = useState("");
  // The form on screen: each opening and each draft starts a new one, which is
  // what the count keys. `initial` belongs to the field the draft named.
  const [entry, setEntry] = useState<{
    count: number;
    fieldId: string;
    initial?: Partial<SowingDraft>;
  }>({ count: 0, fieldId: "" });

  // Aimed at the selected field once per opening, and not again when `fields`
  // changes: saving a sowing changes the field too, and following that would
  // take the dialog off the field somebody picked here.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setChosenId(selectedFieldId || fields[0]?.id || "");
      setQuery("");
      setEntry((prev) => ({ count: prev.count + 1, fieldId: "" }));
    }
  }

  // A draft that named no field waits for one to be picked, and is then its.
  const chooseField = (id: string) => {
    setChosenId(id);
    setEntry((prev) => (prev.initial && prev.fieldId === "" ? { ...prev, fieldId: id } : prev));
  };

  // The assistant's draft; it arrives with the opening and is applied after it.
  useEffect(() => {
    if (proposal?.kind !== "sowing") return;
    const target = draftFieldId(proposal, fields);
    const initial: Partial<SowingDraft> = { mode: proposal.mode };
    if (proposal.date) initial.date = proposal.date;
    if (proposal.crop) initial.crop = proposal.crop;
    if (proposal.variety) initial.variety = proposal.variety;
    if (proposal.seedClass) initial.seedClass = proposal.seedClass;
    if (proposal.lotNo) initial.lotNo = proposal.lotNo;
    if (proposal.areaSqm > 0) initial.area = String(proposal.areaSqm);
    if (proposal.amount > 0) initial.amount = String(proposal.amount);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChosenId(target);
    setEntry((prev) => ({ count: prev.count + 1, fieldId: target, initial }));
    onDraftApplied?.();
  }, [proposal, fields, onDraftApplied]);

  const field = fields.find((item) => item.id === chosenId);
  const fieldId = field?.id ?? "";
  const history = useMemo(() => sowingsForField(logs, fieldId), [logs, fieldId]);

  // Searched under the name a field has now as well as the one on the record.
  const found = useMemo(() => {
    const names = new Map(fields.map((item) => [item.id, item.name]));
    return searchSowings(
      logs.map((log) => ({ ...log, fieldName: names.get(log.fieldId) ?? log.fieldName })),
      query
    );
  }, [logs, fields, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-brand-600 dark:text-brand-400">
            <Sprout className="w-5 h-5" />
            {t.featureSowing}
          </DialogTitle>
          <DialogDescription>{t.featureSowingDesc}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <AskAssistantButton topic="sowing" fieldId={fieldId} fields={fields} />

          <div className="space-y-1">
            <Label className="text-xs text-zinc-600 dark:text-zinc-400">{t.logField}</Label>
            <FieldSelect fields={fields} value={fieldId} onChange={chooseField} />
          </div>

          {field ? (
            <SowingEntry
              key={`${field.id}:${entry.count}`}
              field={field}
              initial={entry.fieldId === field.id ? entry.initial : undefined}
            />
          ) : (
            <p className="p-4 text-center text-[11px] text-rose-600 dark:text-rose-400 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
              {fields.length > 0 ? t.logNeedsPick : t.sowing.needsField}
            </p>
          )}

          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
              {t.sowing.historyTitle}
            </h4>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {history.length === 0 ? (
                <div className={EMPTY_CLASS}>{t.sowing.empty}</div>
              ) : (
                history.map((log) => (
                  <SowingRow
                    key={log.id}
                    log={log}
                    onDelete={
                      canEdit
                        ? () => setLogs((prev) => prev.filter((item) => item.id !== log.id))
                        : undefined
                    }
                  />
                ))
              )}
            </div>
          </div>

          {/* Which fields a lot or a variety went into, across the farm. */}
          {logs.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                {t.sowing.searchTitle}
              </h4>
              <Input
                type="search"
                className="h-8 text-xs bg-white dark:bg-zinc-900"
                aria-label={t.sowing.searchTitle}
                placeholder={t.sowing.searchPlaceholder}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query.trim() !== "" && (
                <div className="space-y-1.5 max-h-64 overflow-y-auto">
                  {found.length === 0 ? (
                    <div className={EMPTY_CLASS}>{t.sowing.searchEmpty}</div>
                  ) : (
                    found.map((log) => <SowingRow key={log.id} log={log} fieldName={log.fieldName || "—"} />)
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
