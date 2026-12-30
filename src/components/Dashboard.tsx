"use client";

import { useState } from "react";
import { ChevronRight, Edit2, X } from "lucide-react";

import WelcomeDialog from "@/components/WelcomeDialog";
import ChangePasswordDialog from "@/components/ChangePasswordDialog";
import AssistantProvider from "@/components/AssistantProvider";
import { useAuth } from "@/components/AuthProvider";
import FieldDataProvider, { useFieldData } from "@/components/FieldDataProvider";
import { FieldPanel, GroupPanel, type DrawnParcel } from "@/components/FieldPanel";
import FieldSidebar from "@/components/FieldSidebar";
import HistoryControls from "@/components/HistoryControls";
import Map from "@/components/Map";
import OverviewStrip from "@/components/OverviewStrip";
import { StorageNotices } from "@/components/SyncStatus";
import ToolsBar from "@/components/ToolsBar";
import UsersMenu from "@/components/UsersMenu";
import type { FieldValues } from "@/lib/field-form";
import { t } from "@/lib/translations";
import { useFarmActions } from "@/lib/use-farm-actions";
import { createId } from "@/lib/utils";
import { markWelcomed, wasWelcomed } from "@/lib/welcome";


/**
 * What the side panel is open on. One value, because it is one thing at a time:
 * picking a field leaves the group, and a parcel just drawn is neither.
 */
type Selection =
  | { kind: "none" }
  | { kind: "field"; id: string }
  | { kind: "group"; id: string }
  | { kind: "drawn"; parcel: DrawnParcel };

const NOTHING: Selection = { kind: "none" };

/**
 * Everything behind the sign-in, in one piece, fetched by `page.tsx`. Mount it
 * anew for another person (`key`).
 */
export default function Dashboard() {
  return (
    <FieldDataProvider>
      <AssistantProvider>
        <Farm />
        <Greetings />
      </AssistantProvider>
    </FieldDataProvider>
  );
}

function Farm() {
  const { fields, groups } = useFieldData();
  const { addField, updateField, deleteField } = useFarmActions();
  const [isDrawing, setIsDrawing] = useState(false);
  const [selection, setSelection] = useState(NOTHING);

  const field =
    selection.kind === "field" ? fields.find((item) => item.id === selection.id) : undefined;
  const group =
    selection.kind === "group" ? groups.find((item) => item.id === selection.id) : undefined;
  // What was selected can go from under the panel: an undo, or a deletion here or
  // in another session. Left open, the panel offered to save a field that is not
  // there, and logged the save.
  if ((selection.kind === "field" && !field) || (selection.kind === "group" && !group)) {
    setSelection(NOTHING);
  }

  const close = () => setSelection(NOTHING);
  const selectField = (id: string) => setSelection({ kind: "field", id });
  const stopDrawing = () => setIsDrawing(false);

  const startDrawing = () => {
    setIsDrawing(true);
    // An open group stays: the new field starts out in it.
    if (selection.kind !== "group") close();
  };
  const handleDrawn = (coordinates: DrawnParcel["coordinates"]) =>
    setSelection({ kind: "drawn", parcel: { coordinates, groupId: group?.id ?? "" } });

  const handleCreate = (parcel: DrawnParcel, values: FieldValues) => {
    const created = { id: createId(), coordinates: parcel.coordinates, ...values };
    addField(created);
    selectField(created.id);
  };

  // With a group picked, the map and the figures above it narrow to it together.
  const fieldsOnMap = group ? fields.filter((item) => item.groupId === group.id) : fields;

  return (
    <div className="flex h-screen w-full bg-zinc-50 dark:bg-zinc-950">
      <FieldSidebar
        isDrawing={isDrawing}
        onStartDrawing={startDrawing}
        onStopDrawing={stopDrawing}
        selectedFieldId={field?.id ?? null}
        selectedGroupId={group?.id ?? null}
        onSelectField={selectField}
        onSelectGroup={(id) => setSelection({ kind: "group", id })}
      />

      <main className="@container flex-1 min-w-0 flex flex-col relative z-0">
        <header className="h-14 shrink-0 border-b bg-white dark:bg-zinc-900 flex items-center justify-between gap-4 px-6 z-10">
          <h2 className="min-w-0 truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
            {isDrawing ? (
              <DrawingStatus onCancel={stopDrawing} />
            ) : (
              <Breadcrumb
                group={(group ?? groups.find((item) => item.id === field?.groupId))?.name}
                field={field?.name}
              />
            )}
          </h2>
          <div className="flex items-center gap-3 relative">
            <HistoryControls />
            <ToolsBar selectedField={field} />
            <UsersMenu />
          </div>
        </header>

        <OverviewStrip fields={fieldsOnMap} />
        <StorageNotices />

        <div className="flex-1 w-full min-h-0 relative z-0 bg-zinc-200 dark:bg-zinc-800">
          <Map
            fields={fieldsOnMap}
            viewKey={group?.id ?? "all"}
            isDrawingMode={isDrawing}
            onPolygonCreated={handleDrawn}
            onDrawingEnd={stopDrawing}
            selectedFieldId={field?.id ?? null}
            onFieldClick={selectField}
          />
        </div>
      </main>

      {group && <GroupPanel key={group.id} group={group} onClose={close} />}
      {field && (
        <FieldPanel
          key={field.id}
          subject={field}
          onSave={(values) => updateField(field.id, values)}
          onDelete={() => deleteField(field)}
          onClose={close}
        />
      )}
      {selection.kind === "drawn" && (
        <FieldPanel
          subject={selection.parcel}
          onSave={(values) => handleCreate(selection.parcel, values)}
          onClose={close}
        />
      )}
    </div>
  );
}

function DrawingStatus({ onCancel }: { onCancel: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex items-center gap-2 text-brand-700 dark:text-brand-300 text-sm font-medium">
        <Edit2 className="w-4 h-4" />
        {t.drawingActive}
      </span>
      <button
        onClick={onCancel}
        className="flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-rose-700 dark:hover:text-rose-400 px-2 py-1 transition-colors cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
        {t.cancelDrawing}
      </button>
    </div>
  );
}

/** Where the view is, rather than the name of the view. */
function Breadcrumb({ group, field }: { group?: string; field?: string }) {
  const steps = [t.allFields, group, field].filter((step) => step !== undefined);
  return (
    <span className="flex items-center gap-1.5 min-w-0">
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        return (
          <span key={index} className={`flex items-center gap-1.5 ${index > 0 ? "min-w-0" : "shrink-0"}`}>
            {index > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0 text-zinc-400" />}
            <span className={`truncate ${isLast ? "" : "text-zinc-500 dark:text-zinc-400"}`}>{step}</span>
          </span>
        );
      })}
    </span>
  );
}

/** What a person may be met with: the welcome, and the nudge to choose a password. */
function Greetings() {
  const { user } = useAuth();
  const [isWelcome, setIsWelcome] = useState(() => !wasWelcomed());
  // Suggested, not forced: it closes, and comes back on the next page load until
  // the password is replaced. Not read from `user` while it is open, or it would
  // go before it had said that the change was made.
  const [isNudge, setIsNudge] = useState(user?.mustChangePassword === true);

  return (
    <>
      <WelcomeDialog
        open={isWelcome}
        onClose={() => {
          markWelcomed();
          setIsWelcome(false);
        }}
      />
      <ChangePasswordDialog nudge open={isNudge} onOpenChange={setIsNudge} />
    </>
  );
}
