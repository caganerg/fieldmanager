import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Ids for locally stored records. `crypto.randomUUID` needs a secure context,
// which a plain-http deployment on a LAN address is not, so fall back to a
// random string there rather than throwing.
export function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

const dayFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

/** A stored `YYYY-MM-DD` the way it is written here: 01.03.2026. */
export function formatDay(iso: string): string {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? iso : dayFormat.format(parsed);
}
