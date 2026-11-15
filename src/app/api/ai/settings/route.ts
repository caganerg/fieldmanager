import { NextRequest, NextResponse } from "next/server";

import { isAiEffort, isAiProvider } from "@/lib/ai";
import {
  AiProviderError,
  configuredProviders,
  listModels,
  MAX_MODEL_NAME,
  readBackends,
} from "@/lib/server/ai-providers";
import { assistantSettings, writeStoredChoice } from "@/lib/server/ai-settings";
import {
  clientKey,
  createRateLimiter,
  readJsonBody,
  tooManyRequests,
} from "@/lib/server/rate-limit";
import { requireAccount, requireAdmin } from "@/lib/server/session";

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

function noStore(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest) {
  const auth = await requireAccount(request);
  if ("response" in auth) return auth.response;
  return noStore(await assistantSettings());
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdmin(request, "Asistanın modelini yalnızca yönetici seçebilir.");
  if ("response" in auth) return auth.response;

  if (limiter.isLimited(clientKey(request))) {
    return tooManyRequests("Çok fazla istek. Lütfen biraz bekleyin.", 60);
  }

  const parsed = await readJsonBody(request, MAX_BODY_BYTES);
  if ("response" in parsed) return parsed.response;
  const body = (parsed.body || {}) as Record<string, unknown>;

  if (!isAiEffort(body.effort)) {
    return noStore({ error: "Bilinmeyen efor seviyesi." }, 400);
  }

  // No provider means "the server default"; the effort is kept either way.
  if (body.provider === null || body.provider === undefined || body.provider === "") {
    await writeStoredChoice({ provider: null, model: "", effort: body.effort });
    return noStore(await assistantSettings());
  }

  const backends = readBackends();
  if (!isAiProvider(body.provider) || !configuredProviders(backends).includes(body.provider)) {
    return noStore({ error: "Bu sağlayıcı sunucuda tanımlı değil." }, 400);
  }
  const model = typeof body.model === "string" ? body.model.trim().slice(0, MAX_MODEL_NAME) : "";
  if (model === "") return noStore({ error: "Bir model seçin." }, 400);

  try {
    const models = await listModels(backends, body.provider);
    if (!models.includes(model)) {
      return noStore({ error: "Bu model sağlayıcının listesinde yok." }, 400);
    }
  } catch (error) {
    if (error instanceof AiProviderError) return noStore({ error: error.message }, error.status);
    throw error;
  }

  await writeStoredChoice({ provider: body.provider, model, effort: body.effort });
  return noStore(await assistantSettings());
}
