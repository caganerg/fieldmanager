"use client";

import { useId, useState } from "react";
import { Calculator } from "lucide-react";

import { useFieldData } from "@/components/FieldDataProvider";
import {
  AreaField,
  InputField,
  LinkButton,
  ModeToggle,
  NumberField,
  RecordForm,
  SelectField,
  wholeArea,
  type FormMessage,
} from "@/components/RecordControls";
import { formatSeedKg, formatSeedRate } from "@/lib/format";
import { getPolygonArea } from "@/lib/geo";
import { totalKgFor, yieldPerDecare, type HarvestEntryMode } from "@/lib/harvest";
import { dateOf, dayOf, draftNumber, nameKey, todayIso } from "@/lib/records";
import {
  SEED_CLASSES,
  fieldAfterSowing,
  seedClassLabel,
  seedRate,
  type SeedClass,
  type SowingLog,
} from "@/lib/sowing";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import type { FieldPolygon } from "@/lib/workspace";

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

/**
 * The varieties recorded so far, as they were typed before: offered, so that
 * one variety does not end up under two spellings and split its yields.
 */
function varietiesIn(logs: SowingLog[]): string[] {
  const names = new Map<string, string>();
  for (const log of logs) {
    const key = nameKey(log.variety);
    if (key && !names.has(key)) names.set(key, log.variety);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b, "tr"));
}

interface SowingEntryProps {
  field: FieldPolygon;
  /** Values to start from instead of the defaults — the assistant's draft. */
  initial?: Partial<SowingDraft>;
}

