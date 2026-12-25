import { NextRequest } from "next/server";

import { isAiEffort, isAiProvider } from "@/lib/ai";
import {
  AiProviderError,
  configuredProviders,
  listModels,
  MAX_MODEL_NAME,
  readBackends,
  type StoredAiChoice,
} from "@/lib/server/ai-providers";
import { assistantSettings, writeStoredChoice } from "@/lib/server/ai-settings";
import { createRateLimiter, readJsonBody, tooManyRequests } from "@/lib/server/rate-limit";
import { noStoreJson, requireAccount, requireAdmin } from "@/lib/server/session";

/**
 * Which model the assistant uses, and how hard it thinks.
 *
 * Anyone signed in may read it, since the dialog says who is answering. Only an
 * administrator may change it: a hosted model is billed per token, and which
 * one the farm pays for is not every account's decision. The choice is checked
 * against the provider's own list, so nothing the request says can name a
 * model the environment does not already offer.
 */

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4 * 1024;
const limiter = createRateLimiter({ windowMs: 60_000, max: 20 });

function failure(error: unknown, message: string) {
  console.error("Assistant settings failure:", error instanceof Error ? error.message : error);
  return noStoreJson({ error: message }, 500);
}

export async function GET(request: NextRequest) {
  const auth = await requireAccount(request);
  if ("response" in auth) return auth.response;
  try {
    return noStoreJson(await assistantSettings());
  } catch (error) {
    return failure(error, "Asistan ayarları okunamadı.");
  }
}

/** Stores the choice and answers with what it comes to. */
async function store(choice: StoredAiChoice) {
  try {
    await writeStoredChoice(choice);
    return noStoreJson(await assistantSettings());
  } catch (error) {
    return failure(error, "Asistan ayarları kaydedilemedi.");
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdmin(request, "Asistanın modelini yalnızca yönetici seçebilir.");
  if ("response" in auth) return auth.response;

  if (limiter.isLimited(auth.account.id)) {
    return tooManyRequests("Çok fazla istek. Lütfen biraz bekleyin.", 60);
  }

  const parsed = await readJsonBody(request, MAX_BODY_BYTES);
  if ("response" in parsed) return parsed.response;
  const body = (parsed.body || {}) as Record<string, unknown>;

  if (!isAiEffort(body.effort)) {
    return noStoreJson({ error: "Bilinmeyen efor seviyesi." }, 400);
  }

  // No provider means "the server default"; the effort is kept either way.
  if (body.provider === null || body.provider === undefined || body.provider === "") {
    return store({ provider: null, model: "", effort: body.effort });
  }

  const backends = readBackends();
  if (!isAiProvider(body.provider) || !configuredProviders(backends).includes(body.provider)) {
    return noStoreJson({ error: "Bu sağlayıcı sunucuda tanımlı değil." }, 400);
  }
  const model = typeof body.model === "string" ? body.model.trim().slice(0, MAX_MODEL_NAME) : "";
  if (model === "") return noStoreJson({ error: "Bir model seçin." }, 400);

  try {
    const models = await listModels(backends, body.provider);
    if (!models.includes(model)) {
      return noStoreJson({ error: "Bu model sağlayıcının listesinde yok." }, 400);
    }
  } catch (error) {
    if (error instanceof AiProviderError) return noStoreJson({ error: error.message }, error.status);
    return failure(error, "Model listesi alınamadı.");
  }

  return store({ provider: body.provider, model, effort: body.effort });
}
