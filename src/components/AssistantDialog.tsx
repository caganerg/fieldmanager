"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  FilePenLine,
  Loader2,
  MessageSquareText,
  RotateCcw,
  Send,
  Square,
} from "lucide-react";

import { useAssistant } from "@/components/AssistantProvider";
import AssistantModelPicker from "@/components/AssistantModelPicker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useFieldData } from "@/components/FieldDataProvider";
import { MAX_QUESTION_CHARS, type AssistantTopic } from "@/lib/ai";
import { formatDecares, formatWater, methodLabel as irrigationMethodLabel } from "@/lib/irrigation";
import { cropWithVariety, formatWeight, formatYield } from "@/lib/harvest";
import { methodLabel as protectionMethodLabel, statusLabel } from "@/lib/protection";
import type { RecordDraft } from "@/lib/record-draft";
import { parseReply } from "@/lib/reply-text";
import { formatSeedKg, formatSeedRate, seedClassLabel } from "@/lib/sowing";
import { t } from "@/lib/translations";
import { formatDay } from "@/lib/utils";

const TOPIC_LABELS: Record<AssistantTopic, string> = {
  general: t.assistant.contextGeneral,
  fertilizer: t.assistant.contextFertilizer,
  soil: t.assistant.contextSoil,
  protection: t.assistant.contextProtection,
  harvest: t.assistant.contextHarvest,
  sowing: t.assistant.contextSowing,
};

/**
 * What a draft holds, in one line, from what the model gave and nothing else:
 * a blank stays out of the line rather than showing the default the form will
 * fill in, so the card says what was understood and the form shows the rest.
 */
function describeDraft(draft: RecordDraft): string {
  const parts: string[] = [];
  switch (draft.kind) {
    case "irrigation":
      if (draft.method) parts.push(irrigationMethodLabel(draft.method));
      if (draft.waterM3 > 0) parts.push(formatWater(draft.waterM3));
      if (draft.areaSqm > 0) parts.push(formatDecares(draft.areaSqm));
      if (draft.nextDate) parts.push(`→ ${formatDay(draft.nextDate)}`);
      break;
    case "fertilizer":
      if (draft.type) parts.push(draft.type);
      if (draft.amountKgPerDa > 0) parts.push(`${draft.amountKgPerDa.toLocaleString("tr-TR")} kg/da`);
      break;
    case "protection":
      if (draft.status) parts.push(statusLabel(draft.status));
      if (draft.method) parts.push(protectionMethodLabel(draft.method));
      if (draft.agent) parts.push(draft.agent);
      if (draft.target) parts.push(`→ ${draft.target}`);
      if (draft.dose) parts.push(draft.dose);
      break;
    case "harvest":
      if (draft.crop) parts.push(draft.crop);
      if (draft.amount > 0) {
        parts.push(draft.mode === "total" ? formatWeight(draft.amount) : formatYield(draft.amount));
      }
      if (draft.areaSqm > 0) parts.push(formatDecares(draft.areaSqm));
      break;
    case "sowing":
      if (draft.crop || draft.variety) parts.push(cropWithVariety(draft));
      if (draft.seedClass) parts.push(seedClassLabel(draft.seedClass));
      if (draft.lotNo) parts.push(t.sowing.lotShort.replace("{lot}", draft.lotNo));
      if (draft.amount > 0) {
        parts.push(draft.mode === "total" ? formatSeedKg(draft.amount) : formatSeedRate(draft.amount));
      }
      if (draft.areaSqm > 0) parts.push(formatDecares(draft.areaSqm));
      break;
  }
  return parts.join(" · ");
}

/** An answer, with the bold and the lists the model wrote drawn as such. */
function Reply({ text }: { text: string }) {
  return parseReply(text).map((line, index) => {
    const spans = line.spans.map((span, spanIndex) =>
      span.strong ? (
        <strong key={spanIndex} className="font-semibold">
          {span.text}
        </strong>
      ) : (
        span.text
      )
    );
    return line.marker ? (
      <div key={index} className="flex gap-1.5" style={{ paddingLeft: `${line.depth * 0.75}rem` }}>
        <span className="shrink-0 text-zinc-500 dark:text-zinc-400">{line.marker}</span>
        <span className="min-w-0">{spans}</span>
      </div>
    ) : (
      // A blank line keeps some of its height, which is what parts the paragraphs.
      <div key={index} className="min-h-2">
        {spans}
      </div>
    );
  });
}

function DraftCard({ draft, onOpen }: { draft: RecordDraft; onOpen: () => void }) {
  const detail = describeDraft(draft);
  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2.5 py-2 text-xs space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 min-w-0 font-semibold text-zinc-800 dark:text-zinc-100">
          <FilePenLine className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
          <span className="truncate">
            {t.assistant.draftKinds[draft.kind]} ·{" "}
            {draft.fieldName || (
              <span className="text-amber-700 dark:text-amber-400">{t.assistant.draftNoField}</span>
            )}
          </span>
        </span>
        <span className="text-[10px] text-zinc-400 shrink-0">
          {draft.date ? formatDay(draft.date) : t.assistant.draftToday}
        </span>
      </div>
      {detail && <p className="text-[11px] text-zinc-600 dark:text-zinc-300">{detail}</p>}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-zinc-400">{t.assistant.draftCheck}</span>
        <Button
          type="button"
          size="sm"
          onClick={onOpen}
          className="h-6 px-2 text-[11px] bg-primary hover:bg-primary/90 text-primary-foreground shrink-0"
        >
          {t.assistant.draftOpen}
        </Button>
      </div>
    </div>
  );
}

