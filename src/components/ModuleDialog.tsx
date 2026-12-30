"use client";

import { Activity, Bug, Droplets, FlaskConical, Sprout, TrendingUp, type LucideIcon } from "lucide-react";

import IrrigationModule from "@/components/IrrigationModule";
import FertilizerModule from "@/components/FertilizerModule";
import ProtectionModule from "@/components/ProtectionModule";
import SoilModule from "@/components/SoilModule";
import HarvestModule from "@/components/HarvestModule";
import SowingModule from "@/components/SowingModule";
import type { ModuleProps } from "@/components/RecordControls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DraftKind, RecordDraft } from "@/lib/record-draft";
import { t } from "@/lib/translations";

/**
 * The record modules, by tool id.
 *
 * "pesticide" and "yield" are older than the modules' names. They are what
 * stored tool layouts hold, and an id nobody knows is dropped from those.
 */
const MODULES = {
  irrigation: {
    title: t.featureIrrigation,
    description: t.featureIrrigationDesc,
    icon: Droplets,
    body: IrrigationModule,
  },
  fertilizer: {
    title: t.featureFertilizer,
    description: t.featureFertilizerDesc,
    icon: FlaskConical,
    body: FertilizerModule,
  },
  pesticide: {
    title: t.featurePesticide,
    description: t.featurePesticideDesc,
    icon: Bug,
    body: ProtectionModule,
  },
  soil: {
    title: t.featureSoilAnalysis,
    description: t.featureSoilAnalysisDesc,
    icon: Activity,
    body: SoilModule,
  },
  yield: {
    title: t.featureYield,
    description: t.featureYieldDesc,
    icon: TrendingUp,
    body: HarvestModule,
  },
  sowing: {
    title: t.featureSowing,
    description: t.featureSowingDesc,
    icon: Sprout,
    body: SowingModule,
  },
} satisfies Record<
  string,
  { title: string; description: string; icon: LucideIcon; body: React.ComponentType<ModuleProps> }
>;

export type ModuleId = keyof typeof MODULES;

export function isModuleId(id: string): id is ModuleId {
  return Object.hasOwn(MODULES, id);
}

/** The module whose form takes a draft of each kind. */
export const DRAFT_MODULES: Record<DraftKind, ModuleId> = {
  irrigation: "irrigation",
  fertilizer: "fertilizer",
  protection: "pesticide",
  harvest: "yield",
  sowing: "sowing",
};

/** One opening of a module: which one, and the draft it opens with. */
export interface ModuleOpening {
  /** Different for each opening, so that each starts its form afresh. */
  key: number;
  id: ModuleId;
  draft: RecordDraft | null;
}

interface ModuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Stays given after closing, so there is something to animate away. */
  opening: ModuleOpening | null;
  selectedFieldId: string | null;
}

/** The one window the modules open in. */
export default function ModuleDialog({ open, onOpenChange, opening, selectedFieldId }: ModuleDialogProps) {
  if (!opening) return null;
  const { title, description, icon: Icon, body: Body } = MODULES[opening.id];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-brand-600 dark:text-brand-400">
            <Icon className="w-5 h-5" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2 min-w-0">
          <Body key={opening.key} selectedFieldId={selectedFieldId} draft={opening.draft} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
