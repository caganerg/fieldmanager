/**
 * Whether this browser has been shown the welcome. Like the theme, the flag
 * describes the browser and not the workspace, so it stays in localStorage. A
 * browser that refuses storage is greeted every time rather than never.
 */

const STORAGE_KEY = "fieldmanager-welcomed";

export function wasWelcomed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function markWelcomed(): void {
  try {
    localStorage.setItem(STORAGE_KEY, "true");
  } catch {
    // Nothing to remember it with; it comes back on the next visit.
  }
}
