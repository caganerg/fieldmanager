"use client";

import { useState } from "react";
import { Activity, CalendarDays } from "lucide-react";

import FertilizerTypesSection from "@/components/FertilizerTypesSection";
import { useFieldData } from "@/components/FieldDataProvider";
import {
  AskAssistantButton,
  FieldSelect,
  INPUT_CLASS,
  InputField,
  NumberField,
  RecordForm,
  RecordList,
  RecordRow,
  RowDeleteButton,
  RowFigure,
  STAT_GRID,
  SelectField,
  SummaryCard,
  draftOf,
  missingField,
  openingFieldId,
  without,
  type FormMessage,
  type ModuleProps,
} from "@/components/RecordControls";
import SoilReadingTile from "@/components/SoilReadingTile";
import { Input } from "@/components/ui/input";
import {
  FERTILIZER_PRESETS,
  byNewestFertilizer,
  fertilizerTypeKey,
  matchFertilizerType,
  type FertilizerLog,
} from "@/lib/field-data";
import { formatDay } from "@/lib/format";
import { draftNumber, isoDay, todayIso } from "@/lib/records";
import {
  SOIL_INORGANIC_KEYS,
  SOIL_ORGANIC_KEYS,
  analysesForField,
  measuredKeys,
  type SoilAnalysis,
  type SoilMeasurementKey,
} from "@/lib/soil";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import type { Workspace } from "@/lib/workspace";

// The option that turns the type list into a text box. Not a product name a
// record could carry: a type is never stored empty, and this one is reserved.
const NEW_TYPE = "\u0000new";
const DEFAULT_AMOUNT = 15;

interface FertilizerDraft {
  fieldId: string;
  type: string;
  customType: string;
  amount: string;
  date: string;
}

/**
 * The form starts on the product and dose recorded last, because a farm
 * fertilises several fields with one product in a row.
 *
 * From the assistant's draft, a product the farm already has is picked from the
 * list whatever its spelling; one it does not have lands in the "new type" box,
 * where saving would add it, so a new product is something the person sees being
 * added rather than a side effect.
 */
function openingDraft(
  { fields, fertilizerLogs }: Workspace,
  types: string[],
  { selectedFieldId, draft }: ModuleProps
): FertilizerDraft {
  const proposal = draftOf(draft, "fertilizer");
  const last: FertilizerLog | undefined = fertilizerLogs[0];
  const fresh: FertilizerDraft = {
    fieldId: openingFieldId(fields, selectedFieldId, proposal),
    type: matchFertilizerType(last?.type ?? "", types) ?? FERTILIZER_PRESETS[0],
    customType: "",
    amount: String(draftNumber(last?.amount ?? "") || DEFAULT_AMOUNT),
    date: todayIso(),
  };
  if (!proposal) return fresh;
  const known = matchFertilizerType(proposal.type, types);
  return {
    ...fresh,
    date: proposal.date || fresh.date,
    type: proposal.type ? known ?? NEW_TYPE : fresh.type,
    customType: known ? "" : proposal.type,
    amount: proposal.amountKgPerDa > 0 ? String(proposal.amountKgPerDa) : fresh.amount,
  };
}

