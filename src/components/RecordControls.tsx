"use client";

import { MessageSquareText, Trash2 } from "lucide-react";

import { useAssistant } from "@/components/AssistantProvider";
import { type FieldPolygon } from "@/components/Map";
import type { AssistantTopic } from "@/lib/ai";
import type { RecordDraft } from "@/lib/record-draft";
import { t } from "@/lib/translations";

/**
 * The parts every module dialog draws the same way: the native select, the
 * field picker, the way into the assistant and the delete button on a row.
 * They used to be copied into each dialog, class strings and all.
 */

/**
 * What a module dialog is handed when the assistant's draft is opened in it.
 * The dialog fills its form from the draft and calls `onDraftApplied`, after
 * which the draft is gone and the form is the person's to check and save.
 */
export interface DraftProps {
  draft?: RecordDraft | null;
  onDraftApplied?: () => void;
}

/**
 * The field a draft opens its form on. A draft without one is a question the
 * assistant could not settle, such as which of two fields of one name was meant,
 * so the form asks it. Falling back to the selected or the first field, as an
 * ordinary opening does, would put the record on a field nobody named.
 */
export function draftFieldId(draft: RecordDraft, fields: FieldPolygon[]): string {
  return draft.fieldId || (fields.length === 1 ? fields[0].id : "");
}

export const SELECT_CLASS =
  "w-full text-xs rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 py-1.5 text-zinc-800 dark:text-zinc-200 outline-none disabled:opacity-60";

/**
 * Which field a record is for. With no fields drawn it says so and is off; with
 * none chosen it asks.
 */
export function FieldSelect({
  fields,
  value,
  onChange,
}: {
  fields: FieldPolygon[];
  value: string;
  onChange: (fieldId: string) => void;
}) {
  const hasFields = fields.length > 0;
  return (
    <select
      className={SELECT_CLASS}
      value={value}
      disabled={!hasFields}
      onChange={(event) => onChange(event.target.value)}
    >
      {hasFields ? (
        <>
          {value === "" && (
            <option value="" disabled>
              {t.logPickField}
            </option>
          )}
          {fields.map((field) => (
            <option key={field.id} value={field.id}>
              {field.name}
            </option>
          ))}
        </>
      ) : (
        <option value="">{t.logNoFields}</option>
      )}
    </select>
  );
}

/**
 * The same assistant the tool bar opens, pointed at this module's topic and
 * the field the dialog is on — so a question arrives with the records below it
 * already in front of the model.
 */
export function AskAssistantButton({
  topic,
  fieldId,
  fields,
}: {
  topic: AssistantTopic;
  fieldId: string;
  fields: FieldPolygon[];
}) {
  const { openAssistant } = useAssistant();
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

/** Deletes one record; shown on hover or focus of the row it sits in. */
export function RowDeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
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
