"use client";

import { useEffect, useState } from "react";

import { useFieldData } from "@/components/FieldDataProvider";
import HarvestHoldNote from "@/components/HarvestHoldNote";
import {
  AreaField,
  InputField,
  ModeToggle,
  NumberField,
  RecordForm,
  SelectField,
  wholeArea,
  type FormMessage,
} from "@/components/RecordControls";
import { formatDay, formatDecares, formatWeight, formatYield } from "@/lib/format";
import { getPolygonArea } from "@/lib/geo";
import {
  cropWithVariety,
  totalKgFor,
  yieldPerDecare,
  type HarvestDraft,
  type HarvestLog,
} from "@/lib/harvest";
import { draftNumber, todayIso } from "@/lib/records";
import { sowingForHarvest, sowingsForField } from "@/lib/sowing";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import type { FieldPolygon } from "@/lib/workspace";

/**
 * Today, until somebody picks another day.
 *
 * The side panel stays mounted, and a tab left open overnight would otherwise
 * offer yesterday. It catches up when the tab is looked at again, and a save
 * takes today whatever the box last showed. A day given to start from counts as
 * picked: it is the day the person named.
 */
function useHarvestDay(initial: string | undefined) {
  const [chosen, setChosen] = useState<string | null>(initial ?? null);
  const [today, setToday] = useState(todayIso);
  const isFollowing = chosen === null;

  useEffect(() => {
    if (!isFollowing) return;
    const catchUp = () => {
      if (document.visibilityState === "visible") setToday(todayIso());
    };
    window.addEventListener("focus", catchUp);
    document.addEventListener("visibilitychange", catchUp);
    return () => {
      window.removeEventListener("focus", catchUp);
      document.removeEventListener("visibilitychange", catchUp);
    };
  }, [isFollowing]);

  return {
    day: chosen ?? today,
    setDay: setChosen,
    /** The day to save; the box is brought up to it. */
    settle: () => {
      if (chosen !== null) return chosen;
      const now = todayIso();
      setToday(now);
      return now;
    },
  };
}

interface HarvestEntryProps {
  field: FieldPolygon;
  /**
   * The side panel's version: the harvested area is the whole drawn parcel and
   * the crop is the field's own, so only the amount and the day are asked for.
   * The module asks for both, for a harvest that took part of a field.
   */
  compact?: boolean;
  /** Values to start from instead of the defaults — the assistant's draft. */
  initial?: Partial<HarvestDraft>;
}

/**
 * One harvest, entered either as a yield per decare or as the weight that came
 * off the field. Whichever was typed, the other is shown beside it before it is
 * saved, and the record keeps the weight and the area (see `lib/harvest.ts`).
 *
 * Shared by the side panel and the module, so the two cannot disagree about
 * what a figure means. Callers key it by the field: a different field is a
 * different piece of land, and nothing typed for the last one applies to it.
 */
