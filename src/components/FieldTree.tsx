"use client";

import { useState, type DragEvent, type KeyboardEvent } from "react";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  GripVertical,
  MapPin,
  Trash2,
} from "lucide-react";

import { useFieldData } from "@/components/FieldDataProvider";
import { t } from "@/lib/translations";
import { useFarmActions } from "@/lib/use-farm-actions";
import type { FieldGroup, FieldPolygon } from "@/lib/workspace";

/**
 * The groups with their fields, and the fields in none, as the sidebar lists
 * them. A row is dragged to change the order, and a field onto a group to put
 * it there. What is being dragged is this component's own: it changes many
 * times a second, and the map beside it has no use for it.
 */

// Stands in for a group nobody has put a field in yet.
const NO_FIELDS: FieldPolygon[] = [];

interface Dragged {
  type: "group" | "field";
  id: string;
}

/** Where a drop would land: in the place of a row, or inside a group. */
interface DropTarget {
  into: boolean;
  id: string;
}

/**
 * The fields of each group, and those outside every group under "". Bucketed
 * once rather than filtered once per group. A field pointing at a group that no
 * longer exists is in a bucket nobody asks for.
 */
function fieldsByGroup(fields: FieldPolygon[]): Map<string, FieldPolygon[]> {
  // `Map.groupBy` would be this, and the oldest browsers Next supports lack it.
  const buckets = new Map<string, FieldPolygon[]>();
  for (const field of fields) {
    const key = field.groupId ?? "";
    const bucket = buckets.get(key);
    if (bucket) bucket.push(field);
    else buckets.set(key, [field]);
  }
  return buckets;
}

/** Enter and Space on something that is a button in all but its element. */
function onPress(action: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    action();
  };
}

const SELECTED_ROW =
  "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-400 font-medium border border-brand-200 dark:border-brand-800";
const PLAIN_ROW =
  "hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-transparent";
const PLAIN_TEXT = "text-zinc-700 dark:text-zinc-300";
const NESTED_TEXT = "text-zinc-600 dark:text-zinc-400";

interface FieldTreeProps {
  selectedFieldId: string | null;
  selectedGroupId: string | null;
  onSelectField: (id: string) => void;
  onSelectGroup: (id: string) => void;
}

export default function FieldTree({
  selectedFieldId,
  selectedGroupId,
  onSelectField,
  onSelectGroup,
}: FieldTreeProps) {
  const { fields, groups, canEdit } = useFieldData();
  const { deleteField, deleteGroup, moveField, moveGroup, assignField } = useFarmActions();

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);

  const byGroup = fieldsByGroup(fields);

  const expand = (id: string, open: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  // `dragover` keeps firing while the pointer rests; the same target is the
  // same object, so only a new one is drawn.
  const aim = (into: boolean, id: string) =>
    setTarget((prev) => (prev?.into === into && prev.id === id ? prev : { into, id }));

  /** The drag events of one row; `onDrop` runs for a drag that `accepts` takes. */
  const dragProps = (
    own: Dragged,
    accepts: (dragged: Dragged) => { into: boolean; drop: () => void } | null
  ) => ({
    draggable: canEdit,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      // A field's events stop at it, or the group around it would take them too.
      event.stopPropagation();
      setDragged(own);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", `${own.type}:${own.id}`);
    },
    onDragEnd: () => {
      setDragged(null);
      setTarget(null);
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      const accepted = dragged && accepts(dragged);
      // Not this row's to take: the group around it may.
      if (!accepted) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      aim(accepted.into, own.id);
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      const accepted = dragged && accepts(dragged);
      if (!accepted) return;
      event.preventDefault();
      event.stopPropagation();
      if (dragged.id !== own.id) accepted.drop();
      setDragged(null);
      setTarget(null);
    },
  });

  const rowClass = (own: Dragged) => {
    const aimed = target?.id === own.id;
    return [
      "transition-all duration-150",
      aimed && !target.into && "drag-over-indicator",
      aimed && target.into && "drag-over-group",
      dragged?.id === own.id && "dragging",
    ]
      .filter(Boolean)
      .join(" ");
  };

  const fieldRow = (field: FieldPolygon, nested: boolean) => {
    const own: Dragged = { type: "field", id: field.id };
    return (
      <li
        key={field.id}
        className={`group/field relative ${rowClass(own)}`}
        {...dragProps(own, (other) =>
          other.type === "field" ? { into: false, drop: () => moveField(other.id, field) } : null
        )}
      >
        <FieldRow
          field={field}
          nested={nested}
          isSelected={selectedFieldId === field.id}
          onSelect={() => onSelectField(field.id)}
        />
        {canEdit && <DeleteButton small={nested} onClick={() => deleteField(field)} />}
      </li>
    );
  };

  if (fields.length === 0 && groups.length === 0) {
    return (
      <div className="text-sm text-zinc-500 italic py-4 text-center border-2 border-dashed rounded-lg border-zinc-200 dark:border-zinc-800">
        {t.noFieldsOrGroups}
      </div>
    );
  }

  return (
    <ul className="space-y-1">
      {groups.map((group) => {
        const own: Dragged = { type: "group", id: group.id };
        const isExpanded = expanded.has(group.id);
        const members = byGroup.get(group.id) ?? NO_FIELDS;
        return (
          <li
            key={group.id}
            className={rowClass(own)}
            {...dragProps(own, (other) =>
              other.type === "group"
                ? { into: false, drop: () => moveGroup(other.id, group.id) }
                : {
                    into: true,
                    drop: () => {
                      assignField(other.id, group.id);
                      // Or the field would vanish from sight as it is dropped.
                      expand(group.id, true);
                    },
                  }
            )}
          >
            <div className="group/item relative">
              <GroupRow
                group={group}
                count={members.length}
                isExpanded={isExpanded}
                isSelected={selectedGroupId === group.id}
                onSelect={() => {
                  onSelectGroup(group.id);
                  expand(group.id, true);
                }}
                onToggle={() => expand(group.id, !isExpanded)}
              />
              {canEdit && <DeleteButton onClick={() => deleteGroup(group)} />}
            </div>

            {isExpanded &&
              (members.length > 0 ? (
                <ul className="ml-5 pl-3 border-l-2 border-zinc-200 dark:border-zinc-700 space-y-0.5 mt-0.5 mb-1">
                  {members.map((field) => fieldRow(field, true))}
                </ul>
              ) : (
                <div className="ml-5 pl-3 border-l-2 border-zinc-200 dark:border-zinc-700 py-2 mb-1">
                  <p className="text-xs text-zinc-400 italic">{t.dragDropHere}</p>
                </div>
              ))}
          </li>
        );
      })}

      {(byGroup.get("") ?? NO_FIELDS).map((field) => fieldRow(field, false))}
    </ul>
  );
}

