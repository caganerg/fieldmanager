"use client";

import { useId, useState, type ComponentProps, type FormEvent, type Key, type ReactNode } from "react";
import { Maximize2, MessageSquareText, Plus, Trash2, type LucideIcon } from "lucide-react";

import { useAssistant } from "@/components/AssistantProvider";
import { useFieldData } from "@/components/FieldDataProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AssistantTopic } from "@/lib/ai";
import { formatDecares } from "@/lib/format";
import { HARVEST_ENTRY_MODES, type HarvestEntryMode } from "@/lib/harvest";
import type { RecordDraft } from "@/lib/record-draft";
import { draftNumber } from "@/lib/records";
import { t } from "@/lib/translations";
import type { FieldPolygon } from "@/lib/workspace";

/**
 * The parts the record modules are drawn from: labelled inputs, the form with
 * its save button, the summary card and the lists. They used to be copied into
 * each module, class strings and all.
 */

// ---------------------------------------------------------------- the module

/**
 * What a module is mounted with. It is mounted anew at each opening
 * (`ModuleDialog`), so a form's first values are the opening's, and nothing in
 * a module has to put them back. Following `fields` instead emptied the form
 * under whoever was filling it in, whenever somebody else's save arrived.
 */
export interface ModuleProps {
  selectedFieldId: string | null;
  /** The record the assistant proposed, when that is what opened the module. */
  draft: RecordDraft | null;
}

/** The draft, if it is one of this module's. */
export function draftOf<K extends RecordDraft["kind"]>(
  draft: RecordDraft | null,
  kind: K
): Extract<RecordDraft, { kind: K }> | null {
  return draft?.kind === kind ? (draft as Extract<RecordDraft, { kind: K }>) : null;
}

/**
 * The field a module opens on. A draft without one is a question the assistant
 * could not settle, such as which of two fields of one name was meant, so the
 * form asks it: falling back to the selected or the first field, as an ordinary
 * opening does, would put the record on a field nobody named.
 */
export function openingFieldId(
  fields: FieldPolygon[],
  selectedFieldId: string | null,
  draft: RecordDraft | null
): string {
  if (draft) return draft.fieldId || (fields.length === 1 ? fields[0].id : "");
  return selectedFieldId || fields[0]?.id || "";
}

/**
 * The field of a module whose form is a component of its own, mounted per
 * field. What a draft filled in belongs to the field it named; a draft that
 * named none waits for one to be picked, and is then that one's.
 */
export function useModuleField({ selectedFieldId, draft }: ModuleProps) {
  const { fields } = useFieldData();
  const [fieldId, setFieldId] = useState(() => openingFieldId(fields, selectedFieldId, draft));
  const [draftFieldId, setDraftFieldId] = useState(fieldId);
  const field = fields.find((item) => item.id === fieldId);
  return {
    fields,
    field,
    fieldId: field?.id ?? "",
    chooseField: (id: string) => {
      setFieldId(id);
      if (draftFieldId === "") setDraftFieldId(id);
    },
    hasDraft: draft !== null && field !== undefined && field.id === draftFieldId,
  };
}

/** Why a record cannot be saved without its field. */
export function missingField(fields: FieldPolygon[]): string {
  return fields.length > 0 ? t.logNeedsPick : t.logNeedsField;
}

/**
 * The same assistant the tool bar opens, pointed at this module's topic and
 * the field it is on — so a question arrives with the records below it already
 * in front of the model.
 */
export function AskAssistantButton({ topic, fieldId }: { topic: AssistantTopic; fieldId: string }) {
  const { openAssistant } = useAssistant();
  const { fields } = useFieldData();
  return (
    <button
      type="button"
      onClick={() =>
        openAssistant({
          topic,
          fieldId,
          fieldName: fields.find((field) => field.id === fieldId)?.name ?? "",
        })
      }
      className="w-full flex items-center justify-center gap-1.5 text-[11px] font-medium py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-900/60 bg-zinc-50/60 dark:bg-zinc-950/30 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-950/60 transition-colors cursor-pointer"
    >
      <MessageSquareText className="w-3.5 h-3.5" />
      {t.assistant.ask}
    </button>
  );
}

