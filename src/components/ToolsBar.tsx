"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import {
  Activity,
  Bug,
  ChevronDown,
  ChevronRight,
  CloudRain,
  Droplets,
  FlaskConical,
  GripVertical,
  Layers,
  LayoutGrid,
  MessageSquareText,
  Pin,
  PinOff,
  Sprout,
  TrendingUp,
  X,
} from "lucide-react";

import WeatherDashboard from "@/components/WeatherDashboard";
import { useAssistant } from "@/components/AssistantProvider";
import ModuleDialog, { DRAFT_MODULES, isModuleId, type ModuleOpening } from "@/components/ModuleDialog";
import { getPolygonCenter } from "@/lib/geo";
import { DEFAULT_CENTER } from "@/lib/map-constants";
import type { RecordDraft } from "@/lib/record-draft";
import { t } from "@/lib/translations";
import { usePinnedTools } from "@/lib/use-pinned-tools";
import type { FieldPolygon } from "@/lib/workspace";


// Payload type for tool drags. Checking for it in dragover lets the panel
// ignore unrelated drags (files, selected text, the sidebar's field rows)
// instead of lighting up as a drop target for them.
const DRAG_MIME = "application/x-fieldmanager-tool";

// Weather sits on the panel out of the box; everything else starts inside the
// Tools folder. Either can be moved the other way.
const DEFAULT_PINNED = ["weather"];

// Defined at module scope: it depends only on the static translation table, so
// rebuilding it on every render just churned the array identity for no reason.
const TOOL_ITEMS = [
  {
    id: "weather",
    title: t.featureWeather,
    short: t.weatherTitle,
    desc: t.featureWeatherDesc,
    icon: CloudRain,
  },
  {
    id: "sowing",
    title: t.featureSowing,
    short: t.featureSowingShort,
    desc: t.featureSowingDesc,
    icon: Sprout,
  },
  {
    id: "irrigation",
    title: t.featureIrrigation,
    short: t.featureIrrigationShort,
    desc: t.featureIrrigationDesc,
    icon: Droplets,
  },
  {
    id: "fertilizer",
    title: t.featureFertilizer,
    short: t.featureFertilizerShort,
    desc: t.featureFertilizerDesc,
    icon: FlaskConical,
  },
  {
    id: "pesticide",
    title: t.featurePesticide,
    short: t.featurePesticideShort,
    desc: t.featurePesticideDesc,
    icon: Bug,
  },
  {
    id: "soil",
    title: t.featureSoilAnalysis,
    short: t.featureSoilAnalysisShort,
    desc: t.featureSoilAnalysisDesc,
    icon: Activity,
  },
  {
    id: "assistant",
    title: t.featureAssistant,
    short: t.featureAssistantShort,
    desc: t.featureAssistantDesc,
    icon: MessageSquareText,
  },
  {
    id: "yield",
    title: t.featureYield,
    short: t.featureYieldShort,
    desc: t.featureYieldDesc,
    icon: TrendingUp,
  },
] as const;

type ToolItem = (typeof TOOL_ITEMS)[number];

const TOOLS = new Map<string, ToolItem>(TOOL_ITEMS.map((item) => [item.id, item]));
const TOOL_IDS: ReadonlySet<string> = new Set(TOOLS.keys());

/**
 * One drag at a time, between the strip and the folder.
 *
 * `getData` cannot be read during `dragover`, hence the custom type in `types`;
 * `draggingId` covers the browsers that hide custom types until the drop.
 */
function useToolDrag() {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  // The slot in the strip the dragged tool would land in.
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const end = () => {
    setDraggingId(null);
    setDropIndex(null);
  };
  const isToolDrag = (event: DragEvent) =>
    draggingId !== null || event.dataTransfer.types.includes(DRAG_MIME);

  return {
    draggingId,
    dropIndex,
    setDropIndex,
    /** For the element that is dragged. */
    source: (id: string) => ({
      draggable: true,
      onDragStart: (event: DragEvent) => {
        event.dataTransfer.setData(DRAG_MIME, id);
        event.dataTransfer.setData("text/plain", id);
        event.dataTransfer.effectAllowed = "move";
        setDraggingId(id);
      },
      onDragEnd: end,
    }),
    /** Takes a `dragover` if it carries a tool, and says whether it did. */
    allow: (event: DragEvent) => {
      if (!isToolDrag(event)) return false;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      return true;
    },
    /** Ends the drag on a drop, and returns the tool it carried. */
    take: (event: DragEvent): string | null => {
      if (!isToolDrag(event)) return null;
      event.preventDefault();
      event.stopPropagation();
      const id = event.dataTransfer.getData(DRAG_MIME) || draggingId || "";
      end();
      return TOOL_IDS.has(id) ? id : null;
    },
  };
}