export default function HarvestEntry({ field, compact = false, initial }: HarvestEntryProps) {
  const { sowingLogs, setHarvestLogs } = useFieldData();
  const fieldArea = getPolygonArea(field.coordinates);
  const { day, setDay, settle } = useHarvestDay(initial?.date);
  const [draft, setDraft] = useState<Omit<HarvestDraft, "date">>(() => ({
    crop: initial?.crop ?? field.cropType ?? "",
    area: initial?.area ?? wholeArea(fieldArea),
    mode: initial?.mode ?? "perDecare",
    amount: initial?.amount ?? "",
  }));
  const [message, setMessage] = useState<FormMessage>(null);

  const edit = (changes: Partial<typeof draft>) => {
    setDraft({ ...draft, ...changes });
    setMessage(null);
  };

  // The sowing the harvest grew from, which is where its variety comes from.
  // Null follows the one that fits; anything else, "none" included, was picked.
  const [sowingChoice, setSowingChoice] = useState<string | null>(null);
  const sowings = sowingsForField(sowingLogs, field.id);
  const typedCrop = compact ? field.cropType ?? "" : draft.crop;
  const sowing =
    sowingChoice === null
      ? sowingForHarvest(sowings, { fieldId: field.id, crop: typedCrop, date: day })
      : sowings.find((log) => log.id === sowingChoice) ?? null;

  const chooseSowing = (id: string) => {
    setSowingChoice(id);
    const crop = sowings.find((log) => log.id === id)?.crop;
    if (crop) edit({ crop });
  };

  const areaSqm = compact ? fieldArea : draftNumber(draft.area);
  const totalKg = totalKgFor(draft.mode, draftNumber(draft.amount), areaSqm);
  const yieldValue = yieldPerDecare(totalKg, areaSqm);

  const handleSave = () => {
    const date = settle();
    const problem = !date
      ? t.harvest.needsDate
      : areaSqm <= 0
        ? t.harvest.needsArea
        : totalKg <= 0
          ? t.harvest.needsAmount
          : null;
    if (problem) {
      setMessage({ kind: "error", text: problem });
      return;
    }
    const log: HarvestLog = {
      id: createId(),
      fieldId: field.id,
      fieldName: field.name,
      date,
      // The panel has no crop of its own to type, so a sowing says it best.
      crop: ((compact && sowing?.crop) || typedCrop).trim(),
      areaSqm,
      totalKg,
      sowingId: sowing?.id ?? "",
      variety: sowing?.variety ?? "",
    };
    setHarvestLogs((prev) => [log, ...prev]);
    edit({ amount: "" });
    setMessage({ kind: "saved", text: t.harvest.saved });
  };

  // The figure that was not typed, worked out from the one that was.
  const preview =
    yieldValue === null
      ? null
      : draft.mode === "total"
        ? t.harvest.previewYield.replace("{value}", formatYield(yieldValue))
        : t.harvest.previewTotal.replace("{value}", formatWeight(totalKg));

  return (
    <RecordForm
      compact={compact}
      title={t.harvest.addTitle}
      saveLabel={t.harvest.save}
      message={message}
      onSave={handleSave}
    >
      {!compact && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <InputField
            label={t.harvest.crop}
            placeholder={t.harvest.cropPlaceholder}
            value={draft.crop}
            onChange={(crop) => {
              setSowingChoice(null);
              edit({ crop });
            }}
          />
          <AreaField
            label={t.harvest.area}
            value={draft.area}
            fieldAreaSqm={fieldArea}
            onChange={(area) => edit({ area })}
          />
        </div>
      )}

      {sowings.length > 0 && (
        <SelectField label={t.harvest.sowing} value={sowing?.id ?? ""} onChange={chooseSowing}>
          <option value="">{t.harvest.sowingNone}</option>
          {sowings.map((log) => (
            <option key={log.id} value={log.id}>
              {[formatDay(log.date), cropWithVariety(log)].filter(Boolean).join(" · ")}
            </option>
          ))}
        </SelectField>
      )}

      <div className="space-y-1">
        <span className="block text-xs font-medium leading-none text-zinc-600 dark:text-zinc-400">
          {t.harvest.modeLabel}
        </span>
        <ModeToggle label={t.harvest.modeLabel} mode={draft.mode} onChange={(mode) => edit({ mode })} />
      </div>

      <div className={compact ? "grid grid-cols-2 gap-2" : "grid grid-cols-1 sm:grid-cols-2 gap-3"}>
        <NumberField
          label={draft.mode === "total" ? t.harvest.amountTotal : t.harvest.amountPerDecare}
          placeholder={draft.mode === "total" ? "5600" : "450"}
          value={draft.amount}
          onChange={(amount) => edit({ amount })}
        />
        <InputField
          type="date"
          label={t.harvest.date}
          value={day}
          onChange={(value) => {
            setDay(value);
            setMessage(null);
          }}
        />
      </div>

      <div className="min-h-4 text-[11px] text-zinc-400">
        {preview && <span className="font-medium text-zinc-700 dark:text-zinc-200">{preview}</span>}
        {preview && " · "}
        {(preview || compact) && areaSqm > 0 && formatDecares(areaSqm)}
      </div>

      {/* The side panel's form is always there and opens on today, so it speaks
          up only once a harvest is being entered. */}
      {(!compact || draft.amount !== "") && <HarvestHoldNote field={field} day={day} />}
    </RecordForm>
  );
}
