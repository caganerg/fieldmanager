"use client";

import { useState, type FormEvent } from "react";
import { CalendarClock, CalendarDays, Check, History, Pencil } from "lucide-react";

import { useFieldData } from "@/components/FieldDataProvider";
import {
  AskAssistantButton,
  Badge,
  FieldSelect,
  InputField,
  LinkButton,
  NumberField,
  RecordForm,
  RecordList,
  RecordRow,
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
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/format";
import { dueBadgeClass, dueStatus } from "@/lib/irrigation";
import {
  MAX_WAIT_DAYS,
  PROTECTION_METHODS,
  PROTECTION_STATUSES,
  REGISTRY_RULE,
  REGISTRY_STATES,
  agentLabel,
  agentPlaceholder,
  carriedOutDay,
  clearDay,
  createDraft,
  dateLabel,
  defaultRegistry,
  dosePlaceholder,
  isImpossibleDay,
  lastWaitDays,
  methodBadgeClass,
  methodLabel,
  pendingRegistry,
  registryDeadline,
  splitByStatus,
  statusLabel,
  treatmentsForField,
  typedWaitDays,
  type ProtectionDraft,
  type ProtectionLog,
  type ProtectionMethod,
  type RegistryState,
} from "@/lib/protection";
import { dayOf, todayIso } from "@/lib/records";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import type { FieldPolygon } from "@/lib/workspace";

function cropOf(fields: FieldPolygon[], fieldId: string): string {
  return fields.find((field) => field.id === fieldId)?.cropType ?? "";
}

/**
 * A state or method the assistant's draft did not give keeps the form's:
 * applied and chemical, the fallbacks the sanitiser uses and for its reasons.
 * The wait before harvest is not something it can propose: that is on the label.
 */
function openingDraft(fields: FieldPolygon[], { selectedFieldId, draft }: ModuleProps): ProtectionDraft {
  const proposal = draftOf(draft, "protection");
  const fieldId = openingFieldId(fields, selectedFieldId, proposal);
  const fresh = createDraft(fieldId, cropOf(fields, fieldId));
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
  const [editing, setEditing] = useState<{ id: string; apply: boolean } | null>(null);

  const edit = (changes: Partial<ProtectionDraft>) => {
    setDraft({ ...draft, ...changes });
    setMessage(null);
  };

  const { planned, applied } = splitByStatus(treatmentsForField(protectionLogs, draft.fieldId));
  const pending = pendingRegistry(protectionLogs);
  const fieldNames = new Map(fields.map((field) => [field.id, field.name]));

  const registry = draft.registry ?? defaultRegistry(protectionLogs, draft);
  const waitDays = typedWaitDays(draft.wait);
  const harvestDay = dayOf(fields.find((field) => field.id === draft.fieldId)?.harvestDate);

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
    // The wait and the register's days are counted from the day it was done.
    if (draft.status === "applied" && isImpossibleDay(draft.date, todayIso())) {
      setMessage({ kind: "error", text: t.protection.futureApplied });
      return;
    }
    const log: ProtectionLog = {
      id: createId(),
      fieldId: field.id,
      fieldName: field.name,
      status: draft.status,
      date: draft.date,
      method: draft.method,
      agent: draft.agent.trim(),
      target: draft.target.trim(),
      dose: draft.dose.trim(),
      notes: draft.notes.trim(),
      crop: draft.crop.trim(),
      applicator: draft.applicator.trim(),
      waitDays,
      registry,
    };
    setProtectionLogs((prev) => [log, ...prev]);
    // Keep the field, the crop, the method, the state, the day and the person —
    // a second treatment entered in the same sitting is usually the same kind on
    // the same parcel — and clear the rest.
    edit({ agent: "", target: "", dose: "", notes: "", wait: "", registry: null });
  };

  // The list itself when nothing would change, or saving a row as it was would
  // be an undo step and a save.
  const change = (id: string, changes: Partial<ProtectionLog>) =>
    setProtectionLogs((prev) => {
      const log = prev.find((item) => item.id === id);
      const keys = Object.keys(changes) as (keyof ProtectionLog)[];
      if (!log || keys.every((key) => log[key] === changes[key])) return prev;
      return prev.map((item) => (item === log ? { ...log, ...changes } : item));
    });

  // The wait and the register were said for the crop of the field before.
  const chooseField = (fieldId: string) => {
    const crop = cropOf(fields, fieldId);
    edit({ fieldId, crop, ...(crop !== draft.crop && { wait: "", registry: null }) });
    setEditing(null);
  };
  const remove = (id: string) => setProtectionLogs(without(id));

  const row = (log: ProtectionLog) =>
    editing?.id === log.id ? (
      <TreatmentEditor
        log={log}
        // Somebody else may have carried the plan out while this was open.
        apply={editing.apply && log.status === "planned"}
        onSave={(changes) => {
          change(log.id, changes);
          setEditing(null);
        }}
        onCancel={() => setEditing(null)}
      />
    ) : (
      <TreatmentRow
        log={log}
        onDelete={remove}
        onEdit={canEdit ? (apply) => setEditing({ id: log.id, apply }) : undefined}
      />
    );

  return (
    <>
      <AskAssistantButton topic="protection" fieldId={draft.fieldId} />

      {/* The whole farm's, whichever field the form is on: the days run out on
          every one of them. */}
      {pending.length > 0 && (
        <RecordList
          title={countedTitle(t.protection.registryTitle, pending)}
          height="short"
          items={pending}
          itemKey={(log) => log.id}
          footnote={t.protection.registryNote
            .replace("{n}", String(REGISTRY_RULE.days))
            .replace("{source}", REGISTRY_RULE.source)}
        >
          {(log) => (
            <RecordRow
              title={fieldNames.get(log.fieldId) || log.fieldName}
              detail={[log.agent, formatDay(log.date)].filter(Boolean).join(" · ")}
            >
              <RegistryDue log={log} />
              {canEdit && (
                <button
                  type="button"
                  onClick={() => change(log.id, { registry: "entered" })}
                  className="text-[11px] font-medium text-brand-700 dark:text-brand-400 hover:underline cursor-pointer"
                >
                  {t.protection.markEntered}
                </button>
              )}
            </RecordRow>
          )}
        </RecordList>
      )}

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
          <FieldSelect value={draft.fieldId} onChange={chooseField} />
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
          <InputField
            label={t.protection.crop}
            placeholder={t.protection.cropPlaceholder}
            value={draft.crop}
            onChange={(crop) => edit({ crop })}
          />
          <WaitField
            value={draft.wait}
            last={lastWaitDays(protectionLogs, draft.agent, draft.crop)}
            onChange={(wait) => edit({ wait })}
          />
          <InputField
            label={t.protection.applicator}
            placeholder={t.protection.applicatorPlaceholder}
            value={draft.applicator}
            onChange={(applicator) => edit({ applicator })}
          />
        </div>
        <WaitNote
          clear={clearDay({ date: draft.date, waitDays })}
          sprayed={draft.date}
          harvestDay={harvestDay}
        />
        <RegistrySelect value={registry} onChange={(state) => edit({ registry: state })} />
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
        {row}
      </RecordList>
      <RecordList
        title={countedTitle(t.protection.appliedTitle, applied)}
        items={applied}
        itemKey={(log) => log.id}
        empty={t.protection.emptyApplied}
      >
        {row}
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

/** How long is left to enter a treatment in the register. */
function RegistryDue({ log }: { log: ProtectionLog }) {
  const status = dueStatus(registryDeadline(log));
  if (!status) return <span className="text-zinc-400">{t.protection.noDate}</span>;
  const label =
    status.days < 0
      ? status.label
      : status.days === 0
        ? t.protection.lastDay
        : t.protection.daysLeft.replace("{n}", String(status.days));
  return <Badge className={dueBadgeClass(status.level)}>{label}</Badge>;
}

/** The wait on the label, with the last one recorded for the product to pick up. */
function WaitField({
  value,
  last,
  onChange,
}: {
  value: string;
  last: number | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <NumberField
      label={t.protection.wait}
      title={t.protection.waitHint}
      placeholder={t.protection.waitPlaceholder}
      step="1"
      max={MAX_WAIT_DAYS}
      inputMode="numeric"
      value={value}
      onChange={onChange}
      action={
        value === "" &&
        last !== undefined && (
          <LinkButton
            icon={History}
            title={t.protection.waitFromLast}
            onClick={() => onChange(String(last))}
          >
            {t.protection.waitLast.replace("{n}", String(last))}
          </LinkButton>
        )
      }
    />
  );
}

/**
 * What the wait comes to, under the inputs it is made of. An expected harvest
 * from before the treatment is last season's and is not compared.
 */
function WaitNote({
  clear,
  sprayed,
  harvestDay,
}: {
  clear: string;
  sprayed: string;
  harvestDay: string;
}) {
  const isBeyond = clear !== "" && harvestDay !== "" && harvestDay >= sprayed && clear > harvestDay;
  return (
    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
      {clear === "" ? (
        <p>{t.protection.waitHint}</p>
      ) : isBeyond ? (
        <p role="status" className="text-rose-600 dark:text-rose-400">
          {t.protection.beyondHarvest
            .replace("{harvest}", formatDay(harvestDay))
            .replace("{date}", formatDay(clear))}
        </p>
      ) : (
        <p>{t.protection.clearFrom.replace("{date}", formatDay(clear))}</p>
      )}
    </div>
  );
}

function RegistrySelect({
  value,
  onChange,
  className,
}: {
  className?: string;
  value: RegistryState | "";
  onChange: (state: RegistryState | "") => void;
}) {
  return (
    <SelectField
      label={t.protection.registry}
      className={className}
      value={value}
      onChange={(state) => onChange(state as RegistryState | "")}
    >
      <option value="">{t.protection.registryUntracked}</option>
      {REGISTRY_STATES.map((state) => (
        <option key={state} value={state}>
          {t.protection.registryStates[state]}
        </option>
      ))}
    </SelectField>
  );
}

/**
 * The part of a record that is often known only afterwards, in the row's place.
 *
 * Carrying out a plan goes through it as well. That used to keep the planned day
 * without asking, but the wait before harvest and the register's days are both
 * counted from the day it was done, so the day is asked for and the planned one
 * is only what the answer starts on.
 *
 * It holds what was changed and not a copy of the record, which can change under
 * it: another session, an undo, or the register's own button above. A copy would
 * put the old values back with the save.
 */
function TreatmentEditor({
  log,
  apply,
  onSave,
  onCancel,
}: {
  log: ProtectionLog;
  /** Whether saving also says that the plan was carried out. */
  apply: boolean;
  onSave: (changes: Partial<ProtectionLog>) => void;
  onCancel: () => void;
}) {
  const { protectionLogs } = useFieldData();
  const status = apply ? "applied" : log.status;
  const [changes, setChanges] = useState<
    Partial<Pick<ProtectionLog, "date" | "crop" | "applicator" | "registry"> & { wait: string }>
  >({});
  const edit = (more: typeof changes) => setChanges({ ...changes, ...more });

  const date = changes.date ?? (apply ? carriedOutDay(log.date, todayIso()) : log.date);
  const crop = changes.crop ?? log.crop;
  const wait = changes.wait ?? (log.waitDays === undefined ? "" : String(log.waitDays));
  // A plan made before the crop was tracked is one to enter once it is done.
  const registry =
    changes.registry ??
    (apply && log.registry === ""
      ? defaultRegistry(protectionLogs, { crop, method: log.method })
      : log.registry);
  const isImpossible = status === "applied" && isImpossibleDay(date, todayIso());

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isImpossible) return;
    onSave({
      ...(apply && { status, date, registry }),
      ...(changes.date !== undefined && { date }),
      ...(changes.registry !== undefined && { registry }),
      ...(changes.crop !== undefined && { crop: crop.trim() }),
      ...(changes.applicator !== undefined && { applicator: changes.applicator.trim() }),
      ...(changes.wait !== undefined && { waitDays: typedWaitDays(wait) }),
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 p-2.5 rounded-lg border border-brand-300 dark:border-brand-700 bg-white dark:bg-zinc-900 text-xs"
    >
      <Treatment log={log} />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <InputField type="date" label={dateLabel(status)} value={date} onChange={(day) => edit({ date: day })} required />
        <WaitField
          value={wait}
          last={lastWaitDays(protectionLogs, log.agent, crop)}
          onChange={(typed) => edit({ wait: typed })}
        />
        <InputField
          label={t.protection.crop}
          placeholder={t.protection.cropPlaceholder}
          value={crop}
          onChange={(typed) => edit({ crop: typed })}
        />
        <InputField
          label={t.protection.applicator}
          placeholder={t.protection.applicatorPlaceholder}
          value={changes.applicator ?? log.applicator}
          onChange={(applicator) => edit({ applicator })}
        />
        <RegistrySelect value={registry} onChange={(state) => edit({ registry: state })} className="sm:col-span-2" />
      </div>
      {isImpossible && (
        <p role="alert" className="text-[11px] text-rose-600 dark:text-rose-400">
          {t.protection.futureApplied}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" className="text-xs h-8" onClick={onCancel}>
          {t.protection.editCancel}
        </Button>
        <Button type="submit" size="sm" className="text-xs h-8" disabled={isImpossible}>
          {apply ? t.protection.editApply : t.protection.editSave}
        </Button>
      </div>
    </form>
  );
}

/** Said to everybody, and the way to fill it in for an account that may. */
function MissingWait({ onFill }: { onFill?: () => void }) {
  const look = "block text-[11px] text-amber-700 dark:text-amber-400";
  if (!onFill) return <p className={look}>{t.protection.waitMissing}</p>;
  return (
    <button type="button" onClick={onFill} className={`${look} hover:underline cursor-pointer`}>
      {t.protection.waitMissing}
    </button>
  );
}

const ROW_BUTTON =
  "p-1 rounded-md text-zinc-300 dark:text-zinc-600 hover:text-brand-600 dark:hover:text-brand-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer";

/** Only a planned treatment has the button that carries it out. */
function TreatmentRow({
  log,
  onDelete,
  onEdit,
}: {
  log: ProtectionLog;
  onDelete: (id: string) => void;
  /** Left out for an account that may not; `apply` is for carrying out a plan. */
  onEdit?: (apply: boolean) => void;
}) {
  const clear = clearDay(log);
  const details = [
    log.crop,
    log.applicator,
    clear && t.protection.clearFrom.replace("{date}", formatDay(clear)),
    log.registry &&
      t.protection.registryBadge.replace("{state}", t.protection.registryStates[log.registry]),
  ].filter(Boolean);
  return (
    <div className="group flex items-start justify-between gap-2 p-2.5 rounded-lg border bg-zinc-50/50 dark:bg-zinc-900/50 text-xs">
      <div className="min-w-0 space-y-1">
        <Treatment log={log} />
        {details.length > 0 && (
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{details.join(" · ")}</p>
        )}
        {log.method === "chemical" && log.waitDays === undefined && (
          <MissingWait onFill={onEdit && (() => onEdit(false))} />
        )}
        {log.notes && <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{log.notes}</p>}
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {log.dose && <span className="font-medium text-zinc-700 dark:text-zinc-200">{log.dose}</span>}
        <span className="text-zinc-400">{formatDay(log.date) || "—"}</span>
        {onEdit && log.status === "planned" && (
          <button
            type="button"
            onClick={() => onEdit(true)}
            title={t.protection.markApplied}
            aria-label={t.protection.markApplied}
            className={ROW_BUTTON}
          >
            <Check className="w-3.5 h-3.5" />
          </button>
        )}
        {onEdit && (
          <button
            type="button"
            onClick={() => onEdit(false)}
            title={t.protection.edit}
            aria-label={t.protection.edit}
            className={ROW_BUTTON}
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
        )}
        <RowDeleteButton label={t.protection.delete} onClick={() => onDelete(log.id)} />
      </div>
    </div>
  );
}
