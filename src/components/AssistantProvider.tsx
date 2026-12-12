"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

import AssistantDialog from "@/components/AssistantDialog";
import {
  isSendable,
  sanitizeMessages,
  type AssistantReply,
  type AssistantTopic,
} from "@/lib/ai";
import { errorMessage } from "@/lib/http";
import { carryDrafts, type RecordDraft, type ThreadMessage } from "@/lib/record-draft";
import { todayIso } from "@/lib/records";
import { t } from "@/lib/translations";

/**
 * One assistant, reached from three places.
 *
 * The tool bar asks it general questions, the fertilisation dialog asks it
 * about a dosage and the soil dialog about a report — but it is the same
 * assistant and the same conversation throughout, which is why the thread lives
 * here rather than inside any one of them. Opening it from the soil module
 * after asking about fertiliser continues where that left off instead of
 * starting a third parallel chat.
 *
 * What each entry point contributes is the *context*: which topic the next
 * question is about and which field, if any. That travels with the request; the
 * server is what turns it into the records the model reads, so nothing here has
 * to know how a prompt is assembled.
 */

export interface AssistantContext {
  topic: AssistantTopic;
  fieldId: string;
  /** For the header chip only — the server resolves the id to real data. */
  fieldName: string;
}

interface AssistantValue {
  /** The thread so far, oldest first, each answer with the drafts it proposed. */
  messages: ThreadMessage[];
  context: AssistantContext;
  pending: boolean;
  error: string | null;
  /** The server has no provider configured; retrying will not help. */
  unconfigured: boolean;
  /** Which model answered last, when one has. */
  answeredBy: string;
  /** The last answer came without the effort that was chosen, because the model refused it. */
  effortIgnored: boolean;
  openAssistant: (context: Partial<AssistantContext>) => void;
  closeAssistant: () => void;
  ask: (question: string) => void;
  /**
   * Stops waiting for the answer and takes the question back out of the
   * thread, returning it so it can be put back in the box. Left in, it would
   * be merged into the next question as if both had been asked.
   */
  stop: () => string;
  reset: () => void;
  /**
   * A draft somebody chose to open: the tool bar opens its form with it and
   * calls `clearDraft` once the form has taken it. The assistant closes, so
   * the form is what is in front of the person.
   */
  pendingDraft: RecordDraft | null;
  openDraft: (draft: RecordDraft) => void;
  clearDraft: () => void;
}

const GENERAL: AssistantContext = { topic: "general", fieldId: "", fieldName: "" };

const AssistantStore = createContext<AssistantValue | null>(null);

export function useAssistant(): AssistantValue {
  const value = useContext(AssistantStore);
  if (!value) throw new Error("useAssistant must be used inside an AssistantProvider");
  return value;
}

export default function AssistantProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [context, setContext] = useState<AssistantContext>(GENERAL);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [pendingDraft, setPendingDraft] = useState<RecordDraft | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unconfigured, setUnconfigured] = useState(false);
  const [answeredBy, setAnsweredBy] = useState("");
  const [effortIgnored, setEffortIgnored] = useState(false);

  // The question in flight. Aborting it closes the request, which is what
  // stops the model on the server; the id is what keeps an answer that was
  // already on its way from landing after it was stopped.
  const inFlightRef = useRef<{ id: number; controller: AbortController; question: string } | null>(
    null
  );
  const nextIdRef = useRef(0);

  const openAssistant = useCallback((next: Partial<AssistantContext>) => {
    setContext({ ...GENERAL, ...next });
    setError(null);
    setOpen(true);
  }, []);

  const closeAssistant = useCallback(() => setOpen(false), []);

  const openDraft = useCallback((draft: RecordDraft) => {
    setPendingDraft(draft);
    setOpen(false);
  }, []);

  const clearDraft = useCallback(() => setPendingDraft(null), []);

  const stop = useCallback((): string => {
    const current = inFlightRef.current;
    if (!current) return "";
    inFlightRef.current = null;
    current.controller.abort();
    setPending(false);
    // The question is the last turn while nothing has answered it.
    setMessages((prev) =>
      prev.length > 0 && prev[prev.length - 1].role === "user" ? prev.slice(0, -1) : prev
    );
    return current.question;
  }, []);

  const reset = useCallback(() => {
    inFlightRef.current?.controller.abort();
    inFlightRef.current = null;
    setPending(false);
    setMessages([]);
    setError(null);
    setUnconfigured(false);
    setAnsweredBy("");
    setEffortIgnored(false);
  }, []);

  const ask = useCallback(
    (question: string) => {
      if (pending) return;
      // Sanitising here as well as on the route is not belt and braces: it is
      // what decides whether there is anything to send at all, and it merges
      // the turns the same way the server will, so the thread the user sees
      // matches the one the model is given.
      const next = sanitizeMessages([...messages, { role: "user", content: question }]);
      if (!isSendable(next)) return;

      // The drafts earlier answers proposed stay under them; sanitising
      // rebuilt the turns as plain text.
      setMessages(carryDrafts(messages, next));
      setPending(true);
      setError(null);
      setUnconfigured(false);

      const body = JSON.stringify({
        topic: context.topic,
        fieldId: context.fieldId,
        messages: next,
        today: todayIso(),
      });

      const controller = new AbortController();
      const id = (nextIdRef.current += 1);
      inFlightRef.current = { id, controller, question };
      const isCurrent = () => inFlightRef.current?.id === id;

      fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: controller.signal,
      })
        .then(async (response) => {
          // A route that is missing or broken answers with HTML, not JSON, so
          // the parse is the thing that has to be guarded rather than the
          // status — an unreadable body is a failure whatever the code says.
          const payload = await response.json().catch(() => null);
          if (!isCurrent()) return;
          if (!response.ok || !payload || typeof payload.reply !== "string") {
            const message = errorMessage(payload, t.assistant.failed);
            setUnconfigured(Boolean(payload?.unconfigured));
            setError(message);
            return;
          }
          const answer = payload as AssistantReply;
          const drafts = Array.isArray(answer.drafts) ? (answer.drafts as RecordDraft[]) : [];
          setMessages((prev) => [
            ...prev,
            drafts.length > 0
              ? { role: "assistant", content: answer.reply, drafts }
              : { role: "assistant", content: answer.reply },
          ]);
          setAnsweredBy(answer.model || "");
          setEffortIgnored(answer.effortIgnored === true);
        })
        // A stopped question rejects here too; that is not a failure to show.
        .catch(() => {
          if (isCurrent()) setError(t.assistant.failed);
        })
        .finally(() => {
          if (!isCurrent()) return;
          inFlightRef.current = null;
          setPending(false);
        });
    },
    [context.fieldId, context.topic, messages, pending]
  );

  const value = useMemo<AssistantValue>(
    () => ({
      messages,
      context,
      pending,
      error,
      unconfigured,
      answeredBy,
      effortIgnored,
      openAssistant,
      closeAssistant,
      ask,
      stop,
      reset,
      pendingDraft,
      openDraft,
      clearDraft,
    }),
    [
      messages,
      context,
      pending,
      error,
      unconfigured,
      answeredBy,
      effortIgnored,
      openAssistant,
      closeAssistant,
      ask,
      stop,
      reset,
      pendingDraft,
      openDraft,
      clearDraft,
    ]
  );

  return (
    <AssistantStore.Provider value={value}>
      {children}
      {/* Mounted here so no caller has to remember to render it. */}
      <AssistantDialog open={open} onOpenChange={setOpen} />
    </AssistantStore.Provider>
  );
}
