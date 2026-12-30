import Anthropic from "@anthropic-ai/sdk";

import {
  isAiEffort,
  isAiProvider,
  type AiEffort,
  type AiMessage,
  type AiProvider,
  type AiSelection,
} from "@/lib/ai";

/**
 * One function per vendor, all with the same signature.
 *
 * `@/lib/ai` already reduced the conversation to what all three accept, so what
 * is left here is the three places they disagree: where the system prompt goes,
 * what the assistant role is called, and where the text sits in the response.
 * Nothing above this file needs to know which one answered.
 *
 * Claude goes through the official SDK; the others go over plain HTTP. That
 * asymmetry is deliberate — writing the Anthropic call by hand when a maintained
 * SDK exists means reimplementing its retries and typed errors, while installing
 * more SDKs to send one POST each would cost more than it returns. Their REST
 * shapes are stable and small.
 */

const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";

export type HostedProvider = Exclude<AiProvider, "ollama">;

export interface HostedBackend {
  provider: HostedProvider;
  apiKey: string;
  /** `FIELDMANAGER_AI_MODEL`, or empty when an administrator is to choose. */
  model: string;
}

export interface OllamaBackend {
  baseUrl: string;
  model: string;
}

/**
 * What this installation can talk to: at most one hosted vendor and an Ollama
 * server, either, both or neither.
 *
 * Everything here comes from the server environment. An administrator may
 * choose among the models these offer, but not add a vendor, a key or an
 * address: that is what would let a client bill somebody else's account or
 * point the farm's records at a server of its own.
 *
 * The hosted vendor is `FIELDMANAGER_AI_PROVIDER` with its key. Ollama is on
 * when that provider is `ollama`, as it always was, or when
 * `FIELDMANAGER_AI_BASE_URL` names a server beside a hosted vendor.
 * `FIELDMANAGER_AI_MODEL` is the default for the provider it names; it stays
 * configuration rather than a constant in the source because model names are
 * the fastest-moving part of all these APIs.
 */
export interface AiBackends {
  hosted: HostedBackend | null;
  ollama: OllamaBackend | null;
}

export function readBackends(): AiBackends {
  const provider = (process.env.FIELDMANAGER_AI_PROVIDER || "").trim().toLowerCase();
  const apiKey = (process.env.FIELDMANAGER_AI_API_KEY || "").trim();
  const model = (process.env.FIELDMANAGER_AI_MODEL || "").trim();
  const baseUrl = (process.env.FIELDMANAGER_AI_BASE_URL || "").trim().replace(/\/+$/, "");

  const hosted =
    isAiProvider(provider) && provider !== "ollama" && apiKey !== ""
      ? { provider, apiKey, model }
      : null;
  // A local Ollama has no key to give.
  const ollama =
    provider === "ollama" || baseUrl !== ""
      ? { baseUrl: baseUrl || DEFAULT_OLLAMA_URL, model: provider === "ollama" ? model : "" }
      : null;
  return { hosted, ollama };
}

export function configuredProviders(backends: AiBackends): AiProvider[] {
  const providers: AiProvider[] = [];
  if (backends.hosted) providers.push(backends.hosted.provider);
  if (backends.ollama) providers.push("ollama");
  return providers;
}

/** What an administrator stored; see `resolveSelection`. */
export interface StoredAiChoice {
  provider: AiProvider | null;
  model: string;
  effort: AiEffort;
}

/** Reads a stored choice back, keeping only what still has a shape. */
export function parseStoredChoice(value: unknown): StoredAiChoice | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  return {
    provider: isAiProvider(source.provider) ? source.provider : null,
    model: typeof source.model === "string" ? source.model.slice(0, MAX_MODEL_NAME) : "",
    effort: isAiEffort(source.effort) ? source.effort : "default",
  };
}

export const MAX_MODEL_NAME = 200;

/**
 * The model the next question goes to. The stored choice wins while its
 * provider is still configured; one whose provider was taken out of the
 * environment falls back to the server default rather than failing, since the
 * operator who removed it has said what they want. The effort applies to
 * whichever model ends up answering.
 */
