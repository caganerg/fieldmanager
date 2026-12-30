"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";

import AssistantDialog from "@/components/AssistantDialog";
import type { AssistantTopic } from "@/lib/ai";
import type { RecordDraft } from "@/lib/record-draft";

/**
 * One assistant, reached from the tool bar and from five of the modules.
 *
 * It is the same conversation throughout, which is why its window is mounted
 * here rather than inside any one of them. Opening it from the soil module
 * after asking about fertiliser continues where that left off instead of
 * starting a third parallel chat. The conversation itself is the window's
 * (`use-conversation.ts`), and the window stays mounted, so a question goes on being answered while it is closed.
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
  openAssistant: (context: AssistantContext) => void;
  /**
   * The draft somebody chose last, for the tool bar to open its form with. In
   * an object of its own, so that choosing one draft twice is two choices.
   */
  chosenDraft: { draft: RecordDraft } | null;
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
  const [context, setContext] = useState(GENERAL);
  const [chosenDraft, setChosenDraft] = useState<AssistantValue["chosenDraft"]>(null);

  const openAssistant = useCallback((next: AssistantContext) => {
    setContext(next);
    setOpen(true);
  }, []);
  const value = useMemo(() => ({ openAssistant, chosenDraft }), [openAssistant, chosenDraft]);

  return (
    <AssistantStore.Provider value={value}>
      {children}
      <AssistantDialog
        open={open}
        onOpenChange={setOpen}
        context={context}
        // The assistant closes, so the form is what is in front of the person.
        onOpenDraft={(draft) => {
          setChosenDraft({ draft });
          setOpen(false);
        }}
      />
    </AssistantStore.Provider>
  );
}
