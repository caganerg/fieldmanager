import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { POST as ask } from "@/app/api/ai/route";
import { GET as models } from "@/app/api/ai/models/route";
import { GET as readSettings, PUT as writeSettings } from "@/app/api/ai/settings/route";
import { forgetModelLists } from "@/lib/server/ai-providers";
import { authenticate, createAccount, createSession } from "@/lib/server/auth-store";
import { SESSION_COOKIE } from "@/lib/server/session";

/**
 * Who may choose the assistant's model, and that what was chosen is what the
 * next question goes to. A stand-in Ollama server lists two models and answers
 * with the name of the one it was asked.
 */

let directory: string;
let server: ReturnType<typeof Bun.serve>;
let asked: { model: string; think: unknown }[];
let address = 0;
const environment = { ...process.env };

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-ai-settings-"));
  process.env.FIELDMANAGER_DATA_DIR = directory;
  delete process.env.FIELDMANAGER_ADMIN_PASSWORD;
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("FIELDMANAGER_AI_")) delete process.env[key];
  }
  forgetModelLists();
  asked = [];
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/api/tags") {
        return Response.json({ models: [{ name: "small:1b" }, { name: "large:8b" }] });
      }
      const body = (await request.json()) as { model: string; think: unknown };
      asked.push({ model: body.model, think: body.think });
      return Response.json({ message: { role: "assistant", content: `${body.model} yanıtladı` } });
    },
  });
  process.env.FIELDMANAGER_AI_PROVIDER = "ollama";
  process.env.FIELDMANAGER_AI_MODEL = "small:1b";
  process.env.FIELDMANAGER_AI_BASE_URL = server.url.origin;
});

afterEach(() => {
  server.stop(true);
  process.env = { ...environment };
  rmSync(directory, { recursive: true, force: true });
});

async function admin(): Promise<string> {
  const account = await authenticate("admin", "admin");
  if (!account) throw new Error("the seeded administrator could not sign in");
  return `${SESSION_COOKIE}=${(await createSession(account.id)).token}`;
}

async function viewer(): Promise<string> {
  await admin(); // seeds the store
  const created = await createAccount({
    name: "Okuyan",
    role: "viewer",
    username: "okuyan",
    password: "okuyan-parolasi-1",
  });
  if (!created.ok) throw new Error(created.error);
  return `${SESSION_COOKIE}=${(await createSession(created.value.id)).token}`;
}

function request(url: string, cookie: string, method = "GET", body?: unknown) {
  address += 1;
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: {
      "x-forwarded-for": `10.1.0.${address}`,
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const question = {
  topic: "general",
  fieldId: "",
  messages: [{ role: "user", content: "Merhaba" }],
};

test("a guest learns nothing about the assistant", async () => {
  expect((await readSettings(request("/api/ai/settings", ""))).status).toBe(401);
  expect((await models(request("/api/ai/models", ""))).status).toBe(401);
});

test("anyone signed in sees who answers; only an administrator may change it", async () => {
  const cookie = await viewer();
  const settings = await readSettings(request("/api/ai/settings", cookie));
  expect(await settings.json()).toEqual({
    active: { provider: "ollama", model: "small:1b", effort: "default" },
    chosen: false,
    providers: ["ollama"],
  });

  expect((await models(request("/api/ai/models", cookie))).status).toBe(403);
  const refused = await writeSettings(
    request("/api/ai/settings", cookie, "PUT", { provider: "ollama", model: "large:8b", effort: "high" })
  );
  expect(refused.status).toBe(403);
});

test("an administrator picks from what the provider lists, and the next question goes there", async () => {
  const cookie = await admin();
  const listed = await models(request("/api/ai/models", cookie));
  expect(await listed.json()).toEqual({
    groups: [{ provider: "ollama", models: ["large:8b", "small:1b"] }],
  });

  const saved = await writeSettings(
    request("/api/ai/settings", cookie, "PUT", { provider: "ollama", model: "large:8b", effort: "low" })
  );
  expect(saved.status).toBe(200);
  expect((await saved.json()).active).toEqual({ provider: "ollama", model: "large:8b", effort: "low" });

  const answer = await ask(request("/api/ai", cookie, "POST", question));
  expect(await answer.json()).toMatchObject({
    reply: "large:8b yanıtladı",
    model: "large:8b",
    effort: "low",
    effortIgnored: false,
  });
  expect(asked).toEqual([{ model: "large:8b", think: "low" }]);
});

test("a model the provider does not list cannot be chosen", async () => {
  const cookie = await admin();
  for (const body of [
    { provider: "ollama", model: "not-pulled:70b", effort: "default" },
    { provider: "anthropic", model: "claude-x", effort: "default" },
    { provider: "ollama", model: "large:8b", effort: "extreme" },
  ]) {
    expect((await writeSettings(request("/api/ai/settings", cookie, "PUT", body))).status).toBe(400);
  }
  const settings = await (await readSettings(request("/api/ai/settings", cookie))).json();
  expect(settings.chosen).toBe(false);
});

test("going back to the server default keeps the effort", async () => {
  const cookie = await admin();
  await writeSettings(
    request("/api/ai/settings", cookie, "PUT", { provider: "ollama", model: "large:8b", effort: "high" })
  );
  const reset = await writeSettings(
    request("/api/ai/settings", cookie, "PUT", { provider: null, model: "", effort: "high" })
  );
  expect(await reset.json()).toEqual({
    active: { provider: "ollama", model: "small:1b", effort: "high" },
    chosen: false,
    providers: ["ollama"],
  });
});

test("settings that cannot be read or stored are a plain 500, not a crash", async () => {
  const cookie = await admin();
  writeFileSync(path.join(directory, "fieldmanager.db"), "bu bir veritabanı değil, yalnızca metin");
  const answers = [
    await readSettings(request("/api/ai/settings", cookie)),
    await writeSettings(request("/api/ai/settings", cookie, "PUT", { provider: null, effort: "low" })),
  ];
  for (const answer of answers) {
    expect(answer.status).toBe(500);
    expect((await answer.json()).error).not.toContain(directory);
  }
});
