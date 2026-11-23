import { NextRequest, NextResponse } from "next/server";

import { toSessionUser, validatePassword } from "@/lib/auth";
import { changeOwnPassword, sessionTokenHash } from "@/lib/server/auth-store";
import { readJsonBody } from "@/lib/server/rate-limit";
import {
  noStoreJson,
  requireAccount,
  sessionTokenFromRequest,
  storeFailure,
} from "@/lib/server/session";

export const dynamic = "force-dynamic";

// Two passwords; the password rule stops at 200 characters.
const MAX_BODY_BYTES = 16 * 1024;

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
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  if (newPassword === currentPassword) {
    return NextResponse.json(
      { error: "Yeni parola mevcut paroladan farklı olmalıdır." },
      { status: 400 }
    );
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
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return noStoreJson({ user: toSessionUser(result.value) });
  } catch (error) {
    return storeFailure(error);
  }
}
