"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

import { useAuth } from "@/components/AuthProvider";
import { type FieldPolygon } from "@/components/Map";
import {
  emptyData,
  type FertilizerLog,
  type FertilizerType,
  type FieldData,
  type HarvestLog,
  type IrrigationLog,
  type ProtectionLog,
  type SowingLog,
  type StoredDocument,
  type StoredField,
} from "@/lib/field-data";
import { createFreshnessCheck } from "@/lib/freshness";
import { readError } from "@/lib/http";
import { settersFor } from "@/lib/read-only";
import { createSaveQueue, type SaveOutcome, type SendOptions } from "@/lib/save-queue";
import { type SoilAnalysis } from "@/lib/soil";
import { defaultActivity, type ActivityItem } from "@/lib/team";
import { t } from "@/lib/translations";

/**
 * Owns everything the server keeps about the land: the fields and groups
 * themselves plus the records attached to them. The people are not here — they
 * are accounts, served by `/api/accounts` and read through `useAccounts`. The whole document is read once on mount and
 * written back, debounced, whenever any part of it changes.
 *
 * Browser storage still holds the things that are about this browser rather
 * than about the farm — theme, pinned tools, the welcome flag.
 *
 * After that first read the provider keeps asking whether the revision has
 * moved, and adopts the server's document while nothing here is unsaved. A tab
 * left open would otherwise only find out when it saved, and lose that edit to
 * the 409.
 *
 * Everything here needs a session: `/api/data` answers a guest with a 401 and
 * a `viewer` with a 403 on writes. The provider is only ever mounted for a
 * signed-in browser (see `page.tsx`), and it stops writing on its own when the
 * session turns out to be read-only or to have ended.
 */

const ENDPOINT = "/api/data";
const SAVE_DEBOUNCE_MS = 800;

// How often an open tab asks whether somebody else has saved. The question is
// one row on the server and an empty answer when nothing changed, so this is
// set by how long a tab may stay behind, not by what asking costs.
const FRESHNESS_INTERVAL_MS = 20_000;

// Browsers refuse a `keepalive` request over 64 KiB; this leaves room for the
// headers. A farm's document passes it long before it stops being an ordinary
// save, so a larger one simply goes out as one.
const KEEPALIVE_LIMIT_BYTES = 60 * 1024;

// How many document states the undo stack keeps in each direction. A snapshot
// shares the slice arrays that did not change, so a step costs the one list
// that did rather than a copy of the whole farm.
const HISTORY_LIMIT = 50;

export type SyncStatus = "loading" | "idle" | "saving" | "error";

/**
 * One whole document state, as the browser holds it.
 *
 * Undo works on the document rather than on a single list because one action
 * usually touches several: deleting a field also writes the activity that says
 * it was deleted. Stepping back over the field but not the log would leave the
 * log claiming something that is on screen again.
 */
interface Snapshot {
  fields: FieldPolygon[];
  groups: { id: string; name: string }[];
  soilAnalyses: SoilAnalysis[];
  irrigationLogs: IrrigationLog[];
  fertilizerLogs: FertilizerLog[];
  fertilizerTypes: FertilizerType[];
  protectionLogs: ProtectionLog[];
  sowingLogs: SowingLog[];
  harvestLogs: HarvestLog[];
  activities: ActivityItem[];
}

interface FieldDataContextValue {
  ready: boolean;
  status: SyncStatus;
  error: string | null;
  /** Set when the server had newer data and this session adopted it. */
  reloadedFromServer: boolean;
  /** False for a read-only account; the save effect stands down and the setters do nothing. */
  canEdit: boolean;
  dismissReloadNotice: () => void;
  retry: () => void;

  /** True when there is an earlier document state to step back to. */
  canUndo: boolean;
  /** True when a step that was undone can be put back. */
  canRedo: boolean;
  undo: () => void;
  redo: () => void;

  fields: FieldPolygon[];
  setFields: Dispatch<SetStateAction<FieldPolygon[]>>;
  groups: { id: string; name: string }[];
  setGroups: Dispatch<SetStateAction<{ id: string; name: string }[]>>;
  soilAnalyses: SoilAnalysis[];
  setSoilAnalyses: Dispatch<SetStateAction<SoilAnalysis[]>>;
  irrigationLogs: IrrigationLog[];
  setIrrigationLogs: Dispatch<SetStateAction<IrrigationLog[]>>;
  fertilizerLogs: FertilizerLog[];
  setFertilizerLogs: Dispatch<SetStateAction<FertilizerLog[]>>;
  fertilizerTypes: FertilizerType[];
  setFertilizerTypes: Dispatch<SetStateAction<FertilizerType[]>>;
  protectionLogs: ProtectionLog[];
  setProtectionLogs: Dispatch<SetStateAction<ProtectionLog[]>>;
  sowingLogs: SowingLog[];
  harvestLogs: HarvestLog[];
  setSowingLogs: Dispatch<SetStateAction<SowingLog[]>>;
  setHarvestLogs: Dispatch<SetStateAction<HarvestLog[]>>;
  activities: ActivityItem[];
  setActivities: Dispatch<SetStateAction<ActivityItem[]>>;
}

