"use client";

import { useState } from "react";
import { ChevronDown, Cpu, Loader2 } from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { AI_EFFORTS, type AiEffort, type AiProvider } from "@/lib/ai";
import { t } from "@/lib/translations";
import { useAssistantModels, useAssistantSettings } from "@/lib/use-assistant-settings";

const SELECT_CLASS =
  "w-full text-xs rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 py-1.5 text-zinc-800 dark:text-zinc-200 outline-none disabled:opacity-60";

// One select carries both halves of a choice. Model names hold colons and
// slashes but never a line break, so that is what separates them.
const SEPARATOR = "\n";
const DEFAULT_VALUE = "";

function encode(provider: AiProvider, model: string): string {
  return `${provider}${SEPARATOR}${model}`;
}

function decode(value: string): { provider: AiProvider; model: string } | null {
  const at = value.indexOf(SEPARATOR);
  if (at === -1) return null;
  return { provider: value.slice(0, at) as AiProvider, model: value.slice(at + 1) };
}

/**
 * Which model answers and how hard it thinks.
 *
 * Everyone sees the line that says so. An administrator can open it and choose
 * among the models the configured providers list; the choice is the
 * installation's, stored on the server, and the server checks it against the
 * same lists. Nobody else is offered a control that would only be refused.
 */
export default function AssistantModelPicker() {
  const { user } = useAuth();
  const isAdmin = user?.isAdmin === true;
  const { settings, save } = useAssistantSettings();
  const [open, setOpen] = useState(false);
  const { groups, error: listError, loading } = useAssistantModels(isAdmin && open);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  if (!settings) return null;
  const { active, chosen, providers } = settings;
  if (!isAdmin && !active) return null;

  const summary = active
    ? `${t.assistant.providers[active.provider]} · ${active.model} · ${t.assistant.effortLabel}: ${t.assistant.efforts[active.effort]}`
    : t.assistant.modelNone;

  const effort: AiEffort = active?.effort ?? "default";
  const modelValue = chosen && active ? encode(active.provider, active.model) : DEFAULT_VALUE;

  const apply = async (next: { provider: AiProvider | null; model: string; effort: AiEffort }) => {
    setSaving(true);
    setSaveError(null);
    try {
      await save(next);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : t.assistant.modelSaveFailed);
    } finally {
      setSaving(false);
    }
  };

  const onModel = (value: string) => {
    const picked = decode(value);
    void apply(picked ? { ...picked, effort } : { provider: null, model: "", effort });
  };

  const onEffort = (value: AiEffort) => {
    const current = chosen && active ? { provider: active.provider, model: active.model } : null;
    void apply(current ? { ...current, effort: value } : { provider: null, model: "", effort: value });
  };

  if (!isAdmin) {
    return (
      <p className="flex items-center gap-1.5 text-[10px] text-zinc-400 dark:text-zinc-500 truncate">
        <Cpu className="w-3 h-3 shrink-0" />
        <span className="truncate">{summary}</span>
      </p>
    );
  }

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer"
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <Cpu className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{summary}</span>
        </span>
        <span className="flex items-center gap-1 shrink-0 text-zinc-400">
          {saving && <Loader2 className="w-3 h-3 animate-spin" />}
          {t.assistant.modelSettings}
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>

      {open && (
        <div className="px-2.5 pb-2.5 pt-2 space-y-2 border-t border-zinc-200 dark:border-zinc-800">
          {providers.length === 0 ? (
            <p className="text-[11px] text-zinc-500">{t.assistant.modelNoneConfigured}</p>
          ) : (
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <label className="space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  {t.assistant.modelLabel}
                </span>
                <select
                  className={SELECT_CLASS}
                  value={modelValue}
                  disabled={saving || loading}
                  onChange={(event) => onModel(event.target.value)}
                >
                  <option value={DEFAULT_VALUE}>
                    {t.assistant.modelServerDefault}
                    {!chosen && active ? ` (${active.model})` : ""}
                  </option>
                  {/* The stored model is offered even before the list has come,
                      so the select can show it rather than fall back to the default. */}
                  {chosen && active && !groups && (
                    <option value={modelValue}>{active.model}</option>
                  )}
                  {groups?.map((group) => (
                    <optgroup
                      key={group.provider}
                      label={
                        group.error
                          ? `${t.assistant.providers[group.provider]} — ${t.assistant.modelListError}`
                          : t.assistant.providers[group.provider]
                      }
                    >
                      {group.models.map((model) => (
                        <option key={model} value={encode(group.provider, model)}>
                          {model}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  {t.assistant.effortLabel}
                </span>
                <select
                  className={SELECT_CLASS}
                  value={effort}
                  disabled={saving}
                  onChange={(event) => onEffort(event.target.value as AiEffort)}
                >
                  {AI_EFFORTS.map((level) => (
                    <option key={level} value={level}>
                      {t.assistant.efforts[level]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {active?.provider === "ollama" && effort !== "default" && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              {t.assistant.effortOllamaSlow}
            </p>
          )}
                    {loading && (
            <p className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <Loader2 className="w-3 h-3 animate-spin" />
              {t.assistant.modelsLoading}
            </p>
          )}
          {groups
            ?.filter((group) => group.error)
            .map((group) => (
              <p key={group.provider} className="text-[11px] text-rose-600 dark:text-rose-400">
                {t.assistant.providers[group.provider]}: {group.error}
              </p>
            ))}
          {(listError || saveError) && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              {saveError ?? listError?.message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
