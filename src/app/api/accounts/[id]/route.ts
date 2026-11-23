import { NextRequest, NextResponse } from "next/server";

import {
  ALL_FIELDS,
  isAccountRole,
  normalizeUsername,
  validatePassword,
  validateUsername,
  type AccountRole,
} from "@/lib/auth";
import { deleteAccount, updateAccount, type UpdateAccountInput } from "@/lib/server/auth-store";
import { readJsonBody } from "@/lib/server/rate-limit";
import { noStoreJson, requireAccount, requireAdmin, storeFailure } from "@/lib/server/session";

export const dynamic = "force-dynamic";

// The same ceiling as creating a person, for the same field list.
const MAX_BODY_BYTES = 256 * 1024;

type Context = { params: Promise<{ id: string }> };

/**
 * Editing a person.
 *
 * Anybody signed in may keep their own profile up to date — name, email, phone,
 * whether they are out in a field today. Everything that decides what somebody
 * may do — the role, the field assignment, the login itself — is an
 * administrator's to change, including on their own record.
 */
export async function PATCH(request: NextRequest, context: Context) {
  const auth = await requireAccount(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  const isAdmin = auth.account.role === "admin";
  const isSelf = auth.account.id === id;
  if (!isAdmin && !isSelf) {
    return NextResponse.json(
      { error: "Başkasını yalnızca yönetici düzenleyebilir." },
      { status: 403 }
    );
  }

  const parsed = await readJsonBody(request, MAX_BODY_BYTES);
  if ("response" in parsed) return parsed.response;
  const body = parsed.body;

  const source = body as Record<string, unknown> | null;
  const update: UpdateAccountInput = {};

  if (typeof source?.name === "string") {
    const name = source.name.trim();
    if (!name) return NextResponse.json({ error: "Ad gereklidir." }, { status: 400 });
    update.name = name;
  }
  if (typeof source?.email === "string") update.email = source.email;
  if (typeof source?.phone === "string") update.phone = source.phone;

  const privileged =
    source?.role !== undefined ||
    source?.assignedFieldIds !== undefined ||
    source?.username !== undefined ||
    source?.password !== undefined;
  if (privileged && !isAdmin) {
    return NextResponse.json(
      { error: "Rol, tarla erişimi ve giriş bilgilerini yalnızca yönetici değiştirebilir." },
      { status: 403 }
    );
  }

  if (source?.role !== undefined) {
    if (!isAccountRole(source.role)) {
      return NextResponse.json({ error: "Bilinmeyen rol." }, { status: 400 });
    }
    if (isSelf && source.role !== "admin") {
      // Letting an admin demote themselves is how an installation loses its
      // last administrator by accident.
      return NextResponse.json({ error: "Kendi rolünüzü değiştiremezsiniz." }, { status: 409 });
    }
    update.role = source.role as AccountRole;
  }

  if (source?.assignedFieldIds !== undefined) {
    update.assignedFieldIds = Array.isArray(source.assignedFieldIds)
      ? source.assignedFieldIds.filter((value): value is string => typeof value === "string")
      : [ALL_FIELDS];
  }

  if (source?.username !== undefined) {
    const username = normalizeUsername(source.username);
    if (username) {
      const invalid = validateUsername(username);
      if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
    } else if (isSelf) {
      return NextResponse.json(
        { error: "Kendi girişinizi kaldıramazsınız." },
        { status: 409 }
      );
    }
    update.username = username;
  }

  if (source?.password !== undefined && source.password !== "") {
    const password = typeof source.password === "string" ? source.password : "";
    const invalid = validatePassword(password);
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
    if (isSelf) {
      // Your own password goes through /api/auth/password, which asks for the
      // current one first.
      return NextResponse.json(
        { error: "Parolanızı profilinizden değiştirin." },
        { status: 409 }
      );
    }
    update.password = password;
  }

  try {
    const result = await updateAccount(id, update);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return noStoreJson({ account: result.value });
  } catch (error) {
    return storeFailure(error);
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  if (id === auth.account.id) {
    return NextResponse.json({ error: "Kendi hesabınızı silemezsiniz." }, { status: 409 });
  }

  try {
    const result = await deleteAccount(id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return noStoreJson({ ok: true });
  } catch (error) {
    return storeFailure(error);
  }
}
