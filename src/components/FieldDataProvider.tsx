"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useAuth } from "@/components/AuthProvider";
import { documentSince, loadDocument, saveDocument } from "@/lib/data-client";
import type { StoredDocument } from "@/lib/field-data";
import { createFreshnessCheck } from "@/lib/freshness";
import { createHistory } from "@/lib/history";
import { settersFor } from "@/lib/read-only";
import { createSaveQueue, type SaveOutcome, type SendOptions } from "@/lib/save-queue";
import { t } from "@/lib/translations";
import {
  EMPTY_WORKSPACE,
  fromDocument,
  openWorkspace,
  workspaceSetters,
  type Workspace,
  type WorkspaceSetters,
} from "@/lib/workspace";

/**
 * Owns everything the server keeps about the land: the fields and groups
 * themselves plus the records attached to them. The people are not here — they
 * are accounts, served by `/api/accounts` and read through `useAccounts`. The
 * whole document is read once on mount and written back, debounced, whenever
 * any part of it changes.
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
 *
 * What it hands out is three contexts, by how often each changes and who reads
 * it: the document, how saving it is going, and the undo stack. A save turns
 * the second on and off every time, and must not draw every record list again.
 */

const SAVE_DEBOUNCE_MS = 800;

// How often an open tab asks whether somebody else has saved. The question is
// one row on the server and an empty answer when nothing changed, so this is
// set by how long a tab may stay behind, not by what asking costs.
const FRESHNESS_INTERVAL_MS = 20_000;

// How many document states the undo stack keeps in each direction. A step
// shares the slices that did not change, so it costs the one list that did
// rather than a copy of the whole farm.
const HISTORY_LIMIT = 50;

/** The document: every slice, and a setter for each. */
interface FieldDataValue extends Workspace, WorkspaceSetters {
  /** False for a read-only account; nothing is saved and the setters do nothing. */
  canEdit: boolean;
}

interface SyncValue {
  /** True once the document has arrived. */
  ready: boolean;
  status: "loading" | "idle" | "saving" | "error";
  error: string | null;
  /** Set when a save met a newer document and this session adopted it. */
  reloadedFromServer: boolean;
  dismissReloadNotice: () => void;
  retry: () => void;
}

interface HistoryValue {
  /** Whether there is an earlier document state to step back to. */
  canUndo: boolean;
  /** Whether a step that was undone can be put back. */
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

const FieldDataContext = createContext<FieldDataValue | null>(null);
const SyncContext = createContext<SyncValue | null>(null);
const HistoryContext = createContext<HistoryValue | null>(null);

function provided<T>(value: T | null, hook: string): T {
  if (!value) throw new Error(`${hook} must be used inside <FieldDataProvider>.`);
  return value;
}

export function useFieldData(): FieldDataValue {
  return provided(useContext(FieldDataContext), "useFieldData");
}

export function useSyncStatus(): SyncValue {
  return provided(useContext(SyncContext), "useSyncStatus");
}

export function useDocumentHistory(): HistoryValue {
  return provided(useContext(HistoryContext), "useDocumentHistory");
}

export default function FieldDataProvider({ children }: { children: ReactNode }) {
  const { user, refresh: refreshSession } = useAuth();
  const canEdit = user?.canEdit === true;

  const [workspace, setWorkspace] = useState(EMPTY_WORKSPACE);
  const [setters] = useState(() => workspaceSetters(setWorkspace));

  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<SyncValue["status"]>("loading");
  const [error, setError] = useState<string | null>(null);
  const [reloadedFromServer, setReloadedFromServer] = useState(false);
  const [loadToken, setLoadToken] = useState(0);

  // Undo/redo over the whole document. `history` holds the stacks and what is
  // on screen; the buttons in the header only need to know whether there is a
  // step either way.
  const [history] = useState(() => createHistory<Workspace>(HISTORY_LIMIT));
  const canUndo = useSyncExternalStore(history.subscribe, history.canUndo, () => false);
  const canRedo = useSyncExternalStore(history.subscribe, history.canRedo, () => false);

  const revisionRef = useRef(0);
  const [saveQueue] = useState(() => createSaveQueue<Workspace>({ delayMs: SAVE_DEBOUNCE_MS }));
  // The state the server already has, until the save effect has seen it. By
  // identity rather than as a flag: an edit that lands in the same commit as an
  // adopted document makes another state, and that one has to be saved.
  const adoptedRef = useRef<Workspace | null>(null);

  // Mirrors what is on screen, so the load can tell whether anything was drawn
  // while the request was still in flight. Kept in an effect rather than
  // written during render, and only read from an async callback, by which time
  // it has caught up.
  const latestRef = useRef(workspace);
  useEffect(() => {
    latestRef.current = workspace;
  }, [workspace]);

  /** Puts a document from the server on screen in place of what is there. */
  const show = useCallback(
    (next: Workspace, revision: number, { saved }: { saved: boolean }) => {
      revisionRef.current = revision;
      // What the server just handed over is the new starting point; the steps
      // before it describe a document this browser no longer holds. On the 409
      // path especially, undoing across the adoption would push the version this
      // tab never saw back out, which is the overwrite adopting it avoided. The
      // commit below is then recorded as the starting point, not as a step.
      history.reset();
      adoptedRef.current = saved ? next : null;
      setWorkspace(next);
    },
    [history]
  );
  const adopt = useCallback(
    (document: StoredDocument) => show(fromDocument(document), document.revision, { saved: true }),
    [show]
  );

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setStatus("loading");
      const outcome = await loadDocument();
      // The session ended while this tab was open. Asking the auth provider to
      // re-read it flips the app back to the guest screen instead of leaving a
      // workspace on screen that the server will not serve.
      if (outcome.kind === "signedOut") await refreshSession();
      if (cancelled) return;

      if (outcome.kind !== "loaded") {
        setError(outcome.kind === "failed" ? outcome.message : t.sessionEnded);
        setStatus("error");
        return;
      }
      const opened = openWorkspace(fromDocument(outcome.document), latestRef.current);
      show(opened.workspace, outcome.document.revision, { saved: !opened.changed });
      setError(null);
      setStatus("idle");
      setReady(true);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [show, loadToken, refreshSession]);

