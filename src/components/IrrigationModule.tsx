"use client";

import { useState } from "react";
import { CalendarClock } from "lucide-react";

import { useFieldData } from "@/components/FieldDataProvider";
import {
  AreaField,
  Badge,
  FieldSelect,
  InputField,
  NumberField,
  RecordForm,
  RecordList,
  RecordRow,
  RowDeleteButton,
  RowFigure,
  STAT_GRID,
  SelectField,
  Stat,
  SummaryCard,
  draftOf,
  missingField,
  openingFieldId,
  wholeArea,
  without,
  type FormMessage,
  type ModuleProps,
} from "@/components/RecordControls";
import { formatArea, formatDay, formatDecares, formatNumber, formatWater } from "@/lib/format";
import { getPolygonArea } from "@/lib/geo";
import {
  IRRIGATION_METHODS,
  addDays,
  appliedDepthMm,
  createDraft,
  dueBadgeClass,
  dueStatus,
  methodLabel,
  summarizeField,
  upcomingPlans,
  type FieldIrrigationSummary,
  type IrrigationDraft,
  type IrrigationLog,
  type IrrigationMethod,
} from "@/lib/irrigation";
import { draftNumber, todayIso } from "@/lib/records";
import { t } from "@/lib/translations";
import { createId } from "@/lib/utils";
import type { FieldPolygon } from "@/lib/workspace";

// Offsets for the "next irrigation" shortcuts: roughly the intervals a drip or
// sprinkler rotation actually runs on, so the common case is one click.
const NEXT_OFFSETS = [3, 7, 14] as const;

function areaOf(fields: FieldPolygon[], fieldId: string): number {
  const field = fields.find((item) => item.id === fieldId);
  return field ? getPolygonArea(field.coordinates) : 0;
}

/** What a draft left blank keeps the form's default: the whole parcel, today, drip. */
function openingDraft(fields: FieldPolygon[], { selectedFieldId, draft }: ModuleProps): IrrigationDraft {
  const proposal = draftOf(draft, "irrigation");
  const fieldId = openingFieldId(fields, selectedFieldId, proposal);
  const fresh = createDraft(fieldId, areaOf(fields, fieldId));
  if (!proposal) return fresh;
  return {
    ...fresh,
    date: proposal.date || fresh.date,
    area: proposal.areaSqm > 0 ? String(proposal.areaSqm) : fresh.area,
    water: proposal.waterM3 > 0 ? String(proposal.waterM3) : "",
    method: proposal.method ?? fresh.method,
    nextDate: proposal.nextDate,
  };
}

