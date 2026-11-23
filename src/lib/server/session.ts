import { NextRequest, NextResponse } from "next/server";

import { roleCanEdit, type PublicAccount } from "@/lib/auth";
import { accountForToken, authFileLocation, destroySession } from "@/lib/server/auth-store";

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

/**
 * `secure` follows the scheme the browser actually used. Hard-coding it would
 * break the documented setup — a LAN install reached over plain http — and
 * leaving it off would weaken a proper https deployment.
 */
function isSecureRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0].trim() === "https";
  return request.nextUrl.protocol === "https:";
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
 * It says which file, the way the data route does: the operator is the only one
 * who can fix it, and "something went wrong" would not tell them where to look.
 */
export function storeFailure(error: unknown): NextResponse {
  const message =
    error instanceof Error
      ? error.message
      : `Hesap dosyası okunamadı: ${authFileLocation()}`;
  console.error("Account store failure:", message);
  return noStoreJson({ error: message }, 500);
}

export function forbidden(message = "Bu hesabın bunu yapma yetkisi yok."): NextResponse {
  return noStoreJson({ error: message }, 403);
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
