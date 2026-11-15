import type { AssistantSettings } from "@/lib/ai";
import {
  configuredProviders,
  parseStoredChoice,
  readBackends,
  resolveSelection,
  type StoredAiChoice,
} from "@/lib/server/ai-providers";
import { readSetting, writeSetting } from "@/lib/server/data-store";

/**
 * The assistant's model and effort, as an administrator chose them.
 *
 * Stored in the data database's `settings` table rather than in the field
 * document: every editor's save rewrites the document, and this is an
 * administrator's to change. What may be chosen is bounded by the environment —
 * the providers in `readBackends` and the models they list — so storing a
 * choice never adds a vendor, a key or an address.
 */

const KEY = "assistant";

export async function readStoredChoice(): Promise<StoredAiChoice | null> {
  return parseStoredChoice(await readSetting(KEY));
}

export async function writeStoredChoice(choice: StoredAiChoice): Promise<void> {
  // A choice that says nothing is the same as none, and is not kept.
  const empty = choice.provider === null && choice.model === "" && choice.effort === "default";
  await writeSetting(KEY, empty ? null : choice);
}

/** What the next question will be answered by, and what this server offers. */
export async function assistantSettings(): Promise<AssistantSettings> {
  const backends = readBackends();
  const resolved = resolveSelection(backends, await readStoredChoice());
  return {
    active: resolved?.selection ?? null,
    chosen: resolved?.chosen ?? false,
    providers: configuredProviders(backends),
  };
}
