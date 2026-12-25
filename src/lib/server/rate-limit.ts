import { NextResponse, type NextRequest } from "next/server";

import { noStoreJson } from "@/lib/server/session";

/**
 * The limits the API routes share.
 *
 * Several routes wanted the same counter with different numbers on it — the
 * weather proxy guarding a shared OpenWeather quota, the data route guarding
 * the disk, the assistant guarding the bill, and the password routes guarding a
 * slow hash — and each carried its own copy of it. One implementation means the
 * window and the sweep cannot drift apart, and the sets of numbers are visible
 * where they are declared.
 *
 * What is counted is the account, on every route that has one. An address says
 * less — a whole farm can share one — and it can only be known at all behind a
 * proxy the operator has declared (see `request.ts`). Sign-in, which has no
 * account yet, counts the username.
 *
 * None of this is access control; that is the session check each route makes
 * first. In-memory state is the right fit here because the app is deployed as
 * a single long-running process (see README), not spread across serverless
 * instances that would each keep their own count.
 */

// The most keys one limiter tracks. Accounts never come near it; usernames typed
// into the sign-in form are whatever the sender makes up.
const MAX_KEYS = 5000;
// How much of that is kept when it is full. Making room for many at once is what
// keeps a flood of new keys from paying for a scan each.
const KEEP_RATIO = 0.75;

export interface RateLimiter {
  /** True when this key has already used up the window. Counts the call. */
  isLimited(key: string): boolean;
  /** Takes one call back, for a request that was turned away before it was tried. */
  refund(key: string): void;
  /** Forgets a key, so a success can wipe the failures that came before it. */
  clear(key: string): void;
}

export function createRateLimiter({
  windowMs,
  max,
  maxKeys = MAX_KEYS,
}: {
  windowMs: number;
  max: number;
  maxKeys?: number;
}): RateLimiter {
  const counts = new Map<string, { count: number; windowStart: number }>();

  function makeRoom(now: number) {
    for (const [key, entry] of counts) {
      if (now - entry.windowStart > windowMs) counts.delete(key);
    }
    if (counts.size <= maxKeys) return;
    // The least used go first, the oldest of those first. Dropping simply the
    // oldest would let a flood of invented usernames push out the count of the
    // one being guessed at, and start it again from nothing.
    const leastUsed = [...counts].sort(
      ([, a], [, b]) => a.count - b.count || a.windowStart - b.windowStart
    );
    const excess = counts.size - Math.floor(maxKeys * KEEP_RATIO);
    for (const [key] of leastUsed.slice(0, excess)) counts.delete(key);
  }

  return {
    isLimited(key) {
      const now = Date.now();
      const entry = counts.get(key);

      if (!entry || now - entry.windowStart > windowMs) {
        counts.set(key, { count: 1, windowStart: now });
        if (counts.size > maxKeys) makeRoom(now);
        return false;
      }

      entry.count += 1;
      return entry.count > max;
    },

    refund(key) {
      const entry = counts.get(key);
      if (entry && entry.count > 0) entry.count -= 1;
    },

    clear(key) {
      counts.delete(key);
    },
  };
}

export interface Gate {
  /**
   * Runs `task` when there is a place for it. Not run at all when too many are
   * waiting already, or when whoever asked is gone by the time it is their turn.
   */
  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<{ ran: true; value: T } | { ran: false }>;
}

/**
 * Lets a few run at once and a few more wait.
 *
 * For work that is slow on purpose and that anybody can ask for: a limit per
 * username does not stop somebody who sends a new username every time.
 */
export function createGate({ running, waiting }: { running: number; waiting: number }): Gate {
  let active = 0;
  const queue: (() => void)[] = [];

  /** Waits for a place; false when whoever asked has gone before getting one. */
  function wait(signal?: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const enter = () => {
        signal?.removeEventListener("abort", leave);
        resolve(true);
      };
      // Out of the queue at once, or requests sent and dropped would fill it.
      const leave = () => {
        queue.splice(queue.indexOf(enter), 1);
        resolve(false);
      };
      signal?.addEventListener("abort", leave, { once: true });
      queue.push(enter);
    });
  }

  return {
    async run(task, signal) {
      if (signal?.aborted) return { ran: false };
      if (active >= running) {
        if (queue.length >= waiting) return { ran: false };
        // The place is handed over by whoever finishes, so `active` stays as it is.
        if (!(await wait(signal))) return { ran: false };
      } else {
        active += 1;
      }
      try {
        return { ran: true, value: await task() };
      } finally {
        const next = queue.shift();
        if (next) next();
        else active -= 1;
      }
    },
  };
}

/** The 429 every limited route answers with; the wording is the caller's. */
export function tooManyRequests(message: string, retryAfterSeconds: number): NextResponse {
  const response = noStoreJson({ error: message }, 429);
  response.headers.set("Retry-After", String(retryAfterSeconds));
  return response;
}

/** The body's bytes, or null once there are more than `maxBytes` of them. */
async function readBytes(
  body: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

/**
 * Reads a JSON body, refusing one that is too big.
 *
 * The declared length is checked first so an oversized upload is turned away
 * before it is read. That is the client's claim, not a fact, and a chunked
 * request makes none, so the bytes are also counted as they arrive and the rest
 * is not read once there are too many.
 *
 * Only `application/json` is read. A form or a plain-text body is what another
 * site's page can send without the browser asking this server first.
 *
 * Returns either the parsed value or the response to send, the same shape the
 * session helpers use, so a handler stays a pair of early returns.
 */
export async function readJsonBody(
  request: NextRequest,
  maxBytes: number
): Promise<{ body: unknown } | { response: NextResponse }> {
  const refuse = (error: string, status: number) => ({ response: noStoreJson({ error }, status) });

  const mediaType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    return refuse("İstek gövdesi application/json olmalıdır.", 415);
  }
  if (Number(request.headers.get("content-length") || 0) > maxBytes) {
    return refuse("İstek çok büyük.", 413);
  }

  try {
    const bytes = request.body ? await readBytes(request.body, maxBytes) : new Uint8Array();
    if (bytes === null) return refuse("İstek çok büyük.", 413);
    return { body: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) };
  } catch {
    return refuse("İstek gövdesi geçerli JSON değil.", 400);
  }
}
