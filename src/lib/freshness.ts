/**
 * Noticing that somebody else has saved, before it costs an edit.
 *
 * A tab reads the document once and then only hears from the server when it
 * saves. Left open while another session saves, it holds a stale revision, and
 * the first edit made in it afterwards meets a 409 and is dropped in favour of
 * the server's document. Asking now and then whether the revision has moved,
 * and adopting the document while there is nothing unsaved to lose, is what
 * keeps that first edit.
 *
 * Kept apart from the provider for the reason `save-queue.ts` is: the rules
 * about when an answer may be adopted can be tested without a browser. When to
 * ask — on a timer, when the page is looked at again — is the provider's.
 */

export type CheckOutcome =
  /** The server holds what this browser holds. */
  | "current"
  /** The server had moved on, and its document is now this browser's. */
  | "adopted"
  /** Not asked, or asked and the answer left unused; see `createFreshnessCheck`. */
  | "skipped"
  /** The server could not be asked. Nothing changed; the next check asks again. */
  | "failed";

export interface FreshnessSource<T> {
  /** The revision this browser holds. */
  revision(): number;
  /** Whether anything has been edited that the server has not accepted yet. */
  hasUnsaved(): boolean;
  /** The server's document if it is not at `revision`, and null if it is. */
  fetchNewer(revision: number): Promise<T | null>;
  adopt(document: T): void;
}

/**
 * Returns the check. It adopts only what it is safe to adopt:
 *
 * - With edits unsaved it does not ask. Their save carries the revision that
 *   decides the matter, and the 409 path already handles the answer.
 * - An answer that arrives after an edit was made is left unused. Adopting it
 *   would give the held edit the new revision, and its save would then be
 *   accepted and overwrite what the other session wrote — the very overwrite
 *   the revision check exists to stop.
 * - So is an answer about a revision this browser has since moved on from: a
 *   save of its own landed meanwhile, and the answer may be that very save.
 * - One question at a time, so a timer and a focus event arriving together are
 *   one request.
 */
export function createFreshnessCheck<T>(source: FreshnessSource<T>): () => Promise<CheckOutcome> {
  let asking = false;

  return async function check() {
    if (asking || source.hasUnsaved()) return "skipped";
    asking = true;
    try {
      const asked = source.revision();
      const document = await source.fetchNewer(asked);
      if (document === null) return "current";
      if (source.hasUnsaved() || source.revision() !== asked) return "skipped";
      source.adopt(document);
      return "adopted";
    } catch {
      return "failed";
    } finally {
      asking = false;
    }
  };
}
