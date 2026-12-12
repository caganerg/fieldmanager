import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { POST as ask } from "@/app/api/ai/route";
import { emptyData } from "@/lib/field-data";
import { forgetModelLists } from "@/lib/server/ai-providers";
import { authenticate, createAccount, createSession } from "@/lib/server/auth-store";
import { saveData } from "@/lib/server/data-store";
import { SESSION_COOKIE } from "@/lib/server/session";

/**
 * The assistant may propose records, and only to somebody who could save them.
 * A stand-in Ollama server answers with a draft block and keeps the system
 * prompt it was sent, so both halves can be seen: what the model was told, and
 * what reached the browser.
 */

let directory: string;
let server: ReturnType<typeof Bun.serve>;
let prompts: string[];
let address = 0;
const environment = { ...process.env };

const REPLY =
  'Sulama taslağını hazırladım; formda kontrol edip kaydedin.\n\n```record-draft\n{"kind":"irrigation","fieldId":"f1","date":"2026-12-11","waterM3":250}\n```';

const square: [number, number][] = [
  [38.72, 35.48],
  [38.721, 35.48],
  [38.721, 35.482],
];

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-ai-drafts-"));
  process.env.FIELDMANAGER_DATA_DIR = directory;
  delete process.env.FIELDMANAGER_ADMIN_PASSWORD;
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("FIELDMANAGER_AI_")) delete process.env[key];
  }
  forgetModelLists();
  prompts = [];
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as { messages: { role: string; content: string }[] };
      prompts.push(body.messages.find((message) => message.role === "system")?.content ?? "");
      return Response.json({ message: { role: "assistant", content: REPLY } });
    },
  });
  process.env.FIELDMANAGER_AI_PROVIDER = "ollama";
  process.env.FIELDMANAGER_AI_MODEL = "small:1b";
  process.env.FIELDMANAGER_AI_BASE_URL = server.url.origin;
  await saveData({ ...emptyData(), fields: [{ id: "f1", name: "Kuzey", coordinates: square }] }, 0);
});

afterEach(() => {
  server.stop(true);
  process.env = { ...environment };
  rmSync(directory, { recursive: true, force: true });
});

async function signIn(role: "admin" | "viewer"): Promise<string> {
  const admin = await authenticate("admin", "admin");
  if (!admin) throw new Error("the seeded administrator could not sign in");
  if (role === "admin") return `${SESSION_COOKIE}=${(await createSession(admin.id)).token}`;
  const created = await createAccount({
    name: "Okuyan",
    role: "viewer",
    username: "okuyan",
    password: "okuyan-parolasi-1",
  });
  if (!created.ok) throw new Error(created.error);
  return `${SESSION_COOKIE}=${(await createSession(created.value.id)).token}`;
}

function question(cookie: string) {
  address += 1;
  return new NextRequest("http://localhost/api/ai", {
    method: "POST",
    headers: {
      "x-forwarded-for": `10.2.0.${address}`,
      "content-type": "application/json",
      cookie,
    },
    body: JSON.stringify({
      topic: "general",
      fieldId: "",
      today: "2026-12-12",
      messages: [{ role: "user", content: "Dün kuzeyi 250 m³ suladık, kaydet." }],
    }),
  });
}

test("an editor is told how to draft and gets the draft beside the text", async () => {
  const response = await ask(question(await signIn("admin")));
  expect(response.status).toBe(200);
  const body = await response.json();

  expect(prompts[0]).toContain("DRAFTING RECORDS");
  // The browser's day, not the server's.
  expect(prompts[0]).toContain("Today is 2026-12-12.");
  expect(prompts[0]).toContain("- f1: Kuzey");

  expect(body.reply).toBe("Sulama taslağını hazırladım; formda kontrol edip kaydedin.");
  expect(body.drafts).toEqual([
    {
      kind: "irrigation",
      fieldId: "f1",
      fieldName: "Kuzey",
      date: "2026-12-11",
      areaSqm: 0,
      waterM3: 250,
      method: null,
      nextDate: "",
    },
  ]);
});

test("a viewer is not offered drafts, and never sees a block as text", async () => {
  const response = await ask(question(await signIn("viewer")));
  expect(response.status).toBe(200);
  const body = await response.json();

  expect(prompts[0]).not.toContain("DRAFTING RECORDS");
  expect(body.drafts).toEqual([]);
  expect(body.reply).not.toContain("record-draft");
});
