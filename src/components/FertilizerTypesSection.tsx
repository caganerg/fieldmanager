"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { Check, ChevronDown, Pencil, Plus, Tags, Trash2, X } from "lucide-react";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FERTILIZER_PRESETS,
  fertilizerTypeKey,
  type FertilizerType,
} from "@/lib/field-data";

const ICON_BUTTON =
  "p-1 rounded-md text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer";

function tidy(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

interface FertilizerTypesSectionProps {
  types: FertilizerType[];
  setTypes: Dispatch<SetStateAction<FertilizerType[]>>;
  canEdit: boolean;
  /** Lets the form follow a type it had picked when that type is renamed. */
  onRenamed: (from: string, to: string) => void;
}

/**
 * The fertilisers the farm added beside the presets. The presets are listed for
 * reference and cannot be changed; the rest can be added, renamed and deleted.
 * A record keeps the name it was written with, so none of that rewrites what
 * was applied in the past.
 */
export default function FertilizerTypesSection({
  types,
  setTypes,
  canEdit,
  onRenamed,
}: FertilizerTypesSectionProps) {
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  // A name is taken when a preset or another added type has the same key.
  const isTaken = (name: string, exceptId?: string) => {
    const key = fertilizerTypeKey(name);
    return (
      FERTILIZER_PRESETS.some((preset) => fertilizerTypeKey(preset) === key) ||
      types.some((type) => type.id !== exceptId && fertilizerTypeKey(type.name) === key)
    );
  };

  const addName = tidy(newName);
  const addTaken = addName !== "" && isTaken(addName);

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault();
    if (addName === "" || addTaken) return;
    setTypes((prev) => [...prev, { id: createId(), name: addName }]);
    setNewName("");
  };

  const editName = editing ? tidy(editing.name) : "";
  const editTaken = editing !== null && editName !== "" && isTaken(editName, editing.id);

  const commitRename = () => {
    if (!editing) return;
    const current = types.find((type) => type.id === editing.id);
    if (current && editName !== "" && !editTaken && editName !== current.name) {
      setTypes((prev) =>
        prev.map((type) => (type.id === editing.id ? { ...type, name: editName } : type))
      );
      onRenamed(current.name, editName);
    }
    setEditing(null);
  };

  return (
    <details className="group/types rounded-xl border border-zinc-200 dark:border-zinc-800">
      <summary className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer list-none text-xs font-semibold text-zinc-600 dark:text-zinc-300 uppercase tracking-wider">
        <span className="flex items-center gap-1.5">
          <Tags className="w-3.5 h-3.5" />
          {t.fertilizer.typesTitle}
          <span className="font-normal normal-case tracking-normal text-zinc-400">
            ({FERTILIZER_PRESETS.length + types.length})
          </span>
        </span>
        <ChevronDown className="w-3.5 h-3.5 transition-transform group-open/types:rotate-180" />
      </summary>

      <div className="px-3 pb-3 space-y-3 border-t border-zinc-200 dark:border-zinc-800 pt-3">
        <div className="space-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            {t.fertilizer.typesPresets}
          </span>
          <div className="flex flex-wrap gap-1">
            {FERTILIZER_PRESETS.map((preset) => (
              <span
                key={preset}
                className="text-[11px] px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400"
              >
                {preset}
              </span>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            {t.fertilizer.customTypes}
          </span>
          {types.length === 0 ? (
            <p className="text-[11px] text-zinc-400">{t.fertilizer.typesEmpty}</p>
          ) : (
            <ul className="space-y-1">
              {types.map((type) =>
                editing?.id === type.id ? (
                  <li key={type.id} className="space-y-1">
                    <div className="flex items-center gap-1">
                      <Input
                        autoFocus
                        maxLength={128}
                        aria-label={t.fertilizer.typesRename}
                        className="h-7 text-xs bg-white dark:bg-zinc-900"
                        value={editing.name}
                        onChange={(event) => setEditing({ id: type.id, name: event.target.value })}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitRename();
                          } else if (event.key === "Escape") {
                            // The dialog would otherwise close on the same key.
                            event.preventDefault();
                            event.stopPropagation();
                            setEditing(null);
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={commitRename}
                        disabled={editName === "" || editTaken}
                        title={t.fertilizer.typesRenameSave}
                        aria-label={t.fertilizer.typesRenameSave}
                        className={`${ICON_BUTTON} disabled:opacity-40 disabled:cursor-default`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        title={t.fertilizer.typesRenameCancel}
                        aria-label={t.fertilizer.typesRenameCancel}
                        className={ICON_BUTTON}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {editTaken && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">
                        {t.fertilizer.typesDuplicate}
                      </p>
                    )}
                  </li>
                ) : (
                  <li
                    key={type.id}
                    className="group flex items-center justify-between gap-2 px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 text-xs"
                  >
                    <span className="min-w-0 truncate text-zinc-800 dark:text-zinc-200">
                      {type.name}
                    </span>
                    {canEdit && (
                      <span className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => setEditing({ id: type.id, name: type.name })}
                          title={t.fertilizer.typesRename}
                          aria-label={t.fertilizer.typesRename}
                          className={ICON_BUTTON}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setTypes((prev) => prev.filter((entry) => entry.id !== type.id))
                          }
                          title={t.fertilizer.typesDelete}
                          aria-label={t.fertilizer.typesDelete}
                          className={`${ICON_BUTTON} hover:text-rose-500 dark:hover:text-rose-400`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    )}
                  </li>
                )
              )}
            </ul>
          )}
        </div>

        {canEdit && (
          <form onSubmit={handleAdd} className="space-y-1">
            <div className="flex items-center gap-2">
              <Input
                maxLength={128}
                aria-label={t.fertilizer.newTypeLabel}
                placeholder={t.fertilizer.newTypePlaceholder}
                className="h-8 text-xs bg-white dark:bg-zinc-900"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={addName === "" || addTaken}
                className="h-8 text-xs shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {t.fertilizer.typesAdd}
              </Button>
            </div>
            {addTaken && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400">
                {t.fertilizer.typesDuplicate}
              </p>
            )}
          </form>
        )}

        <p className="text-[11px] text-zinc-400">{t.fertilizer.typesRecordsKeepName}</p>
      </div>
    </details>
  );
}
