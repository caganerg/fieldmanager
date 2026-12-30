"use client";

import { useState } from "react";
import { CalendarDays, ChevronDown, FlaskConical } from "lucide-react";

import { useFieldData } from "@/components/FieldDataProvider";
import {
  AskAssistantButton,
  Badge,
  FieldSelect,
  InputField,
  NumberField,
  RecordForm,
  RecordList,
  RowDeleteButton,
  STAT_GRID,
  SelectField,
  SummaryCard,
  missingField,
  openingFieldId,
  without,
  type FormMessage,
  type ModuleProps,
} from "@/components/RecordControls";
import SoilReadingTile from "@/components/SoilReadingTile";
import { formatDay } from "@/lib/format";
import {
  SOIL_PARAMETERS,
  SOIL_SUMMARY_KEYS,
  SOIL_TEXTURES,
  analysesForField,
  createDraft,
  hasAnyMeasurement,
  levelBadgeClass,
  measuredKeys,
  rateMeasurement,
  soilParameter,
  type SoilAnalysis,
  type SoilDraft,
  type SoilParameter,
} from "@/lib/soil";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";

const MACRO_PARAMETERS = SOIL_PARAMETERS.filter((parameter) => parameter.group === "macro");
const MICRO_PARAMETERS = SOIL_PARAMETERS.filter((parameter) => parameter.group === "micro");

const SECTION_TITLE = "text-[11px] font-semibold uppercase tracking-wider text-zinc-500";