type ToolDrag = ReturnType<typeof useToolDrag>;

export default function ToolsBar({ selectedField }: { selectedField: FieldPolygon | undefined }) {
  // The Tools folder and the weather popover are both anchored to the header a
  // few pixels apart; one slot is what keeps them from being open together.
  const [openPanel, setOpenPanel] = useState<"tools" | "weather" | null>(null);
  const [opening, setOpening] = useState<ModuleOpening | null>(null);
  const [moduleOpen, setModuleOpen] = useState(false);
  const { openAssistant, chosenDraft } = useAssistant();
  const { pinned, pin, unpin } = usePinnedTools(TOOL_IDS, DEFAULT_PINNED);
  const drag = useToolDrag();
  const rootRef = useRef<HTMLDivElement>(null);

  const openModule = (id: ModuleOpening["id"], draft: RecordDraft | null) => {
    setOpenPanel(null);
    setOpening((last) => ({ key: (last?.key ?? 0) + 1, id, draft }));
    setModuleOpen(true);
  };

  // A draft chosen in the assistant opens its module's form with it, over
  // whatever that module, or another, was open on.
  const [seenDraft, setSeenDraft] = useState(chosenDraft);
  if (chosenDraft !== seenDraft) {
    setSeenDraft(chosenDraft);
    if (chosenDraft) openModule(DRAFT_MODULES[chosenDraft.draft.kind], chosenDraft.draft);
  }

  // One handler for whichever popover is up. Both live inside `rootRef`, so a
  // press anywhere else dismisses it.
  useEffect(() => {
    if (openPanel === null) return;

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpenPanel(null);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenPanel(null);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openPanel]);

  const togglePanel = (panel: "tools" | "weather") =>
    setOpenPanel((open) => (open === panel ? null : panel));

  const openTool = (id: string) => {
    if (id === "weather") {
      togglePanel("weather");
      return;
    }
    // The assistant is not one of the modules: it is owned by AssistantProvider
    // so the same conversation is reachable from them too, and this is just
    // another way in.
    if (id === "assistant") {
      setOpenPanel(null);
      openAssistant({
        topic: "general",
        fieldId: selectedField?.id ?? "",
        fieldName: selectedField?.name ?? "",
      });
    } else if (isModuleId(id)) {
      openModule(id, null);
    }
  };

  const putBack = (id: string) => {
    unpin(id);
    if (id === "weather" && openPanel === "weather") setOpenPanel(null);
  };

  const weather = openPanel === "weather" && <WeatherPopover field={selectedField} />;

  return (
    <div ref={rootRef} className="flex items-center gap-2">
      <PinnedStrip
        items={pinned.flatMap((id) => TOOLS.get(id) ?? [])}
        drag={drag}
        activeId={openPanel === "weather" ? "weather" : moduleOpen && opening ? opening.id : null}
        weather={weather}
        onOpen={openTool}
        onPin={pin}
        onUnpin={putBack}
      />

      {/* The Tools folder. Dropping a pinned tool anywhere on it puts it back. */}
      <div
        className="relative"
        onDragOver={drag.allow}
        onDrop={(event) => {
          const id = drag.take(event);
          if (id) putBack(id);
        }}
      >
        <FolderButton
          isOpen={openPanel === "tools"}
          isTarget={drag.draggingId !== null && pinned.includes(drag.draggingId)}
          onClick={() => togglePanel("tools")}
        />
        {openPanel === "tools" && (
          <ToolFolder
            items={TOOL_ITEMS.filter((item) => !pinned.includes(item.id))}
            drag={drag}
            onOpen={openTool}
            onPin={pin}
            onClose={() => setOpenPanel(null)}
          />
        )}
        {/* Weather lives here while it is inside the folder. */}
        {!pinned.includes("weather") && weather}
      </div>

      <ModuleDialog
        open={moduleOpen}
        onOpenChange={setModuleOpen}
        opening={opening}
        selectedFieldId={selectedField?.id ?? null}
      />
    </div>
  );
}

