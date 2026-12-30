"use client";

import { useAuth } from "@/components/AuthProvider";
import { useFieldData } from "@/components/FieldDataProvider";
import type { FieldValues } from "@/lib/field-form";
import { ACTIVITY_LIMIT, type ActivityType } from "@/lib/team";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import type { FieldGroup, FieldPolygon } from "@/lib/workspace";

/**
 * What can be done to the fields and groups, each with the line it writes to
 * the activity log. The two are one change of the document, so one undo takes
 * back both.
 */

/** The list with the item `fromId` moved to where `toId` is. */
function moveItem<T extends { id: string }>(list: T[], fromId: string, toId: string): T[] {
  const from = list.findIndex((item) => item.id === fromId);
  const to = list.findIndex((item) => item.id === toId);
  if (from === -1 || to === -1 || from === to) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function useFarmActions() {
  const { user } = useAuth();
  const { setFields, setGroups, setActivities } = useFieldData();
  // The log names the account that did the thing.
  const actor = user?.name || user?.username || t.activity.someone;

  const log = (action: string, type: ActivityType = "default") => {
    const entry = { id: `act-${createId()}`, user: actor, action, timestamp: Date.now(), type };
    setActivities((prev) => [entry, ...prev].slice(0, ACTIVITY_LIMIT));
  };

  return {
    log,
    clearLog: () => setActivities([]),

    addField(field: FieldPolygon) {
      setFields((prev) => [...prev, field]);
      log(t.activity.addedField.replace("{name}", field.name), "field_add");
    },
    updateField(id: string, values: FieldValues) {
      setFields((prev) => prev.map((field) => (field.id === id ? { ...field, ...values } : field)));
      log(t.activity.updatedField.replace("{name}", values.name), "field_edit");
    },
    deleteField({ id, name }: FieldPolygon) {
      setFields((prev) => prev.filter((field) => field.id !== id));
      log(t.activity.deletedField.replace("{name}", name || id), "field_delete");
    },
    /** Puts a field where another one is in the list, and in that one's group. */
    moveField(id: string, target: FieldPolygon) {
      setFields((prev) =>
        moveItem(prev, id, target.id).map((field) =>
          field.id === id && field.groupId !== target.groupId
            ? { ...field, groupId: target.groupId }
            : field
        )
      );
    },
    assignField(id: string, groupId: string) {
      setFields((prev) => prev.map((field) => (field.id === id ? { ...field, groupId } : field)));
    },

    addGroup(name: string) {
      const group = { id: createId(), name };
      setGroups((prev) => [...prev, group]);
      log(t.activity.createdGroup.replace("{name}", name), "group_add");
    },
    renameGroup(id: string, name: string) {
      setGroups((prev) => prev.map((group) => (group.id === id ? { ...group, name } : group)));
      log(t.activity.renamedGroup.replace("{name}", name));
    },
    /** The fields in it stay, outside every group. */
    deleteGroup({ id, name }: FieldGroup) {
      setGroups((prev) => prev.filter((group) => group.id !== id));
      setFields((prev) =>
        prev.map((field) => (field.groupId === id ? { ...field, groupId: undefined } : field))
      );
      log(t.activity.deletedGroup.replace("{name}", name || id), "group_delete");
    },
    moveGroup(id: string, targetId: string) {
      setGroups((prev) => moveItem(prev, id, targetId));
    },
  };
}
