"use client";

import { useId, useMemo, useState } from "react";
import { Calculator, Maximize2, Plus } from "lucide-react";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import { getPolygonArea } from "@/lib/geo";
import { formatDecares } from "@/lib/irrigation";
import {
  HARVEST_ENTRY_MODES,
  totalKgFor,
  yieldPerDecare,
  type HarvestEntryMode,
} from "@/lib/harvest";
import {
  SEED_CLASSES,
  fieldAfterSowing,
  formatSeedKg,
  formatSeedRate,
  seedClassLabel,
  seedRate,
  type SeedClass,
} from "@/lib/sowing";
import { draftNumber, nameKey, todayIso } from "@/lib/records";
import { type FieldPolygon } from "@/components/Map";
import { useFieldData } from "@/components/FieldDataProvider";
import { SELECT_CLASS } from "@/components/RecordControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** The form state. Figures stay as strings: a blank input is not a zero. */
export interface SowingDraft {
  date: string;
  crop: string;
  variety: string;
  seedClass: SeedClass | "";
  lotNo: string;
  area: string;
  mode: HarvestEntryMode;
  amount: string;
}

const EMPTY_RATE = { seeds: "", grain: "", purity: "", germination: "" };

// The calculator's inputs, in the order the label and the plan give them.
const RATE_INPUTS = ["seeds", "grain", "purity", "germination"] as const;

const INPUT_CLASS = "h-8 text-xs bg-white dark:bg-zinc-900";
const LABEL_CLASS = "text-xs text-zinc-600 dark:text-zinc-400";

/** The field's stored date as the day it stands for; see `fieldValuesFrom`. */
function dayOf(date: Date | undefined): string {
  return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}

interface SowingEntryProps {
  field: FieldPolygon;
  /** Values to start from instead of the defaults — the assistant's draft. */
  initial?: Partial<SowingDraft>;
}

/**
 * One sowing. The caller keys it by the field and by the dialog's opening, so
 * the defaults here — the whole parcel, today — are read afresh each time.
 */
