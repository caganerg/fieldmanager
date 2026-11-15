import { NextRequest, NextResponse } from "next/server";

import type { AiModelGroup } from "@/lib/ai";
import {
  AiProviderError,
  configuredProviders,
  listModels,
  readBackends,
} from "@/lib/server/ai-providers";
import { clientKey, createRateLimiter, tooManyRequests } from "@/lib/server/rate-limit";
import { requireAdmin } from "@/lib/server/session";

/**
 * The models each configured provider offers, for the administrator's menu.
 *
 * Administrator-only because only an administrator can act on it, and because
 * each look may ask a vendor. A provider that cannot be reached is listed with
 * its error rather than failing the whole answer: Ollama being down is no
 * reason to hide the hosted models.
 */

export const dynamic = "force-dynamic";

const limiter = createRateLimiter({ windowMs: 60_000, max: 20 });

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request, "Asistanın modelini yalnızca yönetici seçebilir.");
  if ("response" in auth) return auth.response;

  if (limiter.isLimited(clientKey(request))) {
    return tooManyRequests("Çok fazla istek. Lütfen biraz bekleyin.", 60);
  }

  const backends = readBackends();
  const groups: AiModelGroup[] = await Promise.all(
    configuredProviders(backends).map(async (provider) => {
      try {
        return { provider, models: await listModels(backends, provider) };
      } catch (error) {
        const message =
          error instanceof AiProviderError ? error.message : "Model listesi alınamadı.";
        if (!(error instanceof AiProviderError)) console.error("Model list failure:", error);
        return { provider, models: [], error: message };
      }
    })
  );

  return NextResponse.json({ groups }, { headers: { "Cache-Control": "no-store" } });
}
