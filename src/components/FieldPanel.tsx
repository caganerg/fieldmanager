"use client";

import { useState, type ReactNode } from "react";
import { Palette, Plus, Save, X } from "lucide-react";

import { useFieldData } from "@/components/FieldDataProvider";
import FieldHarvestPanel from "@/components/FieldHarvestPanel";
import FieldSowingLine from "@/components/FieldSowingLine";
import GroupNameField from "@/components/GroupNameField";
import HarvestHoldNote from "@/components/HarvestHoldNote";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EMPTY_FIELD_FORM,
  formAfterChange,
  formFrom,
  valuesFrom,
  type FieldForm,
  type FieldValues,
} from "@/lib/field-form";
import { formatArea, formatDecares } from "@/lib/format";
import { getPolygonArea } from "@/lib/geo";
import { FIELD_COLORS } from "@/lib/map-constants";
import { t } from "@/lib/translations";
import { useFarmActions } from "@/lib/use-farm-actions";
import type { FieldGroup, FieldPolygon } from "@/lib/workspace";

/**
 * The panel on the right: one field's form, or one group's summary. What is
 * typed lives here and not on the dashboard, so a key press draws the form and
 * not the map. Mount it anew for another field or group (`key`).
 */

function PanelShell({
  title,
  onClose,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside className="w-80 shrink-0 border-l bg-white dark:bg-zinc-900 flex flex-col z-20">
      <div className="h-14 shrink-0 flex items-center justify-between px-6 border-b">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</h2>
        <button
          onClick={onClose}
          aria-label={t.closeBtn}
          className="p-2 -mr-2 text-zinc-400 hover:text-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-6 flex-1 overflow-y-auto space-y-6">{children}</div>
      {footer && (
        <div className="px-6 py-3 border-t flex items-center justify-between gap-2">{footer}</div>
      )}
    </aside>
  );
}

export function GroupPanel({ group, onClose }: { group: FieldGroup; onClose: () => void }) {
  const { fields, canEdit } = useFieldData();
  const { renameGroup } = useFarmActions();
  const own = fields.filter((field) => field.groupId === group.id);
  const crops = [...new Set(own.map((field) => field.cropType).filter(Boolean))];

  return (
    <PanelShell title={t.groupDetail} onClose={onClose}>
      <GroupNameField
        name={group.name}
        disabled={!canEdit}
        onRename={(name) => renameGroup(group.id, name)}
      />
      <div className="space-y-4 pt-4 border-t border-zinc-100 dark:border-zinc-800">
        <div>
          <div className="text-sm text-zinc-500 mb-1">{t.totalFields}</div>
          <div className="font-medium">
            {own.length} {t.itemsCount}
          </div>
        </div>
        <div>
          <div className="text-sm text-zinc-500 mb-1">{t.plantedCrops}</div>
          {crops.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {crops.map((crop) => (
                <span
                  key={crop}
                  className="px-2 py-1 bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-400 rounded-md text-sm border border-brand-100 dark:border-brand-800"
                >
                  {crop}
                </span>
              ))}
            </div>
          ) : (
            <div className="text-sm text-zinc-400 italic">{t.noCropInfo}</div>
          )}
        </div>
      </div>
    </PanelShell>
  );
}

/** A parcel that has been drawn and not saved yet. */
export interface DrawnParcel {
  coordinates: FieldPolygon["coordinates"];
  /** The group that was open when it was drawn, if any. */
  groupId: string;
}

interface FieldPanelProps {
  /** The field being edited, or the parcel a new one is being made of. */
  subject: FieldPolygon | DrawnParcel;
  onSave: (values: FieldValues) => void;
  /** Left out for a parcel that is no field yet. */
  onDelete?: () => void;
  onClose: () => void;
}

