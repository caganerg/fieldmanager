import { afterEach, beforeEach, expect, test } from "bun:test";

import { sanitizeMessages, type AiEffort } from "@/lib/ai";
import {
  AiProviderError,
  askProvider,
  CANCELLED_STATUS,
  forgetModelLists,
  listModels,
  readBackends,
  resolveSelection,
} from "@/lib/server/ai-providers";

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
let reply: (body: Seen["body"] | null, path: string) => Response;
let calls: Seen[] = [];
let server: ReturnType<typeof Bun.serve>;

beforeEach(() => {
  seen = null;
  calls = [];
  forgetModelLists();
  reply = () => Response.json({ message: { role: "assistant", content: "  Sulayın.  " } });
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      const body = request.method === "POST" ? ((await request.json()) as Seen["body"]) : null;
      seen = { url: path, authorization: request.headers.get("authorization"), body: body! };
      if (body) calls.push(seen);
      return reply(body, path);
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

function askWith(effort: AiEffort, baseUrl = server.url.origin) {
  return askProvider("ollama", {
    apiKey: "",
    model: "tiny:1b",
    baseUrl,
    system: "Farm context",
    messages: sanitizeMessages([{ role: "user", content: "Ne zaman sulayayım?" }]),
    effort,
  });
}

async function ask(baseUrl = server.url.origin) {
  return (await askWith("default", baseUrl)).text;
}

test("ollama needs no key, and its model is the default only when it is the provider", () => {
  process.env.FIELDMANAGER_AI_PROVIDER = "ollama";
  expect(readBackends()).toEqual({
    hosted: null,
    ollama: { baseUrl: "http://127.0.0.1:11434", model: "" },
  });
  process.env.FIELDMANAGER_AI_MODEL = "tiny:1b";
  expect(readBackends().ollama).toEqual({ baseUrl: "http://127.0.0.1:11434", model: "tiny:1b" });
});

test("the address comes from the environment, without a trailing slash", () => {
  process.env.FIELDMANAGER_AI_PROVIDER = "ollama";
  process.env.FIELDMANAGER_AI_BASE_URL = "http://10.0.0.5:11434/";
  expect(readBackends().ollama?.baseUrl).toBe("http://10.0.0.5:11434");
});

test("the hosted vendors still need their key", () => {
  process.env.FIELDMANAGER_AI_MODEL = "some-model";
  for (const provider of ["anthropic", "openai", "gemini"]) {
    process.env.FIELDMANAGER_AI_PROVIDER = provider;
    expect(readBackends()).toEqual({ hosted: null, ollama: null });
  }
  process.env.FIELDMANAGER_AI_API_KEY = "a-key";
  expect(readBackends().hosted).toEqual({ provider: "gemini", apiKey: "a-key", model: "some-model" });
});

test("an address beside a hosted vendor turns Ollama on as well", () => {
  process.env.FIELDMANAGER_AI_PROVIDER = "anthropic";
  process.env.FIELDMANAGER_AI_API_KEY = "a-key";
  process.env.FIELDMANAGER_AI_MODEL = "claude-x";
  process.env.FIELDMANAGER_AI_BASE_URL = "http://10.0.0.5:11434";
  const backends = readBackends();
  expect(backends.hosted?.provider).toBe("anthropic");
  // The model names the hosted vendor's default, not Ollama's.
  expect(backends.ollama).toEqual({ baseUrl: "http://10.0.0.5:11434", model: "" });
});

test("an unknown provider is not configured", () => {
  process.env.FIELDMANAGER_AI_PROVIDER = "llamafarm";
  process.env.FIELDMANAGER_AI_MODEL = "tiny:1b";
  expect(readBackends()).toEqual({ hosted: null, ollama: null });
});

test("a stored choice wins only while its provider is configured", () => {
  const both = {
    hosted: { provider: "anthropic" as const, apiKey: "k", model: "claude-x" },
    ollama: { baseUrl: "http://x", model: "" },
  };
  expect(resolveSelection(both, null)).toEqual({
    selection: { provider: "anthropic", model: "claude-x", effort: "default" },
    chosen: false,
  });
  expect(resolveSelection(both, { provider: "ollama", model: "tiny:1b", effort: "high" })).toEqual({
    selection: { provider: "ollama", model: "tiny:1b", effort: "high" },
    chosen: true,
  });
  // Ollama taken out of the environment: the default answers, with the effort.
  expect(
    resolveSelection({ ...both, ollama: null }, { provider: "ollama", model: "tiny:1b", effort: "low" })
  ).toEqual({ selection: { provider: "anthropic", model: "claude-x", effort: "low" }, chosen: false });
  // Nothing configured with a model, and nothing chosen: no assistant.
  expect(resolveSelection({ hosted: null, ollama: { baseUrl: "http://x", model: "" } }, null)).toBeNull();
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

test("thinking is off by default, because on a CPU it costs minutes per answer", async () => {
  await ask();
  expect(seen?.body.think).toBe(false);
});

test("a chosen effort is sent as Ollama's thinking level", async () => {
  const answer = await askWith("high");
  expect(seen?.body.think).toBe("high");
  expect(answer).toEqual({ text: "Sulayın.", effortIgnored: false });
});

test("with an effort, thinking gets room, and running out of it says what to do", async () => {
  reply = () =>
    Response.json({
      message: { role: "assistant", content: "", thinking: "Önce toprağa bakalım…" },
      done_reason: "length",
    });
  const failure = await askWith("low").catch((error) => error);
  expect(seen?.body.options.num_predict).toBeGreaterThan(2048);
  expect(failure).toBeInstanceOf(AiProviderError);
  expect(failure.message).toContain("daha düşük bir efor");
});

test("a model that refuses the effort is asked again without it, and says so", async () => {
  reply = (body) =>
    body?.think === false
      ? Response.json({ message: { role: "assistant", content: "Sulayın." } })
      : Response.json({ error: "think value not supported" }, { status: 400 });
  expect(await askWith("medium")).toEqual({ text: "Sulayın.", effortIgnored: true });
  expect(calls.map((call) => call.body.think)).toEqual(["medium", false]);
});

test("a refusal without an effort is not retried", async () => {
  reply = () => Response.json({ error: "bad" }, { status: 400 });
  await expect(ask()).rejects.toMatchObject({ status: 502, rejected: true });
  expect(calls).toHaveLength(1);
});

test("a vendor too busy to answer is asked once more, and only once", async () => {
  reply = () =>
    calls.length === 1
      ? new Response("overloaded", { status: 503 })
      : Response.json({ message: { role: "assistant", content: "Sulayın." } });
  expect(await ask()).toBe("Sulayın.");
  expect(calls).toHaveLength(2);

  calls = [];
  reply = () => new Response("overloaded", { status: 503 });
  await expect(ask()).rejects.toMatchObject({ status: 503, rejected: false });
  expect(calls).toHaveLength(2);
});

test("a quota that has run out is not asked again", async () => {
  reply = () => new Response("quota", { status: 429 });
  await expect(ask()).rejects.toMatchObject({ status: 429 });
  expect(calls).toHaveLength(1);
});

test("a cancelled question stops the call, and is not asked again without the effort", async () => {
  // Answers only after a long while, like a model thinking on a CPU.
  reply = () => new Response(new ReadableStream({ start() {} }), { status: 200 });
  const controller = new AbortController();
  const pending = askProvider("ollama", {
    apiKey: "",
    model: "tiny:1b",
    baseUrl: server.url.origin,
    system: "Farm context",
    messages: sanitizeMessages([{ role: "user", content: "Ne zaman sulayayım?" }]),
    effort: "high",
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 50);
  await expect(pending).rejects.toMatchObject({ status: CANCELLED_STATUS });
  expect(calls).toHaveLength(1);
});

test("the models are what the Ollama server lists, asked once for a while", async () => {
  process.env.FIELDMANAGER_AI_BASE_URL = server.url.origin;
  let asked = 0;
  reply = (_body, path) => {
    if (path !== "/api/tags") return new Response("", { status: 404 });
    asked += 1;
    return Response.json({ models: [{ name: "qwen3:4b" }, { name: "gemma3:1b" }, { other: 1 }] });
  };
  expect(await listModels(readBackends(), "ollama")).toEqual(["gemma3:1b", "qwen3:4b"]);
  expect(await listModels(readBackends(), "ollama")).toEqual(["gemma3:1b", "qwen3:4b"]);
  expect(asked).toBe(1);
});

test("a provider the environment does not name cannot be listed", async () => {
  await expect(listModels(readBackends(), "anthropic")).rejects.toMatchObject({ status: 503 });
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

/** The two vendors that go over plain HTTP, whose addresses are not configurable. */
async function askHosted(
  provider: "openai" | "gemini",
  answer: (body: Record<string, unknown>) => Response,
  effort: AiEffort = "default"
) {
  const sent: Record<string, unknown>[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    sent.push(body);
    return answer(body);
  }) as unknown as typeof fetch;
  try {
    const result = await askProvider(provider, {
      apiKey: "a-key",
      model: "some-model",
      baseUrl: "",
      system: "Farm context",
      messages: sanitizeMessages([{ role: "user", content: "Ne zaman sulayayım?" }]),
      effort,
    }).catch((error: AiProviderError) => error);
    return { result, sent };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const openAiSays = (content: string | null, finish_reason = "stop") =>
  Response.json({ choices: [{ message: { content }, finish_reason }] });
const geminiSays = (parts: unknown[], finishReason = "STOP") =>
  Response.json({ candidates: [{ content: { parts }, finishReason }] });

test("every question to a hosted vendor carries a cap, with room for unasked thinking", async () => {
  const openAi = await askHosted("openai", () => openAiSays("Sulayın."));
  expect(openAi.result).toEqual({ text: "Sulayın.", effortIgnored: false });
  expect(openAi.sent[0].max_completion_tokens).toBe(16_000);

  const gemini = await askHosted("gemini", () => geminiSays([{ text: "Sulayın." }]), "low");
  expect(gemini.sent[0].generationConfig).toEqual({
    maxOutputTokens: 16_000,
    thinkingConfig: { thinkingLevel: "low" },
  });
});

test("a model that refuses the cap is asked again without it, and keeps its effort", async () => {
  const openAi = await askHosted(
    "openai",
    (body) =>
      "max_completion_tokens" in body
        ? Response.json({ error: { message: "max_completion_tokens is too large" } }, { status: 400 })
        : openAiSays("Sulayın."),
    "low"
  );
  expect(openAi.result).toEqual({ text: "Sulayın.", effortIgnored: false });
  expect(openAi.sent.map((body) => body.reasoning_effort)).toEqual(["low", "low"]);

  const gemini = await askHosted("gemini", (body) =>
    "generationConfig" in body
      ? Response.json({ error: { message: "generation_config.max_output_tokens" } }, { status: 400 })
      : geminiSays([{ text: "Sulayın." }])
  );
  expect(gemini.result).toEqual({ text: "Sulayın.", effortIgnored: false });
  expect(gemini.sent).toHaveLength(2);
  expect(gemini.sent[1]).not.toHaveProperty("generationConfig");
});

test("another refusal is not asked again without the cap", async () => {
  const { result, sent } = await askHosted("openai", () =>
    Response.json({ error: { message: "bad request: Farm context" } }, { status: 400 })
  );
  expect(result).toBeInstanceOf(AiProviderError);
  expect((result as AiProviderError).message).not.toContain("Farm context");
  expect(sent).toHaveLength(1);
});

test("thoughts are not the answer, and running out while thinking says so", async () => {
  const both = await askHosted("gemini", () =>
    geminiSays([{ text: "Önce toprağa bakalım", thought: true }, { text: "Sulayın." }])
  );
  expect(both.result).toMatchObject({ text: "Sulayın." });

  const cut = [
    await askHosted("gemini", () => geminiSays([{ text: "Önce…", thought: true }], "MAX_TOKENS")),
    await askHosted("openai", () => openAiSays(null, "length")),
  ];
  for (const { result } of cut) {
    expect((result as AiProviderError).message).toContain("yanıt sınırına ulaştı");
  }
});