const FieldDataContext = createContext<FieldDataContextValue | null>(null);

export function useFieldData(): FieldDataContextValue {
  const value = useContext(FieldDataContext);
  if (!value) {
    throw new Error("useFieldData must be used inside <FieldDataProvider>.");
  }
  return value;
}

// JSON has no date type, so the wire format carries ISO strings and the app
// works with `Date` objects on either side of these two functions.
function toFieldPolygon(stored: StoredField): FieldPolygon {
  return {
    id: stored.id,
    name: stored.name,
    coordinates: stored.coordinates,
    cropType: stored.cropType,
    plantDate: stored.plantDate ? new Date(stored.plantDate) : undefined,
    harvestDate: stored.harvestDate ? new Date(stored.harvestDate) : undefined,
    groupId: stored.groupId,
    color: stored.color,
  };
}

function toStoredField(field: FieldPolygon): StoredField {
  const iso = (value: Date | undefined) => {
    if (!value) return undefined;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  };
  return {
    id: field.id,
    name: field.name,
    coordinates: field.coordinates.map(([lat, lng]) => [lat, lng] as [number, number]),
    cropType: field.cropType || undefined,
    plantDate: iso(field.plantDate),
    harvestDate: iso(field.harvestDate),
    groupId: field.groupId || undefined,
    color: field.color || undefined,
  };
}

/**
 * A fresh workspace has no activity at all, and gets its seed so that it is
 * never a blank screen. `changed` says whether the result differs from what the
 * server sent, which is what decides if loading should be followed by a write.
 */
function prepareLoadedData(data: FieldData): { data: FieldData; changed: boolean } {
  if (data.activities.length > 0) return { data, changed: false };
  return { data: { ...data, activities: [defaultActivity()] }, changed: true };
}

