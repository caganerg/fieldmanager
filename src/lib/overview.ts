import { getPolygonArea } from "@/lib/geo";
import { upcomingPlans, type IrrigationLog, type IrrigationPlan } from "@/lib/irrigation";
import { overdueRegistry, pendingRegistry, type ProtectionLog } from "@/lib/protection";
import { todayIso } from "@/lib/records";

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
  /** Treatments still to be entered in the grower's register, and how many are late. */
  registryPending: number;
  registryOverdue: number;
}

export function buildOverview(
  fields: { id: string; name: string; coordinates: Parameters<typeof getPolygonArea>[0] }[],
  irrigationLogs: IrrigationLog[],
  protectionLogs: ProtectionLog[],
  { today = todayIso(), wholeFarm = false }: { today?: string; wholeFarm?: boolean } = {}
): Overview {
  const ids = new Set(fields.map((field) => field.id));
  // What was sprayed on a field that is gone still has to be entered, and the
  // module lists it; it is nobody's group, so only the whole farm counts it.
  const pending = pendingRegistry(protectionLogs).filter(
    (log) => wholeFarm || ids.has(log.fieldId)
  );
  return {
    fieldCount: fields.length,
    totalAreaSqm: fields.reduce((sum, field) => sum + getPolygonArea(field.coordinates), 0),
    plannedTreatments: protectionLogs.filter(
      (log) => log.status === "planned" && ids.has(log.fieldId)
    ).length,
    nextIrrigation: upcomingPlans(irrigationLogs, fields)[0],
    registryPending: pending.length,
    registryOverdue: overdueRegistry(pending, today),
  };
}