export function resolveSelection(
  backends: AiBackends,
  stored: StoredAiChoice | null
): { selection: AiSelection; chosen: boolean } | null {
  const effort = stored?.effort ?? "default";
  if (
    stored?.provider &&
    stored.model !== "" &&
    configuredProviders(backends).includes(stored.provider)
  ) {
    return { selection: { provider: stored.provider, model: stored.model, effort }, chosen: true };
  }
  if (backends.hosted && backends.hosted.model !== "") {
    return {
      selection: { provider: backends.hosted.provider, model: backends.hosted.model, effort },
      chosen: false,
    };
  }
  if (backends.ollama && backends.ollama.model !== "") {
    return { selection: { provider: "ollama", model: backends.ollama.model, effort }, chosen: false };
  }
  return null;
}

/** The key and the address a provider is reached with. Never leaves the server. */
function credentialsFor(
  backends: AiBackends,
  provider: AiProvider
): { apiKey: string; baseUrl: string } | null {
  if (provider === "ollama") {
    return backends.ollama ? { apiKey: "", baseUrl: backends.ollama.baseUrl } : null;
  }
  return backends.hosted?.provider === provider
    ? { apiKey: backends.hosted.apiKey, baseUrl: "" }
    : null;
}

export interface AiCall {
  apiKey: string;
  model: string;
  baseUrl: string;
  system: string;
  messages: AiMessage[];
  effort: AiEffort;
  /**
   * Aborted when whoever asked has stopped waiting: the person pressed stop,
   * or closed the page. Passed down to the vendor call so the model stops
   * too — on Ollama that is minutes of CPU, on a hosted vendor it is the bill.
   */
  signal?: AbortSignal;
}

/** Thrown when the question was cancelled; the route has nobody to answer. */
export const CANCELLED_STATUS = 499;

function cancelled(): never {
  throw new AiProviderError("Soru iptal edildi.", CANCELLED_STATUS);
}

/** Thrown with a status the route can map, and never carrying the key. */
export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /**
     * The vendor answered 400: it understood the request and refused part of
     * it. With an effort set, that part is usually the effort, which is why
     * `askProvider` tries once more without it.
     */
    readonly rejected = false,
    /** That 400 named the cap on the answer's length as the part it refused. */
    readonly capRefused = false
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

// A farm question answered into a chat bubble is a deliberately short output —
// the system prompt asks for a few sentences — so the ceiling is low on
// purpose. It is a cap, not a target: billing follows the tokens actually
// produced.
const MAX_ANSWER_TOKENS = 2048;

// With an effort asked for, the model thinks before it answers, and on the
// hosted vendors that thinking is counted against the same cap. 2048 would be
// spent before the first word of the answer.
//
// OpenAI and Gemini get this one whatever the effort: their models think without
// being asked, and nothing in the answer to a default request says which do.
const THINKING_ANSWER_TOKENS = 16_000;

// The parameter's name as OpenAI and as Gemini spell it, the latter also the way
// its errors do.
const CAP_PARAMETER = /max_(completion_|output_)?tokens|maxOutputTokens/i;

// Long enough for a thinking model on a real question, short enough that a
// wedged vendor does not hold a route handler open indefinitely. Doubled when
// an effort was asked for, which is a request to take longer. Not a minute: a
// model that thinks unasked took 55 seconds over a dosage question.
const TIMEOUT_MS = 90_000;

// A 503 is a vendor with too much on at the moment, and it is usually over by
// the next request. Asked once more after this; the Anthropic SDK does the same.
const OVERLOADED_RETRY_MS = 1_000;

function timeoutFor(effort: AiEffort): number {
  return effort === "default" ? TIMEOUT_MS : TIMEOUT_MS * 2;
}

// A local model may be running on a CPU, where reading the prompt alone takes a
// minute and the first question also loads it into memory. Thinking on a CPU
// takes minutes more: measured with a 4B model at the lowest level, four.
const OLLAMA_TIMEOUT_MS = 5 * 60_000;
const OLLAMA_THINKING_TIMEOUT_MS = 10 * 60_000;

// Ollama counts thinking against `num_predict` too, and a 4B model at the
// lowest level spent all of 2048 before writing a word of the answer. Lower
// than the hosted cap, because every token here is CPU time somebody waits on.
const OLLAMA_THINKING_TOKENS = 8192;