// ---------------------------------------------------------------- the inputs

const LABEL_CLASS = "text-xs text-zinc-600 dark:text-zinc-400";
export const INPUT_CLASS = "h-8 text-xs bg-white dark:bg-zinc-900";
export const SELECT_CLASS =
  "w-full text-xs rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 py-1.5 text-zinc-800 dark:text-zinc-200 outline-none disabled:opacity-60";
const LINK_CLASS =
  "text-[10px] text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1 cursor-pointer";

interface FieldShellProps {
  label: ReactNode;
  /** Something small on the label's line: a shortcut that fills the input. */
  action?: ReactNode;
  /** A line under the input. Give "" to keep its height while it is empty. */
  hint?: ReactNode;
  className?: string;
}

function FieldShell({ id, label, action, hint, className = "", children }: FieldShellProps & { id: string; children: ReactNode }) {
  return (
    <div className={`space-y-1 min-w-0 ${className}`}>
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id} className={LABEL_CLASS}>
          {label}
        </Label>
        {action}
      </div>
      {children}
      {hint !== undefined && <div className="h-4 text-[10px] text-zinc-400">{hint}</div>}
    </div>
  );
}

type InputFieldProps = FieldShellProps &
  Omit<ComponentProps<"input">, "onChange" | "id" | "className"> & {
    value: string;
    onChange: (value: string) => void;
  };

export function InputField({ label, action, hint, className, onChange, children, ...input }: InputFieldProps) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} action={action} hint={hint} className={className}>
      <Input
        id={id}
        className={INPUT_CLASS}
        onChange={(event) => onChange(event.target.value)}
        {...input}
      />
      {children}
    </FieldShell>
  );
}

/** A figure, kept as the text it was typed as: a blank input is not a zero. */
export function NumberField(props: InputFieldProps) {
  return <InputField type="number" min="0" step="any" inputMode="decimal" {...props} />;
}

export function SelectField({
  label,
  action,
  hint,
  className,
  onChange,
  children,
  ...select
}: FieldShellProps &
  Omit<ComponentProps<"select">, "onChange" | "id" | "className"> & {
    value: string;
    onChange: (value: string) => void;
  }) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} action={action} hint={hint} className={className}>
      <select
        id={id}
        className={SELECT_CLASS}
        onChange={(event) => onChange(event.target.value)}
        {...select}
      >
        {children}
      </select>
    </FieldShell>
  );
}

/**
 * Which field a record is for. With no fields drawn it says so and is off; with
 * none chosen it asks, and also when the chosen one is gone, where a select
 * would show the first field as if it had been picked.
 */
export function FieldSelect({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (fieldId: string) => void;
  className?: string;
}) {
  const { fields } = useFieldData();
  const isListed = fields.some((field) => field.id === value);
  return (
    <SelectField
      label={t.logField}
      className={className}
      value={isListed ? value : ""}
      disabled={fields.length === 0}
      onChange={onChange}
    >
      {!isListed && (
        <option value="" disabled>
          {fields.length > 0 ? t.logPickField : t.logNoFields}
        </option>
      )}
      {fields.map((field) => (
        <option key={field.id} value={field.id}>
          {field.name}
        </option>
      ))}
    </SelectField>
  );
}

/** A small text button on a label's line. */
export function LinkButton({ icon: Icon, children, ...button }: ComponentProps<"button"> & { icon: LucideIcon }) {
  return (
    <button type="button" className={LINK_CLASS} {...button}>
      <Icon className="w-3 h-3" />
      {children}
    </button>
  );
}

/** What an area input starts on: the whole parcel, which is the common case. */
export function wholeArea(fieldAreaSqm: number): string {
  return fieldAreaSqm > 0 ? String(Math.round(fieldAreaSqm)) : "";
}

