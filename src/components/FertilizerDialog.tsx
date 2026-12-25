"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, CalendarDays, FlaskConical, Plus } from "lucide-react";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import { type FieldPolygon } from "@/components/Map";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { useFieldData } from "@/components/FieldDataProvider";
import { SELECT_CLASS, AskAssistantButton, FieldSelect, RowDeleteButton, draftFieldId, type DraftProps } from "@/components/RecordControls";
import SoilReadingTile from "@/components/SoilReadingTile";
import {
  SOIL_INORGANIC_KEYS,
  SOIL_ORGANIC_KEYS,
  analysesForField,
  measuredKeys,
} from "@/lib/soil";
import { formatDay } from "@/lib/utils";
import { draftNumber, isoDay, todayIso } from "@/lib/records";
import {
  FERTILIZER_PRESETS,
  byNewestFertilizer,
  fertilizerTypeKey,
  matchFertilizerType,
} from "@/lib/field-data";
import FertilizerTypesSection from "@/components/FertilizerTypesSection";

// The option that turns the type list into a text box. Not a product name a
// record could carry: a type is never stored empty, and this one is reserved.
const NEW_TYPE = "\u0000new";

interface FertilizerDialogProps extends DraftProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: FieldPolygon[];
  selectedFieldId: string | null;
}