function Grip({ className }: { className: string }) {
  return (
    <GripVertical
      className={`${className} shrink-0 text-zinc-300 dark:text-zinc-600 cursor-grab active:cursor-grabbing`}
    />
  );
}

/** One field. Inside a group it is drawn a step smaller. */
function FieldRow({
  field,
  nested,
  isSelected,
  onSelect,
}: {
  field: FieldPolygon;
  nested: boolean;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const iconSize = nested ? "w-3.5 h-3.5" : "w-4 h-4";
  const shape = nested ? "px-2.5 py-1.5 rounded-md text-[13px]" : "px-3 py-2.5 rounded-lg text-sm";
  const plain = `${PLAIN_ROW} ${nested ? NESTED_TEXT : PLAIN_TEXT}`;
  return (
    <button
      onClick={onSelect}
      className={`w-full flex items-center justify-between transition-colors ${shape} ${isSelected ? SELECTED_ROW : plain}`}
    >
      <div className="flex items-center gap-2 overflow-hidden">
        <Grip className={nested ? "w-3 h-3" : "w-3.5 h-3.5"} />
        {field.color ? (
          <span
            className={`${iconSize} shrink-0 rounded-full border border-zinc-200 dark:border-zinc-600`}
            style={{ backgroundColor: field.color }}
          />
        ) : (
          <MapPin className={`${iconSize} shrink-0 ${isSelected ? "text-brand-500" : "text-zinc-400"}`} />
        )}
        <span className="truncate">{field.name}</span>
      </div>
      {!nested && (
        <ChevronRight
          className={`w-4 h-4 transition-opacity ${isSelected ? "opacity-100" : "opacity-0 group-hover/field:opacity-50"}`}
        />
      )}
    </button>
  );
}

function GroupRow({
  group,
  count,
  isExpanded,
  isSelected,
  onSelect,
  onToggle,
}: {
  group: FieldGroup;
  count: number;
  isExpanded: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onToggle: () => void;
}) {
  const Chevron = isExpanded ? ChevronDown : ChevronRight;
  const FolderIcon = isExpanded ? FolderOpen : Folder;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={onPress(onSelect)}
      className={`w-full flex items-center px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${isSelected ? SELECTED_ROW : `${PLAIN_ROW} ${PLAIN_TEXT}`}`}
    >
      <div className="flex items-center gap-1.5 overflow-hidden">
        <Grip className="w-3.5 h-3.5" />
        <span
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
          onKeyDown={onPress(onToggle)}
          className="p-0.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
        >
          <Chevron className="w-3.5 h-3.5 text-zinc-400" />
        </span>
        <FolderIcon className={`w-4 h-4 shrink-0 ${isExpanded ? "text-zinc-500" : "text-zinc-400"}`} />
        <span className="truncate">{group.name}</span>
        <span className="text-xs text-zinc-400 ml-1">{count}</span>
      </div>
    </div>
  );
}

/** Shown when the row it lies on is pointed at. */
function DeleteButton({ small = false, onClick }: { small?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={t.deleteBtn}
      aria-label={t.deleteBtn}
      className={`absolute top-1/2 -translate-y-1/2 opacity-0 group-hover/field:opacity-100 group-hover/item:opacity-100 focus-visible:opacity-100 text-zinc-400 hover:text-red-500 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-all ${
        small ? "right-1.5 p-1 rounded" : "right-2 p-1.5 rounded-md"
      }`}
    >
      <Trash2 className={small ? "w-3 h-3" : "w-3.5 h-3.5"} />
    </button>
  );
}