// Ollama's default window is far smaller than the model's, and past it the prompt
// is cut without an error: the model answers from what is left, and the farm's
// records are what is lost. The largest system prompt `ai-context` builds is about
// 2 700 tokens, so this leaves room for the conversation and the answer. It is a
// constant because a larger window costs memory on a machine doing other work.
const OLLAMA_CONTEXT_TOKENS = 8192;

// What the SDK path and the HTTP path both say, so a vendor's refusal reads the
// same whichever adapter met it.
const KEY_REFUSED = "Sağlayıcı tanımlı API anahtarını reddetti.";
const RATE_LIMITED = "Sağlayıcının istek sınırına ulaşıldı. Bir dakika sonra yeniden deneyin; sürerse günlük kota dolmuş olabilir.";
const UNKNOWN_MODEL = "Sağlayıcı seçilen modeli tanımıyor.";
const UNREACHABLE = "Sağlayıcıya ulaşılamadı.";
const TIMED_OUT = "Model zamanında yanıt vermedi. Yeniden deneyin veya soruyu daraltın.";
const OVERLOADED = "Sağlayıcı şu an yoğun. Biraz sonra yeniden deneyin.";
const RAN_OUT = "Model yanıta geçmeden yanıt sınırına ulaştı; daha düşük bir efor deneyin veya soruyu daraltın.";

/** `ranOut` when the cap was reached before a word of the answer was written. */
function emptyAnswer(ranOut = false): never {
  throw new AiProviderError(ranOut ? RAN_OUT : "Sağlayıcı boş yanıt döndürdü.", 502);
}

/**
 * Asks with a cap on the answer, and without one if that is what was refused.
 *
 * The cap is what keeps one question from running up a bill. A model that turns
 * this one down has a lower limit of its own, which then does the same.
 */
async function withCap<T>(ask: (cap: number | undefined) => Promise<T>): Promise<T> {
  try {
    return await ask(THINKING_ANSWER_TOKENS);
  } catch (error) {
    if (error instanceof AiProviderError && error.capRefused) return ask(undefined);
    throw error;
  }
}

async function callAnthropic({
  apiKey,
  model,
  system,
  messages,
  effort,
  signal,
}: AiCall): Promise<string> {
  const client = new Anthropic({ apiKey, timeout: timeoutFor(effort), maxRetries: 1 });

  try {
    // `thinking` is deliberately not set. The model is chosen at run time, so
    // this code cannot know which family it is talking to, and the parameter is
    // rejected outright by some and required in an older shape by others.
    // Omitting it lets each model apply its own default — which on the current
    // ones is adaptive thinking anyway. Depth is `output_config.effort`, sent
    // only when one was chosen; a model without it answers 400 and is asked
    // again without.
    const response = await client.messages.create({
      model,
      max_tokens: effort === "default" ? MAX_ANSWER_TOKENS : THINKING_ANSWER_TOKENS,
      ...(effort === "default" ? {} : { output_config: { effort } }),
      system,
      messages: messages.map((message) => ({ role: message.role, content: message.content })),
    }, { signal });

    // `content` is a union of block types; only the text blocks are the answer.
    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("")
      .trim();

    if (response.stop_reason === "refusal") {
      throw new AiProviderError("Model bu soruyu yanıtlamayı reddetti.", 422);
    }
    return text === "" ? emptyAnswer(response.stop_reason === "max_tokens") : text;
  } catch (error) {
    if (error instanceof AiProviderError) throw error;
    if (error instanceof Anthropic.APIUserAbortError || signal?.aborted) cancelled();
    // For the operator, as for the vendors spoken to over HTTP; see `requestJson`.
    console.error("Anthropic request failed:", String(error).slice(0, 500));
    // Most specific first: an operator whose key is wrong needs a different
    // message from a farm that has simply asked too much this minute.
    if (error instanceof Anthropic.AuthenticationError) {
      throw new AiProviderError(KEY_REFUSED, 502);
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new AiProviderError(RATE_LIMITED, 429);
    }
    if (error instanceof Anthropic.NotFoundError) {
      throw new AiProviderError(UNKNOWN_MODEL, 502);
    }
    if (error instanceof Anthropic.BadRequestError) {
      throw new AiProviderError("Sağlayıcı isteği reddetti (400).", 502, true);
    }
    if (error instanceof Anthropic.APIError) {
      throw new AiProviderError(`Sağlayıcı hata döndürdü (${error.status}).`, 502);
    }
    throw new AiProviderError(UNREACHABLE, 502);
  }
}