/** The part of a field a record covers, in m², with the way back to all of it. */
export function AreaField({
  label,
  value,
  fieldAreaSqm,
  onChange,
  placeholder,
  note = "",
}: {
  label: string;
  value: string;
  fieldAreaSqm: number;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Said after the area in decares. */
  note?: string;
}) {
  const areaSqm = draftNumber(value);
  return (
    <NumberField
      label={label}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      hint={areaSqm > 0 ? formatDecares(areaSqm) + note : ""}
      action={
        fieldAreaSqm > 0 && (
          <LinkButton icon={Maximize2} onClick={() => onChange(wholeArea(fieldAreaSqm))}>
            {t.wholeField}
          </LinkButton>
        )
      }
    />
  );
}

/** How a weight is stated: per decare, or for the whole area. */
export function ModeToggle({
  label,
  mode,
  onChange,
}: {
  label: string;
  mode: HarvestEntryMode;
  onChange: (mode: HarvestEntryMode) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid grid-cols-2 rounded-md border border-zinc-200 dark:border-zinc-800 p-0.5 text-xs"
    >
      {HARVEST_ENTRY_MODES.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={mode === option}
          title={t.harvest.modes[option]}
          onClick={() => onChange(option)}
          className={`rounded px-2 py-1 transition-colors cursor-pointer ${
            mode === option
              ? "bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300 font-medium"
              : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
          }`}
        >
          {t.harvest.modesShort[option]}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ the form

/** What a form says about itself: why it was not saved, or that it was. */
export type FormMessage = { kind: "error" | "saved"; text: string } | null;

/**
 * The form of one new record, with its save button and what it has to say. The
 * browser checks the figures in it unless `noValidate` is given.
 */
export function RecordForm({
  title,
  saveLabel,
  message,
  canSave = true,
  compact = false,
  onSave,
  children,
  noValidate,
}: {
  title: string;
  saveLabel: string;
  message: FormMessage;
  /** Off for what the form itself knows is missing. A read-only account is asked about here. */
  canSave?: boolean;
  /** The side panel's: no frame and no title, and the panel says it is read-only. */
  compact?: boolean;
  onSave: () => void;
  children: ReactNode;
  noValidate?: boolean;
}) {
  const { canEdit } = useFieldData();
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSave();
  };
  return (
    <form
      noValidate={noValidate}
      onSubmit={handleSubmit}
      className={
        compact
          ? "space-y-3"
          : "p-3.5 bg-zinc-50/80 dark:bg-zinc-900/50 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3"
      }
    >
      {!compact && (
        <h4 className="text-xs font-bold text-zinc-700 dark:text-zinc-200 uppercase tracking-wide flex items-center gap-1.5">
          <Plus className="w-3.5 h-3.5" />
          {title}
        </h4>
      )}
      {children}
      <Button
        type="submit"
        size="sm"
        disabled={!canEdit || !canSave}
        className="w-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs h-8"
      >
        {saveLabel}
      </Button>
      {!canEdit && !compact && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 text-center">{t.readOnlyNotice}</p>
      )}
      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={`text-[11px] text-center ${
            message.kind === "error"
              ? "text-rose-600 dark:text-rose-400"
              : "text-brand-700 dark:text-brand-400"
          }`}
        >
          {message.text}
        </p>
      )}
    </form>
  );
}

/** In the place of a form that needs a field to be drawn. */
export function FormNeedsField({ fields }: { fields: FieldPolygon[] }) {
  return (
    <p className="p-4 text-center text-[11px] text-rose-600 dark:text-rose-400 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
      {missingField(fields)}
    </p>
  );
}

// --------------------------------------------------------------- the summary