export function FieldPanel({ subject, onSave, onDelete, onClose }: FieldPanelProps) {
  const { fields, groups, canEdit } = useFieldData();
  const field = "id" in subject ? subject : undefined;
  const [defaultName] = useState(() => `${t.fieldDefaultName} ${fields.length + 1}`);

  const [form, setForm] = useState<FieldForm>(() =>
    "id" in subject
      ? formFrom(subject)
      : { ...EMPTY_FIELD_FORM, name: defaultName, groupId: subject.groupId }
  );
  const [shownField, setShownField] = useState(field);
  if (field !== shownField) {
    setShownField(field);
    if (field && shownField) setForm(formAfterChange(form, shownField, field));
  }
  const set = (values: Partial<FieldForm>) => setForm({ ...form, ...values });

  const handleSave = () => {
    // An emptied name keeps the one the field had, and the form says so.
    const name = form.name.trim() || (field ? field.name || t.fieldDefaultName : defaultName);
    const next = { ...form, name };
    setForm(next);
    onSave(valuesFrom(next));
  };

  const areaSqm = getPolygonArea(subject.coordinates);

  return (
    <PanelShell
      title={field ? t.editField : t.newFieldDetail}
      onClose={onClose}
      footer={
        canEdit && (
          <>
            {onDelete && (
              <Button
                variant="ghost"
                type="button"
                className="text-zinc-500 hover:text-rose-700 dark:hover:text-rose-400"
                onClick={onDelete}
              >
                {t.deleteBtn}
              </Button>
            )}
            <Button className="ml-auto" onClick={handleSave}>
              <Save className="w-4 h-4 mr-2" />
              {t.saveBtn}
            </Button>
          </>
        )
      }
    >
      {/* One switch for the whole form: a read-only account can read what a field
          holds, and every control in here is off. */}
      <fieldset disabled={!canEdit} className="min-w-0 space-y-6">
        <div className="space-y-2">
          <Label htmlFor="name">{t.fieldName}</Label>
          <Input
            id="name"
            value={form.name}
            onChange={(event) => set({ name: event.target.value })}
            placeholder={t.fieldNamePlaceholder}
          />
        </div>

        {areaSqm > 0 && (
          <div className="border-y border-zinc-200 dark:border-zinc-800 py-2.5 text-sm">
            <div className="flex items-baseline justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">{t.fieldArea}</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{formatDecares(areaSqm)}</span>
            </div>
            <div className="flex items-baseline justify-end text-xs text-zinc-500 dark:text-zinc-400">
              {formatArea(areaSqm)}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="groupId">{t.groupLabel}</Label>
          <select
            id="groupId"
            value={form.groupId}
            onChange={(event) => set({ groupId: event.target.value })}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">{t.ungrouped}</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="cropType">{t.cropLabel}</Label>
          <Input
            id="cropType"
            value={form.cropType}
            onChange={(event) => set({ cropType: event.target.value })}
            placeholder={t.cropPlaceholder}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="plantDate">{t.plantDate}</Label>
          <Input
            id="plantDate"
            type="date"
            value={form.plantDate}
            onChange={(event) => set({ plantDate: event.target.value })}
          />
          {field && <FieldSowingLine fieldId={field.id} />}
        </div>

        <div className="space-y-2">
          <Label htmlFor="harvestDate">{t.harvestDate}</Label>
          <Input
            id="harvestDate"
            type="date"
            value={form.harvestDate}
            onChange={(event) => set({ harvestDate: event.target.value })}
          />
          {field && <HarvestHoldNote field={field} day={form.harvestDate} expected />}
        </div>

        {/* Yield sits under the expected harvest date, for a field that exists: a
            parcel still being made has no records yet. */}
        {field && <FieldHarvestPanel field={field} />}

        <ColorField color={form.color} onChange={(color) => set({ color })} />

        {!field && (
          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <div className="text-xs text-zinc-500 mb-2">{t.coordinateData}</div>
            <div className="bg-zinc-50 dark:bg-zinc-950 p-2 rounded text-xs text-zinc-600">
              {subject.coordinates.length} {t.pointsDrawn}
            </div>
          </div>
        )}
      </fieldset>
    </PanelShell>
  );
}

const CHOSEN_SWATCH =
  "ring-2 ring-offset-2 ring-zinc-800 dark:ring-white dark:ring-offset-zinc-900";

/** The marker beside the field's name in the list; the map does not follow it. */
function ColorField({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  const isCustom = color !== "" && !FIELD_COLORS.some((preset) => preset.color === color);
  return (
    <div className="space-y-2">
      <Label className="flex items-center gap-1.5">
        <Palette className="w-3.5 h-3.5" />
        {t.fieldColor}
      </Label>
      <p className="text-xs text-zinc-500">{t.fieldColorHint}</p>
      <div className="flex flex-wrap gap-2">
        {FIELD_COLORS.map((preset) => (
          <button
            key={preset.color}
            type="button"
            title={t.colorNames[preset.name]}
            aria-label={t.colorNames[preset.name]}
            aria-pressed={color === preset.color}
            onClick={() => onChange(color === preset.color ? "" : preset.color)}
            className={`w-7 h-7 rounded transition-shadow ${color === preset.color ? CHOSEN_SWATCH : ""}`}
            style={{ backgroundColor: preset.color }}
          />
        ))}
      </div>
      <div className="flex items-center gap-2 mt-2">
        <label className="relative cursor-pointer">
          <input
            type="color"
            aria-label={t.colorCustom}
            value={color || FIELD_COLORS[0].color}
            onChange={(event) => onChange(event.target.value)}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div
            className={`w-7 h-7 rounded flex items-center justify-center transition-shadow ${isCustom ? CHOSEN_SWATCH : ""}`}
            style={{ backgroundColor: isCustom ? color : "#d1d5db" }}
          >
            <Plus className="w-3.5 h-3.5 text-white drop-shadow-sm" />
          </div>
        </label>
        <span className="text-xs text-zinc-500">{t.colorCustom}</span>
        {color && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="ml-auto text-xs text-zinc-400 hover:text-red-500 transition-colors"
          >
            {t.colorRemove}
          </button>
        )}
      </div>
    </div>
  );
}