  // Records a step for every commit that changed the document. React batches
  // the state updates one action makes, so an action lands here once however
  // many lists it touched — deleting a field and logging the deletion is a
  // single step, which is what makes one undo put both back. The commit an undo
  // causes is the present already and is not recorded. In a layout effect, so
  // that no key press comes between a commit and its record: an undo there would
  // be followed by the record of the state it had just left.
  useLayoutEffect(() => {
    if (ready) history.record(workspace);
  }, [ready, history, workspace]);

  // Stepping either way is one state change to the whole document, which the
  // save effect then writes back like any other edit. A read-only account has
  // nothing to step: its edits would never reach the server anyway.
  const undo = useCallback(() => {
    const previous = canEdit ? history.undo() : null;
    if (previous) setWorkspace(previous);
  }, [canEdit, history]);

  const redo = useCallback(() => {
    const next = canEdit ? history.redo() : null;
    if (next) setWorkspace(next);
  }, [canEdit, history]);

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
  const send = useCallback(
    async (value: Workspace, options: SendOptions): Promise<SaveOutcome> => {
      setStatus("saving");
      const outcome = await saveDocument(value, revisionRef.current, options);

      if (outcome.kind === "refused" || outcome.kind === "failed") {
        if (outcome.kind === "refused") await refreshSession();
        setError(outcome.message);
        setStatus("error");
        return "failed";
      }

      if (outcome.kind === "conflict") {
        // Another session got there first. Its version wins; adopting it is
        // better than overwriting edits this tab never saw.
        adopt(outcome.document);
        setReloadedFromServer(true);
      } else {
        revisionRef.current = outcome.revision;
      }
      setError(null);
      setStatus("idle");
      return outcome.kind === "conflict" ? "adopted" : "saved";
    },
    [adopt, refreshSession]
  );

  useEffect(() => saveQueue.connect(send), [saveQueue, send]);

  // Debounced write-back. Every edit anywhere in the document lands here.
  useEffect(() => {
    if (!ready) return;
    if (!canEdit) {
      saveQueue.clear();
      return;
    }
    // Asked once: undoing back to an adopted document is an edit like any other.
    const adopted = adoptedRef.current;
    adoptedRef.current = null;
    if (workspace !== adopted) saveQueue.offer(workspace);
  }, [ready, canEdit, saveQueue, workspace]);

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
        const { document, signedOut } = await documentSince(revision);
        // The session ended while this tab was open; back to the guest screen.
        if (signedOut) await refreshSession();
        return document;
      },
      adopt: (document) => {
        if (!stopped) adopt(document);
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
  }, [ready, saveQueue, adopt, refreshSession]);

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
    // A failed save is still held by the queue.
    if (ready) saveQueue.flush();
    else setLoadToken((token) => token + 1);
  }, [ready, saveQueue]);

  const dismissReloadNotice = useCallback(() => setReloadedFromServer(false), []);

  // What the rest of the app edits through. A read-only account gets setters
  // that do nothing: its edits are never sent, so letting them change the screen
  // would show a document that exists nowhere. The load, the adoption and undo
  // above change the state itself.
  const data = { ...workspace, ...settersFor(canEdit, setters), canEdit };
  const sync = { ready, status, error, reloadedFromServer, dismissReloadNotice, retry };
  const steps = { canUndo, canRedo, undo, redo };

  return (
    <FieldDataContext.Provider value={data}>
      <SyncContext.Provider value={sync}>
        <HistoryContext.Provider value={steps}>{children}</HistoryContext.Provider>
      </SyncContext.Provider>
    </FieldDataContext.Provider>
  );
}
