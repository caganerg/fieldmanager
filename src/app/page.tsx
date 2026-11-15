"use client";

import { useState, useEffect, useCallback } from "react";
import dynamic from "next/dynamic";

import { MapPin, Settings, Trash2, Edit2, ChevronRight, ChevronDown, Save, X, Plus, Folder, FolderOpen, GripVertical, Palette, Info, Cloud, CloudOff, Loader2, RefreshCw, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type FieldPolygon } from "@/components/Map";
import type { LatLngTuple } from "leaflet";
import HistoryControls from "@/components/HistoryControls";
import OverviewStrip from "@/components/OverviewStrip";
import FieldHarvestPanel from "@/components/FieldHarvestPanel";
import ToolsBar from "@/components/ToolsBar";
import UsersMenu from "@/components/UsersMenu";
import FieldDataProvider, { useFieldData } from "@/components/FieldDataProvider";
import AssistantProvider from "@/components/AssistantProvider";
import { useAuth } from "@/components/AuthProvider";
import ChangePasswordDialog from "@/components/ChangePasswordDialog";
import GuestScreen from "@/components/GuestScreen";
import AboutDialog from "@/components/AboutDialog";
import SettingsDialog from "@/components/SettingsDialog";
import WelcomeDialog from "@/components/WelcomeDialog";
import { ACTIVITY_LIMIT, type ActivityItem } from "@/lib/team";
import { createId } from "@/lib/utils";
import { getPolygonArea } from "@/lib/geo";
import { formatArea, formatDecares } from "@/lib/irrigation";
import { FIELD_COLORS } from "@/lib/map-constants";
import { t } from "@/lib/translations";

// Stands in for a group nobody has put a field in yet. A shared constant rather
// than a fresh `[]` per lookup, which would be a new identity every render.
const NO_FIELDS: FieldPolygon[] = [];

// Dynamically import the map with SSR disabled since Leaflet requires
// window/document. Bound as `FieldMap` rather than `Map` so the built-in of that
// name stays reachable — the field index below is one.
const FieldMap = dynamic(() => import("@/components/Map"), {
  ssr: false,
  loading: () => <div className="w-full h-full flex flex-col items-center justify-center text-zinc-500 bg-zinc-100 dark:bg-zinc-900 absolute inset-0">{t.loadingMap}</div>
});