export default function FertilizerDialog({
  open,
  onOpenChange,
  fields,
  selectedFieldId,
  draft: proposal,
  onDraftApplied,
}: FertilizerDialogProps) {
  // Both the records and the analyses they are read against are field data, so
  // they come from the server-backed store rather than from this browser.
  const {
    fertilizerLogs,
    setFertilizerLogs,
    fertilizerTypes,
    setFertilizerTypes,
    soilAnalyses,
    canEdit,
  } = useFieldData();

  const [draft, setDraft] = useState({
    fieldId: "",
    type: FERTILIZER_PRESETS[0],
    customType: "",
    amount: "15",
    date: todayIso(),
  });
  const [error, setError] = useState<string | null>(null);

  const edit = (changes: Partial<typeof draft>) => {
    setDraft((prev) => ({ ...prev, ...changes }));
    setError(null);
  };

  const hasFields = fields.length > 0;

  // A record is listed under the name its field has now. The name it was
  // written under is what is left to show once the field is gone.
  const fieldNames = useMemo(() => new Map(fields.map((field) => [field.id, field.name])), [fields]);

  // The presets, then what the farm added, in the order it was added. The
  // added ones are their own slice of the document, so a type is on everybody's
  // list from the moment it is added, whether or not anything was recorded
  // with it yet.
  const typeOptions = useMemo(() => {
    const custom = fertilizerTypes.map((type) => type.name);
    return { custom, all: [...FERTILIZER_PRESETS, ...custom] };
  }, [fertilizerTypes]);

  // A type that was renamed or deleted since it was picked is no longer on
  // the list; the form falls back to the first preset rather than holding a
  // value the select cannot show.
  const selectedType =
    draft.type === NEW_TYPE || typeOptions.all.includes(draft.type)
      ? draft.type
      : FERTILIZER_PRESETS[0];

  const addingType = selectedType === NEW_TYPE;
  const customType = draft.customType.trim().replace(/\s+/g, " ");
  // A name that is already on the list is that entry, whatever its case, so a
  // record does not split one product into "Üre" and "üre".
  const existingType = addingType
    ? typeOptions.all.find((type) => fertilizerTypeKey(type) === fertilizerTypeKey(customType))
    : undefined;
  const chosenType = addingType ? existingType ?? customType : selectedType;

  // Point the form at whatever field is selected now, and at today. It used to
  // keep the id captured when the tool bar first mounted, so opening the dialog
  // after picking a different field still showed the old one — and the day it
  // was first opened, since the dialog stays mounted once opened. Once per
  // opening: following `fields` moved the form to another field, with its dose
  // still in it, whenever somebody else's save arrived.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDraft((prev) => ({
        ...prev,
        fieldId: selectedFieldId || fields[0]?.id || "",
        date: todayIso(),
      }));
      setError(null);
    }
  }

  // A draft from the assistant, over the opening above. A product the farm
  // already has is picked from the list whatever its spelling; one it does not
  // have lands in the "new type" box, where saving would add it, so a new
  // product is something the person sees being added rather than a side effect.
  useEffect(() => {
    if (proposal?.kind !== "fertilizer") return;
    const known = matchFertilizerType(proposal.type, typeOptions.all);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft((prev) => ({
      ...prev,
      fieldId: draftFieldId(proposal, fields),
      date: proposal.date || todayIso(),
      type: proposal.type ? known ?? NEW_TYPE : prev.type,
      customType: proposal.type && !known ? proposal.type : "",
      amount: proposal.amountKgPerDa > 0 ? String(proposal.amountKgPerDa) : prev.amount,
    }));
    setError(null);
    onDraftApplied?.();
  }, [proposal, typeOptions, fields, onDraftApplied]);

  const history = useMemo(() => [...fertilizerLogs].sort(byNewestFertilizer), [fertilizerLogs]);

  // The report that describes the soil the fertiliser is going onto. Only the
  // newest one counts — an older sample was superseded by it.
  const latestAnalysis = useMemo(
    () => analysesForField(soilAnalyses, draft.fieldId)[0],
    [soilAnalyses, draft.fieldId]
  );

  const organicKeys = latestAnalysis ? measuredKeys(latestAnalysis, SOIL_ORGANIC_KEYS) : [];
  const inorganicKeys = latestAnalysis ? measuredKeys(latestAnalysis, SOIL_INORGANIC_KEYS) : [];

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const field = fields.find((f) => f.id === draft.fieldId);
    if (!field) {
      setError(hasFields ? t.logNeedsPick : t.fertilizer.needsField);
      return;
    }
    if (chosenType === "") return;
    const amount = draftNumber(draft.amount);
    if (amount <= 0) {
      setError(t.fertilizer.needsAmount);
      return;
    }
    if (isoDay(draft.date) === "") {
      setError(t.fertilizer.needsDate);
      return;
    }
    setFertilizerLogs((prev) => [
      {
        id: createId(),
        fieldId: field.id,
        fieldName: field.name,
        date: draft.date,
        type: chosenType,
        amount: `${amount} kg/da`,
      },
      ...prev,
    ]);
    // A name typed in here joins the list in the same step as the record, so
    // one undo takes back both.
    if (addingType) {
      if (!existingType) {
        setFertilizerTypes((prev) => [...prev, { id: createId(), name: chosenType }]);
      }
      setDraft((prev) => ({ ...prev, type: chosenType, customType: "" }));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <FlaskConical className="w-5 h-5" />
            {t.featureFertilizer}
          </DialogTitle>
          <DialogDescription>{t.featureFertilizerDesc}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* The same assistant the tool bar opens, pointed at this field and
              this topic — so the question arrives with the readings below it
              already in front of the model. */}
          <AskAssistantButton topic="fertilizer" fieldId={draft.fieldId} fields={fields} />

          {/* What the soil already holds. A dosage picked without it is a guess,
              so it sits above the form rather than behind the soil module. */}
          <div className="p-3 rounded-xl border border-brand-100 dark:border-brand-900/50 bg-brand-50/60 dark:bg-brand-950/30">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-brand-800 dark:text-brand-300 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" />
                {t.fertilizer.soilTitle}
              </span>
              {latestAnalysis && (
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                  <CalendarDays className="w-3 h-3" />
                  {formatDay(latestAnalysis.sampleDate) || "—"}
                </span>
              )}
            </div>

            {!latestAnalysis ? (
              <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                {t.fertilizer.soilEmpty}
              </p>
            ) : organicKeys.length === 0 && inorganicKeys.length === 0 ? (
              <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                {t.fertilizer.soilNoReadings}
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                {organicKeys.length > 0 && (
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-brand-700/80 dark:text-brand-400/80">
                      {t.fertilizer.soilOrganic}
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-1">
                      {organicKeys.map((key) => (
                        <SoilReadingTile
                          key={key}
                          measurementKey={key}
                          value={latestAnalysis[key]}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {inorganicKeys.length > 0 && (
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-brand-700/80 dark:text-brand-400/80">
                      {t.fertilizer.soilInorganic}
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-1">
                      {inorganicKeys.map((key) => (
                        <SoilReadingTile
                          key={key}
                          measurementKey={key}
                          value={latestAnalysis[key]}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <form
            // The checks in handleSubmit speak Turkish; the browser's own may not.
            noValidate
            onSubmit={handleSubmit}
            className="p-3.5 bg-amber-50/60 dark:bg-amber-950/30 rounded-xl border border-amber-100 dark:border-amber-900/50 space-y-3"
          >
            <h4 className="text-xs font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wide flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5" />
              {t.fertilizer.addTitle}
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs text-zinc-600 dark:text-zinc-400">{t.logField}</Label>
                <FieldSelect fields={fields} value={draft.fieldId} onChange={(fieldId) => edit({ fieldId })} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-zinc-600 dark:text-zinc-400">
                  {t.fertilizer.dosage}
                </Label>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  className="h-8 text-xs bg-white dark:bg-zinc-900"
                  placeholder="15"
                  value={draft.amount}
                  onChange={(event) => edit({ amount: event.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs text-zinc-600 dark:text-zinc-400">
                  {t.fertilizer.type}
                </Label>
                <select
                  className={SELECT_CLASS}
                  value={selectedType}
                  onChange={(event) => edit({ type: event.target.value })}
                >
                  {FERTILIZER_PRESETS.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                  {typeOptions.custom.length > 0 && (
                    <optgroup label={t.fertilizer.customTypes}>
                      {typeOptions.custom.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value={NEW_TYPE}>{t.fertilizer.newType}</option>
                </select>
                {addingType && (
                  <Input
                    autoFocus
                    maxLength={128}
                    className="h-8 text-xs bg-white dark:bg-zinc-900"
                    placeholder={t.fertilizer.newTypePlaceholder}
                    aria-label={t.fertilizer.newTypeLabel}
                    value={draft.customType}
                    onChange={(event) => edit({ customType: event.target.value })}
                  />
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-zinc-600 dark:text-zinc-400">
                  {t.fertilizer.date}
                </Label>
                <Input
                  type="date"
                  className="h-8 text-xs bg-white dark:bg-zinc-900"
                  value={draft.date}
                  onChange={(event) => edit({ date: event.target.value })}
                />
              </div>
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={!canEdit || !hasFields || chosenType === ""}
              className="w-full bg-amber-600 hover:bg-amber-700 text-white text-xs h-8"
            >
              {t.fertilizer.save}
            </Button>
            {!canEdit && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 text-center">
                {t.readOnlyNotice}
              </p>
            )}
            {(error || !hasFields) && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 text-center">
                {hasFields ? error : t.fertilizer.needsField}
              </p>
            )}
          </form>

          <FertilizerTypesSection
            types={fertilizerTypes}
            setTypes={setFertilizerTypes}
            canEdit={canEdit}
            onRenamed={(from, to) =>
              setDraft((prev) => (prev.type === from ? { ...prev, type: to } : prev))
            }
          />

          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
              {t.fertilizer.historyTitle}
            </h4>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {history.length === 0 ? (
                <div className="p-4 text-center text-xs text-zinc-400 bg-zinc-50/50 dark:bg-zinc-900/50 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
                  {t.fertilizer.empty}
                </div>
              ) : (
                history.map((log) => (
                  <div
                    key={log.id}
                    className="group flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-zinc-50/50 dark:bg-zinc-900/50 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {fieldNames.get(log.fieldId) ?? log.fieldName}
                      </span>
                      <span className="text-zinc-400 ml-2">({log.type})</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-medium text-amber-600 dark:text-amber-400">
                        {log.amount}
                      </span>
                      <span className="text-zinc-400">{formatDay(log.date)}</span>
                      {canEdit && (
                        <RowDeleteButton label={t.fertilizer.delete} onClick={() => setFertilizerLogs((prev) => prev.filter((l) => l.id !== log.id))} />
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
