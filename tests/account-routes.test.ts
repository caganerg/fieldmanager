import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { POST as createPerson } from "@/app/api/accounts/route";
import { PATCH as editPerson } from "@/app/api/accounts/[id]/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as changePassword } from "@/app/api/auth/password/route";
import { DELETE as signOut } from "@/app/api/auth/session/route";
import { authenticate, createSession, listAccounts } from "@/lib/server/auth-store";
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

const signInAs = (username: string, password: string, headers: Record<string, string> = {}) =>
  login(
    new NextRequest("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ username, password }),
    })
  );

test("guessing at one username runs out, whatever address each guess claims", async () => {
  await adminSession();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const answer = await signInAs("Kurban", "yanlis-parola", { "x-forwarded-for": `10.9.0.${attempt}` });
    expect(answer.status).toBe(401);
  }
  // Written differently it is the same username.
  const refused = await signInAs(" kurban ", "yanlis-parola", { "x-forwarded-for": "10.9.1.1" });
  expect(refused.status).toBe(429);
  expect(refused.headers.get("cache-control")).toBe("no-store");
  // Nobody else is held up by it.
  expect((await signInAs("admin", "admin")).status).toBe(200);
});

test("behind a declared proxy a guesser does not lock the owner out, and has a ceiling", async () => {
  process.env.FIELDMANAGER_TRUST_PROXY = "1";
  await adminSession();
  const guesser = { "x-forwarded-for": "10.8.0.1" };
  for (let attempt = 0; attempt < 10; attempt += 1) await signInAs("admin", "yanlis-parola", guesser);
  expect((await signInAs("admin", "admin", guesser)).status).toBe(429);
  expect((await signInAs("admin", "admin", { "x-forwarded-for": "10.8.0.2" })).status).toBe(200);

  for (let attempt = 0; attempt < 19; attempt += 1) await signInAs(`kisi${attempt}`, "yanlis-parola", guesser);
  expect((await signInAs("bir-baskasi", "yanlis-parola", guesser)).status).toBe(429);
}, 20_000);

test("the current password cannot be guessed at from an open session", async () => {
  const { cookie } = await adminSession();
  const guess = () =>
    changePassword(
      request(
        "/api/auth/password",
        "POST",
        JSON.stringify({ currentPassword: "yanlis", newPassword: "yeterince-uzun" }),
        cookie
      )
    );
  for (let attempt = 0; attempt < 10; attempt += 1) expect((await guess()).status).toBe(403);
  expect((await guess()).status).toBe(429);
});

test("another site's page changes nothing, signs nobody in and signs nobody out", async () => {
  const { cookie } = await adminSession();
  const foreign = (url: string, method: string, body?: string) =>
    new NextRequest(`http://localhost${url}`, {
      method,
      headers: { cookie, host: "localhost", origin: "http://localhost:8080", "content-type": "application/json" },
      body,
    });
  const answers = [
    await createPerson(foreign("/api/accounts", "POST", JSON.stringify({ name: "Ali", role: "admin" }))),
    await login(foreign("/api/auth/login", "POST", JSON.stringify({ username: "admin", password: "admin" }))),
    await signOut(foreign("/api/auth/session", "DELETE")),
  ];
  for (const answer of answers) {
    expect(answer.status).toBe(403);
    expect(answer.headers.get("set-cookie")).toBeNull();
  }
  expect(await listAccounts()).toHaveLength(1);
});

test("a username comes with a password, and what is not text is not a username", async () => {
  const { cookie } = await adminSession();
  const created = await createPerson(
    request("/api/accounts", "POST", JSON.stringify({ name: "Ali", role: "viewer" }), cookie)
  );
  const { account } = (await created.json()) as { account: { id: string } };
  const edit = (id: string, body: unknown) =>
    editPerson(request(`/api/accounts/${id}`, "PATCH", JSON.stringify(body), cookie), context(id));

  expect((await edit(account.id, { username: "ali" })).status).toBe(400);
  // The form sends the username it was opened with, empty here.
  expect((await edit(account.id, { name: "Ali Can", username: "" })).status).toBe(200);
  const granted = await edit(account.id, { username: "ali", password: "yeterince-uzun" });
  expect((await granted.json()).account).toMatchObject({ username: "ali", hasLogin: true });
  // Renaming somebody who can sign in needs no new password.
  expect((await edit(account.id, { username: "alican" })).status).toBe(200);
  expect((await edit(account.id, { username: null })).status).toBe(400);
  expect((await listAccounts()).find((each) => each.id === account.id)?.hasLogin).toBe(true);
});

test("a store that cannot be opened is not described to whoever asked", async () => {
  writeFileSync(path.join(directory, "fieldmanager-auth.db"), "bu bir veritabanı değil, yalnızca metin");
  const answer = await login(
    request("/api/auth/login", "POST", JSON.stringify({ username: "biri", password: "yanlis-parola" }))
  );
  expect(answer.status).toBe(500);
  const { error } = (await answer.json()) as { error: string };
  expect(error).not.toContain(directory);
  expect(error).not.toContain("fieldmanager-auth.db");
});
