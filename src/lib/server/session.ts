import { NextRequest, NextResponse } from "next/server";

import { roleCanEdit, type PublicAccount } from "@/lib/auth";
import { accountForToken, authFileLocation, destroySession } from "@/lib/server/auth-store";
import { dataFileLocation } from "@/lib/server/data-store";
import { isCrossSite, isSecureRequest } from "@/lib/server/request";

/**
 * Turning a request into the account that made it, and back into a cookie.
 *
 * The cookie holds a random token and nothing else — no claims, no signature to
 * get wrong. Everything about the session is looked up server-side, so removing
 * an account or resetting its password takes effect on the next request rather
 * than whenever a token happens to expire.
 */

export const SESSION_COOKIE = "fieldmanager_session";

export function sessionTokenFromRequest(request: NextRequest): string {
  return request.cookies.get(SESSION_COOKIE)?.value || "";
}

export async function accountFromRequest(request: NextRequest): Promise<PublicAccount | null> {
  const token = sessionTokenFromRequest(request);
  if (!token) return null;
  return accountForToken(token);
}

/** What setting and clearing the cookie have in common. */
function cookieFor(request: NextRequest, value: string) {
  return {
    name: SESSION_COOKIE,
    value,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecureRequest(request),
    path: "/",
  };
}

export function setSessionCookie(
  response: NextResponse,
  request: NextRequest,
  token: string,
  expires: Date
): NextResponse {
  response.cookies.set({ ...cookieFor(request, token), expires });
  return response;
}

export function clearSessionCookie(response: NextResponse, request: NextRequest): NextResponse {
  response.cookies.set({ ...cookieFor(request, ""), maxAge: 0 });
  return response;
}

/**
 * A JSON answer no cache may keep. Everything behind a session is somebody's,
 * and a proxy that kept it could hand it to a visitor who has not signed in.
 */
export function noStoreJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function unauthorized(): NextResponse {
  return noStoreJson({ error: "Devam etmek için giriş yapın." }, 401);
}

/**
 * A store that cannot be read at all — a corrupt or unreadable account file.
 * Which file, and what is wrong with it, goes to the log: the operator is the
 * only one who can fix it, and this answer also reaches visitors who have not
 * signed in, who are not to be told where the server keeps its files.
 */
export function storeFailure(error: unknown): NextResponse {
  console.error(`Account store failure (${authFileLocation()}):`, error instanceof Error ? error.message : error);
  return noStoreJson({ error: "Hesap verilerine erişilemedi. Ayrıntı sunucu günlüğünde." }, 500);
}

/** The same for the workspace's own database, with what could not be done. */
export function dataFailure(error: unknown, message: string): NextResponse {
  console.error(`Field data store failure (${dataFileLocation()}):`, error instanceof Error ? error.message : error);
  return noStoreJson({ error: `${message} Ayrıntı sunucu günlüğünde.` }, 500);
}

export function forbidden(message = "Bu hesabın bunu yapma yetkisi yok."): NextResponse {
  return noStoreJson({ error: message }, 403);
}

/**
 * The refusal for a change another site's page asked for, or null. Part of
 * `requireAccount`; the two routes that work without a session, signing in and
 * signing out, call it themselves.
 */
export function refuseCrossSite(request: NextRequest): NextResponse | null {
  if (request.method === "GET" || request.method === "HEAD" || !isCrossSite(request)) return null;
  return forbidden("İstek başka bir siteden geldiği için reddedildi.");
}

/**
 * Any signed-in account.
 *
 * Reading the session touches the account file, so this is also where an
 * unreadable one has to be answered: every route guarded here would otherwise
 * throw before reaching its own error handling and return a bare 500 with
 * nothing in it for the operator to act on.
 */
export async function requireAccount(
  request: NextRequest
): Promise<{ account: PublicAccount } | { response: NextResponse }> {
  const refused = refuseCrossSite(request);
  if (refused) return { response: refused };

  let account: PublicAccount | null;
  try {
    account = await accountFromRequest(request);
  } catch (error) {
    return { response: storeFailure(error) };
  }
  if (!account) return { response: unauthorized() };
  return { account };
}

/** A signed-in account that is allowed to change the workspace. */
export async function requireEditor(
  request: NextRequest
): Promise<{ account: PublicAccount } | { response: NextResponse }> {
  const result = await requireAccount(request);
  if ("response" in result) return result;
  if (!roleCanEdit(result.account.role)) {
    return { response: forbidden("Bu hesabın salt okunur erişimi var.") };
  }
  return result;
}

/** A signed-in administrator. */
export async function requireAdmin(
  request: NextRequest,
  message = "Hesapları yalnızca yönetici yönetebilir."
): Promise<{ account: PublicAccount } | { response: NextResponse }> {
  const result = await requireAccount(request);
  if ("response" in result) return result;
  if (result.account.role !== "admin") {
    return { response: forbidden(message) };
  }
  return result;
}

/** Drops the session record this request's cookie points at, if any. */
export async function destroyCurrentSession(request: NextRequest): Promise<void> {
  const token = sessionTokenFromRequest(request);
  if (token) await destroySession(token);
}
