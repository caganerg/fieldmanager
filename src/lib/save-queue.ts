/**
 * Getting edits to the server one request at a time.
 *
 * A save carries the revision it was based on, and the next revision only
 * arrives with the response. So a second save sent while the first is in flight
 * carries a revision that is about to be stale, the server rejects it with a
 * 409, and this browser adopts a document missing the edit it just made — on a
 * slow connection, a person conflicts with themselves. Hence one request at a
 * time, and whatever was edited meanwhile goes next, with the new revision.
 *
 * Kept apart from the provider so the ordering can be tested without a browser.
 * Only the latest value is held: each one is the whole document, so a newer one
 * replaces an older one rather than queuing behind it.
 */

export type SaveOutcome =
  /** Accepted. Anything edited meanwhile goes next. */
  | "saved"
  /** Not accepted; the edits are still unsaved until a later flush succeeds. */
  | "failed"
  /** The server's document replaced this browser's, edits included. */
  | "adopted";

export interface SendOptions {
  /** The page may be going away: the request has to outlive it if it can. */
  urgent: boolean;
}

export type Send<T> = (value: T, options: SendOptions) => Promise<SaveOutcome>;

export interface SaveQueue<T> {
  /** Sets what does the sending; nothing goes out until this is called. */
  connect(send: Send<T>): void;
  /** Holds the value, to be sent once `delayMs` passes without another. */
  offer(value: T): void;
  /** Sends what is held now rather than waiting out the delay. */
  flush(options?: SendOptions): void;
  /** Forgets what is held, without sending it. */
  clear(): void;
  /** Whether closing the page now would lose anything. */
  hasUnsaved(): boolean;
}

export function createSaveQueue<T>({ delayMs }: { delayMs: number }): SaveQueue<T> {
  let send: Send<T> | null = null;
  let held: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let sending = false;

  function stopTimer() {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  async function run(options: SendOptions) {
    if (sending || !send) return;
    sending = true;
    try {
      while (held) {
        const { value } = held;
        held = null;
        const outcome = await send(value, options);
        if (outcome === "adopted") {
          held = null;
          return;
        }
        if (outcome === "failed") {
          // Anything edited since is newer, and supersedes what just failed.
          held ??= { value };
          return;
        }
      }
    } finally {
      sending = false;
    }
  }

  return {
    connect(next) {
      send = next;
    },
    offer(value) {
      held = { value };
      stopTimer();
      timer = setTimeout(() => {
        timer = null;
        void run({ urgent: false });
      }, delayMs);
    },
    flush(options = { urgent: false }) {
      stopTimer();
      void run(options);
    },
    clear() {
      stopTimer();
      held = null;
    },
    hasUnsaved() {
      return held !== null || sending;
    },
  };
}
