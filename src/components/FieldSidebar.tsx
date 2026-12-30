"use client";

import { useState } from "react";
import { Info, Plus, Settings, X } from "lucide-react";

import AboutDialog from "@/components/AboutDialog";
import SettingsDialog from "@/components/SettingsDialog";
import { useFieldData } from "@/components/FieldDataProvider";
import FieldTree from "@/components/FieldTree";
import { SyncLine } from "@/components/SyncStatus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/translations";
import { useFarmActions } from "@/lib/use-farm-actions";


interface FieldSidebarProps {
  isDrawing: boolean;
  onStartDrawing: () => void;
  onStopDrawing: () => void;
  selectedFieldId: string | null;
  selectedGroupId: string | null;
  onSelectField: (id: string) => void;
  onSelectGroup: (id: string) => void;
}

export default function FieldSidebar({
  isDrawing,
  onStartDrawing,
  onStopDrawing,
  ...tree
}: FieldSidebarProps) {
  const { canEdit } = useFieldData();
  const [isAddingGroup, setIsAddingGroup] = useState(false);
  const [dialog, setDialog] = useState<"about" | "settings" | null>(null);
  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <aside className="w-72 border-r bg-white dark:bg-zinc-900 flex flex-col z-20">
      <div className="h-14 shrink-0 flex items-center gap-2.5 border-b px-6">
        <span className="w-2.5 h-2.5 rounded-[1px] bg-brand-700 dark:bg-brand-400" aria-hidden />
        <h1 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">Field Manager</h1>
      </div>

      <div className="px-6 pt-4 mb-4">
        {isDrawing ? (
          <Button
            variant="destructive"
            className="w-full gap-2 transition-colors cursor-pointer"
            onClick={onStopDrawing}
          >
            <X className="w-4 h-4" />
            {t.cancelDrawing}
          </Button>
        ) : (
          // Not disabled while the document loads: the provider keeps anything
          // drawn early. For a read-only account it is, because a field the
          // server will refuse to store only loses the work of drawing it.
          <Button
            disabled={!canEdit}
            title={canEdit ? undefined : t.readOnlyNotice}
            className="w-full gap-2 transition-colors cursor-pointer"
            onClick={onStartDrawing}
          >
            <Plus className="w-4 h-4" />
            {t.addNewField}
          </Button>
        )}
      </div>

      <nav className="flex flex-col flex-1 overflow-y-auto">
        <div className="px-6 py-2">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              {t.fieldsAndGroups}
            </h3>
            <button
              onClick={() => setIsAddingGroup((adding) => !adding)}
              disabled={!canEdit}
              className="text-zinc-400 hover:text-brand-500 transition-colors disabled:opacity-40 disabled:hover:text-zinc-400"
              title={canEdit ? t.addNewGroup : t.readOnlyNotice}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {isAddingGroup && <NewGroupForm onAdded={() => setIsAddingGroup(false)} />}
          <FieldTree {...tree} />
        </div>
      </nav>

      <div className="mt-auto px-4 py-4 border-t flex flex-col gap-1">
        <SyncLine />
        <Button variant="ghost" className="justify-start gap-3 w-full text-zinc-500" onClick={() => setDialog("about")}>
          <Info className="w-4 h-4" />
          <span className="text-sm">{t.aboutBtn}</span>
        </Button>
        <Button variant="ghost" className="justify-start gap-3 w-full text-zinc-500" onClick={() => setDialog("settings")}>
          <Settings className="w-4 h-4" />
          <span className="text-sm">{t.settingsBtn}</span>
        </Button>
      </div>

      <AboutDialog open={dialog === "about"} onOpenChange={closeDialog} />
      <SettingsDialog open={dialog === "settings"} onOpenChange={closeDialog} />
    </aside>
  );
}

function NewGroupForm({ onAdded }: { onAdded: () => void }) {
  const { addGroup } = useFarmActions();
  const [name, setName] = useState("");

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    addGroup(name.trim());
    onAdded();
  };

  return (
    <form onSubmit={handleSubmit} className="flex gap-2 mb-3">
      <Input
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder={t.groupName}
        aria-label={t.groupName}
        className="h-8 text-sm"
        autoFocus
      />
      <Button type="submit" size="sm" className="h-8">
        {t.addBtn}
      </Button>
    </form>
  );
}
