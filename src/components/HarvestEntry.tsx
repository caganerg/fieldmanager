"use client";

import { useEffect, useMemo, useState } from "react";
import { Maximize2, Plus } from "lucide-react";
import { t } from "@/lib/translations";
import { createId, formatDay } from "@/lib/utils";
import { getPolygonArea } from "@/lib/geo";
import { formatDecares } from "@/lib/irrigation";
import {
  HARVEST_ENTRY_MODES,
  cropWithVariety,
  formatWeight,
  formatYield,
  totalKgFor,
  yieldPerDecare,
  type HarvestDraft,
} from "@/lib/harvest";
import { draftNumber, todayIso } from "@/lib/records";
import { sowingForHarvest, sowingsForField } from "@/lib/sowing";
import { type FieldPolygon } from "@/components/Map";
import { useFieldData } from "@/components/FieldDataProvider";
import { SELECT_CLASS } from "@/components/RecordControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function createDraft(field: FieldPolygon, areaSqm: number): HarvestDraft {
  return {
    date: todayIso(),
    crop: field.cropType ?? "",
    // The whole parcel is the common case; anything less is typed over it.
    area: areaSqm > 0 ? String(Math.round(areaSqm)) : "",
    mode: "perDecare",
    amount: "",
  };
}

interface HarvestEntryProps {
  field: FieldPolygon;
  /**
   * The side panel's version: the harvested area is the whole drawn parcel and
   * the crop is the field's own, so only the amount and the day are asked for.
   * The module dialog asks for both, for a harvest that took part of a field.
   */
  compact?: boolean;
  /**
   * Values to start from instead of the defaults — the assistant's draft. The
   * caller keys the form so these are read once, when it mounts.
   */
  initial?: Partial<HarvestDraft>;
}

/**
 * One harvest, entered either as a yield per decare or as the weight that came
 * off the field. Whichever was typed, the other is shown beside it before it is
 * saved, and the record keeps the weight and the area (see `lib/harvest.ts`).
 *
 * Shared by the side panel and the module dialog, so the two cannot disagree
 * about what a figure means. Callers key it by the field: a different field is
 * a different piece of land, and nothing typed for the last one applies to it.
 */
