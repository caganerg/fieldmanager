"use client";

import { useEffect, useRef, useState } from "react";

import { isSendable, sanitizeMessages, type AssistantReply, type AssistantTopic } from "@/lib/ai";
import { errorMessage } from "@/lib/http";
import { carryDrafts, type RecordDraft, type ThreadMessage } from "@/lib/record-draft";
import { todayIso } from "@/lib/records";
import { t } from "@/lib/translations";

/**
 * The conversation with the assistant: the thread, the box, and the question
 * that is being answered.
 *
 * A question that gets no answer, because it was stopped or because it failed,
 * goes back into the box. Left in the thread it would be merged into the next
 * one by `sanitizeMessages`, as if both had been asked.
 */

type Answer =
  | { ok: true; message: ThreadMessage; model: string; effortIgnored: boolean }
  | { ok: false; error: string; unconfigured: boolean };

async function requestAnswer(body: unknown, signal: AbortSignal): Promise<Answer> {
  try {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    // A route that is missing or broken answers with HTML, not JSON, so the
    // parse is the thing that has to be guarded rather than the status — an
    // unreadable body is a failure whatever the code says.
    const payload = await response.json().catch(() => null);
    if (!response.ok || typeof payload?.reply !== "string") {
      return {
        ok: false,
        error: errorMessage(payload, t.assistant.failed),
        unconfigured: Boolean(payload?.unconfigured),
      };
    }
    const reply = payload as AssistantReply;
    const drafts = Array.isArray(reply.drafts) ? (reply.drafts as RecordDraft[]) : [];
    return {
      ok: true,
      message: { role: "assistant", content: reply.reply, ...(drafts.length > 0 && { drafts }) },
      model: reply.model || "",
      effortIgnored: reply.effortIgnored === true,
    };
  } catch {
    return { ok: false, error: t.assistant.failed, unconfigured: false };
  }
}

export function useConversation() {
  /** The thread so far, oldest first, each answer with the drafts it proposed. */
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Which model answered last, and whether it refused the effort that was chosen. */
  const [answeredBy, setAnsweredBy] = useState<{ model: string; effortIgnored: boolean } | null>(null);

  // The question in flight, with the way to stop it: aborting closes the
  // request, which is what stops the model on the server. An answer that was
  // already on its way finds another question here, or none, and is dropped.
  const inFlight = useRef<{ controller: AbortController; takeBack: () => void } | null>(null);

  // Signing out, or going to another page, leaves nobody to answer.
  useEffect(
    () => () => {
      inFlight.current?.controller.abort();
      inFlight.current = null;
    },
    []
  );

  const stop = () => {
    const current = inFlight.current;
    if (!current) return;
    inFlight.current = null;
    current.controller.abort();
    current.takeBack();
    setPending(false);
  };

  const ask = async (topic: AssistantTopic, fieldId: string) => {
    const asked = question.trim();
    if (asked === "" || inFlight.current) return;
    // Sanitising here as well as on the route is not belt and braces: it is
    // what decides whether there is anything to send at all, and it cuts the
    // thread the same way the server will, so the one on screen is the one the
    // model is given.
    const next = sanitizeMessages([...messages, { role: "user", content: asked }]);
    if (!isSendable(next)) return;

    const current = {
      controller: new AbortController(),
      takeBack: () => {
        setMessages(messages);
        // Unless something new has been typed there meanwhile.
        setQuestion((typed) => (typed.trim() === "" ? asked : typed));
      },
    };
    inFlight.current = current;
    // The drafts earlier answers proposed stay under them; sanitising rebuilt
    // the turns as plain text.
    const thread = carryDrafts(messages, next);
    setMessages(thread);
    setQuestion("");
    setPending(true);
    setError(null);

    const answer = await requestAnswer(
      { topic, fieldId, messages: next, today: todayIso() },
      current.controller.signal
    );
    if (inFlight.current !== current) return;
    inFlight.current = null;
    setPending(false);
    if (answer.ok) {
      setMessages([...thread, answer.message]);
      setAnsweredBy({ model: answer.model, effortIgnored: answer.effortIgnored });
    } else {
      current.takeBack();
      setError(answer.unconfigured ? t.assistant.unconfigured : answer.error);
    }
  };

  const reset = () => {
    inFlight.current?.controller.abort();
    inFlight.current = null;
    setPending(false);
    setMessages([]);
    setError(null);
    setAnsweredBy(null);
  };

  return {
    messages,
    question,
    setQuestion,
    pending,
    error,
    answeredBy,
    ask,
    stop,
    reset,
    dismissError: () => setError(null),
  };
}