export default function FieldDataProvider({ children }: { children: ReactNode }) {
  const { user, refresh: refreshSession } = useAuth();
  const canEdit = user?.canEdit === true;

  const [fields, setFields] = useState<FieldPolygon[]>([]);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [soilAnalyses, setSoilAnalyses] = useState<SoilAnalysis[]>([]);
  const [irrigationLogs, setIrrigationLogs] = useState<IrrigationLog[]>([]);
  const [fertilizerLogs, setFertilizerLogs] = useState<FertilizerLog[]>([]);
  const [fertilizerTypes, setFertilizerTypes] = useState<FertilizerType[]>([]);
  const [protectionLogs, setProtectionLogs] = useState<ProtectionLog[]>([]);
  const [sowingLogs, setSowingLogs] = useState<SowingLog[]>([]);
  const [harvestLogs, setHarvestLogs] = useState<HarvestLog[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);

  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [reloadedFromServer, setReloadedFromServer] = useState(false);
  const [loadToken, setLoadToken] = useState(0);

  // Undo/redo over the whole document. The two stacks are state because the
  // buttons in the header are drawn from whether they are empty; what is
  // currently on screen is a ref, updated by the recording effect below, so
  // taking a snapshot does not cause a render of its own.
  const [history, setHistory] = useState<{ past: Snapshot[]; future: Snapshot[] }>({
    past: [],
    future: [],
  });
  const presentRef = useRef<Snapshot | null>(null);
  // Set for the one commit that undo, redo or a retry nudge is about to cause,
  // so that commit is not recorded as a step of its own.
  const skipNextHistoryRef = useRef(false);

  const revisionRef = useRef(0);
  const [saveQueue] = useState(() => createSaveQueue<Snapshot>({ delayMs: SAVE_DEBOUNCE_MS }));
  // Guards the save effect: it must not fire for the state that loading itself
  // installed, only for edits made afterwards.
  const skipNextSaveRef = useRef(false);

  // Mirrors what is on screen, so the load can tell whether anything was drawn
  // while the request was still in flight. Kept in an effect rather than
  // written during render, and only read from an async callback, by which time
  // it has caught up.
  const latestRef = useRef({ fields, groups });
  useEffect(() => {
    latestRef.current = { fields, groups };
  }, [fields, groups]);

  const applyDocument = useCallback((document: StoredDocument) => {
    revisionRef.current = document.revision;
    // What the server just handed over is the new starting point; the steps
    // before it describe a document this browser no longer holds. On the 409
    // path especially, undoing across the adoption would push the version this
    // tab never saw back out, which is the overwrite adopting it avoided.
    // Clearing `presentRef` is also what stops the commit below from being
    // recorded — the effect has nothing to record a step against.
    setHistory({ past: [], future: [] });
    presentRef.current = null;
    setFields(document.fields.map(toFieldPolygon));
    setGroups(document.groups);
    setSoilAnalyses(document.soilAnalyses);
    setIrrigationLogs(document.irrigationLogs);
    setFertilizerLogs(document.fertilizerLogs);
    setFertilizerTypes(document.fertilizerTypes);
    setProtectionLogs(document.protectionLogs);
    // A document from before these slices existed has none; the server always
    // sends it now, but a tab can outlive a deploy.
    setHarvestLogs(document.harvestLogs ?? []);
    setSowingLogs(document.sowingLogs ?? []);
    setActivities(document.activities);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setStatus("loading");
      try {
        const response = await fetch(ENDPOINT, { cache: "no-store" });
        if (response.status === 401) {
          // The session ended while this tab was open. Asking the auth provider
          // to re-read it flips the app back to the guest screen instead of
          // leaving a workspace on screen that the server will not serve.
          await refreshSession();
          if (!cancelled) {
            setError(t.sessionEnded);
            setStatus("error");
          }
          return;
        }
        if (!response.ok) {
          throw new Error(
            await readError(response, t.serverResponded.replace("{status}", String(response.status)))
          );
        }
        const document = (await response.json()) as StoredDocument;
        if (cancelled) return;

        const { data, changed } = prepareLoadedData(document);

        // A field drawn before the document arrived has no counterpart on the
        // server. Carry it over instead of dropping it, so the load is never
        // destructive and the map stays usable while the request is in flight.
        const knownFields = new Set(data.fields.map((field) => field.id));
        const knownGroups = new Set(data.groups.map((group) => group.id));
        const localFields = latestRef.current.fields.filter((f) => !knownFields.has(f.id));
        const localGroups = latestRef.current.groups.filter((g) => !knownGroups.has(g.id));

        applyDocument({ ...document, ...data });
        if (localFields.length > 0) setFields((prev) => [...prev, ...localFields]);
        if (localGroups.length > 0) setGroups((prev) => [...prev, ...localGroups]);

        // Seeded defaults and carried-over edits are the cases
        // where loading should be followed by a write, so they reach the server.
        const carried = localFields.length > 0 || localGroups.length > 0;
        skipNextSaveRef.current = !(changed || carried);
        setError(null);
        setStatus("idle");
        setReady(true);
      } catch (loadError) {
        if (cancelled) return;
        console.error("Could not load field data:", loadError);
        setError(loadError instanceof Error ? loadError.message : t.loadFailed);
        setStatus("error");
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [applyDocument, loadToken, refreshSession]);

  // Records a step for every commit that changed the document. React batches
  // the state updates one action makes, so an action lands here once however
  // many lists it touched — deleting a field and logging the deletion is a
  // single step, which is what makes one undo put both back.
  useEffect(() => {
    if (!ready) return;
    const snapshot: Snapshot = {
      fields,
      groups,
      soilAnalyses,
      irrigationLogs,
      fertilizerLogs,
      fertilizerTypes,
      protectionLogs,
      sowingLogs,
      harvestLogs,
      activities,
    };
    const previous = presentRef.current;
    presentRef.current = snapshot;
    if (skipNextHistoryRef.current) {
      skipNextHistoryRef.current = false;
      return;
    }
    // No earlier state: this is the one the load itself installed.
    if (!previous) return;
    setHistory((current) => ({
      past: [...current.past, previous].slice(-HISTORY_LIMIT),
      // A new edit is a new branch; whatever had been undone is gone.
      future: [],
    }));
  }, [
    ready,
    fields,
    groups,
    soilAnalyses,
    irrigationLogs,
    fertilizerLogs,
    fertilizerTypes,
    protectionLogs,
    sowingLogs,
    harvestLogs,
    activities,
  ]);

  const applySnapshot = useCallback((snapshot: Snapshot) => {
    setFields(snapshot.fields);
    setGroups(snapshot.groups);
    setSoilAnalyses(snapshot.soilAnalyses);
    setIrrigationLogs(snapshot.irrigationLogs);
    setFertilizerLogs(snapshot.fertilizerLogs);
    setFertilizerTypes(snapshot.fertilizerTypes);
    setProtectionLogs(snapshot.protectionLogs);
    setSowingLogs(snapshot.sowingLogs);
    setHarvestLogs(snapshot.harvestLogs);
    setActivities(snapshot.activities);
  }, []);

  // Stepping either way is one state change to the whole document, which the
  // save effect then writes back like any other edit. A read-only account has
  // nothing to step: its edits would never reach the server anyway.
  const undo = useCallback(() => {
    if (!canEdit) return;
    const previous = history.past[history.past.length - 1];
    const current = presentRef.current;
    if (!previous || !current) return;
    skipNextHistoryRef.current = true;
    setHistory({
      past: history.past.slice(0, -1),
      future: [current, ...history.future].slice(0, HISTORY_LIMIT),
    });
    applySnapshot(previous);
  }, [canEdit, history, applySnapshot]);

  const redo = useCallback(() => {
    if (!canEdit) return;
    const next = history.future[0];
    const current = presentRef.current;
    if (!next || !current) return;
    skipNextHistoryRef.current = true;
    setHistory({
      past: [...history.past, current].slice(-HISTORY_LIMIT),
      future: history.future.slice(1),
    });
    applySnapshot(next);
  }, [canEdit, history, applySnapshot]);

  // The shortcut lives here rather than on the buttons so it works wherever the
  // user is on the page, including with a module dialog open. A text box keeps
  // its own undo: taking Ctrl+Z away from a half-typed field name would cost
  // more than the shortcut gives.
  useEffect(() => {
    if (!canEdit) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;

      const target = event.target as HTMLElement | null;
      if (target?.isContentEditable) return;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

      event.preventDefault();
      if (key === "y" || event.shiftKey) redo();
      else undo();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canEdit, undo, redo]);

  // One save: the current revision goes out, and the outcome tells the queue
  // what to do with anything edited in the meantime.
  const sendSnapshot = useCallback(
    async (snapshot: Snapshot, { urgent }: SendOptions): Promise<SaveOutcome> => {
      // Built here rather than when the edit was made, where it would be rebuilt
      // on every keystroke only for all but the last to be thrown away.
      // `toStoredField` copies each field's coordinate list, which a parcel is
      // allowed five thousand points of.
      const payload: FieldData = {
        ...emptyData(),
        ...snapshot,
        fields: snapshot.fields.map(toStoredField),
      };
      const body = JSON.stringify({ revision: revisionRef.current, data: payload });

      setStatus("saving");
      try {
        const response = await fetch(ENDPOINT, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: urgent && new Blob([body]).size < KEEPALIVE_LIMIT_BYTES,
        });

        if (response.status === 401 || response.status === 403) {
          // Signed out, or demoted to read-only, since the last write.
          await refreshSession();
          setError(await readError(response, t.sessionEnded));
          setStatus("error");
          return "failed";
        }

        if (response.status === 409) {
          // Another session got there first. Its version wins; adopting it is
          // better than overwriting edits this tab never saw.
          const document = (await response.json()) as StoredDocument;
          skipNextSaveRef.current = true;
          applyDocument(document);
          setReloadedFromServer(true);
          setError(null);
          setStatus("idle");
          return "adopted";
        }

        if (!response.ok) {
          throw new Error(
            await readError(response, t.serverResponded.replace("{status}", String(response.status)))
          );
        }

        const document = (await response.json()) as StoredDocument;
        revisionRef.current = document.revision;
        setError(null);
        setStatus("idle");
        return "saved";
      } catch (saveError) {
        console.error("Could not save field data:", saveError);
        setError(saveError instanceof Error ? saveError.message : t.saveFailed);
        setStatus("error");
        return "failed";
      }
    },
    [applyDocument, refreshSession]
  );

  useEffect(() => saveQueue.connect(sendSnapshot), [saveQueue, sendSnapshot]);

  // Debounced write-back. Every edit anywhere in the document lands here.
  useEffect(() => {
    if (!ready) return;
    if (!canEdit) {
      saveQueue.clear();
      return;
    }
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    saveQueue.offer({
      fields,
      groups,
      soilAnalyses,
      irrigationLogs,
      fertilizerLogs,
      fertilizerTypes,
      protectionLogs,
      sowingLogs,
      harvestLogs,
      activities,
    });
  }, [
    ready,
    canEdit,
    saveQueue,
    fields,
    groups,
    soilAnalyses,
    irrigationLogs,
    fertilizerLogs,
    fertilizerTypes,
    protectionLogs,
    sowingLogs,
    harvestLogs,
    activities,
  ]);

  // Keeps a tab that is left open from falling behind: on a timer while the
  // page is visible, and at once when it is looked at again, which is when a
  // tab has been away longest. `createFreshnessCheck` decides whether an answer
  // may be adopted; adopting is the 409 path without the conflict — no edit was
  // dropped, so there is no notice to show.
  useEffect(() => {
    if (!ready) return;
    let stopped = false;

    const check = createFreshnessCheck<StoredDocument>({
      revision: () => revisionRef.current,
      hasUnsaved: () => saveQueue.hasUnsaved(),
      fetchNewer: async (revision) => {
        const response = await fetch(`${ENDPOINT}?since=${revision}`, { cache: "no-store" });
        if (response.status === 204) return null;
        if (response.status === 401) {
          // The session ended while this tab was open; back to the guest screen.
          await refreshSession();
          return null;
        }
        if (!response.ok) throw new Error(String(response.status));
        return (await response.json()) as StoredDocument;
      },
      adopt: (document) => {
        if (stopped) return;
        // What is adopted came from the server and must not be written back.
        skipNextSaveRef.current = true;
        applyDocument(document);
      },
    });

    const checkIfVisible = () => {
      if (window.document.visibilityState === "visible") void check();
    };
    const timer = window.setInterval(checkIfVisible, FRESHNESS_INTERVAL_MS);
    window.document.addEventListener("visibilitychange", checkIfVisible);
    window.addEventListener("focus", checkIfVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.document.removeEventListener("visibilitychange", checkIfVisible);
      window.removeEventListener("focus", checkIfVisible);
    };
  }, [ready, saveQueue, applyDocument, refreshSession]);

  // Signing out unmounts this, and a save after that could only answer 401.
  useEffect(() => () => saveQueue.clear(), [saveQueue]);

  // Leaving the page should not cost the last edit. Hiding is the signal that
  // works everywhere, phones included, so that is where the write goes out. It
  // is best effort for a large farm: `keepalive` has a size limit, and without
  // it a closing page can cancel the request. So if anything is still unsaved
  // when the page is about to close, the browser asks first.
  useEffect(() => {
    const flushNow = () => saveQueue.flush({ urgent: true });
    const handleVisibility = () => {
      if (window.document.visibilityState === "hidden") flushNow();
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!saveQueue.hasUnsaved()) return;
      flushNow();
      event.preventDefault();
    };

    window.document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", flushNow);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", flushNow);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [saveQueue]);

  const retry = useCallback(() => {
    if (ready) {
      // A failed save is still held by the queue.
      saveQueue.flush();
    } else {
      setLoadToken((token) => token + 1);
    }
  }, [ready, saveQueue]);

  const dismissReloadNotice = useCallback(() => setReloadedFromServer(false), []);

  // What the rest of the app edits through. A read-only account gets setters
  // that do nothing: its edits are never sent, so letting them change the screen
  // would show a document that exists nowhere. The load, the adoption and undo
  // above use the real ones.
  const edit = settersFor(canEdit, {
    setFields,
    setGroups,
    setSoilAnalyses,
    setIrrigationLogs,
    setFertilizerLogs,
    setFertilizerTypes,
    setProtectionLogs,
    setSowingLogs,
    setHarvestLogs,
    setActivities,
  });

  return (
    <FieldDataContext.Provider
      value={{
        ready,
        status,
        error,
        reloadedFromServer,
        canEdit,
        dismissReloadNotice,
        retry,
        canUndo: history.past.length > 0,
        canRedo: history.future.length > 0,
        undo,
        redo,
        fields,
        setFields: edit.setFields,
        groups,
        setGroups: edit.setGroups,
        soilAnalyses,
        setSoilAnalyses: edit.setSoilAnalyses,
        irrigationLogs,
        setIrrigationLogs: edit.setIrrigationLogs,
        fertilizerLogs,
        setFertilizerLogs: edit.setFertilizerLogs,
        fertilizerTypes,
        setFertilizerTypes: edit.setFertilizerTypes,
        protectionLogs,
        setProtectionLogs: edit.setProtectionLogs,
        sowingLogs,
        harvestLogs,
        setSowingLogs: edit.setSowingLogs,
        setHarvestLogs: edit.setHarvestLogs,
        activities,
        setActivities: edit.setActivities,
      }}
    >
      {children}
    </FieldDataContext.Provider>
  );
}
