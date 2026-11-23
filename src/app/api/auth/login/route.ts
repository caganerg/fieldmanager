import { NextRequest, NextResponse } from "next/server";

import { normalizeUsername, toSessionUser } from "@/lib/auth";
import { authenticate, createSession } from "@/lib/server/auth-store";
import { clientKey, createRateLimiter, readJsonBody, tooManyRequests } from "@/lib/server/rate-limit";
import { noStoreJson, setSessionCookie, storeFailure } from "@/lib/server/session";

export const dynamic = "force-dynamic";

// A username and a password; the password rule stops at 200 characters.
const MAX_BODY_BYTES = 16 * 1024;

/**
 * Sign-in attempts are throttled per client address. Password checking is
 * deliberately slow (scrypt), so an unthrottled endpoint is both a guessing
 * oracle and a way to pin the CPU of a small server.
 */
const attempts = createRateLimiter({ windowMs: 5 * 60_000, max: 10 });

export async function POST(request: NextRequest) {
  const key = clientKey(request);
  if (attempts.isLimited(key)) {
    return tooManyRequests("Çok fazla giriş denemesi. Birkaç dakika sonra yeniden deneyin.", 300);
  }

  const parsed = await readJsonBody(request, MAX_BODY_BYTES);
  if ("response" in parsed) return parsed.response;
  const body = parsed.body;

  const source = body as { username?: unknown; password?: unknown } | null;
  const username = normalizeUsername(source?.username);
  const password = typeof source?.password === "string" ? source.password : "";
  if (!username || !password) {
    return NextResponse.json({ error: "Kullanıcı adı ve parola gereklidir." }, { status: 400 });
  }

  try {
    const account = await authenticate(username, password);
    if (!account) {
      // One message for both a wrong username and a wrong password, so the
      // reply never confirms that an account exists.
      return NextResponse.json(
        { error: "Kullanıcı adı veya parola hatalı." },
        { status: 401 }
      );
    }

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
