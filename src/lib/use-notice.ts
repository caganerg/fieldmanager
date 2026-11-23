"use client";

import { useEffect, useState } from "react";

/**
 * A short message that clears itself: the one the team panel and the Users
 * page show after a change.
 *
 * One timer for the message on screen, not one per message. When each message
 * started a timer of its own, a second message shown soon after the first was
 * cleared by the first one's timer, before anybody could read it. The timer
 * also stops with the component, so nothing is set on one that is gone.
 *
 * `createNotice` is apart from the hook for the reason `save-queue.ts` is: the
 * timing can be tested without a browser.
 */

export interface Notice {
  show(message: string): void;
  dismiss(): void;
  /** Cancels the pending clear without touching what is shown. */
  stop(): void;
}

export function createNotice(
  onChange: (message: string | null) => void,
  durationMs: number
): Notice {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    show(message) {
      stop();
      onChange(message);
      timer = setTimeout(() => {
        timer = undefined;
        onChange(null);
      }, durationMs);
    },
    dismiss() {
      stop();
      onChange(null);
    },
    stop,
  };
}

const NOTICE_MS = 3500;

export function useNotice(): { message: string | null } & Pick<Notice, "show" | "dismiss"> {
  const [message, setMessage] = useState<string | null>(null);
  const [notice] = useState(() => createNotice(setMessage, NOTICE_MS));
  useEffect(() => () => notice.stop(), [notice]);
  return { message, show: notice.show, dismiss: notice.dismiss };
}