export default function FertilizerModule(props: ModuleProps) {
  const farm = useFieldData();
  const { fields, fertilizerLogs, setFertilizerLogs, fertilizerTypes, setFertilizerTypes } = farm;

  // The presets, then what the farm added, in the order it was added. The added
  // ones are their own slice of the document, so a type is on everybody's list
  // from the moment it is added, whether or not anything was recorded with it.
  const customTypes = fertilizerTypes.map((type) => type.name);
  const allTypes = [...FERTILIZER_PRESETS, ...customTypes];

  const [draft, setDraft] = useState(() => openingDraft(farm, allTypes, props));
  const [message, setMessage] = useState<FormMessage>(null);
  const edit = (changes: Partial<FertilizerDraft>) => {
    setDraft({ ...draft, ...changes });
    setMessage(null);
  };

  // A type that was renamed or deleted since it was picked is no longer on the
  // list; the form falls back to the first preset rather than holding a value
  // the select cannot show.
  const selectedType =
    draft.type === NEW_TYPE || allTypes.includes(draft.type) ? draft.type : FERTILIZER_PRESETS[0];
  const isNewType = selectedType === NEW_TYPE;
  const typedName = draft.customType.trim().replace(/\s+/g, " ");
  // A name that is already on the list is that entry, whatever its case, so a
  // record does not split one product into "Üre" and "üre".
  const existingType = allTypes.find((type) => fertilizerTypeKey(type) === fertilizerTypeKey(typedName));
  const chosenType = isNewType ? existingType ?? typedName : selectedType;

  // A record is listed under the name its field has now. The name it was written
  // under is what is left to show once the field is gone.
  const fieldNames = new Map(fields.map((field) => [field.id, field.name]));
  const history = [...fertilizerLogs].sort(byNewestFertilizer);

  const handleSave = () => {
    const field = fields.find((item) => item.id === draft.fieldId);
    const amount = draftNumber(draft.amount);
    if (chosenType === "") return;
    if (!field || amount <= 0 || isoDay(draft.date) === "") {
      const text = !field
        ? missingField(fields)
        : amount <= 0
          ? t.fertilizer.needsAmount
          : t.fertilizer.needsDate;
      setMessage({ kind: "error", text });
      return;
    }
    const log: FertilizerLog = {
      id: createId(),
      fieldId: field.id,
      fieldName: field.name,
      date: draft.date,
      type: chosenType,
      amount: `${amount} kg/da`,
    };
    setFertilizerLogs((prev) => [log, ...prev]);
    // A name typed in here joins the list in the same step as the record, so one
    // undo takes back both.
    if (isNewType && !existingType) {
      setFertilizerTypes((prev) => [...prev, { id: createId(), name: chosenType }]);
    }
    edit({ type: chosenType, customType: "" });
  };

  return (
    <>
      <AskAssistantButton topic="fertilizer" fieldId={draft.fieldId} />

      {/* What the soil already holds. A dosage picked without it is a guess, so
          it sits above the form rather than behind the soil module. Only the
          newest report counts: an older sample was superseded by it. */}
      <SoilHolds analysis={analysesForField(farm.soilAnalyses, draft.fieldId)[0]} />

      <RecordForm
        // The checks in handleSave speak Turkish; the browser's own may not.
        noValidate
        title={t.fertilizer.addTitle}
        saveLabel={t.fertilizer.save}
        message={fields.length === 0 ? { kind: "error", text: t.logNeedsField } : message}
        canSave={fields.length > 0 && chosenType !== ""}
        onSave={handleSave}
      >
        <div className="grid grid-cols-2 gap-3">
          <FieldSelect value={draft.fieldId} onChange={(fieldId) => edit({ fieldId })} />
          <NumberField
            label={t.fertilizer.dosage}
            placeholder={String(DEFAULT_AMOUNT)}
            value={draft.amount}
            onChange={(amount) => edit({ amount })}
          />
          <div className="space-y-1 min-w-0">
            <SelectField
              label={t.fertilizer.type}
              value={selectedType}
              onChange={(type) => edit({ type })}
            >
              {FERTILIZER_PRESETS.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
              {customTypes.length > 0 && (
                <optgroup label={t.fertilizer.customTypes}>
                  {customTypes.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </optgroup>
              )}
              <option value={NEW_TYPE}>{t.fertilizer.newType}</option>
            </SelectField>
            {isNewType && (
              <Input
                autoFocus
                maxLength={128}
                className={INPUT_CLASS}
                placeholder={t.fertilizer.newTypePlaceholder}
                aria-label={t.fertilizer.newTypeLabel}
                value={draft.customType}
                onChange={(event) => edit({ customType: event.target.value })}
              />
            )}
          </div>
          <InputField
            type="date"
            label={t.fertilizer.date}
            value={draft.date}
            onChange={(date) => edit({ date })}
          />
        </div>
      </RecordForm>

      <FertilizerTypesSection
        onRenamed={(from, to) => {
          if (draft.type === from) setDraft({ ...draft, type: to });
        }}
      />

      <RecordList
        title={t.fertilizer.historyTitle}
        items={history}
        itemKey={(log) => log.id}
        empty={t.fertilizer.empty}
      >
        {(log) => (
          <RecordRow title={fieldNames.get(log.fieldId) ?? log.fieldName} detail={`(${log.type})`}>
            <RowFigure>{log.amount}</RowFigure>
            <span className="text-zinc-400">{formatDay(log.date)}</span>
            <RowDeleteButton
              label={t.fertilizer.delete}
              onClick={() => setFertilizerLogs(without(log.id))}
            />
          </RecordRow>
        )}
      </RecordList>
    </>
  );
}

function SoilHolds({ analysis }: { analysis: SoilAnalysis | undefined }) {
  const organic = analysis ? measuredKeys(analysis, SOIL_ORGANIC_KEYS) : [];
  const inorganic = analysis ? measuredKeys(analysis, SOIL_INORGANIC_KEYS) : [];
  return (
    <SummaryCard
      title={t.fertilizer.soilTitle}
      icon={Activity}
      aside={
        analysis && (
          <span className="flex items-center gap-1">
            <CalendarDays className="w-3 h-3" />
            {formatDay(analysis.sampleDate) || "—"}
          </span>
        )
      }
    >
      {analysis && organic.length + inorganic.length > 0 ? (
        <div className="space-y-2">
          <Readings title={t.fertilizer.soilOrganic} analysis={analysis} keys={organic} />
          <Readings title={t.fertilizer.soilInorganic} analysis={analysis} keys={inorganic} />
        </div>
      ) : (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          {analysis ? t.fertilizer.soilNoReadings : t.fertilizer.soilEmpty}
        </p>
      )}
    </SummaryCard>
  );
}

function Readings({
  title,
  analysis,
  keys,
}: {
  title: string;
  analysis: SoilAnalysis;
  keys: SoilMeasurementKey[];
}) {
  if (keys.length === 0) return null;
  return (
    <div>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-brand-700/80 dark:text-brand-400/80">
        {title}
      </span>
      <div className={`${STAT_GRID} mt-1`}>
        {keys.map((key) => (
          <SoilReadingTile key={key} measurementKey={key} value={analysis[key]} />
        ))}
      </div>
    </div>
  );
}
