/**
 * What a session that may not edit is handed in place of the document's setters.
 *
 * The server refuses a viewer's writes, and the provider does not send them. So
 * an edit that still changed the screen would show a field deleted, or a record
 * added, that is neither stored nor ever going to be, until the page is loaded
 * again. Greying out the controls is the courtesy; this is the rule, and it
 * holds for a control nobody remembered to grey out.
 */

const ignore = () => {};

/**
 * `setters` itself for an account that may edit, so their identities are the
 * ones React handed out. For a read-only one, the same names doing nothing —
 * and the same nothing every time, so a component that lists a setter as a
 * dependency does not see a new one on every render.
 */
export function settersFor<T extends Record<string, (...args: never[]) => void>>(
  canEdit: boolean,
  setters: T
): T {
  if (canEdit) return setters;
  return Object.fromEntries(Object.keys(setters).map((key) => [key, ignore])) as T;
}