export default function SowingEntry({ field, initial }: SowingEntryProps) {
  const { sowingLogs, setSowingLogs, setFields, canEdit } = useFieldData();
  const id = useId();

  const fieldArea = useMemo(() => getPolygonArea(field.coordinates), [field.coordinates]);
  const [draft, setDraft] = useState<SowingDraft>(() => ({
    date: todayIso(),
    crop: field.cropType ?? "",
    variety: "",
    seedClass: "",
    lotNo: "",
    area: fieldArea > 0 ? String(Math.round(fieldArea)) : "",
    mode: "perDecare",
    amount: "",
    ...initial,
  }));
  const [showRate, setShowRate] = useState(false);
  const [rate, setRate] = useState(EMPTY_RATE);
  const [updateField, setUpdateField] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Offered as they were typed before, so one variety does not end up under
  // two spellings and split its yields.
  const knownVarieties = useMemo(() => {
    const names = new Map<string, string>();
    for (const log of sowingLogs) {
      const key = nameKey(log.variety);
      if (key && !names.has(key)) names.set(key, log.variety);
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b, "tr"));
  }, [sowingLogs]);

  const set = <K extends keyof SowingDraft>(key: K, value: SowingDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setError(null);
    setNotice(null);
  };

  const areaSqm = draftNumber(draft.area);
  const amount = draftNumber(draft.amount);
  const seedKg = totalKgFor(draft.mode, amount, areaSqm);
  const sownRate = yieldPerDecare(seedKg, areaSqm);

  // The figure that was not typed, worked out from the one that was.
  const preview =
    seedKg > 0 && sownRate !== null
      ? draft.mode === "total"
        ? t.sowing.previewRate.replace("{value}", formatSeedRate(sownRate))
        : t.sowing.previewTotal.replace("{value}", formatSeedKg(seedKg))
      : null;

  const calculated = seedRate({
    seedsPerSqm: draftNumber(rate.seeds),
    thousandGrainG: draftNumber(rate.grain),
    purityPercent: draftNumber(rate.purity),
    germinationPercent: draftNumber(rate.germination),
  });

  // What saving would change on the field itself; null leaves nothing to ask.
  const fieldUpdate = fieldAfterSowing(
    {
      cropType: field.cropType ?? "",
      plantDate: dayOf(field.plantDate),
      harvestDate: dayOf(field.harvestDate),
    },
    { crop: draft.crop.trim(), date: draft.date }
  );

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const crop = draft.crop.trim();
    if (!crop) {
      setError(t.sowing.needsCrop);
      return;
    }
    if (!draft.date) {
      setError(t.sowing.needsDate);
      return;
    }
    if (areaSqm <= 0) {
      setError(t.sowing.needsArea);
      return;
    }

    setSowingLogs((prev) => [
      {
        id: createId(),
        fieldId: field.id,
        fieldName: field.name,
        date: draft.date,
        crop,
        variety: draft.variety.trim(),
        seedClass: draft.seedClass,
        lotNo: draft.lotNo.trim(),
        areaSqm,
        seedKg,
      },
      ...prev,
    ]);
    if (updateField && fieldUpdate) {
      setFields((prev) =>
        prev.map((item) =>
          item.id === field.id
            ? {
                ...item,
                cropType: fieldUpdate.cropType,
                plantDate: new Date(fieldUpdate.plantDate),
                harvestDate: fieldUpdate.clearHarvest ? undefined : item.harvestDate,
              }
            : item
        )
      );
    }
    // The next record on this field is another variety or another lot, so
    // everything the last label said goes, its class included.
    setDraft((prev) => ({ ...prev, variety: "", seedClass: "", lotNo: "", amount: "" }));
    setError(null);
    setNotice(t.sowing.saved);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="p-3.5 bg-zinc-50/80 dark:bg-zinc-900/50 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3"
    >
      <h4 className="text-xs font-bold text-zinc-700 dark:text-zinc-200 uppercase tracking-wide flex items-center gap-1.5">
        <Plus className="w-3.5 h-3.5" />
        {t.sowing.addTitle}
      </h4>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor={`${id}-crop`} className={LABEL_CLASS}>{t.sowing.crop}</Label>
          <Input
            id={`${id}-crop`}
            className={INPUT_CLASS}
            placeholder={t.harvest.cropPlaceholder}
            value={draft.crop}
            onChange={(event) => set("crop", event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-variety`} className={LABEL_CLASS}>{t.sowing.variety}</Label>
          <Input
            id={`${id}-variety`}
            className={INPUT_CLASS}
            placeholder={t.sowing.varietyPlaceholder}
            list={`${id}-varieties`}
            value={draft.variety}
            onChange={(event) => set("variety", event.target.value)}
          />
          <datalist id={`${id}-varieties`}>
            {knownVarieties.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-class`} className={LABEL_CLASS}>{t.sowing.seedClass}</Label>
          <select
            id={`${id}-class`}
            className={SELECT_CLASS}
            value={draft.seedClass}
            onChange={(event) => set("seedClass", event.target.value as SeedClass | "")}
          >
            <option value="">{t.sowing.classUnknown}</option>
            {SEED_CLASSES.map((seedClass) => (
              <option key={seedClass} value={seedClass}>
                {seedClassLabel(seedClass)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-lot`} className={LABEL_CLASS}>{t.sowing.lotNo}</Label>
          <Input
            id={`${id}-lot`}
            className={INPUT_CLASS}
            placeholder={t.sowing.lotNoPlaceholder}
            value={draft.lotNo}
            onChange={(event) => set("lotNo", event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-date`} className={LABEL_CLASS}>{t.sowing.date}</Label>
          <Input
            id={`${id}-date`}
            type="date"
            className={INPUT_CLASS}
            value={draft.date}
            onChange={(event) => set("date", event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor={`${id}-area`} className={LABEL_CLASS}>{t.sowing.area}</Label>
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
            id={`${id}-area`}
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            className={INPUT_CLASS}
            value={draft.area}
            onChange={(event) => set("area", event.target.value)}
          />
          <div className="h-4 text-[10px] text-zinc-400">{areaSqm > 0 && formatDecares(areaSqm)}</div>
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor={`${id}-amount`} className={LABEL_CLASS}>{t.sowing.amount}</Label>
          <button
            type="button"
            aria-expanded={showRate}
            onClick={() => setShowRate((shown) => !shown)}
            className="text-[10px] text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1 cursor-pointer"
          >
            <Calculator className="w-3 h-3" />
            {t.sowing.rateTitle}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input
            id={`${id}-amount`}
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            className={INPUT_CLASS}
            placeholder={draft.mode === "total" ? "240" : "20"}
            value={draft.amount}
            onChange={(event) => set("amount", event.target.value)}
          />
          <div
            role="radiogroup"
            aria-label={t.sowing.amount}
            className="grid grid-cols-2 rounded-md border border-zinc-200 dark:border-zinc-800 p-0.5 text-xs"
          >
            {HARVEST_ENTRY_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={draft.mode === mode}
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
        <div className="min-h-4 text-[11px] font-medium text-zinc-700 dark:text-zinc-200">{preview}</div>
      </div>

      {showRate && (
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {RATE_INPUTS.map((key) => (
              <div key={key} className="space-y-1 min-w-0">
                <Label htmlFor={`${id}-${key}`} className="text-[10px] text-zinc-500 dark:text-zinc-400">
                  {t.sowing.rateInputs[key]}
                </Label>
                <Input
                  id={`${id}-${key}`}
                  type="number"
                  min="0"
                  max={key === "purity" || key === "germination" ? "100" : undefined}
                  step="any"
                  inputMode="decimal"
                  className={INPUT_CLASS}
                  placeholder={t.sowing.ratePlaceholders[key]}
                  value={rate[key]}
                  onChange={(event) => setRate((prev) => ({ ...prev, [key]: event.target.value }))}
                />
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            {calculated === null ? (
              <span className="text-zinc-500 dark:text-zinc-400">{t.sowing.rateHint}</span>
            ) : (
              <>
                <span className="font-medium text-zinc-700 dark:text-zinc-200">
                  {formatSeedRate(calculated)}
                  {areaSqm > 0 &&
                    ` · ${t.sowing.previewTotal.replace(
                      "{value}",
                      formatSeedKg(totalKgFor("perDecare", calculated, areaSqm))
                    )}`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    set("mode", "perDecare");
                    // Three figures: a drill is not set any finer than that.
                    set("amount", String(Number(calculated.toPrecision(3))));
                  }}
                  className="text-brand-600 dark:text-brand-400 font-medium hover:underline cursor-pointer shrink-0"
                >
                  {t.sowing.rateUse}
                </button>
              </>
            )}
          </div>
          <p className="text-[10px] text-zinc-400">{t.sowing.rateNote}</p>
        </div>
      )}

      {canEdit && fieldUpdate && (
        <label className="flex items-start gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
          <input
            type="checkbox"
            className="mt-0.5 accent-brand-700"
            checked={updateField}
            onChange={(event) => setUpdateField(event.target.checked)}
          />
          <span>
            {t.sowing.updateField}
            {fieldUpdate.clearHarvest && ` ${t.sowing.updateFieldHarvest}`}
          </span>
        </label>
      )}

      <Button
        type="submit"
        size="sm"
        disabled={!canEdit}
        className="w-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs h-8"
      >
        {t.sowing.save}
      </Button>
      {!canEdit && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 text-center">{t.readOnlyNotice}</p>
      )}
      {error && <p className="text-[11px] text-rose-600 dark:text-rose-400 text-center">{error}</p>}
      {!error && notice && (
        <p className="text-[11px] text-brand-700 dark:text-brand-400 text-center">{notice}</p>
      )}
    </form>
  );
}