/**
 * Shared plumbing for the HTTP vendors: the timeout, and turning a non-2xx
 * into the same error the SDK path produces. The response body is logged rather
 * than returned — it can quote the request, and the request holds the farm's
 * records.
 */
async function requestJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  label: string,
  timeoutMs = TIMEOUT_MS,
  cancel?: AbortSignal
) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const send = () =>
    fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Closing the connection is how Ollama learns to stop generating.
      signal: cancel ? AbortSignal.any([timeout, cancel]) : timeout,
    });
  let response: Response;
  try {
    response = await send();
    if (response.status === 503) {
      await response.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, OVERLOADED_RETRY_MS));
      // Rejects at once if the question was stopped during the wait.
      response = await send();
    }
  } catch {
    if (cancel?.aborted) cancelled();
    throw new AiProviderError(timeout.aborted ? TIMED_OUT : UNREACHABLE, 502);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error(`${label} request failed (${response.status}):`, detail.slice(0, 500));
    if (response.status === 401 || response.status === 403) {
      throw new AiProviderError(KEY_REFUSED, 502);
    }
    if (response.status === 429) {
      throw new AiProviderError(RATE_LIMITED, 429);
    }
    if (response.status === 404) {
      throw new AiProviderError(UNKNOWN_MODEL, 502);
    }
    if (response.status === 503) {
      throw new AiProviderError(OVERLOADED, 503);
    }
    throw new AiProviderError(
      `Sağlayıcı hata döndürdü (${response.status}).`,
      502,
      response.status === 400,
      response.status === 400 && CAP_PARAMETER.test(detail)
    );
  }

  return response.json().catch(() => {
    if (cancel?.aborted) cancelled();
    if (timeout.aborted) throw new AiProviderError(TIMED_OUT, 502);
    throw new AiProviderError("Sağlayıcı geçersiz yanıt döndürdü.", 502);
  });
}

async function callOpenAi({ apiKey, model, system, messages, effort, signal }: AiCall): Promise<string> {
  // OpenAI is the one of the three that takes the system prompt as a leading
  // message rather than its own parameter.
  const payload = {
    model,
    messages: [
      { role: "system", content: system },
      ...messages.map((message) => ({ role: message.role, content: message.content })),
    ],
    ...(effort === "default" ? {} : { reasoning_effort: effort }),
  };

  const data = (await withCap((cap) =>
    requestJson(
      "https://api.openai.com/v1/chat/completions",
      { Authorization: `Bearer ${apiKey}` },
      { ...payload, max_completion_tokens: cap },
      "OpenAI",
      timeoutFor(effort),
      signal
    )
  )) as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] };

  const choice = data.choices?.[0];
  const text = choice?.message?.content;
  return typeof text === "string" && text.trim() !== ""
    ? text.trim()
    : emptyAnswer(choice?.finish_reason === "length");
}

async function callGemini({ apiKey, model, system, messages, effort, signal }: AiCall): Promise<string> {
  const payload = {
    systemInstruction: { parts: [{ text: system }] },
    // Gemini calls the assistant role "model"; this is the rename `@/lib/ai`
    // says belongs in the adapter.
    contents: messages.map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    })),
  };
  // `thinkingLevel` is the newer models' spelling; the older ones take a
  // token budget instead and answer 400, which is then asked again without.
  const thinking = effort === "default" ? undefined : { thinkingConfig: { thinkingLevel: effort } };

  // The key goes in a header rather than the query string the Gemini docs
  // reach for first: a URL travels into proxy logs and error reports, which is
  // exactly how the weather key used to leak before it was moved server-side.
  const data = (await withCap((cap) =>
    requestJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { "x-goog-api-key": apiKey },
      {
        ...payload,
        // Left out, rather than sent empty, when there is nothing to configure.
        ...((cap || thinking) && { generationConfig: { maxOutputTokens: cap, ...thinking } }),
      },
      "Gemini",
      timeoutFor(effort),
      signal
    )
  )) as {
    candidates?: {
      content?: { parts?: { text?: unknown; thought?: unknown }[] };
      finishReason?: unknown;
    }[];
  };

  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts || [])
    // A part marked as a thought is not the answer, whatever it says.
    .map((part) => (typeof part.text === "string" && part.thought !== true ? part.text : ""))
    .join("")
    .trim();

  return text === "" ? emptyAnswer(candidate?.finishReason === "MAX_TOKENS") : text;
}