export default function IrrigationModule(props: ModuleProps) {
  const { fields, irrigationLogs, setIrrigationLogs } = useFieldData();
  const [draft, setDraft] = useState(() => openingDraft(fields, props));
  const [message, setMessage] = useState<FormMessage>(null);

  const edit = (changes: Partial<IrrigationDraft>) => {
    setDraft({ ...draft, ...changes });
    setMessage(null);
  };

  const summary = summarizeField(irrigationLogs, draft.fieldId);
  const plans = upcomingPlans(irrigationLogs, fields);
  const fieldArea = areaOf(fields, draft.fieldId);
  const areaSqm = draftNumber(draft.area);
  // What share of the parcel this record covers. Only meaningful while the field
  // is still on the map, which is also the only time we know its size.
  const coverage =
    fieldArea > 0 && areaSqm > 0
      ? ` · %${Math.round((areaSqm / fieldArea) * 100)} ${t.irrigation.areaHint}`
      : "";

  /** Why the form cannot be saved, or null. */
  const problem = (): string | null => {
    if (!fields.some((item) => item.id === draft.fieldId)) return missingField(fields);
    if (areaSqm <= 0) return t.irrigation.needsArea;
    // A plan that falls before the watering it follows is a typo, not a plan.
    if (draft.nextDate && draft.date && draft.nextDate < draft.date) return t.irrigation.nextBeforeDate;
    return null;
  };

  const handleSave = () => {
    const text = problem();
    const field = fields.find((item) => item.id === draft.fieldId);
    if (text || !field) {
      setMessage(text ? { kind: "error", text } : null);
      return;
    }
    const log: IrrigationLog = {
      id: createId(),
      fieldId: field.id,
      fieldName: field.name,
      date: draft.date,
      areaSqm,
      waterM3: draftNumber(draft.water),
      method: draft.method,
      nextDate: draft.nextDate,
    };
    setIrrigationLogs((prev) => [log, ...prev]);
    // Keep the field, the method and the plan — the next entry is usually the
    // same rotation on the same parcel — but clear what was measured this time.
    edit({ water: "" });
  };

  return (
    <>
      <Standing summary={summary} />

      <RecordForm
        title={t.irrigation.addTitle}
        saveLabel={t.irrigation.save}
        message={fields.length === 0 ? { kind: "error", text: t.logNeedsField } : message}
        canSave={fields.length > 0}
        onSave={handleSave}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Switching fields re-aims the area at the new parcel: the number
              carried over from the previous one describes a different piece of
              land. */}
          <FieldSelect
            value={draft.fieldId}
            onChange={(fieldId) => edit({ fieldId, area: wholeArea(areaOf(fields, fieldId)) })}
          />
          <AreaField
            label={t.irrigation.area}
            value={draft.area}
            fieldAreaSqm={fieldArea}
            placeholder={wholeArea(fieldArea) || "5000"}
            note={coverage}
            onChange={(area) => edit({ area })}
          />
          <NumberField
            label={
              <span className="flex items-baseline gap-1">
                <span>{t.irrigation.water}</span>
                <span className="text-[10px] text-zinc-400">{t.irrigation.waterOptional}</span>
              </span>
            }
            placeholder="250"
            value={draft.water}
            onChange={(water) => edit({ water })}
          />
          <SelectField
            label={t.irrigation.method}
            value={draft.method}
            onChange={(method) => edit({ method: method as IrrigationMethod })}
          >
            {IRRIGATION_METHODS.map((method) => (
              <option key={method} value={method}>
                {methodLabel(method)}
              </option>
            ))}
          </SelectField>
          <InputField
            type="date"
            label={t.irrigation.date}
            value={draft.date}
            onChange={(date) => edit({ date })}
          />
          <InputField
            type="date"
            label={t.irrigation.nextDate}
            min={draft.date || undefined}
            value={draft.nextDate}
            onChange={(nextDate) => edit({ nextDate })}
            hint={t.irrigation.nextDateHint}
            action={
              <span className="flex items-center gap-1">
                {NEXT_OFFSETS.map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => edit({ nextDate: addDays(draft.date || todayIso(), days) })}
                    className="text-[10px] px-1.5 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 hover:border-brand-400 hover:text-brand-600 dark:hover:text-brand-400 cursor-pointer"
                  >
                    +{days}
                    {t.irrigation.daysShort}
                  </button>
                ))}
              </span>
            }
          />
        </div>
      </RecordForm>

      {/* What is due next across the whole farm, overdue rows first */}
      {plans.length > 0 && (
        <RecordList
          title={t.irrigation.scheduleTitle}
          height="short"
          items={plans}
          itemKey={(plan) => plan.fieldId}
        >
          {(plan) => (
            <RecordRow title={plan.fieldName}>
              <span className="text-zinc-400">{formatDay(plan.date)}</span>
              <DueBadge date={plan.date} />
            </RecordRow>
          )}
        </RecordList>
      )}

      <RecordList
        title={t.irrigation.historyTitle}
        items={summary.logs}
        itemKey={(log) => log.id}
        empty={t.irrigation.empty}
      >
        {(log) => {
          const depth = appliedDepthMm(log.waterM3, log.areaSqm);
          return (
            <RecordRow
              title={formatDay(log.date) || "—"}
              detail={[methodLabel(log.method), log.nextDate && `→ ${formatDay(log.nextDate)}`]
                .filter(Boolean)
                .join(" · ")}
            >
              <RowFigure>{formatArea(log.areaSqm)}</RowFigure>
              <span className="text-zinc-500 dark:text-zinc-400">
                {log.waterM3 > 0 ? formatWater(log.waterM3) : "—"}
                {depth !== null && <span className="text-zinc-400"> ({formatNumber(depth)} mm)</span>}
              </span>
              <RowDeleteButton
                label={t.irrigation.delete}
                onClick={() => setIrrigationLogs(without(log.id))}
              />
            </RecordRow>
          );
        }}
      </RecordList>
    </>
  );
}

function DueBadge({ date }: { date: string }) {
  const status = dueStatus(date);
  return status && <Badge className={dueBadgeClass(status.level)}>{status.label}</Badge>;
}

/** Where the chosen field stands right now. */
function Standing({ summary: { last, next, logs, totalAreaSqm, totalWaterM3 } }: { summary: FieldIrrigationSummary }) {
  if (!last) return null;
  const depth = appliedDepthMm(last.waterM3, last.areaSqm);
  return (
    <SummaryCard
      title={t.irrigation.lastTitle}
      aside={
        <span className="flex items-center gap-1">
          <CalendarClock className="w-3 h-3" />
          {formatDay(last.date) || "—"} · {methodLabel(last.method)}
        </span>
      }
    >
      <div className={STAT_GRID}>
        <Stat label={t.irrigation.area} value={formatArea(last.areaSqm)} hint={formatDecares(last.areaSqm)} />
        <Stat
          label={t.irrigation.water}
          value={last.waterM3 > 0 ? formatWater(last.waterM3) : "—"}
          hint={depth !== null && `${t.irrigation.depth} ${formatNumber(depth)} mm`}
        />
        <Stat
          label={t.irrigation.totalArea}
          value={formatArea(totalAreaSqm)}
          hint={`${logs.length} · ${formatWater(totalWaterM3)}`}
        />
        <Stat
          label={t.irrigation.nextTitle}
          value={formatDay(next) || "—"}
          hint={next ? <DueBadge date={next} /> : t.irrigation.nonePlanned}
        />
      </div>
    </SummaryCard>
  );
}
