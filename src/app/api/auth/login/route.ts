import { NextRequest } from "next/server";

import { normalizeUsername, toSessionUser } from "@/lib/auth";
import { authenticate, createSession } from "@/lib/server/auth-store";
import {
  createGate,
  createRateLimiter,
  readJsonBody,
  tooManyRequests,
} from "@/lib/server/rate-limit";
import { clientAddress } from "@/lib/server/request";
import {
  noStoreJson,
  refuseCrossSite,
  setSessionCookie,
  storeFailure,
} from "@/lib/server/session";

export const dynamic = "force-dynamic";

// A username and a password; the password rule stops at 200 characters.
const MAX_BODY_BYTES = 16 * 1024;

/**
 * Password checking is deliberately slow (scrypt), so an unthrottled endpoint
 * is both a guessing oracle and a way to pin the CPU of a small server.
 *
 * Guessing is limited per username. Where the client's address is known, which
 * takes a declared proxy, it is per username and address, so that somebody
 * guessing at an account does not lock its owner out, and one address has a
 * ceiling over all the usernames it tries. Without one, wrong attempts from
 * anywhere can keep a username from signing in for a few minutes; sessions that
 * are already open are not touched.
 */
const WINDOW_MS = 5 * 60_000;
const attempts = createRateLimiter({ windowMs: WINDOW_MS, max: 10 });
const attemptsFromAddress = createRateLimiter({ windowMs: WINDOW_MS, max: 30 });

/**
 * The CPU is guarded apart from that: an invented username is hashed as well,
 * and a sender can invent a new one each time. Only sign-in goes through it, so
 * a flood here does not hold up somebody changing a password.
 */
const checks = createGate({ running: 2, waiting: 16 });

export async function POST(request: NextRequest) {
  const refused = refuseCrossSite(request);
  if (refused) return refused;

  const parsed = await readJsonBody(request, MAX_BODY_BYTES);
  if ("response" in parsed) return parsed.response;
  const body = parsed.body;

  const source = body as { username?: unknown; password?: unknown } | null;
  const username = normalizeUsername(source?.username);
  const password = typeof source?.password === "string" ? source.password : "";
  if (!username || !password) {
    return noStoreJson({ error: "Kullanıcı adı ve parola gereklidir." }, 400);
  }

  const address = clientAddress(request);
  const key = address === null ? username : `${address} ${username}`;
  if ((address !== null && attemptsFromAddress.isLimited(address)) || attempts.isLimited(key)) {
    return tooManyRequests("Çok fazla giriş denemesi. Birkaç dakika sonra yeniden deneyin.", 300);
  }

  try {
    const check = await checks.run(() => authenticate(username, password), request.signal);
    if (!check.ran) {
      // No password was tried, so nothing was guessed.
      attempts.refund(key);
      if (address !== null) attemptsFromAddress.refund(address);
      return tooManyRequests("Şu anda çok fazla giriş denemesi var. Birazdan yeniden deneyin.", 5);
    }
    const account = check.value;
    if (!account) {
      // One message for both a wrong username and a wrong password, so the
      // reply never confirms that an account exists.
      return noStoreJson({ error: "Kullanıcı adı veya parola hatalı." }, 401);
    }

    // Not the address: whoever has one account could otherwise sign in to it
    // between guesses at the others and never reach the ceiling.
    attempts.clear(key);
    const session = await createSession(account.id);
    return setSessionCookie(
      noStoreJson({ user: toSessionUser(account) }),
      request,
      session.token,
      session.expiresAt
    );
  } catch (error) {
    return storeFailure(error);
  }
}
