import { NextRequest } from "next/server";

import { toSessionUser, validatePassword } from "@/lib/auth";
import { changeOwnPassword, sessionTokenHash } from "@/lib/server/auth-store";
import { createRateLimiter, readJsonBody, tooManyRequests } from "@/lib/server/rate-limit";
import {
  noStoreJson,
  requireAccount,
  sessionTokenFromRequest,
  storeFailure,
} from "@/lib/server/session";

export const dynamic = "force-dynamic";

// Two passwords; the password rule stops at 200 characters.
const MAX_BODY_BYTES = 16 * 1024;

// The current password is asked for so that a borrowed browser cannot take the
// account over, which only holds if it cannot be guessed at from there either.
const attempts = createRateLimiter({ windowMs: 5 * 60_000, max: 10 });

/**
 * Changes the signed-in account's own password. Resetting somebody else's is a
 * different thing with different rules, and lives in `/api/accounts/[id]`.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAccount(request);
  if ("response" in auth) return auth.response;

  const parsed = await readJsonBody(request, MAX_BODY_BYTES);
  if ("response" in parsed) return parsed.response;
  const body = parsed.body;

  const source = body as { currentPassword?: unknown; newPassword?: unknown } | null;
  const currentPassword =
    typeof source?.currentPassword === "string" ? source.currentPassword : "";
  const newPassword = typeof source?.newPassword === "string" ? source.newPassword : "";

  const invalid = validatePassword(newPassword);
  if (invalid) return noStoreJson({ error: invalid }, 400);
  if (newPassword === currentPassword) {
    return noStoreJson({ error: "Yeni parola mevcut paroladan farklı olmalıdır." }, 400);
  }

  if (attempts.isLimited(auth.account.id)) {
    return tooManyRequests("Çok fazla parola denemesi. Birkaç dakika sonra yeniden deneyin.", 300);
  }

  const token = sessionTokenFromRequest(request);
  try {
    const result = await changeOwnPassword(
      auth.account.id,
      currentPassword,
      newPassword,
      token ? sessionTokenHash(token) : null
    );
    if (!result.ok) {
      return noStoreJson({ error: result.error }, result.status);
    }
    attempts.clear(auth.account.id);
    return noStoreJson({ user: toSessionUser(result.value) });
  } catch (error) {
    return storeFailure(error);
  }
}