export default function HarvestEntry({ field, compact = false, initial }: HarvestEntryProps) {
  const { sowingLogs, setHarvestLogs, canEdit } = useFieldData();

  const fieldArea = useMemo(() => getPolygonArea(field.coordinates), [field.coordinates]);
  const [draft, setDraft] = useState<HarvestDraft>(() => ({
    ...createDraft(field, fieldArea),
    ...initial,
  }));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Whether the day was picked by hand. Until it is, the form follows today:
  // the side panel and a dialog opened once stay mounted, and a tab left open
  // overnight would otherwise offer yesterday. It catches up when the tab is
  // looked at again, and a save takes today whatever the box last showed.
  // A day the draft gave counts as picked: it is the day the person named.
  const [dayChosen, setDayChosen] = useState(Boolean(initial?.date));
  useEffect(() => {
    if (dayChosen) return;
    const followToday = () => {
      if (document.visibilityState !== "visible") return;
      const today = todayIso();
      setDraft((prev) => (prev.date === today ? prev : { ...prev, date: today }));
    };
    window.addEventListener("focus", followToday);
    document.addEventListener("visibilitychange", followToday);
    return () => {
      window.removeEventListener("focus", followToday);
      document.removeEventListener("visibilitychange", followToday);
    };
  }, [dayChosen]);

  const set = <K extends keyof HarvestDraft>(key: K, value: HarvestDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setError(null);
    setNotice(null);
  };

  // The sowing the harvest grew from, which is where its variety comes from.
  // Null follows the one that fits; anything else, "none" included, was picked.
  const [sowingChoice, setSowingChoice] = useState<string | null>(null);
  const sowings = useMemo(() => sowingsForField(sowingLogs, field.id), [sowingLogs, field.id]);
  const typedCrop = compact ? field.cropType ?? "" : draft.crop;
  const sowing =
    sowingChoice === null
      ? sowingForHarvest(sowings, { fieldId: field.id, crop: typedCrop, date: draft.date })
      : sowings.find((log) => log.id === sowingChoice) ?? null;

  const chooseSowing = (id: string) => {
    setSowingChoice(id);
    const crop = sowings.find((log) => log.id === id)?.crop;
    if (crop) set("crop", crop);
  };

  const areaSqm = compact ? fieldArea : draftNumber(draft.area);
  const amount = draftNumber(draft.amount);
  const totalKg = totalKgFor(draft.mode, amount, areaSqm);
  const yieldValue = yieldPerDecare(totalKg, areaSqm);

  // The figure that was not typed, worked out from the one that was.
  const preview =
    amount > 0 && areaSqm > 0
      ? draft.mode === "total"
        ? yieldValue !== null && t.harvest.previewYield.replace("{value}", formatYield(yieldValue))
        : t.harvest.previewTotal.replace("{value}", formatWeight(totalKg))
      : null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const date = dayChosen ? draft.date : todayIso();
    if (!date) {
      setError(t.harvest.needsDate);
      return;
    }
    if (areaSqm <= 0) {
      setError(t.harvest.needsArea);
      return;
    }
    if (totalKg <= 0) {
      setError(t.harvest.needsAmount);
      return;
    }

    setHarvestLogs((prev) => [
      {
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
      },
      ...prev,
    ]);
    setDraft((prev) => ({ ...prev, amount: "", date }));
    setError(null);
    setNotice(t.harvest.saved);
  };

  const amountLabel = draft.mode === "total" ? t.harvest.amountTotal : t.harvest.amountPerDecare;

  return (
    <form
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
          {t.harvest.addTitle}
        </h4>
      )}

      {!compact && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs text-zinc-600 dark:text-zinc-400">{t.harvest.crop}</Label>
            <Input
              className="h-8 text-xs bg-white dark:bg-zinc-900"
              placeholder={t.harvest.cropPlaceholder}
              value={draft.crop}
              onChange={(event) => {
                setSowingChoice(null);
                set("crop", event.target.value);
              }}
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <Label className="text-xs text-zinc-600 dark:text-zinc-400">{t.harvest.area}</Label>
              {fieldArea > 0 && (
                <button
                  type="button"
                  onClick={() => set("area", String(Math.round(fieldArea)))}
                  className="text-[10px] text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Maximize2 className="w-3 h-3" />
                  {t.harvest.wholeField}
                </button>
              )}
            </div>
            <Input
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              className="h-8 text-xs bg-white dark:bg-zinc-900"
              value={draft.area}
              onChange={(event) => set("area", event.target.value)}
            />
            <div className="h-4 text-[10px] text-zinc-400">
              {areaSqm > 0 && formatDecares(areaSqm)}
            </div>
          </div>
        </div>
      )}

      {sowings.length > 0 && (
        <div className="space-y-1">
          <Label className="text-xs text-zinc-600 dark:text-zinc-400">{t.harvest.sowing}</Label>
          <select
            className={SELECT_CLASS}
            aria-label={t.harvest.sowing}
            value={sowing?.id ?? ""}
            onChange={(event) => chooseSowing(event.target.value)}
          >
            <option value="">{t.harvest.sowingNone}</option>
            {sowings.map((log) => (
              <option key={log.id} value={log.id}>
                {[formatDay(log.date), cropWithVariety(log)].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="space-y-1">
        <Label className="text-xs text-zinc-600 dark:text-zinc-400">{t.harvest.modeLabel}</Label>
        <div
          role="radiogroup"
          aria-label={t.harvest.modeLabel}
          className="grid grid-cols-2 rounded-md border border-zinc-200 dark:border-zinc-800 p-0.5 text-xs"
        >
          {HARVEST_ENTRY_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={draft.mode === mode}
              title={t.harvest.modes[mode]}
              onClick={() => set("mode", mode)}
              className={`rounded px-2 py-1 transition-colors cursor-pointer ${
                draft.mode === mode
                  ? "bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300 font-medium"
                  : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              }`}
            >
              {t.harvest.modesShort[mode]}
            </button>
          ))}
        </div>
      </div>

      <div className={compact ? "grid grid-cols-2 gap-2" : "grid grid-cols-1 sm:grid-cols-2 gap-3"}>
        <div className="space-y-1 min-w-0">
          <Label className="text-xs text-zinc-600 dark:text-zinc-400">{amountLabel}</Label>
          <Input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            className="h-8 text-xs bg-white dark:bg-zinc-900"
            placeholder={draft.mode === "total" ? "5600" : "450"}
            value={draft.amount}
            onChange={(event) => set("amount", event.target.value)}
          />
        </div>
        <div className="space-y-1 min-w-0">
          <Label className="text-xs text-zinc-600 dark:text-zinc-400">{t.harvest.date}</Label>
          <Input
            type="date"
            className="h-8 text-xs bg-white dark:bg-zinc-900"
            value={draft.date}
            onChange={(event) => {
              setDayChosen(true);
              set("date", event.target.value);
            }}
          />
        </div>
      </div>

      <div className="min-h-4 text-[11px] text-zinc-500 dark:text-zinc-400">
        {preview ? (
          <>
            <span className="font-medium text-zinc-700 dark:text-zinc-200">{preview}</span>
            {areaSqm > 0 && <span className="text-zinc-400"> · {formatDecares(areaSqm)}</span>}
          </>
        ) : (
          compact && areaSqm > 0 && <span className="text-zinc-400">{formatDecares(areaSqm)}</span>
        )}
      </div>

      <Button
        type="submit"
        size="sm"
        disabled={!canEdit}
        className="w-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs h-8"
      >
        {t.harvest.save}
      </Button>
      {!canEdit && !compact && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 text-center">{t.readOnlyNotice}</p>
      )}
      {error && <p className="text-[11px] text-rose-600 dark:text-rose-400 text-center">{error}</p>}
      {!error && notice && (
        <p className="text-[11px] text-brand-700 dark:text-brand-400 text-center">{notice}</p>
      )}
    </form>
  );
}
