"use client";

import { useState } from "react";
import { CalendarClock, CalendarDays, Check } from "lucide-react";

import { useFieldData } from "@/components/FieldDataProvider";
import {
  AskAssistantButton,
  Badge,
  FieldSelect,
  InputField,
  RecordForm,
  RecordList,
  RowDeleteButton,
  SelectField,
  SummaryCard,
  draftOf,
  missingField,
  openingFieldId,
  without,
  type FormMessage,
  type ModuleProps,
} from "@/components/RecordControls";
import { formatDay } from "@/lib/format";
import {
  PROTECTION_METHODS,
  PROTECTION_STATUSES,
  agentLabel,
  agentPlaceholder,
  createDraft,
  dateLabel,
  dosePlaceholder,
  methodBadgeClass,
  methodLabel,
  splitByStatus,
  statusLabel,
  treatmentsForField,
  type ProtectionDraft,
  type ProtectionLog,
  type ProtectionMethod,
} from "@/lib/protection";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import type { FieldPolygon } from "@/lib/workspace";

/**
 * A state or method the assistant's draft did not give keeps the form's:
 * applied and chemical, the fallbacks the sanitiser uses and for its reasons.
 */
function openingDraft(fields: FieldPolygon[], { selectedFieldId, draft }: ModuleProps): ProtectionDraft {
  const proposal = draftOf(draft, "protection");
  const fresh = createDraft(openingFieldId(fields, selectedFieldId, proposal));
  if (!proposal) return fresh;
  return {
    ...fresh,
    date: proposal.date || fresh.date,
    status: proposal.status ?? fresh.status,
    method: proposal.method ?? fresh.method,
    agent: proposal.agent,
    target: proposal.target,
    dose: proposal.dose,
    notes: proposal.notes,
  };
}

export default function ProtectionModule(props: ModuleProps) {
  const { fields, protectionLogs, setProtectionLogs, canEdit } = useFieldData();
  const [draft, setDraft] = useState(() => openingDraft(fields, props));
  const [message, setMessage] = useState<FormMessage>(null);

  const edit = (changes: Partial<ProtectionDraft>) => {
    setDraft({ ...draft, ...changes });
    setMessage(null);
  };

  const { planned, applied } = splitByStatus(treatmentsForField(protectionLogs, draft.fieldId));

  const handleSave = () => {
    const field = fields.find((item) => item.id === draft.fieldId);
    if (!field) {
      setMessage({ kind: "error", text: missingField(fields) });
      return;
    }
    // A record that does not say what was applied answers nothing later, and
    // it is the one field with no sensible default.
    if (draft.agent.trim() === "") {
      setMessage({ kind: "error", text: t.protection.needsAgent });
      return;
    }
    const log: ProtectionLog = {
      ...draft,
      agent: draft.agent.trim(),
      target: draft.target.trim(),
      dose: draft.dose.trim(),
      notes: draft.notes.trim(),
      id: createId(),
      fieldName: field.name,
    };
    setProtectionLogs((prev) => [log, ...prev]);
    // Keep the field, the method, the state and the day — a second treatment
    // entered in the same sitting is usually the same kind on the same parcel —
    // and clear the rest.
    edit({ agent: "", target: "", dose: "", notes: "" });
  };

  /**
   * Carrying out a plan changes only whether it has happened. The date is left
   * as the grower entered it rather than moved to today: it is a day they chose
   * and most plans are carried out on it, so rewriting it would lose what they
   * said in exchange for a guess.
   */
  const markApplied = (id: string) =>
    setProtectionLogs((prev) =>
      prev.map((log) => (log.id === id ? { ...log, status: "applied" } : log))
    );
  const remove = (id: string) => setProtectionLogs(without(id));

  return (
    <>
      <AskAssistantButton topic="protection" fieldId={draft.fieldId} />

      {/* The next thing due on this field, which is the one a plan exists to be
          looked at for, and then what was last done to it. */}
      {planned.length > 0 && (
        <SummaryCard
          title={t.protection.nextPlanned}
          icon={CalendarClock}
          aside={formatDay(planned[0].date) || "—"}
        >
          <Treatment log={planned[0]} large />
        </SummaryCard>
      )}
      {applied.length > 0 && (
        <SummaryCard
          title={t.protection.lastTitle}
          aside={
            <span className="flex items-center gap-1">
              <CalendarDays className="w-3 h-3" />
              {formatDay(applied[0].date) || "—"}
            </span>
          }
        >
          <Treatment log={applied[0]} large />
          <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
            <Count label={t.protection.totalTreatments} value={applied.length} />
            <Count
              label={t.protection.biologicalShare}
              value={applied.filter((log) => log.method === "biological").length}
            />
            <Count label={t.protection.plannedCount} value={planned.length} />
          </div>
        </SummaryCard>
      )}

      <RecordForm
        title={t.protection.addTitle}
        saveLabel={t.protection.save}
        message={fields.length === 0 ? { kind: "error", text: t.logNeedsField } : message}
        canSave={fields.length > 0}
        onSave={handleSave}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <FieldSelect value={draft.fieldId} onChange={(fieldId) => edit({ fieldId })} />
          <SelectField
            label={t.protection.method}
            value={draft.method}
            onChange={(method) => edit({ method: method as ProtectionMethod })}
          >
            {PROTECTION_METHODS.map((method) => (
              <option key={method} value={method}>
                {methodLabel(method)}
              </option>
            ))}
          </SelectField>
          {/* The date means the day it was done or the day it is due, which is
              what the state decides — so the label follows it. */}
          <InputField
            type="date"
            label={dateLabel(draft.status)}
            value={draft.date}
            onChange={(date) => edit({ date })}
          />
        </div>

        <div role="group" aria-label={t.protection.status} className="space-y-1">
          <span className="block text-xs font-medium leading-none text-zinc-600 dark:text-zinc-400">
            {t.protection.status}
          </span>
          <div className="flex gap-2">
            {PROTECTION_STATUSES.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => edit({ status })}
                aria-pressed={draft.status === status}
                className={`flex-1 text-xs py-1.5 rounded-md border transition-colors cursor-pointer ${
                  draft.status === status
                    ? "border-brand-400 bg-brand-50 text-brand-700 dark:border-brand-700 dark:bg-brand-950/50 dark:text-brand-300 font-medium"
                    : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700"
                }`}
              >
                {statusLabel(status)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* The label follows the method: the same answer is a product name for
              a spray and a species for a release. */}
          <InputField
            label={agentLabel(draft.method)}
            placeholder={agentPlaceholder(draft.method)}
            value={draft.agent}
            onChange={(agent) => edit({ agent })}
          />
          <InputField
            label={t.protection.target}
            placeholder={t.protection.targetPlaceholder}
            value={draft.target}
            onChange={(target) => edit({ target })}
          />
          <InputField
            label={t.protection.dose}
            placeholder={dosePlaceholder(draft.method)}
            value={draft.dose}
            onChange={(dose) => edit({ dose })}
          />
        </div>
        <InputField
          label={t.protection.notes}
          placeholder={t.protection.notesPlaceholder}
          value={draft.notes}
          onChange={(notes) => edit({ notes })}
        />
      </RecordForm>

      {/* The two states, each as its own list. A plan and a record of what was
          done are read for different things, and one mixed list ordered either
          way buries half of itself. */}
      <RecordList
        title={countedTitle(t.protection.plannedTitle, planned)}
        items={planned}
        itemKey={(log) => log.id}
        empty={t.protection.emptyPlanned}
      >
        {(log) => (
          <TreatmentRow log={log} onDelete={remove} onMarkApplied={canEdit ? markApplied : undefined} />
        )}
      </RecordList>
      <RecordList
        title={countedTitle(t.protection.appliedTitle, applied)}
        items={applied}
        itemKey={(log) => log.id}
        empty={t.protection.emptyApplied}
      >
        {(log) => <TreatmentRow log={log} onDelete={remove} />}
      </RecordList>
    </>
  );
}

