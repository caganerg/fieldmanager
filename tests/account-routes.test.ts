import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { POST as createPerson } from "@/app/api/accounts/route";
import { PATCH as editPerson } from "@/app/api/accounts/[id]/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as changePassword } from "@/app/api/auth/password/route";
import { authenticate, createSession } from "@/lib/server/auth-store";
import { SESSION_COOKIE } from "@/lib/server/session";

/**
 * The account and sign-in routes read their bodies the way the data and
 * assistant routes do: a body larger than the route could ever need is turned
 * away with a 413 before it is parsed, and one that is not JSON gets the same
 * 400 as before. The ceilings leave room for the largest real request — a
 * person assigned to every one of two thousand fields.
 */

let directory: string;
const environment = { ...process.env };

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-account-routes-"));
  process.env.FIELDMANAGER_DATA_DIR = directory;
  delete process.env.FIELDMANAGER_ADMIN_PASSWORD;
});

afterEach(() => {
  process.env = { ...environment };
  rmSync(directory, { recursive: true, force: true });
});

async function adminSession(): Promise<{ cookie: string; id: string }> {
  const account = await authenticate("admin", "admin");
  if (!account) throw new Error("the seeded administrator could not sign in");
  const { token } = await createSession(account.id);
  return { cookie: `${SESSION_COOKIE}=${token}`, id: account.id };
}

function request(url: string, method: string, body: string, cookie = ""): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { cookie, "content-type": "application/json" },
    body,
  });
}

const context = (id: string) => ({ params: Promise.resolve({ id }) });
const padding = "x".repeat(300 * 1024);

test("an oversized body is refused with a 413 on every account and sign-in route", async () => {
  const { cookie, id } = await adminSession();
  const huge = JSON.stringify({ name: "Ali", role: "viewer", note: padding });

  const answers = [
    await createPerson(request("/api/accounts", "POST", huge, cookie)),
    await editPerson(request(`/api/accounts/${id}`, "PATCH", huge, cookie), context(id)),
    await login(request("/api/auth/login", "POST", JSON.stringify({ username: "admin", password: padding }))),
    await changePassword(
      request("/api/auth/password", "POST", JSON.stringify({ currentPassword: "admin", newPassword: padding }), cookie)
    ),
  ];
  for (const answer of answers) {
    expect(answer.status).toBe(413);
    expect(await answer.json()).toEqual({ error: "İstek çok büyük." });
  }
});

test("a body that is not JSON still gets the 400 it always did", async () => {
  const { cookie, id } = await adminSession();
  const answers = [
    await createPerson(request("/api/accounts", "POST", "{nope", cookie)),
    await editPerson(request(`/api/accounts/${id}`, "PATCH", "{nope", cookie), context(id)),
    await login(request("/api/auth/login", "POST", "{nope")),
    await changePassword(request("/api/auth/password", "POST", "{nope", cookie)),
  ];
  for (const answer of answers) {
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: "İstek gövdesi geçerli JSON değil." });
  }
});

test("a person assigned to two thousand fields is well within the ceiling", async () => {
  const { cookie } = await adminSession();
  const assignedFieldIds = Array.from({ length: 2000 }, (_, i) => `${"f".repeat(60)}${String(i).padStart(4, "0")}`);
  const answer = await createPerson(
    request("/api/accounts", "POST", JSON.stringify({ name: "Ali", role: "operator", assignedFieldIds }), cookie)
  );
  expect(answer.status).toBe(201);
  const { account } = (await answer.json()) as { account: { assignedFieldIds: string[] } };
  expect(account.assignedFieldIds).toHaveLength(2000);
});

test("signing in still works", async () => {
  const answer = await login(
    request("/api/auth/login", "POST", JSON.stringify({ username: "admin", password: "admin" }))
  );
  expect(answer.status).toBe(200);
  expect(answer.headers.get("set-cookie")).toContain(SESSION_COOKIE);
});