interface AssistantDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function AssistantDialog({ open, onOpenChange }: AssistantDialogProps) {
  const {
    messages,
    context,
    pending,
    error,
    unconfigured,
    answeredBy,
    effortIgnored,
    ask,
    stop,
    reset,
    openDraft,
  } = useAssistant();
  // The server sends no drafts to a viewer; this keeps an account whose role
  // changed mid-conversation from being offered a form it cannot save.
  const { canEdit } = useFieldData();

  const [question, setQuestion] = useState("");
  const threadRef = useRef<HTMLDivElement>(null);

  // Follow the conversation down as it grows, including while an answer is
  // still on its way — the pending row is the thing worth keeping in view.
  useEffect(() => {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [messages, pending]);

  // The stopped question comes back to the box, unless something new has
  // been typed there meanwhile.
  //
  // `preventDefault` is not a formality. Stopping turns this button back into
  // the send button within the same click, and the browser applies a click's
  // default action after the handlers have run — to a button that is by then
  // `type="submit"`, which sent the question straight back out.
  const handleStop = (event: React.MouseEvent) => {
    event.preventDefault();
    const stopped = stop();
    if (stopped) setQuestion((current) => (current.trim() === "" ? stopped : current));
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (trimmed === "" || pending) return;
    ask(trimmed);
    setQuestion("");
  };

  // Enter sends, Shift+Enter breaks the line: this is a chat box, and a
  // question long enough to need paragraphs is the rare case.
  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit(event);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-zinc-600 dark:text-zinc-400">
            <MessageSquareText className="w-5 h-5" />
            {t.assistant.title}
          </DialogTitle>
          <DialogDescription>{t.featureAssistantDesc}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          {/* Mounted only while the dialog is open, so the settings are read
              when somebody is about to ask rather than on every page. */}
          {open && <AssistantModelPicker />}

          {/* What the next question will be answered against. */}
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 dark:bg-zinc-950/60 dark:text-zinc-300">
                {TOPIC_LABELS[context.topic]}
              </span>
              {context.fieldName && (
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  {context.fieldName}
                </span>
              )}
            </span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={reset}
                className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3 h-3" />
                {t.assistant.newChat}
              </button>
            )}
          </div>

          <div
            ref={threadRef}
            className="h-64 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 p-3 space-y-2.5"
          >
            {messages.length === 0 && !pending && (
              <p className="text-xs text-zinc-400 dark:text-zinc-500 text-center px-4 py-10">
                {t.assistant.intro}
              </p>
            )}

            {messages.map((message, index) => (
              <div
                key={index}
                className={message.role === "user" ? "flex justify-end" : "flex justify-start"}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-xs whitespace-pre-wrap ${
                    message.role === "user"
                      ? "bg-zinc-600 text-white"
                      : "bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700"
                  }`}
                >
                  {message.role === "assistant" ? <Reply text={message.content} /> : message.content}
                  {canEdit && message.drafts && message.drafts.length > 0 && (
                    <div className="mt-2 space-y-1.5 whitespace-normal">
                      {message.drafts.map((draft, draftIndex) => (
                        <DraftCard key={draftIndex} draft={draft} onOpen={() => openDraft(draft)} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {pending && (
              <div className="flex justify-start">
                <div className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {t.assistant.thinking}
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-100 dark:border-rose-900/60">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-500 mt-0.5 shrink-0" />
              <p className="text-[11px] text-rose-700 dark:text-rose-300">
                {unconfigured ? t.assistant.unconfigured : error}
              </p>
            </div>
          )}

          <form onSubmit={submit} className="space-y-2">
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                maxLength={MAX_QUESTION_CHARS}
                className="flex-1 resize-none text-xs rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 py-2 text-zinc-800 dark:text-zinc-200 outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                placeholder={t.assistant.placeholder}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={handleKeyDown}
              />
              {/* Keyed apart so the two are never one element changing type. */}
              {pending ? (
                <Button
                  key="stop"
                  type="button"
                  size="sm"
                  onClick={handleStop}
                  title={t.assistant.stop}
                  className="bg-zinc-600 hover:bg-zinc-700 text-white text-xs h-9 px-3 shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span className="sr-only">{t.assistant.stop}</span>
                </Button>
              ) : (
                <Button
                  key="send"
                  type="submit"
                  size="sm"
                  disabled={question.trim() === ""}
                  className="bg-zinc-600 hover:bg-zinc-700 text-white text-xs h-9 px-3 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span className="sr-only">{t.assistant.send}</span>
                </Button>
              )}
            </div>

            <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
              {answeredBy
                ? `${t.assistant.answeredBy.replace("{model}", answeredBy)}${
                    effortIgnored ? ` (${t.assistant.effortIgnored})` : ""
                  } · ${t.assistant.disclaimer}`
                : t.assistant.disclaimer}
            </p>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