function WeatherPopover({ field }: { field: FieldPolygon | undefined }) {
  const [lat, lon] = (field && getPolygonCenter(field.coordinates)) ?? DEFAULT_CENTER;
  // Anchored to the right edge of its trigger: every trigger sits in the
  // right-hand cluster of the header, and 360px to the right of it is off the
  // window.
  return (
    <div className="absolute top-full right-0 mt-2 z-50 w-[360px] max-w-[calc(100vw-2rem)]">
      <WeatherDashboard lat={lat} lon={lon} locationLabel={field?.name ?? t.weatherMapCenter} />
    </div>
  );
}

/**
 * The tools on the header. Also the drop target that pins one, so it appears
 * empty but outlined while something is being dragged.
 */
function PinnedStrip({
  items,
  drag,
  activeId,
  weather,
  onOpen,
  onPin,
  onUnpin,
}: {
  items: ToolItem[];
  drag: ToolDrag;
  activeId: string | null;
  weather: ReactNode;
  onOpen: (id: string) => void;
  onPin: (id: string, index?: number) => void;
  onUnpin: (id: string) => void;
}) {
  const { draggingId, dropIndex, setDropIndex } = drag;
  if (items.length === 0 && !draggingId) return null;

  // Before or after the hovered button depending on which half the pointer is
  // over.
  const aimAt = (event: DragEvent, index: number) => {
    if (!drag.allow(event)) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setDropIndex(event.clientX < left + width / 2 ? index : index + 1);
  };

  // Marks the gap the dragged tool would drop into.
  const dropMarker = (index: number) =>
    draggingId !== null &&
    dropIndex === index && (
      <span aria-hidden className="w-0.5 self-stretch my-0.5 rounded-full bg-brand-500 dark:bg-brand-400" />
    );

  return (
    <div
      onDragOver={(event) => {
        // Past the last button, so the drop appends.
        if (drag.allow(event)) setDropIndex(items.length);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropIndex(null);
      }}
      onDrop={(event) => {
        const id = drag.take(event);
        if (id) onPin(id, dropIndex ?? undefined);
      }}
      className={`flex items-center gap-2 rounded-lg transition-all ${
        draggingId
          ? "border-2 border-dashed border-brand-400 dark:border-brand-600 bg-brand-50/60 dark:bg-brand-950/30 px-2 py-1"
          : ""
      }`}
    >
      {items.map((item, index) => (
        <div
          key={item.id}
          className="relative flex items-center gap-2"
          onDragOver={(event) => aimAt(event, index)}
        >
          {dropMarker(index)}
          <PinnedTool
            item={item}
            drag={drag}
            isActive={activeId === item.id}
            onOpen={() => onOpen(item.id)}
            onUnpin={() => onUnpin(item.id)}
          />
          {index === items.length - 1 && dropMarker(index + 1)}
          {item.id === "weather" && weather}
        </div>
      ))}

      {items.length === 0 && (
        <span className="text-xs font-medium text-brand-700 dark:text-brand-300 px-1 py-0.5">
          {t.dropToPin}
        </span>
      )}
    </div>
  );
}

