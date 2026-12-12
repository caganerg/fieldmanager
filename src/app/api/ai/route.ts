import { NextRequest, NextResponse } from "next/server";

import {
  isAssistantTopic,
  isSendable,
  sanitizeMessages,
  MAX_QUESTION_CHARS,
} from "@/lib/ai";
import { roleCanEdit } from "@/lib/auth";
import { parseRecordDrafts } from "@/lib/record-draft";
import { isoDay } from "@/lib/records";
import { buildSystemPrompt } from "@/lib/server/ai-context";
import { readDocument } from "@/lib/server/data-store";
import {
  AiProviderError,
  askSelection,
  CANCELLED_STATUS,
  readBackends,
  resolveSelection,
} from "@/lib/server/ai-providers";
import { readStoredChoice } from "@/lib/server/ai-settings";
import {
  clientKey,
  createRateLimiter,
  readJsonBody,
  tooManyRequests,
} from "@/lib/server/rate-limit";
import { noStoreJson, requireAccount } from "@/lib/server/session";

/**
 * The assistant endpoint.
 *
 * The session check and the limits are here, the prompt is built from the
 * stored document by `ai-context.ts`, and the vendor call is one of the three
 * adapters in `ai-providers.ts`. This handler is the part that does not change
 * when a fourth vendor is added.
 *
 * The key, the provider and the address are read from the server environment
 * and never leave it, the same rule the weather route follows, and this route
 * accepts none of them — nor a model — from the request: a client that could
 * name its own endpoint, key or model is a client that can bill somebody else's
 * account. The model and effort an administrator chose in `/api/ai/settings`
 * are read here, on the server, from what was stored.
 */

export const dynamic = "force-dynamic";

// A question is not a write, so any signed-in account may ask one — a viewer
// included. These limits are damage control on top of that: unlike the data
// route, where they guard the disk, here they guard the bill, one request at a
// time being the only thing standing between a loop in a component and a
// four-figure invoice.
const MAX_BODY_BYTES = 128 * 1024;
const limiter = createRateLimiter({ windowMs: 60_000, max: 20 });

export async function POST(request: NextRequest) {
  const auth = await requireAccount(request);
  if ("response" in auth) return auth.response;

  if (limiter.isLimited(clientKey(request))) {
    return tooManyRequests("Çok fazla soru gönderildi. Lütfen biraz bekleyin.", 60);
  }

  const parsed = await readJsonBody(request, MAX_BODY_BYTES);
  if ("response" in parsed) return parsed.response;

  const payload = (parsed.body || {}) as Record<string, unknown>;
  if (!isAssistantTopic(payload.topic)) {
    return NextResponse.json({ error: "Bilinmeyen asistan konusu." }, { status: 400 });
  }

  const messages = sanitizeMessages(payload.messages);
  if (!isSendable(messages)) {
    return NextResponse.json(
      { error: `Bir soru yazın; en fazla ${MAX_QUESTION_CHARS} karakter olabilir.` },
      { status: 400 }
    );
  }

  const backends = readBackends();
  let resolved;
  try {
    resolved = resolveSelection(backends, await readStoredChoice());
  } catch (error) {
    console.error("Assistant settings unreadable:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Asistan ayarları okunamadı." }, { status: 500 });
  }
  if (!resolved) {
    return NextResponse.json(
      {
        error:
          "The assistant is not configured on this server. Set FIELDMANAGER_AI_PROVIDER and FIELDMANAGER_AI_MODEL in .env.local, and FIELDMANAGER_AI_API_KEY for a hosted provider, or have an administrator choose a model.",
        unconfigured: true,
      },
      { status: 503 }
    );
  }

  const fieldId = typeof payload.fieldId === "string" ? payload.fieldId.slice(0, 64) : "";

  try {
    // The prompt is assembled from the stored document here on the server. The
    // request named a topic and a field; what those mean in terms of analyses
    // and applications is not the client's to decide.
    //
    // Drafts are offered only to an account that could save what they fill
    // in; a viewer would be handed a form it cannot submit. The day is the
    // browser's, because "yesterday" means the farmer's yesterday and the
    // server may keep UTC.
    const canDraft = roleCanEdit(auth.account.role);
    const system = await buildSystemPrompt(payload.topic, fieldId, {
      drafts: canDraft,
      today: isoDay(payload.today) || undefined,
    });
    const { selection } = resolved;
    // The request's own signal: aborted when the browser stops waiting, which
    // stops the vendor call rather than leaving it to run to the end unread.
    const answer = await askSelection(backends, selection, {
      system,
      messages,
      signal: request.signal,
    });

    // The blocks come out of the text whoever asked, so a viewer never sees
    // one as raw JSON; only an editor gets them back as drafts. The fields are
    // read again rather than carried out of the prompt builder: a draft names
    // the field as it is now, after however long the model took.
    const { fields } = await readDocument();
    const parsed = parseRecordDrafts(answer.text, fields, fieldId);
    const drafts = canDraft ? parsed.drafts : [];
    // An answer that was nothing but blocks still needs a line of text: an
    // empty turn is dropped from the thread and the next question would be
    // merged into this one.
    const reply =
      parsed.text ||
      (drafts.length > 0
        ? "Taslak hazırlandı; formda kontrol edip kaydedin."
        : "Asistan kullanılabilir bir yanıt vermedi.");

    return noStoreJson({
      reply,
      drafts,
      provider: selection.provider,
      model: selection.model,
      effort: answer.effortIgnored ? "default" : selection.effort,
      effortIgnored: answer.effortIgnored,
    });
  } catch (error) {
    if (error instanceof AiProviderError) {
      // Nobody is listening for a cancelled question's answer; this is for the log.
      if (error.status === CANCELLED_STATUS) return new NextResponse(null, { status: CANCELLED_STATUS });
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    // Anything else is ours — a missing data file, a bug in the prompt builder.
    // The detail goes to the log rather than the browser: it can quote the farm
    // records the prompt was built from.
    console.error("Assistant failure:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Asistan yanıt veremedi." }, { status: 500 });
  }
}