/** One sowing. The caller keys it by the field, whose parcel and crop it starts on. */
export default function SowingEntry({ field, initial }: SowingEntryProps) {
  const { sowingLogs, setSowingLogs, setFields, canEdit } = useFieldData();
  const varietiesId = useId();

  const fieldArea = getPolygonArea(field.coordinates);
  const [draft, setDraft] = useState<SowingDraft>(() => ({
    date: todayIso(),
    crop: field.cropType ?? "",
    variety: "",
    seedClass: "",
    lotNo: "",
    area: wholeArea(fieldArea),
    mode: "perDecare",
    amount: "",
    ...initial,
  }));
  const [showRate, setShowRate] = useState(false);
  const [updateField, setUpdateField] = useState(true);
  const [message, setMessage] = useState<FormMessage>(null);

  const edit = (changes: Partial<SowingDraft>) => {
    setDraft({ ...draft, ...changes });
    setMessage(null);
  };

  const areaSqm = draftNumber(draft.area);
  const seedKg = totalKgFor(draft.mode, draftNumber(draft.amount), areaSqm);
  const sownRate = yieldPerDecare(seedKg, areaSqm);
  // The figure that was not typed, worked out from the one that was.
  const preview =
    sownRate === null
      ? null
      : draft.mode === "total"
        ? t.sowing.previewRate.replace("{value}", formatSeedRate(sownRate))
        : t.sowing.previewTotal.replace("{value}", formatSeedKg(seedKg));

  // What saving would change on the field itself; null leaves nothing to ask.
  const fieldUpdate = fieldAfterSowing(
    {
      cropType: field.cropType ?? "",
      plantDate: dayOf(field.plantDate),
      harvestDate: dayOf(field.harvestDate),
    },
    { crop: draft.crop.trim(), date: draft.date }
  );

  const handleSave = () => {
    const crop = draft.crop.trim();
    const problem = !crop
      ? t.sowing.needsCrop
      : !draft.date
        ? t.sowing.needsDate
        : areaSqm <= 0
          ? t.sowing.needsArea
          : null;
    if (problem) {
      setMessage({ kind: "error", text: problem });
      return;
    }
    const log: SowingLog = {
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
    };
    setSowingLogs((prev) => [log, ...prev]);
    if (updateField && fieldUpdate) {
      const changes = {
        cropType: fieldUpdate.cropType,
        plantDate: dateOf(fieldUpdate.plantDate),
        ...(fieldUpdate.clearHarvest && { harvestDate: undefined }),
      };
      setFields((prev) => prev.map((item) => (item.id === field.id ? { ...item, ...changes } : item)));
    }
    // The next record on this field is another variety or another lot, so
    // everything the last label said goes, its class included.
    edit({ variety: "", seedClass: "", lotNo: "", amount: "" });
    setMessage({ kind: "saved", text: t.sowing.saved });
  };

  return (
    <RecordForm
      title={t.sowing.addTitle}
      saveLabel={t.sowing.save}
      message={message}
      onSave={handleSave}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <InputField
          label={t.sowing.crop}
          placeholder={t.harvest.cropPlaceholder}
          value={draft.crop}
          onChange={(crop) => edit({ crop })}
        />
        <InputField
          label={t.sowing.variety}
          placeholder={t.sowing.varietyPlaceholder}
          list={varietiesId}
          value={draft.variety}
          onChange={(variety) => edit({ variety })}
        >
          <datalist id={varietiesId}>
            {varietiesIn(sowingLogs).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </InputField>
        <SelectField
          label={t.sowing.seedClass}
          value={draft.seedClass}
          onChange={(seedClass) => edit({ seedClass: seedClass as SeedClass | "" })}
        >
          <option value="">{t.sowing.classUnknown}</option>
          {SEED_CLASSES.map((seedClass) => (
            <option key={seedClass} value={seedClass}>
              {seedClassLabel(seedClass)}
            </option>
          ))}
        </SelectField>
        <InputField
          label={t.sowing.lotNo}
          placeholder={t.sowing.lotNoPlaceholder}
          value={draft.lotNo}
          onChange={(lotNo) => edit({ lotNo })}
        />
        <InputField
          type="date"
          label={t.sowing.date}
          value={draft.date}
          onChange={(date) => edit({ date })}
        />
        <AreaField
          label={t.sowing.area}
          value={draft.area}
          fieldAreaSqm={fieldArea}
          onChange={(area) => edit({ area })}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 items-end">
        <NumberField
          label={t.sowing.amount}
          placeholder={draft.mode === "total" ? "240" : "20"}
          value={draft.amount}
          onChange={(amount) => edit({ amount })}
        />
        <div className="space-y-1">
          <div className="flex justify-end">
            <LinkButton icon={Calculator} aria-expanded={showRate} onClick={() => setShowRate(!showRate)}>
              {t.sowing.rateTitle}
            </LinkButton>
          </div>
          <ModeToggle label={t.sowing.amount} mode={draft.mode} onChange={(mode) => edit({ mode })} />
        </div>
        <div className="col-span-2 -mt-2 min-h-4 text-[11px] font-medium text-zinc-700 dark:text-zinc-200">
          {preview}
        </div>
      </div>

      {showRate && (
        <RateCalculator
          areaSqm={areaSqm}
          onUse={(rate) => edit({ mode: "perDecare", amount: rate })}
        />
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
    </RecordForm>
  );
}

// The calculator's inputs, in the order the label and the plan give them.
const RATE_INPUTS = ["seeds", "grain", "purity", "germination"] as const;
const EMPTY_RATE = { seeds: "", grain: "", purity: "", germination: "" };

/** The rate to sow, from what the seed's label says and the stand aimed at. */
function RateCalculator({ areaSqm, onUse }: { areaSqm: number; onUse: (rate: string) => void }) {
  const [values, setValues] = useState(EMPTY_RATE);
  const rate = seedRate({
    seedsPerSqm: draftNumber(values.seeds),
    thousandGrainG: draftNumber(values.grain),
    purityPercent: draftNumber(values.purity),
    germinationPercent: draftNumber(values.germination),
  });
  const total =
    rate !== null && areaSqm > 0
      ? ` · ${t.sowing.previewTotal.replace("{value}", formatSeedKg(totalKgFor("perDecare", rate, areaSqm)))}`
      : "";

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-2">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {RATE_INPUTS.map((key) => (
          <NumberField
            key={key}
            label={t.sowing.rateInputs[key]}
            max={key === "purity" || key === "germination" ? "100" : undefined}
            placeholder={t.sowing.ratePlaceholders[key]}
            value={values[key]}
            onChange={(value) => setValues({ ...values, [key]: value })}
          />
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        {rate === null ? (
          <span className="text-zinc-500 dark:text-zinc-400">{t.sowing.rateHint}</span>
        ) : (
          <>
            <span className="font-medium text-zinc-700 dark:text-zinc-200">
              {formatSeedRate(rate)}
              {total}
            </span>
            <button
              type="button"
              // Three figures: a drill is not set any finer than that.
              onClick={() => onUse(String(Number(rate.toPrecision(3))))}
              className="text-brand-600 dark:text-brand-400 font-medium hover:underline cursor-pointer shrink-0"
            >
              {t.sowing.rateUse}
            </button>
          </>
        )}
      </div>
      <p className="text-[10px] text-zinc-400">{t.sowing.rateNote}</p>
    </div>
  );
}