function PinnedTool({
  item,
  drag,
  isActive,
  onOpen,
  onUnpin,
}: {
  item: ToolItem;
  drag: ToolDrag;
  isActive: boolean;
  onOpen: () => void;
  onUnpin: () => void;
}) {
  const Icon = item.icon;
  const isPopover = item.id === "weather";
  return (
    <div
      className={`group/pin relative flex items-center rounded-lg border shadow-xs transition-all ${
        drag.draggingId === item.id ? "opacity-40" : ""
      } ${
        isActive
          ? "bg-brand-50 border-brand-300 dark:bg-brand-950/60 dark:border-brand-700"
          : "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300"
      }`}
    >
      <button
        {...drag.source(item.id)}
        onClick={onOpen}
        title={`${item.title} — ${t.dragToTools}`}
        aria-haspopup={isPopover ? "dialog" : undefined}
        aria-expanded={isPopover ? isActive : undefined}
        className={`flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-l-lg text-sm font-medium transition-colors cursor-pointer ${
          isActive
            ? "text-brand-700 dark:text-brand-300"
            : "text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800/80"
        }`}
      >
        <Icon className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
        <span className="hidden @4xl:inline">{item.short}</span>
        {isPopover && (
          <ChevronDown
            className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${isActive ? "rotate-180" : ""}`}
          />
        )}
      </button>
      {/* Drag-and-drop is the nicer gesture but it does not exist on touch, so
          unpinning also has a real button. */}
      <button
        type="button"
        onClick={onUnpin}
        title={t.unpinFromPanel}
        aria-label={`${item.title} — ${t.unpinFromPanel}`}
        className="pr-2 pl-0.5 py-1.5 rounded-r-lg text-zinc-300 dark:text-zinc-600 hover:text-rose-500 dark:hover:text-rose-400 opacity-0 group-hover/pin:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
      >
        <PinOff className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

function FolderButton({
  isOpen,
  isTarget,
  onClick,
}: {
  isOpen: boolean;
  /** A pinned tool is being dragged and can be put back here. */
  isTarget: boolean;
  onClick: () => void;
}) {
  const look = isTarget
    ? "border-2 border-dashed border-brand-400 dark:border-brand-600 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300"
    : isOpen
      ? "border bg-brand-50 border-brand-300 text-brand-700 dark:bg-brand-950/60 dark:border-brand-700 dark:text-brand-300"
      : "border bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800/80 hover:border-zinc-300";
  return (
    <button
      onClick={onClick}
      aria-haspopup="menu"
      aria-expanded={isOpen}
      title={t.featuresTitle}
      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-all shadow-xs cursor-pointer ${look}`}
    >
      <LayoutGrid className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
      <span className="hidden @4xl:inline">{isTarget ? t.dropToTools : t.featuresBtn}</span>
      <ChevronDown
        className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
      />
    </button>
  );
}

function ToolFolder({
  items,
  drag,
  onOpen,
  onPin,
  onClose,
}: {
  items: ToolItem[];
  drag: ToolDrag;
  onOpen: (id: string) => void;
  onPin: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="absolute top-full right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-4 shadow-xl z-50 animate-in fade-in-0 zoom-in-95 duration-150">
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-zinc-100 dark:border-zinc-800">
        <div>
          <h3 className="text-sm font-bold text-zinc-800 dark:text-zinc-100 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
            {t.featuresTitle}
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{t.dragToPanel}</p>
        </div>
        <button
          onClick={onClose}
          aria-label={t.closeBtn}
          className="p-1 rounded-md text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2 max-h-[420px] overflow-y-auto pr-1">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.id}
              {...drag.source(item.id)}
              className={`group flex items-start gap-3 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors ${
                drag.draggingId === item.id ? "opacity-40" : ""
              }`}
            >
              <Icon className="w-4 h-4 mt-1 ml-1 shrink-0 text-zinc-500 dark:text-zinc-400" />
              {/* A real button, so the row is reachable by keyboard and
                  announced as an action rather than as plain text. */}
              <button
                type="button"
                onClick={() => onOpen(item.id)}
                className="flex-1 min-w-0 text-left cursor-pointer"
              >
                <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100 truncate">
                  {item.title}
                </span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2 mt-0.5">
                  {item.desc}
                </span>
              </button>
              <GripVertical className="w-3.5 h-3.5 text-zinc-400 self-center opacity-0 group-hover:opacity-100 transition-opacity" />
              <button
                type="button"
                onClick={() => onPin(item.id)}
                title={t.pinToPanel}
                aria-label={`${item.title} — ${t.pinToPanel}`}
                className="self-center p-1 rounded-md text-zinc-400 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 self-center opacity-60 group-hover:opacity-100 transition-opacity" />
            </div>
          );
        })}

        {items.length === 0 && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center py-6 px-2">
            {t.toolsAllPinned}
          </p>
        )}
      </div>
    </div>
  );
}