async function callOllama({ baseUrl, model, system, messages, effort, signal }: AiCall): Promise<string> {
  const payload = {
    model,
    stream: false,
    // Off unless an effort was chosen. Left on, a thinking model on a CPU spends
    // minutes before its first word of a chat-bubble answer, so the default is
    // the measured one. A level is what Ollama takes for the models that have
    // levels; one that only knows on and off answers 400 and is asked again
    // with thinking off, which the screen then says.
    think: effort === "default" ? false : effort,
    options: {
      num_ctx: OLLAMA_CONTEXT_TOKENS,
      num_predict: effort === "default" ? MAX_ANSWER_TOKENS : OLLAMA_THINKING_TOKENS,
    },
    messages: [
      { role: "system", content: system },
      ...messages.map((message) => ({ role: message.role, content: message.content })),
    ],
  };

  const data = (await requestJson(
    `${baseUrl}/api/chat`,
    {},
    payload,
    "Ollama",
    effort === "default" ? OLLAMA_TIMEOUT_MS : OLLAMA_THINKING_TIMEOUT_MS,
    signal
  )) as { message?: { content?: unknown; thinking?: unknown }; done_reason?: unknown };

  const text = data.message?.content;
  if (typeof text === "string" && text.trim() !== "") return text.trim();
  // Thought until the cap and never got to the answer: a lower effort is what
  // helps, and saying so beats a generic "empty answer".
  const thought = typeof data.message?.thinking === "string" && data.message.thinking !== "";
  if (data.done_reason === "length" || thought) {
    throw new AiProviderError(
      "Model yanıta geçmeden düşünme sınırına ulaştı; daha düşük bir efor deneyin.",
      502
    );
  }
  return emptyAnswer();
}

const ADAPTERS: Record<AiProvider, (call: AiCall) => Promise<string>> = {
  anthropic: callAnthropic,
  openai: callOpenAi,
  gemini: callGemini,
  ollama: callOllama,
};

export interface ProviderAnswer {
  text: string;
  /** The effort was refused and the answer came without it. */
  effortIgnored: boolean;
}

/**
 * Asks once, and once more without the effort if the vendor refused the
 * request that carried one. The model is chosen at run time and the effort
 * parameter is the part of these APIs most likely to be refused by a model that
 * predates it, so a refusal costs the setting rather than the answer.
 */
export async function askProvider(provider: AiProvider, call: AiCall): Promise<ProviderAnswer> {
  try {
    return { text: await ADAPTERS[provider](call), effortIgnored: false };
  } catch (error) {
    if (
      !(error instanceof AiProviderError) ||
      !error.rejected ||
      call.effort === "default" ||
      call.signal?.aborted
    ) {
      throw error;
    }
    return { text: await ADAPTERS[provider]({ ...call, effort: "default" }), effortIgnored: true };
  }
}

/** Asks the provider a selection names, with what the environment holds for it. */
export function askSelection(
  backends: AiBackends,
  selection: AiSelection,
  prompt: { system: string; messages: AiMessage[]; signal?: AbortSignal }
): Promise<ProviderAnswer> {
  const credentials = credentialsFor(backends, selection.provider);
  if (!credentials) {
    return Promise.reject(new AiProviderError("Seçilen sağlayıcı bu sunucuda tanımlı değil.", 503));
  }
  return askProvider(selection.provider, {
    ...credentials,
    ...prompt,
    model: selection.model,
    effort: selection.effort,
  });
}

// ---------------------------------------------------------------------------
// Model lists

