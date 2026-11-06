import { afterEach, beforeEach, expect, test } from "bun:test";

import { sanitizeMessages } from "@/lib/ai";
import { AiProviderError, askProvider, readProviderConfig } from "@/lib/server/ai-providers";

/**
 * The Ollama adapter against a stand-in server. The options it sends are the
 * point: each one is there because leaving it out fails without an error.
 */

const environment = { ...process.env };

interface Seen {
  url: string;
  authorization: string | null;
  body: Record<string, unknown> & {
    options: Record<string, number>;
    messages: { role: string; content: string }[];
  };
}

let seen: Seen | null = null;
let reply: () => Response;
let server: ReturnType<typeof Bun.serve>;

beforeEach(() => {
  seen = null;
  reply = () => Response.json({ message: { role: "assistant", content: "  Sulayın.  " } });
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      seen = {
        url: new URL(request.url).pathname,
        authorization: request.headers.get("authorization"),
        body: (await request.json()) as Seen["body"],
      };
      return reply();
    },
  });
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("FIELDMANAGER_AI_")) delete process.env[key];
  }
});

afterEach(() => {
  server.stop(true);
  process.env = { ...environment };
});

function ask(baseUrl = server.url.origin) {
  return askProvider("ollama", {
    apiKey: "",
    model: "tiny:1b",
    baseUrl,
    system: "Farm context",
    messages: sanitizeMessages([{ role: "user", content: "Ne zaman sulayayım?" }]),
  });
}

test("ollama needs a model and no key", () => {
  process.env.FIELDMANAGER_AI_PROVIDER = "ollama";
  expect(readProviderConfig()).toBeNull();
  process.env.FIELDMANAGER_AI_MODEL = "tiny:1b";
  expect(readProviderConfig()).toEqual({
    provider: "ollama",
    apiKey: "",
    model: "tiny:1b",
    baseUrl: "http://127.0.0.1:11434",
  });
});

test("the address comes from the environment, without a trailing slash", () => {
  process.env.FIELDMANAGER_AI_PROVIDER = "ollama";
  process.env.FIELDMANAGER_AI_MODEL = "tiny:1b";
  process.env.FIELDMANAGER_AI_BASE_URL = "http://10.0.0.5:11434/";
  expect(readProviderConfig()?.baseUrl).toBe("http://10.0.0.5:11434");
});

test("the hosted vendors still need their key", () => {
  process.env.FIELDMANAGER_AI_MODEL = "some-model";
  for (const provider of ["anthropic", "openai", "gemini"]) {
    process.env.FIELDMANAGER_AI_PROVIDER = provider;
    expect(readProviderConfig()).toBeNull();
  }
  process.env.FIELDMANAGER_AI_API_KEY = "a-key";
  expect(readProviderConfig()?.provider).toBe("gemini");
});

test("an unknown provider is not configured", () => {
  process.env.FIELDMANAGER_AI_PROVIDER = "llamafarm";
  process.env.FIELDMANAGER_AI_MODEL = "tiny:1b";
  expect(readProviderConfig()).toBeNull();
});

test("the request is one whole answer, with the system prompt leading", async () => {
  expect(await ask()).toBe("Sulayın.");
  expect(seen?.url).toBe("/api/chat");
  expect(seen?.authorization).toBeNull();
  expect(seen?.body.model).toBe("tiny:1b");
  expect(seen?.body.stream).toBe(false);
  expect(seen?.body.messages).toEqual([
    { role: "system", content: "Farm context" },
    { role: "user", content: "Ne zaman sulayayım?" },
  ]);
});

test("the window is set, because past the default the prompt is cut silently", async () => {
  await ask();
  expect(seen?.body.options.num_ctx).toBeGreaterThanOrEqual(8192);
  expect(seen?.body.options.num_predict).toBeGreaterThan(0);
});

test("thinking is off, because on a CPU it costs minutes per answer", async () => {
  await ask();
  expect(seen?.body.think).toBe(false);
});

test("an empty answer is an error rather than a blank bubble", async () => {
  reply = () => Response.json({ message: { role: "assistant", content: "   " } });
  await expect(ask()).rejects.toMatchObject({ status: 502 });
});

test("an error body is logged, never handed back: it can quote the farm", async () => {
  reply = () => Response.json({ error: "model 'tiny:1b' not found: Farm context" }, { status: 404 });
  const failure = await ask().catch((error) => error);
  expect(failure).toBeInstanceOf(AiProviderError);
  expect(failure.status).toBe(502);
  expect(failure.message).not.toContain("Farm context");
});

test("a server that is not running is a 502, not a crash", async () => {
  const stopped = Bun.serve({ port: 0, fetch: () => new Response("") });
  const address = stopped.url.origin;
  stopped.stop(true);
  await expect(ask(address)).rejects.toMatchObject({ status: 502 });
});
