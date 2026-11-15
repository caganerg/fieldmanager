"use client";

import useSWR from "swr";

import type { AiEffort, AiModelGroup, AiProvider, AssistantSettings } from "@/lib/ai";
import { t } from "@/lib/translations";

/**
 * The assistant's model and effort on the client: one SWR entry behind
 * `/api/ai/settings`, so the dialog and anything else that shows who answers
 * read the same value, and a change made in the dialog shows everywhere.
 *
 * The model list is a second entry, fetched only for an administrator and only
 * while the menu is open, because each look may ask a vendor.
 */

const SETTINGS = "/api/ai/settings";
const MODELS = "/api/ai/models";

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return (body && typeof body.error === "string" && body.error) || fallback;
}

async function fetchSettings(url: string): Promise<AssistantSettings> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response, t.assistant.failed));
  return (await response.json()) as AssistantSettings;
}

async function fetchModels(url: string): Promise<AiModelGroup[]> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response, t.assistant.modelsFailed));
  return ((await response.json()) as { groups: AiModelGroup[] }).groups;
}

export interface AssistantChoice {
  /** Null for the server default. */
  provider: AiProvider | null;
  model: string;
  effort: AiEffort;
}

export function useAssistantSettings() {
  const { data, error, mutate } = useSWR(SETTINGS, fetchSettings);

  const save = async (choice: AssistantChoice): Promise<void> => {
    const response = await fetch(SETTINGS, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(choice),
    });
    if (!response.ok) throw new Error(await readError(response, t.assistant.modelSaveFailed));
    await mutate((await response.json()) as AssistantSettings, { revalidate: false });
  };

  return { settings: data ?? null, error: error as Error | undefined, save, refresh: mutate };
}

export function useAssistantModels(enabled: boolean) {
  const { data, error, isLoading } = useSWR(enabled ? MODELS : null, fetchModels, {
    revalidateOnFocus: false,
  });
  return { groups: data ?? null, error: error as Error | undefined, loading: isLoading };
}
