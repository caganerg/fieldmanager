"use client";

import { useState } from "react";

/**
 * Which tools this browser keeps on the header, in what order. It describes the
 * browser and not the farm, so it stays in localStorage.
 */

const STORAGE_KEY = "fieldmanager-pinned-tools";

/**
 * A stored layout can outlive the tool list it was written for. Ids that no
 * longer exist are dropped, and so are repeats, which would otherwise be two
 * buttons with one React key.
 */
export function sanitizePinned(
  value: unknown,
  known: ReadonlySet<string>,
  fallback: readonly string[]
): readonly string[] {
  if (!Array.isArray(value)) return fallback;
  return [...new Set(value)].filter((id): id is string => typeof id === "string" && known.has(id));
}

/**
 * The strip with `id` in the slot `index`, counted against the strip as it is
 * drawn, or at the end without one. It both pins and reorders.
 */
export function placePinned(pinned: readonly string[], id: string, index?: number): string[] {
  const from = pinned.indexOf(id);
  const without = pinned.filter((entry) => entry !== id);
  let target = index ?? without.length;
  // Pulling the tool out of the strip shifts every later slot left by one.
  if (from !== -1 && from < target) target -= 1;
  target = Math.max(0, Math.min(target, without.length));
  return [...without.slice(0, target), id, ...without.slice(target)];
}

function read(): unknown {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch (error) {
    console.error("Error reading pinned tools:", error);
    return null;
  }
}

function store(pinned: readonly string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pinned));
  } catch (error) {
    console.error("Error saving pinned tools:", error);
  }
}

export function usePinnedTools(known: ReadonlySet<string>, fallback: readonly string[]) {
  const [pinned, setPinned] = useState(() => sanitizePinned(read(), known, fallback));

  const update = (next: readonly string[]) => {
    setPinned(next);
    store(next);
  };

  return {
    pinned,
    /** Pins a tool, or moves one that is pinned already. */
    pin: (id: string, index?: number) => update(placePinned(pinned, id, index)),
    unpin: (id: string) => update(pinned.filter((entry) => entry !== id)),
  };
}
