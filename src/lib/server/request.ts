import type { NextRequest } from "next/server";

/**
 * What a request says about where it came from, and which parts of that can be
 * believed.
 *
 * A forwarded header is written by whoever sent it. Next fills in
 * `x-forwarded-for` from the socket only when the client did not send one, so
 * a route cannot tell the true address from an invented one, and the headers
 * are read only when the operator has said there is a proxy in front that sets
 * them: `FIELDMANAGER_TRUST_PROXY=1`.
 */

export function trustsProxy(): boolean {
  return ["1", "true"].includes((process.env.FIELDMANAGER_TRUST_PROXY || "").trim().toLowerCase());
}

function forwarded(request: NextRequest, header: string): string[] {
  if (!trustsProxy()) return [];
  return (request.headers.get(header) || "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * The client's address, or null when nothing trustworthy says what it is.
 *
 * The last entry, because that is the one the proxy added: a common nginx setup
 * keeps what the client sent and appends to it, so the first entry can still be
 * invented.
 */
export function clientAddress(request: NextRequest): string | null {
  return forwarded(request, "x-forwarded-for").at(-1) ?? null;
}

function originOf(request: NextRequest): URL | null {
  try {
    return new URL(request.headers.get("origin") || "");
  } catch {
    return null;
  }
}

/**
 * Whether this side of the connection is known to be https. A forwarded `http`
 * is not proof of the opposite: Next writes that itself when a proxy sends no
 * `X-Forwarded-Proto`.
 */
function servedOverHttps(request: NextRequest): boolean {
  return (
    forwarded(request, "x-forwarded-proto")[0]?.toLowerCase() === "https" ||
    request.nextUrl.protocol === "https:"
  );
}

/**
 * Whether a page of another site or another port sent this.
 *
 * `SameSite=Lax` does not cover it: a browser counts every port of one machine
 * as the same site, so another service on the farm's server could post here
 * with the cookie attached.
 *
 * `Sec-Fetch-Site` is asked first because it holds whatever a proxy did to
 * `Host`. Browsers leave it out over plain http, which is how a LAN
 * installation is reached, and there `Origin` is compared with the host that
 * was asked for. A request with neither is not from a browser, and carries no
 * cookie its sender did not put there.
 */
export function isCrossSite(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";

  if (!request.headers.has("origin")) return false;
  // "null", which a sandboxed frame sends, is no URL and is refused.
  const origin = originOf(request);
  if (!origin) return true;
  // The same name over plain http is not the same origin. Known only where this
  // side is https; without a declared proxy it may be and not show.
  if (servedOverHttps(request) && origin.protocol !== "https:") return true;
  const host =
    forwarded(request, "x-forwarded-host")[0] || request.headers.get("host") || request.nextUrl.host;
  try {
    // Through URL, so that case and a spelled-out default port do not differ.
    return new URL(`${origin.protocol}//${host}`).host !== origin.host;
  } catch {
    return true;
  }
}

/**
 * Whether the browser is on https, which decides the cookie's `Secure` flag.
 * Hard-coding it would break the documented setup — a LAN install reached over
 * plain http — and leaving it off would weaken a proper https deployment.
 *
 * `Origin` is what keeps the flag on behind an https proxy the operator has not
 * declared: signing in is a POST, and the browser states its own scheme on it.
 * It can only turn the flag on, never off.
 */
export function isSecureRequest(request: NextRequest): boolean {
  return servedOverHttps(request) || originOf(request)?.protocol === "https:";
}
