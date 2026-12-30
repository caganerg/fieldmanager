import type { StoredDocument } from "@/lib/field-data";
import { readError } from "@/lib/http";
import { t } from "@/lib/translations";
import { toFieldData, type Workspace } from "@/lib/workspace";

/**
 * `/api/data` as the browser asks it. Each function answers with what came of
 * the request rather than throwing, so `FieldDataProvider` decides what to do
 * about an outcome and not how to recognise one.
 */

const ENDPOINT = "/api/data";

// Browsers refuse a `keepalive` request over 64 KiB; this leaves room for the
// headers. A farm's document passes it long before it stops being an ordinary
// save, so a larger one simply goes out as one.
const KEEPALIVE_LIMIT_BYTES = 60 * 1024;

type Failed = { kind: "failed"; message: string };

function statusMessage(response: Response): Promise<string> {
  return readError(response, t.serverResponded.replace("{status}", String(response.status)));
}

function failed(what: string, error: unknown, fallback: string): Failed {
  console.error(what, error);
  return { kind: "failed", message: error instanceof Error ? error.message : fallback };
}

export type LoadAnswer =
  | { kind: "loaded"; document: StoredDocument }
  /** The session has ended. */
  | { kind: "signedOut" }
  | Failed;

export async function loadDocument(): Promise<LoadAnswer> {
  try {
    const response = await fetch(ENDPOINT, { cache: "no-store" });
    if (response.status === 401) return { kind: "signedOut" };
    if (!response.ok) throw new Error(await statusMessage(response));
    return { kind: "loaded", document: (await response.json()) as StoredDocument };
  } catch (error) {
    return failed("Could not load field data:", error, t.loadFailed);
  }
}

export type SaveAnswer =
  | { kind: "saved"; revision: number }
  /** Another session saved first, and this is its document. */
  | { kind: "conflict"; document: StoredDocument }
  /** Signed out, or demoted to read-only, since the last write. */
  | { kind: "refused"; message: string }
  | Failed;

export async function saveDocument(
  workspace: Workspace,
  revision: number,
  { urgent }: { urgent: boolean }
): Promise<SaveAnswer> {
  try {
    const body = JSON.stringify({ revision, data: toFieldData(workspace) });
    const response = await fetch(ENDPOINT, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: urgent && new Blob([body]).size < KEEPALIVE_LIMIT_BYTES,
    });
    if (response.status === 401 || response.status === 403) {
      return { kind: "refused", message: await readError(response, t.sessionEnded) };
    }
    if (response.status === 409) {
      return { kind: "conflict", document: (await response.json()) as StoredDocument };
    }
    if (!response.ok) throw new Error(await statusMessage(response));
    return { kind: "saved", revision: ((await response.json()) as { revision: number }).revision };
  } catch (error) {
    return failed("Could not save field data:", error, t.saveFailed);
  }
}

/** The document if the server is no longer at `revision`, and null if it is. */
export async function documentSince(
  revision: number
): Promise<{ document: StoredDocument | null; signedOut: boolean }> {
  const response = await fetch(`${ENDPOINT}?since=${revision}`, { cache: "no-store" });
  if (response.status === 204) return { document: null, signedOut: false };
  if (response.status === 401) return { document: null, signedOut: true };
  if (!response.ok) throw new Error(String(response.status));
  return { document: (await response.json()) as StoredDocument, signedOut: false };
}