function Dashboard() {
  const [isMounted, setIsMounted] = useState(false);

  // Fields and groups live on the server now; the provider loads them once and
  // writes every change back. Everything below is view state that stays here.
  const {
    fields,
    setFields,
    groups,
    setGroups,
    activities,
    setActivities,
    status: syncStatus,
    error: syncError,
    ready: dataReady,
    reloadedFromServer,
    canEdit,
    dismissReloadNotice,
    retry: retrySync,
  } = useFieldData();

  const { user } = useAuth();

  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [pendingCoordinates, setPendingCoordinates] = useState<LatLngTuple[] | null>(null);

  // Group State
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [isAddingGroup, setIsAddingGroup] = useState(false);

  // Drag and Drop State
  const [dragItem, setDragItem] = useState<{ type: 'group' | 'field', id: string } | null>(null);
  const [dragOverItem, setDragOverItem] = useState<{ type: 'group' | 'field', id: string } | null>(null);
  const [dragOverGroup, setDragOverGroup] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [newGroupName, setNewGroupName] = useState("");
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // The nudge that follows signing in with a password somebody else chose.
  // Dismissing it only hides it for this page load; the flag stays set on the
  // account until the password is actually replaced.
  const [isPasswordPromptOpen, setIsPasswordPromptOpen] = useState(false);
  const [passwordPromptDismissed, setPasswordPromptDismissed] = useState(false);
  useEffect(() => {
    if (user?.mustChangePassword && !passwordPromptDismissed) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsPasswordPromptOpen(true);
    }
  }, [user?.mustChangePassword, passwordPromptDismissed]);

  // Form State
  const [formData, setFormData] = useState({
    name: "",
    cropType: "",
    plantDate: "",
    harvestDate: "",
    groupId: "unassigned",
    color: ""
  });

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsMounted(true);
  }, []);

  // The activity log names the account that did the thing; there is no longer
  // a separate "acting as" choice to get out of step with the session.
  const activeUserName = user?.name || user?.username || t.activity.someone;

  const addActivity = useCallback((action: string, type: ActivityItem["type"] = "default") => {
    const newAct: ActivityItem = {
      id: "act-" + createId(),
      user: activeUserName,
      action,
      timestamp: Date.now(),
      type,
    };
    setActivities(prev => [newAct, ...prev].slice(0, ACTIVITY_LIMIT));
  }, [activeUserName, setActivities]);

  const clearActivities = useCallback(() => {
    setActivities([]);
  }, [setActivities]);

  const handlePolygonCreated = (coordinates: LatLngTuple[]) => {
    // Once polygon is drawn, stop drawing mode and open the new field form
    setIsDrawingMode(false);
    setPendingCoordinates(coordinates);
    setSelectedFieldId(null);
    setSelectedGroupId(null);
    setFormData({
      name: `${t.fieldDefaultName} ${fields.length + 1}`,
      cropType: "",
      plantDate: "",
      harvestDate: "",
      groupId: selectedGroupId || "unassigned",
      color: ""
    });
  };

  const handleSaveField = () => {
    if (pendingCoordinates) {
      // Create new field
      const fieldName = formData.name || `${t.fieldDefaultName} ${fields.length + 1}`;
      const newField: FieldPolygon = {
        id: createId(),
        name: fieldName,
        coordinates: pendingCoordinates,
        cropType: formData.cropType,
        plantDate: formData.plantDate ? new Date(formData.plantDate) : undefined,
        harvestDate: formData.harvestDate ? new Date(formData.harvestDate) : undefined,
        groupId: formData.groupId === "unassigned" ? undefined : formData.groupId,
        color: formData.color || undefined
      };
      setFields([...fields, newField]);
      setPendingCoordinates(null);
      setSelectedFieldId(newField.id);
      addActivity(t.activity.addedField.replace("{name}", newField.name), "field_add");
    } else if (selectedFieldId) {
      // Update existing field
      const prevField = fields.find(f => f.id === selectedFieldId);
      const updatedName = formData.name || prevField?.name || t.fieldDefaultName;
      setFields(fields.map(f => f.id === selectedFieldId ? {
        ...f,
        name: formData.name,
        cropType: formData.cropType,
        plantDate: formData.plantDate ? new Date(formData.plantDate) : undefined,
        harvestDate: formData.harvestDate ? new Date(formData.harvestDate) : undefined,
        groupId: formData.groupId === "unassigned" ? undefined : formData.groupId,
        color: formData.color || undefined
      } : f));
      addActivity(t.activity.updatedField.replace("{name}", updatedName), "field_edit");
    }
  };

  const handleCancelForm = () => {
    setPendingCoordinates(null);
    setSelectedFieldId(null);
  };

  const handleFieldSelect = (id: string) => {
    const field = fields.find(f => f.id === id);
    if (field) {
      setSelectedFieldId(id);
      setSelectedGroupId(null);
      setPendingCoordinates(null);
      setFormData({
        name: field.name,
        cropType: field.cropType || "",
        plantDate: field.plantDate ? field.plantDate.toISOString().split('T')[0] : "",
        harvestDate: field.harvestDate ? field.harvestDate.toISOString().split('T')[0] : "",
        groupId: field.groupId || "unassigned",
        color: field.color || ""
      });
    }
  };

  const handleDeleteField = (id: string) => {
    const targetField = fields.find(f => f.id === id);
    setFields(fields.filter(f => f.id !== id));
    if (selectedFieldId === id) {
      setSelectedFieldId(null);
    }
    addActivity(t.activity.deletedField.replace("{name}", targetField?.name || id), "field_delete");
  };

  const handleAddGroup = () => {
    if (newGroupName.trim()) {
      const groupName = newGroupName.trim();
      setGroups([...groups, {
        id: createId(),
        name: groupName
      }]);
      setNewGroupName("");
      setIsAddingGroup(false);
      addActivity(t.activity.createdGroup.replace("{name}", groupName), "group_add");
    }
  };

  const handleGroupSelect = (id: string | null) => {
    setSelectedGroupId(id);
    setSelectedFieldId(null);
    setPendingCoordinates(null);
  };

  const handleDeleteGroup = (id: string) => {
    const targetGroup = groups.find(g => g.id === id);
    setGroups(groups.filter(g => g.id !== id));
    setFields(fields.map(f => f.groupId === id ? { ...f, groupId: undefined } : f));
    if (selectedGroupId === id) {
      setSelectedGroupId(null);
    }
    addActivity(t.activity.deletedGroup.replace("{name}", targetGroup?.name || id), "group_add");
  };

  const handleRenameGroup = (id: string, newName: string) => {
    setGroups(groups.map(g => g.id === id ? { ...g, name: newName } : g));
  };

  const toggleGroupExpand = (groupId: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  };

  // --- Drag and Drop Handlers ---
  const handleDragStart = useCallback((type: 'group' | 'field', id: string, e: React.DragEvent) => {
    setDragItem({ type, id });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `${type}:${id}`);
    // Make the drag image slightly transparent
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.style.opacity = '0.4';
    }
  }, []);

  const handleDragEnd = useCallback((e: React.DragEvent) => {
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.style.opacity = '1';
    }
    setDragItem(null);
    setDragOverItem(null);
    setDragOverGroup(null);
  }, []);

  const handleGroupDragOver = useCallback((e: React.DragEvent, groupId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    if (!dragItem) return;

    if (dragItem.type === 'group') {
      setDragOverItem({ type: 'group', id: groupId });
      setDragOverGroup(null);
    } else if (dragItem.type === 'field') {
      // Field is being dragged over a group — show "assign" indicator
      setDragOverGroup(groupId);
      setDragOverItem(null);
    }
  }, [dragItem]);

  const handleGroupDrop = useCallback((e: React.DragEvent, targetGroupId: string) => {
    e.preventDefault();
    if (!dragItem) return;

    if (dragItem.type === 'group' && dragItem.id !== targetGroupId) {
      // Reorder groups
      const dragIndex = groups.findIndex(g => g.id === dragItem.id);
      const dropIndex = groups.findIndex(g => g.id === targetGroupId);
      if (dragIndex !== -1 && dropIndex !== -1) {
        const newGroups = [...groups];
        const [removed] = newGroups.splice(dragIndex, 1);
        newGroups.splice(dropIndex, 0, removed);
        setGroups(newGroups);
      }
    } else if (dragItem.type === 'field') {
      // Assign field to this group
      setFields(fields.map(f => f.id === dragItem.id ? { ...f, groupId: targetGroupId } : f));
      // Auto-expand the group so the field is visible
      setExpandedGroups(prev => new Set(prev).add(targetGroupId));
    }

    setDragItem(null);
    setDragOverItem(null);
    setDragOverGroup(null);
  }, [dragItem, groups, fields, setFields, setGroups]);

  const handleFieldDragOver = useCallback((e: React.DragEvent, fieldId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    if (!dragItem || dragItem.type !== 'field') return;
    setDragOverItem({ type: 'field', id: fieldId });
    setDragOverGroup(null);
  }, [dragItem]);

  const handleFieldDrop = useCallback((e: React.DragEvent, targetFieldId: string) => {
    e.preventDefault();
    if (!dragItem || dragItem.type !== 'field' || dragItem.id === targetFieldId) return;

    // Reorder fields
    const dragIndex = fields.findIndex(f => f.id === dragItem.id);
    const dropIndex = fields.findIndex(f => f.id === targetFieldId);
    if (dragIndex !== -1 && dropIndex !== -1) {
      const newFields = [...fields];
      const [removed] = newFields.splice(dragIndex, 1);
      newFields.splice(dropIndex, 0, removed);
      setFields(newFields);
    }

    setDragItem(null);
    setDragOverItem(null);
    setDragOverGroup(null);
  }, [dragItem, fields, setFields]);

  // The sidebar draws a row per group and the panel asks for one group's fields
  // again, so the fields are bucketed once here rather than scanned once per
  // group — the tree was O(groups x fields) on every render otherwise. A field
  // pointing at a group that no longer exists stays out of both lists, which is
  // what the two filters this replaces did as well.
  const fieldsByGroup = new Map<string, FieldPolygon[]>();
  const ungroupedFields: FieldPolygon[] = [];
  for (const field of fields) {
    if (!field.groupId) {
      ungroupedFields.push(field);
      continue;
    }
    const bucket = fieldsByGroup.get(field.groupId);
    if (bucket) bucket.push(field);
    else fieldsByGroup.set(field.groupId, [field]);
  }

  const fieldsOnMap = selectedGroupId === null ? fields : fieldsByGroup.get(selectedGroupId) ?? NO_FIELDS;

  // Where the view is, rather than the name of the view.
  const selectedField = fields.find(f => f.id === selectedFieldId);
  const crumbGroup = groups.find(g => g.id === (selectedField ? selectedField.groupId : selectedGroupId));
  const breadcrumb = (
    <span className="flex items-center gap-1.5 min-w-0">
      <span className={crumbGroup || selectedField ? "text-zinc-500 dark:text-zinc-400" : undefined}>{t.allFields}</span>
      {crumbGroup && <><ChevronRight className="w-3.5 h-3.5 shrink-0 text-zinc-400" /><span className={selectedField ? "truncate text-zinc-500 dark:text-zinc-400" : "truncate"}>{crumbGroup.name}</span></>}
      {selectedField && <><ChevronRight className="w-3.5 h-3.5 shrink-0 text-zinc-400" /><span className="truncate">{selectedField.name}</span></>}
    </span>
  );

  const isCustomColor = formData.color !== "" && !FIELD_COLORS.some(preset => preset.color === formData.color);

  // Check if right panel should be open
  const isRightPanelOpen = pendingCoordinates !== null || selectedFieldId !== null || selectedGroupId !== null;

  return (
    <div className="flex h-screen w-full bg-zinc-50 dark:bg-zinc-950">
      {/* Left Sidebar */}
      <aside className="w-72 border-r bg-white dark:bg-zinc-900 flex flex-col z-20">
        <div className="h-14 shrink-0 flex items-center gap-2.5 border-b px-6">
          <span className="w-2.5 h-2.5 rounded-[1px] bg-brand-700 dark:bg-brand-400" aria-hidden />
          <h1 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">Field Manager</h1>
        </div>

        <div className="px-6 pt-4 mb-4">
          {isDrawingMode ? (
            <Button
              variant="destructive"
              className="w-full flex items-center justify-center gap-2 transition-colors cursor-pointer"
              onClick={() => {
                setIsDrawingMode(false);
                setPendingCoordinates(null);
              }}
            >
              <X className="w-4 h-4" />
              {t.cancelDrawing}
            </Button>
          ) : (
            <Button
              variant="default"
              // Deliberately not disabled while the document loads. Tying an
              // SSR-rendered attribute to client-only load state bakes a
              // disabled button into the prerendered HTML and flashes on every
              // visit; the provider keeps anything drawn early instead.
              //
              // A read-only account is different: the session is known before
              // this component mounts, so there is no flash, and letting a
              // viewer draw a field the server will refuse to store only loses
              // their work.
              disabled={!canEdit}
              title={canEdit ? undefined : t.readOnlyNotice}
              className="w-full flex items-center justify-center gap-2 transition-colors cursor-pointer"
              onClick={() => {
                setIsDrawingMode(true);
                setSelectedFieldId(null);
                setPendingCoordinates(null);
              }}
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
                onClick={() => setIsAddingGroup(!isAddingGroup)}
                disabled={!canEdit}
                className="text-zinc-400 hover:text-brand-500 transition-colors disabled:opacity-40 disabled:hover:text-zinc-400"
                title={canEdit ? t.addNewGroup : t.readOnlyNotice}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {isAddingGroup && (
              <div className="flex gap-2 mb-3">
                <Input
                  value={newGroupName}
                  onChange={e => setNewGroupName(e.target.value)}
                  placeholder={t.groupName}
                  className="h-8 text-sm"
                  onKeyDown={e => e.key === 'Enter' && handleAddGroup()}
                  autoFocus
                />
                <Button size="sm" onClick={handleAddGroup} className="h-8">{t.addBtn}</Button>
              </div>
            )}

            {fields.length === 0 && groups.length === 0 ? (
              <div className="text-sm text-zinc-500 italic py-4 text-center border-2 border-dashed rounded-lg border-zinc-200 dark:border-zinc-800">
                {t.noFieldsOrGroups}
              </div>
            ) : (
              <ul className="space-y-1">
                {/* --- Groups as tree nodes --- */}
                {groups.map(group => {
                  const isExpanded = expandedGroups.has(group.id);
                  const groupFields = fieldsByGroup.get(group.id) ?? NO_FIELDS;
                  return (
                    <li
                      key={group.id}
                      className={`transition-all duration-150 ${dragOverItem?.type === 'group' && dragOverItem.id === group.id
                        ? 'drag-over-indicator'
                        : ''
                        } ${dragOverGroup === group.id
                          ? 'drag-over-group'
                          : ''
                        } ${dragItem?.type === 'group' && dragItem.id === group.id
                          ? 'dragging'
                          : ''
                        }`}
                      draggable={canEdit}
                      onDragStart={(e) => handleDragStart('group', group.id, e)}
                      onDragEnd={handleDragEnd}
                      onDragOver={(e) => handleGroupDragOver(e, group.id)}
                      onDrop={(e) => handleGroupDrop(e, group.id)}
                    >
                      {/* Group header row */}
                      <div className="group/item relative">
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            handleGroupSelect(group.id);
                            if (!isExpanded) toggleGroupExpand(group.id);
                          }}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleGroupSelect(group.id); if (!isExpanded) toggleGroupExpand(group.id); } }}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${selectedGroupId === group.id && !selectedFieldId
                            ? "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-400 font-medium border border-brand-200 dark:border-brand-800"
                            : "hover:bg-zinc-100 text-zinc-700 dark:hover:bg-zinc-800 dark:text-zinc-300 border border-transparent"
                            }`}
                        >
                          <div className="flex items-center gap-1.5 overflow-hidden">
                            <GripVertical className="w-3.5 h-3.5 shrink-0 text-zinc-300 dark:text-zinc-600 cursor-grab active:cursor-grabbing" />
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => { e.stopPropagation(); toggleGroupExpand(group.id); }}
                              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); toggleGroupExpand(group.id); } }}
                              className="p-0.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
                            >
                              {isExpanded
                                ? <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                                : <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                              }
                            </span>
                            {isExpanded
                              ? <FolderOpen className="w-4 h-4 shrink-0 text-zinc-500" />
                              : <Folder className="w-4 h-4 shrink-0 text-zinc-400" />
                            }
                            <span className="truncate">{group.name}</span>
                            <span className="text-xs text-zinc-400 ml-1">{groupFields.length}</span>
                          </div>
                        </div>
                        {canEdit && (
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDeleteGroup(group.id); }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 opacity-0 group-hover/item:opacity-100 text-zinc-400 hover:text-red-500 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-md transition-all"
                            title={t.deleteBtn}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Nested fields inside this group */}
                      {isExpanded && groupFields.length > 0 && (
                        <ul className="ml-5 pl-3 border-l-2 border-zinc-200 dark:border-zinc-700 space-y-0.5 mt-0.5 mb-1">
                          {groupFields.map(field => (
                            <li
                              key={field.id}
                              className={`group/field relative transition-all duration-150 ${dragOverItem?.type === 'field' && dragOverItem.id === field.id
                                ? 'drag-over-indicator'
                                : ''
                                } ${dragItem?.type === 'field' && dragItem.id === field.id
                                  ? 'dragging'
                                  : ''
                                }`}
                              draggable={canEdit}
                              onDragStart={(e) => { e.stopPropagation(); handleDragStart('field', field.id, e); }}
                              onDragEnd={handleDragEnd}
                              onDragOver={(e) => handleFieldDragOver(e, field.id)}
                              onDrop={(e) => { e.stopPropagation(); handleFieldDrop(e, field.id); }}
                            >
                              <button
                                onClick={() => handleFieldSelect(field.id)}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-sm transition-colors ${selectedFieldId === field.id
                                  ? "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-400 font-medium border border-brand-200 dark:border-brand-800"
                                  : "hover:bg-zinc-100 text-zinc-600 dark:hover:bg-zinc-800 dark:text-zinc-400 border border-transparent"
                                  }`}
                              >
                                <div className="flex items-center gap-2 overflow-hidden">
                                  <GripVertical className="w-3 h-3 shrink-0 text-zinc-300 dark:text-zinc-600 cursor-grab active:cursor-grabbing" />
                                  {field.color ? (
                                    <span className="w-3.5 h-3.5 shrink-0 rounded-full border border-zinc-200 dark:border-zinc-600" style={{ backgroundColor: field.color }} />
                                  ) : (
                                    <MapPin className={`w-3.5 h-3.5 shrink-0 ${selectedFieldId === field.id ? "text-brand-500" : "text-zinc-400"}`} />
                                  )}
                                  <span className="truncate text-[13px]">{field.name}</span>
                                </div>
                              </button>
                              {canEdit && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleDeleteField(field.id); }}
                                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 opacity-0 group-hover/field:opacity-100 text-zinc-400 hover:text-red-500 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded transition-all"
                                  title={t.deleteBtn}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {isExpanded && groupFields.length === 0 && (
                        <div className="ml-5 pl-3 border-l-2 border-zinc-200 dark:border-zinc-700 py-2 mb-1">
                          <p className="text-xs text-zinc-400 italic">{t.dragDropHere}</p>
                        </div>
                      )}
                    </li>
                  );
                })}

                {/* --- Ungrouped fields at root level --- */}
                {ungroupedFields.map(field => (
                  <li
                    key={field.id}
                    className={`group/field relative transition-all duration-150 ${dragOverItem?.type === 'field' && dragOverItem.id === field.id
                      ? 'drag-over-indicator'
                      : ''
                      } ${dragItem?.type === 'field' && dragItem.id === field.id
                        ? 'dragging'
                        : ''
                      }`}
                    draggable={canEdit}
                    onDragStart={(e) => handleDragStart('field', field.id, e)}
                    onDragEnd={handleDragEnd}
                    onDragOver={(e) => handleFieldDragOver(e, field.id)}
                    onDrop={(e) => handleFieldDrop(e, field.id)}
                  >
                    <button
                      onClick={() => handleFieldSelect(field.id)}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors ${selectedFieldId === field.id
                        ? "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-400 font-medium border border-brand-200 dark:border-brand-800"
                        : "hover:bg-zinc-100 text-zinc-700 dark:hover:bg-zinc-800 dark:text-zinc-300 border border-transparent"
                        }`}
                    >
                      <div className="flex items-center gap-2 overflow-hidden">
                        <GripVertical className="w-3.5 h-3.5 shrink-0 text-zinc-300 dark:text-zinc-600 cursor-grab active:cursor-grabbing" />
                        {field.color ? (
                          <span className="w-4 h-4 shrink-0 rounded-full border border-zinc-200 dark:border-zinc-600" style={{ backgroundColor: field.color }} />
                        ) : (
                          <MapPin className={`w-4 h-4 shrink-0 ${selectedFieldId === field.id ? "text-brand-500" : "text-zinc-400"}`} />
                        )}
                        <span className="truncate">{field.name}</span>
                      </div>
                      <ChevronRight className={`w-4 h-4 opacity-0 transition-opacity ${selectedFieldId === field.id ? "opacity-100" : "group-hover/field:opacity-50"}`} />
                    </button>
                    {canEdit && (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDeleteField(field.id); }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 opacity-0 group-hover/field:opacity-100 text-zinc-400 hover:text-red-500 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-md transition-all"
                        title={t.deleteBtn}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </nav>

        <div className="mt-auto px-4 py-4 border-t flex flex-col gap-1">
          {/* Where Export / Import used to be. Data is written to the server as
              it changes, so what matters now is whether that is working. */}
          <div
            className={`flex items-center gap-2 px-3 py-2 rounded-md text-xs ${
              syncStatus === "error"
                ? "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40"
                : "text-zinc-500 dark:text-zinc-400"
            }`}
            title={syncError || undefined}
          >
            {syncStatus === "loading" && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            {syncStatus === "saving" && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            {syncStatus === "idle" && <Cloud className="w-3.5 h-3.5 shrink-0" />}
            {syncStatus === "error" && <CloudOff className="w-3.5 h-3.5 shrink-0" />}
            <span className="truncate">
              {syncStatus === "loading" && t.syncLoading}
              {syncStatus === "saving" && t.syncSaving}
              {syncStatus === "idle" && t.syncSaved}
              {syncStatus === "error" && t.syncError}
            </span>
            {syncStatus === "error" && (
              <button
                type="button"
                onClick={retrySync}
                className="ml-auto flex items-center gap-1 font-medium hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                {t.syncRetry}
              </button>
            )}
          </div>
          <Button variant="ghost" className="justify-start gap-3 w-full text-zinc-500" onClick={() => setIsAboutOpen(true)}>
            <Info className="w-4 h-4" />
            <span className="text-sm">{t.aboutBtn}</span>
          </Button>
          <Button variant="ghost" className="justify-start gap-3 w-full text-zinc-500" onClick={() => setIsSettingsOpen(true)}>
            <Settings className="w-4 h-4" />
            <span className="text-sm">{t.settingsBtn}</span>
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="@container flex-1 min-w-0 flex flex-col relative z-0">
        <header className="h-14 shrink-0 border-b bg-white dark:bg-zinc-900 flex items-center justify-between gap-4 px-6 z-10">
          <h2 className="min-w-0 truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
            {isDrawingMode ? (
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-2 text-brand-700 dark:text-brand-300 text-sm font-medium">
                  <Edit2 className="w-4 h-4" />
                  {t.drawingActive}
                </span>
                <button
                  onClick={() => {
                    setIsDrawingMode(false);
                    setPendingCoordinates(null);
                  }}
                  className="flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-rose-700 dark:hover:text-rose-400 px-2 py-1 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  {t.cancelDrawing}
                </button>
              </div>
            ) : breadcrumb}
          </h2>
          
          <div className="pointer-events-auto flex items-center gap-3 relative">
            {/* Undo / redo of the whole workspace, Ctrl+Z included */}
            <HistoryControls />

            {/* Pinned tools + the Tools folder they can be dragged in and out of */}
            <ToolsBar
              fields={fields}
              selectedFieldId={selectedFieldId}
            />

            {/* Users & Team Management Panel */}
            <UsersMenu
              fields={fields}
              activities={activities}
              onAddActivity={addActivity}
              onClearActivities={canEdit ? clearActivities : undefined}
            />

          </div>
        </header>

        <OverviewStrip fields={fieldsOnMap} />

        {/* Storage notices. Both sit under the header so they cannot be missed,
            and neither blocks the map. */}
        {(reloadedFromServer || !canEdit || (!dataReady && syncStatus === "error")) && (
          <div className="relative h-0 z-10"><div className="absolute top-0 left-12 right-0 px-6 pt-2 pointer-events-none">
            {!canEdit && (
              <div className="pointer-events-auto mb-2 flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs text-zinc-700 dark:text-zinc-200 shadow-sm">
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span className="flex-1">{t.readOnlyNotice}</span>
              </div>
            )}
            {reloadedFromServer && (
              <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 shadow-sm">
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span className="flex-1">{t.syncReloaded}</span>
                <button
                  type="button"
                  onClick={dismissReloadNotice}
                  className="font-medium hover:underline cursor-pointer"
                >
                  {t.syncDismiss}
                </button>
              </div>
            )}
            {!dataReady && syncStatus === "error" && (
              <div className="pointer-events-auto mt-2 flex items-center gap-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 shadow-sm">
                <CloudOff className="w-3.5 h-3.5 shrink-0" />
                <span className="flex-1">{syncError || t.syncLoadFailed}</span>
                <button
                  type="button"
                  onClick={retrySync}
                  className="font-medium hover:underline cursor-pointer"
                >
                  {t.syncRetry}
                </button>
              </div>
            )}
          </div></div>
        )}

        {/* Map Container */}
        <div className="flex-1 w-full min-h-0 relative z-0 bg-zinc-200 dark:bg-zinc-800">
          {isMounted && (
            <FieldMap
              fields={fieldsOnMap}
              viewKey={selectedGroupId ?? "all"}
              isDrawingMode={isDrawingMode}
              onPolygonCreated={handlePolygonCreated}
              selectedFieldId={selectedFieldId}
              onFieldClick={(id) => handleFieldSelect(id)}
            />
          )}
        </div>
      </main>

      {/* Right Data Panel */}
      {isRightPanelOpen && (
        <aside className="w-80 shrink-0 border-l bg-white dark:bg-zinc-900 flex flex-col z-20">
          <div className="h-14 shrink-0 flex items-center justify-between px-6 border-b">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {selectedGroupId !== null && !selectedFieldId && !pendingCoordinates
                ? t.groupDetail
                : pendingCoordinates
                  ? t.newFieldDetail
                  : t.editField}
            </h2>
            <button
              onClick={() => {
                handleCancelForm();
                setSelectedGroupId(null);
              }}
              className="p-2 -mr-2 text-zinc-400 hover:text-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 flex-1 overflow-y-auto space-y-6">
            {selectedGroupId !== null && !selectedFieldId && !pendingCoordinates ? (() => {
              const group = groups.find(g => g.id === selectedGroupId);
              const groupFields = fieldsByGroup.get(selectedGroupId) ?? NO_FIELDS;
              const uniqueCrops = Array.from(new Set(groupFields.map(f => f.cropType).filter(Boolean)));

              return (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="groupName">{t.groupName}</Label>
                    <Input
                      id="groupName"
                      value={group?.name || ""}
                      onChange={(e) => group && handleRenameGroup(group.id, e.target.value)}
                      placeholder={t.groupName}
                      disabled={!canEdit}
                    />
                  </div>
                  <div className="space-y-4 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                    <div>
                      <div className="text-sm text-zinc-500 mb-1">{t.totalFields}</div>
                      <div className="font-medium">{groupFields.length} {t.itemsCount}</div>
                    </div>
                    <div>
                      <div className="text-sm text-zinc-500 mb-1">{t.plantedCrops}</div>
                      {uniqueCrops.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {uniqueCrops.map(crop => (
                            <span key={crop} className="px-2 py-1 bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-400 rounded-md text-sm border border-brand-100 dark:border-brand-800">
                              {crop}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="text-sm text-zinc-400 italic">{t.noCropInfo}</div>
                      )}
                    </div>
                  </div>
                </>
              );
            })() : (
              // One switch for the whole form: a read-only account can read what
              // a field holds, and every control in here is off.
              <fieldset disabled={!canEdit} className="min-w-0 space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="name">{t.fieldName}</Label>
                  <Input
                    id="name"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder={t.fieldNamePlaceholder}
                  />
                </div>

                {/* Area Display */}
                {(selectedFieldId || pendingCoordinates) && (() => {
                  const coords = pendingCoordinates || fields.find(f => f.id === selectedFieldId)?.coordinates;
                  if (!coords || coords.length < 3) return null;
                  const areaM2 = getPolygonArea(coords);
                  return (
                    <div className="border-y border-zinc-200 dark:border-zinc-800 py-2.5 text-sm">
                      <div className="flex items-baseline justify-between">
                        <span className="text-zinc-500 dark:text-zinc-400">{t.fieldArea}</span>
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{formatDecares(areaM2)}</span>
                      </div>
                      <div className="flex items-baseline justify-end text-xs text-zinc-500 dark:text-zinc-400">
                        {formatArea(areaM2)}
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-2">
                  <Label htmlFor="groupId">{t.groupLabel}</Label>
                  <select
                    id="groupId"
                    value={formData.groupId}
                    onChange={(e) => setFormData({ ...formData, groupId: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="unassigned">{t.ungrouped}</option>
                    {groups.map(g => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cropType">{t.cropLabel}</Label>
                  <Input
                    id="cropType"
                    value={formData.cropType}
                    onChange={(e) => setFormData({ ...formData, cropType: e.target.value })}
                    placeholder={t.cropPlaceholder}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="plantDate">{t.plantDate}</Label>
                  <Input
                    id="plantDate"
                    type="date"
                    value={formData.plantDate}
                    onChange={(e) => setFormData({ ...formData, plantDate: e.target.value })}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="harvestDate">{t.harvestDate}</Label>
                  <Input
                    id="harvestDate"
                    type="date"
                    value={formData.harvestDate}
                    onChange={(e) => setFormData({ ...formData, harvestDate: e.target.value })}
                  />
                </div>

                {/* Yield sits under the expected harvest date, for a field that
                    exists: a parcel still being drawn has no records yet. */}
                {!pendingCoordinates && (() => {
                  const field = fields.find(f => f.id === selectedFieldId);
                  return field ? <FieldHarvestPanel field={field} /> : null;
                })()}

                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5" />
                    {t.fieldColor}
                  </Label>
                  <p className="text-xs text-zinc-500">{t.fieldColorHint}</p>
                  <div className="flex flex-wrap gap-2">
                    {FIELD_COLORS.map(preset => (
                      <button
                        key={preset.color}
                        type="button"
                        title={t.colorNames[preset.name]}
                        aria-label={t.colorNames[preset.name]}
                        onClick={() => setFormData({ ...formData, color: formData.color === preset.color ? '' : preset.color })}
                        className={`w-7 h-7 rounded transition-shadow ${formData.color === preset.color
                          ? 'ring-2 ring-offset-2 ring-zinc-800 dark:ring-white dark:ring-offset-zinc-900'
                          : ''
                          }`}
                        style={{ backgroundColor: preset.color }}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <label className="relative cursor-pointer">
                      <input
                        type="color"
                        value={formData.color || FIELD_COLORS[0].color}
                        onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <div
                        className={`w-7 h-7 rounded flex items-center justify-center transition-shadow ${isCustomColor
                          ? 'ring-2 ring-offset-2 ring-zinc-800 dark:ring-white dark:ring-offset-zinc-900'
                          : ''
                          }`}
                        style={{ backgroundColor: isCustomColor ? formData.color : '#d1d5db' }}
                      >
                        <Plus className="w-3.5 h-3.5 text-white drop-shadow-sm" />
                      </div>
                    </label>
                    <span className="text-xs text-zinc-500">{t.colorCustom}</span>
                    {formData.color && (
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, color: '' })}
                        className="ml-auto text-xs text-zinc-400 hover:text-red-500 transition-colors"
                      >
                        {t.colorRemove}
                      </button>
                    )}
                  </div>
                </div>

                {pendingCoordinates && (
                  <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800">
                    <div className="text-xs text-zinc-500 mb-2">{t.coordinateData}</div>
                    <div className="bg-zinc-50 dark:bg-zinc-950 p-2 rounded text-xs font-mono text-zinc-600 line-clamp-3">
                      {pendingCoordinates.length} {t.pointsDrawn}
                    </div>
                  </div>
                )}
              </fieldset>
            )}
          </div>

          {canEdit && (selectedFieldId || pendingCoordinates) && (
            <div className="px-6 py-3 border-t flex items-center justify-between gap-2">
              {!pendingCoordinates && (
                <Button
                  variant="ghost"
                  type="button"
                  className="text-zinc-500 hover:text-rose-700 dark:hover:text-rose-400"
                  onClick={() => selectedFieldId && handleDeleteField(selectedFieldId)}
                >
                  {t.deleteBtn}
                </Button>
              )}
              <Button
                className="ml-auto"
                onClick={handleSaveField}
              >
                <Save className="w-4 h-4 mr-2" />
                {t.saveBtn}
              </Button>
            </div>
          )}
        </aside>
      )}
      <AboutDialog open={isAboutOpen} onOpenChange={setIsAboutOpen} />
      <SettingsDialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen} />
      <WelcomeDialog />

      {/* Suggested, not forced: the dialog closes, and comes back on the next
          page load until the password is actually replaced. */}
      <ChangePasswordDialog
        nudge
        open={isPasswordPromptOpen}
        onOpenChange={(open) => {
          setIsPasswordPromptOpen(open);
          if (!open) setPasswordPromptDismissed(true);
        }}
      />
    </div>
  );
}

/**
 * The gate. A visitor is a guest until the server says otherwise, and the
 * dashboard — with the provider that reads and writes the workspace — is only
 * mounted for a session the server has recognised.
 */
export default function Page() {
  const { status, ready } = useAuth();

  if (!ready) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-zinc-100 dark:bg-zinc-950">
        <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
      </div>
    );
  }

  if (status !== "authenticated") return <GuestScreen />;

  return (
    <FieldDataProvider>
      <AssistantProvider>
        <Dashboard />
      </AssistantProvider>
    </FieldDataProvider>
  );
}