/** Where the chosen field stands, above the form so it opens with context. */
export function SummaryCard({
  title,
  icon: Icon,
  aside,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="p-3 rounded-xl border border-brand-100 dark:border-brand-900/50 bg-brand-50/60 dark:bg-brand-950/30">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-xs font-bold uppercase tracking-wide text-brand-800 dark:text-brand-300 flex items-center gap-1.5">
          {Icon && <Icon className="w-3.5 h-3.5" />}
          {title}
        </span>
        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{aside}</span>
      </div>
      {children}
    </div>
  );
}

export const STAT_GRID = "grid grid-cols-2 sm:grid-cols-4 gap-2";

/** A labelled figure inside the summary card. */
export function Stat({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) {
  return (
    <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 px-2 py-1.5 min-w-0">
      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">{label}</div>
      <div className="text-sm font-bold text-zinc-800 dark:text-zinc-100 truncate">{value}</div>
      {hint && <div className="text-[10px] text-zinc-400 truncate">{hint}</div>}
    </div>
  );
}

/** A word with a state in it; the caller gives the colours of the state. */
export function Badge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded-full ${className}`}>
      {children}
    </span>
  );
}

// ----------------------------------------------------------------- the lists

// A farm's fertiliser log can hold thousands of rows, and a history is read
// from the top. The rest are drawn when they are asked for.
const LIST_STEP = 50;

const LIST_HEIGHTS = { short: "max-h-40", tall: "max-h-64" };

export function RecordList<T>({
  title,
  items,
  itemKey,
  empty,
  footnote,
  height = "tall",
  children,
}: {
  title?: string;
  items: T[];
  itemKey: (item: T) => Key;
  /** Said when there are none. */
  empty?: string;
  footnote?: string;
  height?: keyof typeof LIST_HEIGHTS;
  children: (item: T) => ReactNode;
}) {
  const [limit, setLimit] = useState(LIST_STEP);
  const rest = items.length - limit;
  return (
    <div className="space-y-2">
      {title && (
        <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">{title}</h4>
      )}
      <ul className={`space-y-1.5 overflow-y-auto ${LIST_HEIGHTS[height]}`}>
        {items.length === 0 && (
          <li className="p-4 text-center text-xs text-zinc-400 bg-zinc-50/50 dark:bg-zinc-900/50 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
            {empty}
          </li>
        )}
        {items.slice(0, limit).map((item) => (
          <li key={itemKey(item)}>{children(item)}</li>
        ))}
        {rest > 0 && (
          <li>
            <button
              type="button"
              onClick={() => setLimit(limit + LIST_STEP)}
              className="w-full py-1.5 text-[11px] font-medium text-brand-700 dark:text-brand-400 hover:underline cursor-pointer"
            >
              {t.logShowMore.replace("{n}", String(rest))}
            </button>
          </li>
        )}
      </ul>
      {footnote && <p className="text-[10px] text-zinc-400">{footnote}</p>}
    </div>
  );
}

export const ROW_CLASS =
  "group flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-zinc-50/50 dark:bg-zinc-900/50 text-xs";

/** One record: what it is, what goes with it, and its figures on the right. */
export function RecordRow({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={ROW_CLASS}>
      <div className="min-w-0 truncate">
        <span className="font-semibold text-zinc-800 dark:text-zinc-200">{title}</span>
        {detail && <span className="text-zinc-400 ml-2">{detail}</span>}
      </div>
      <div className="flex items-center gap-3 shrink-0">{children}</div>
    </div>
  );
}

/** The figure a row is read for. */
export function RowFigure({ children }: { children: ReactNode }) {
  return <span className="font-medium text-brand-600 dark:text-brand-400">{children}</span>;
}

/**
 * Deletes one record; shown on hover or focus of the row it sits in, and to an
 * account that may delete.
 */
export function RowDeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
  const { canEdit } = useFieldData();
  if (!canEdit) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="p-1 rounded-md text-zinc-300 dark:text-zinc-600 hover:text-rose-500 dark:hover:text-rose-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
    >
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  );
}

/** `list` without the record, for a setter. */
export function without<T extends { id: string }>(id: string) {
  return (list: T[]) => list.filter((item) => item.id !== id);
}
