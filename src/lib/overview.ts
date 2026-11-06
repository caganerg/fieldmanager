import { getPolygonArea } from "@/lib/geo";
import { upcomingPlans, type IrrigationLog, type IrrigationPlan } from "@/lib/irrigation";
import type { ProtectionLog } from "@/lib/protection";

/**
 * The line of figures above the map: what is on this farm, and what is due.
 *
 * Kept apart from the component so the sums can be tested, and because the
 * figures must describe the fields on screen: with a group selected, the
 * parcels, the area and what is due all narrow to that group together.
 */

export interface Overview {
  fieldCount: number;
  totalAreaSqm: number;
  plannedTreatments: number;
  nextIrrigation: IrrigationPlan | undefined;
}

export function buildOverview(
  fields: { id: string; coordinates: Parameters<typeof getPolygonArea>[0] }[],
  irrigationLogs: IrrigationLog[],
  protectionLogs: ProtectionLog[]
): Overview {
  const ids = new Set(fields.map((field) => field.id));
  return {
    fieldCount: fields.length,
    totalAreaSqm: fields.reduce((sum, field) => sum + getPolygonArea(field.coordinates), 0),
    plannedTreatments: protectionLogs.filter(
      (log) => log.status === "planned" && ids.has(log.fieldId)
    ).length,
    nextIrrigation: upcomingPlans(irrigationLogs.filter((log) => ids.has(log.fieldId)))[0],
  };
}