// Long enough that opening the menu twice does not ask the vendor twice, short
// enough that a model pulled into Ollama shows up while somebody is waiting.
const MODEL_LIST_TTL_MS = 5 * 60_000;
const MODEL_LIST_TIMEOUT_MS = 15_000;
const modelLists = new Map<string, { at: number; models: string[] }>();

// OpenAI lists every model on the account, most of which cannot hold a
// conversation. These are the families that plainly cannot; anything else is
// offered, since a new chat model should not have to wait for this list.
const OPENAI_NOT_CHAT =
  /(embedding|whisper|tts|dall-e|moderation|transcribe|realtime|audio|image|davinci|babbage|search)/i;

async function listAnthropic(apiKey: string): Promise<string[]> {
  const client = new Anthropic({ apiKey, timeout: MODEL_LIST_TIMEOUT_MS, maxRetries: 1 });
  const ids: string[] = [];
  try {
    for await (const model of client.models.list({ limit: 100 })) ids.push(model.id);
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      throw new AiProviderError(KEY_REFUSED, 502);
    }
    throw new AiProviderError("Sağlayıcının model listesi alınamadı.", 502);
  }
  // The API lists newest first, which is the order worth keeping.
  return ids;
}

async function listOpenAi(apiKey: string): Promise<string[]> {
  const data = (await requestJson(
    "https://api.openai.com/v1/models",
    { Authorization: `Bearer ${apiKey}` },
    undefined,
    "OpenAI",
    MODEL_LIST_TIMEOUT_MS
  )) as { data?: { id?: unknown }[] };
  return (data.data || [])
    .map((model) => (typeof model.id === "string" ? model.id : ""))
    .filter((id) => id !== "" && !OPENAI_NOT_CHAT.test(id))
    .sort();
}

async function listGemini(apiKey: string): Promise<string[]> {
  const data = (await requestJson(
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
    { "x-goog-api-key": apiKey },
    undefined,
    "Gemini",
    MODEL_LIST_TIMEOUT_MS
  )) as { models?: { name?: unknown; supportedGenerationMethods?: unknown }[] };
  return (data.models || [])
    .filter(
      (model) =>
        Array.isArray(model.supportedGenerationMethods) &&
        model.supportedGenerationMethods.includes("generateContent")
    )
    .map((model) => (typeof model.name === "string" ? model.name.replace(/^models\//, "") : ""))
    .filter((name) => name !== "");
}

async function listOllama(baseUrl: string): Promise<string[]> {
  const data = (await requestJson(
    `${baseUrl}/api/tags`,
    {},
    undefined,
    "Ollama",
    MODEL_LIST_TIMEOUT_MS
  )) as { models?: { name?: unknown }[] };
  return (data.models || [])
    .map((model) => (typeof model.name === "string" ? model.name : ""))
    .filter((name) => name !== "")
    .sort();
}

const LISTERS: Record<AiProvider, (credentials: { apiKey: string; baseUrl: string }) => Promise<string[]>> = {
  anthropic: ({ apiKey }) => listAnthropic(apiKey),
  openai: ({ apiKey }) => listOpenAi(apiKey),
  gemini: ({ apiKey }) => listGemini(apiKey),
  ollama: ({ baseUrl }) => listOllama(baseUrl),
};

/**
 * The models a configured provider offers, asked of the provider itself so the
 * menu never names one the key cannot use. Kept for a few minutes; a failure
 * is not kept, so the next look asks again.
 */
export async function listModels(backends: AiBackends, provider: AiProvider): Promise<string[]> {
  const credentials = credentialsFor(backends, provider);
  if (!credentials) throw new AiProviderError("Sağlayıcı bu sunucuda tanımlı değil.", 503);

  // Keyed by where the list came from, so a changed key or address is asked anew.
  const cacheKey = `${provider}|${credentials.baseUrl}|${credentials.apiKey.slice(-8)}`;
  const cached = modelLists.get(cacheKey);
  if (cached && Date.now() - cached.at < MODEL_LIST_TTL_MS) return cached.models;

  const models = await LISTERS[provider](credentials);
  modelLists.set(cacheKey, { at: Date.now(), models });
  return models;
}

/** For the tests, which change the stand-in server between cases. */
export function forgetModelLists(): void {
  modelLists.clear();
}