/** The assistant drafts no soil reports: a report is copied off a lab's sheet. */
export default function SoilModule({ selectedFieldId }: ModuleProps) {
  const { fields, soilAnalyses, setSoilAnalyses } = useFieldData();
  const [draft, setDraft] = useState(() => createDraft(openingFieldId(fields, selectedFieldId, null)));
  const [message, setMessage] = useState<FormMessage>(null);
  const [showMicro, setShowMicro] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const edit = (changes: Partial<SoilDraft>) => {
    setDraft({ ...draft, ...changes });
    setMessage(null);
  };

  const fieldAnalyses = analysesForField(soilAnalyses, draft.fieldId);
  const latest = fieldAnalyses.at(0);

  const handleSave = () => {
    const field = fields.find((item) => item.id === draft.fieldId);
    if (!field) {
      setMessage({ kind: "error", text: missingField(fields) });
      return;
    }
    // A report with no readings is not a report; saving it would only clutter
    // the history with an empty row.
    if (!hasAnyMeasurement(draft)) {
      setMessage({ kind: "error", text: t.soil.needsValue });
      return;
    }
    const analysis: SoilAnalysis = { ...draft, id: createId(), fieldName: field.name };
    setSoilAnalyses((prev) => [analysis, ...prev]);
    // Keep the field and sampling metadata so a second report from the same
    // visit is quick to enter, but clear the readings.
    const { sampleDate, depth, lab } = draft;
    edit({ ...createDraft(draft.fieldId), sampleDate, depth, lab });
  };

  const inputs = (parameters: SoilParameter[]) => (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 mt-1.5">
      {parameters.map((parameter) => (
        <MeasurementInput
          key={parameter.key}
          parameter={parameter}
          value={draft[parameter.key]}
          onChange={(value) => edit({ [parameter.key]: value })}
        />
      ))}
    </div>
  );

  return (
    <>
      <AskAssistantButton topic="soil" fieldId={draft.fieldId} />

      {latest && (
        <SummaryCard
          title={t.soil.latestTitle}
          aside={
            <span className="flex items-center gap-1">
              <CalendarDays className="w-3 h-3" />
              {formatDay(latest.sampleDate) || "—"}
            </span>
          }
        >
          <div className={STAT_GRID}>
            {SOIL_SUMMARY_KEYS.map((key) => (
              <SoilReadingTile key={key} measurementKey={key} value={latest[key]} />
            ))}
          </div>
        </SummaryCard>
      )}

      <RecordForm
        title={t.soil.addTitle}
        saveLabel={t.soil.save}
        message={fields.length === 0 ? { kind: "error", text: t.logNeedsField } : message}
        canSave={fields.length > 0}
        onSave={handleSave}
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <FieldSelect
            className="col-span-2 sm:col-span-1"
            value={draft.fieldId}
            onChange={(fieldId) => edit({ fieldId })}
          />
          <InputField
            type="date"
            label={t.soil.sampleDate}
            value={draft.sampleDate}
            onChange={(sampleDate) => edit({ sampleDate })}
          />
          <InputField
            label={t.soil.depth}
            placeholder="0-30"
            value={draft.depth}
            onChange={(depth) => edit({ depth })}
          />
          <SelectField
            label={t.soil.texture}
            value={draft.texture}
            onChange={(texture) => edit({ texture })}
          >
            <option value="">{t.soil.textureUnknown}</option>
            {SOIL_TEXTURES.map((texture) => (
              <option key={texture} value={texture}>
                {texture}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="pt-1">
          <span className={SECTION_TITLE}>{t.soil.macroTitle}</span>
          {inputs(MACRO_PARAMETERS)}
        </div>

        {/* Micronutrients, folded away because many reports omit them */}
        <div>
          <button
            type="button"
            onClick={() => setShowMicro(!showMicro)}
            aria-expanded={showMicro}
            className={`${SECTION_TITLE} flex items-center gap-1.5 hover:text-zinc-700 dark:hover:text-zinc-300 transition-colors cursor-pointer`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            {t.soil.micronutrients}
            <Chevron open={showMicro} />
          </button>
          {showMicro && inputs(MICRO_PARAMETERS)}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <InputField
            label={t.soil.lab}
            placeholder={t.soil.labPlaceholder}
            value={draft.lab}
            onChange={(lab) => edit({ lab })}
          />
          <InputField
            label={t.soil.notes}
            placeholder={t.soil.notesPlaceholder}
            value={draft.notes}
            onChange={(notes) => edit({ notes })}
          />
        </div>
      </RecordForm>

      <RecordList
        title={t.soil.historyTitle}
        items={fieldAnalyses}
        itemKey={(analysis) => analysis.id}
        empty={t.soil.empty}
      >
        {(analysis) => (
          <AnalysisRow
            analysis={analysis}
            isExpanded={expandedId === analysis.id}
            onToggle={() => setExpandedId(expandedId === analysis.id ? null : analysis.id)}
            onDelete={() => setSoilAnalyses(without(analysis.id))}
          />
        )}
      </RecordList>
    </>
  );
}

function Chevron({ open, className = "" }: { open: boolean; className?: string }) {
  return (
    <ChevronDown
      className={`w-3.5 h-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""} ${className}`}
    />
  );
}

/** One measurement input with its live interpretation. */
function MeasurementInput({
  parameter,
  value,
  onChange,
}: {
  parameter: SoilParameter;
  value: string;
  onChange: (value: string) => void;
}) {
  const rating = rateMeasurement(parameter, value);
  return (
    <NumberField
      label={
        <span className="flex items-baseline gap-1">
          <span>{parameter.label}</span>
          {parameter.unit && <span className="text-[10px] text-zinc-400">{parameter.unit}</span>}
        </span>
      }
      placeholder={parameter.placeholder}
      value={value}
      onChange={onChange}
      hint={
        rating ? (
          <Badge className={levelBadgeClass(rating.level)}>{rating.label}</Badge>
        ) : (
          parameter.hint ?? ""
        )
      }
    />
  );
}

function AnalysisRow({
  analysis,
  isExpanded,
  onToggle,
  onDelete,
}: {
  analysis: SoilAnalysis;
  isExpanded: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="rounded-lg border bg-zinc-50/50 dark:bg-zinc-900/50 overflow-hidden">
      <div className="group flex items-center justify-between gap-2 p-2.5 text-xs">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isExpanded}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
        >
          <Chevron open={isExpanded} className="text-zinc-400 shrink-0" />
          <span className="font-semibold text-zinc-800 dark:text-zinc-200">
            {formatDay(analysis.sampleDate) || "—"}
          </span>
          <span className="text-zinc-400 truncate">
            {[analysis.depth && `${analysis.depth} cm`, analysis.texture, analysis.lab]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </button>
        <span className="flex items-center gap-2 shrink-0">
          {measuredKeys(analysis, SOIL_SUMMARY_KEYS.slice(0, 2)).map((key) => (
            <span key={key} className="text-zinc-500 dark:text-zinc-400">
              {soilParameter(key).label}{" "}
              <strong className="text-zinc-700 dark:text-zinc-200">{analysis[key]}</strong>
            </span>
          ))}
          <RowDeleteButton label={t.soil.delete} onClick={onDelete} />
        </span>
      </div>

      {isExpanded && (
        <div className="px-3 pb-3 pt-1 border-t border-zinc-100 dark:border-zinc-800">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            {SOIL_PARAMETERS.map((parameter) => (
              <MeasurementReadout
                key={parameter.key}
                parameter={parameter}
                value={analysis[parameter.key]}
              />
            ))}
          </div>
          {analysis.notes && (
            <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400 border-t border-zinc-100 dark:border-zinc-800 pt-2">
              {analysis.notes}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** A measured value plus its band, as shown when a past record is expanded. */
function MeasurementReadout({ parameter, value }: { parameter: SoilParameter; value: string }) {
  const rating = rateMeasurement(parameter, value);
  return (
    <div className="flex items-center justify-between gap-2 py-1">
      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">{parameter.label}</span>
      <span className="flex items-center gap-1.5 shrink-0">
        <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
          {rating ? [value, parameter.unit].filter(Boolean).join(" ") : "—"}
        </span>
        {rating && <Badge className={levelBadgeClass(rating.level)}>{rating.label}</Badge>}
      </span>
    </div>
  );
}
