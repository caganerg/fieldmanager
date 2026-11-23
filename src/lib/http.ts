/**
 * Reading what a route said went wrong.
 *
 * Every route answers a failure with `{ error }` in the interface's language,
 * and the screen shows it as it is. A body that is not JSON — a proxy's error
 * page, a route that crashed — or one that carries no message gets the
 * caller's fallback instead.
 */

export function errorMessage(body: unknown, fallback: string): string {
  const error = (body as { error?: unknown } | null)?.error;
  return (typeof error === "string" && error) || fallback;
}

export async function readError(response: Response, fallback: string): Promise<string> {
  return errorMessage(await response.json().catch(() => null), fallback);
}
