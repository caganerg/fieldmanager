import { NextRequest, NextResponse } from "next/server";

import {
  ALL_FIELDS,
  isAccountRole,
  normalizeUsername,
  validatePassword,
  validateUsername,
  type AccountRole,
} from "@/lib/auth";
import { createAccount, listAccounts } from "@/lib/server/auth-store";
import { readJsonBody } from "@/lib/server/rate-limit";
import { noStoreJson, requireAccount, requireAdmin, storeFailure } from "@/lib/server/session";

export const dynamic = "force-dynamic";

// A person with every one of two thousand fields assigned is about 140 KiB;
// nothing a form sends comes near this.
const MAX_BODY_BYTES = 256 * 1024;

/**
 * The people in this workspace: the team panel on the map and the Users page
 * are two views of this one list.
 *
 * Any signed-in account may read it — a directory nobody can see is not a
 * directory. Administrators get the fuller record (last sign-in, whether the
 * password is still one somebody else chose); see `toPublicAccount`.
 */
export async function GET(request: NextRequest) {
  const auth = await requireAccount(request);
  if ("response" in auth) return auth.response;
  try {
    const accounts = await listAccounts(auth.account.role === "admin");
    return noStoreJson({ accounts });
  } catch (error) {
    return storeFailure(error);
  }
}

function readAssignedFields(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return [ALL_FIELDS];
  return value.filter((id): id is string => typeof id === "string");
}

/**
 * Adds a person. A username and a password are optional and go together: leave
 * them out for somebody who belongs in the directory but has no reason to sign
 * in yet, and grant the login later from the same form.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;

  const parsed = await readJsonBody(request, MAX_BODY_BYTES);
  if ("response" in parsed) return parsed.response;
  const body = parsed.body;

  const source = body as Record<string, unknown> | null;
  const name = typeof source?.name === "string" ? source.name.trim() : "";
  if (!name) return NextResponse.json({ error: "Ad gereklidir." }, { status: 400 });

  if (!isAccountRole(source?.role)) {
    return NextResponse.json({ error: "Bu kişi için bir rol seçin." }, { status: 400 });
  }

  const username = normalizeUsername(source?.username);
  const password = typeof source?.password === "string" ? source.password : "";
  if (username || password) {
    const usernameError = validateUsername(username);
    if (usernameError) return NextResponse.json({ error: usernameError }, { status: 400 });
    const passwordError = validatePassword(password);
    if (passwordError) return NextResponse.json({ error: passwordError }, { status: 400 });
  }

  try {
    const result = await createAccount({
      name,
      email: typeof source?.email === "string" ? source.email : "",
      phone: typeof source?.phone === "string" ? source.phone : "",
      role: source.role as AccountRole,
      assignedFieldIds: readAssignedFields(source?.assignedFieldIds),
      username,
      password,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return noStoreJson({ account: result.value }, 201);
  } catch (error) {
    return storeFailure(error);
  }
}