function countedTitle(title: string, logs: ProtectionLog[]): string {
  return logs.length > 0 ? `${title} (${logs.length})` : title;
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <span>
      {label}: <strong className="text-zinc-700 dark:text-zinc-200">{value}</strong>
    </span>
  );
}

/** How, what and against what. */
function Treatment({ log, large = false }: { log: ProtectionLog; large?: boolean }) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <Badge className={methodBadgeClass(log.method)}>{methodLabel(log.method)}</Badge>
      <span
        className={
          large
            ? "text-sm font-bold text-zinc-800 dark:text-zinc-100"
            : "font-semibold text-zinc-800 dark:text-zinc-200"
        }
      >
        {log.agent}
      </span>
      {log.target && <span className="text-zinc-500 dark:text-zinc-400">→ {log.target}</span>}
    </div>
  );
}

/** Only a planned treatment has the button that carries it out. */
function TreatmentRow({
  log,
  onDelete,
  onMarkApplied,
}: {
  log: ProtectionLog;
  onDelete: (id: string) => void;
  onMarkApplied?: (id: string) => void;
}) {
  return (
    <div className="group flex items-start justify-between gap-2 p-2.5 rounded-lg border bg-zinc-50/50 dark:bg-zinc-900/50 text-xs">
      <div className="min-w-0 space-y-1">
        <Treatment log={log} />
        {log.notes && <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{log.notes}</p>}
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {log.dose && <span className="font-medium text-zinc-700 dark:text-zinc-200">{log.dose}</span>}
        <span className="text-zinc-400">{formatDay(log.date) || "—"}</span>
        {onMarkApplied && (
          <button
            type="button"
            onClick={() => onMarkApplied(log.id)}
            title={t.protection.markApplied}
            aria-label={t.protection.markApplied}
            className="p-1 rounded-md text-zinc-300 dark:text-zinc-600 hover:text-brand-600 dark:hover:text-brand-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
        )}
        <RowDeleteButton label={t.protection.delete} onClick={() => onDelete(log.id)} />
      </div>
    </div>
  );
}
