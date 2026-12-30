"use client";

import { Cloud, CloudOff, Eye, Loader2, RefreshCw } from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { useSyncStatus } from "@/components/FieldDataProvider";
import { t } from "@/lib/translations";

/**
 * Whether the farm is saved: the line at the foot of the sidebar, and the
 * notices over the map for what a person has to know about.
 */

const STATES = {
  loading: { icon: Loader2, label: t.syncLoading, busy: true },
  saving: { icon: Loader2, label: t.syncSaving, busy: true },
  idle: { icon: Cloud, label: t.syncSaved, busy: false },
  error: { icon: CloudOff, label: t.syncError, busy: false },
};

/** Data is written to the server as it changes; this says whether that is working. */
export function SyncLine() {
  const { status, error, retry } = useSyncStatus();
  const { icon: Icon, label, busy } = STATES[status];
  const failed = status === "error";

  return (
    <div
      className={`flex items-center gap-2 px-3 py-2 rounded-md text-xs ${
        failed
          ? "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40"
          : "text-zinc-500 dark:text-zinc-400"
      }`}
      title={error || undefined}
    >
      <Icon className={`w-3.5 h-3.5 shrink-0 ${busy ? "animate-spin" : ""}`} />
      <span className="truncate">{label}</span>
      {failed && (
        <button
          type="button"
          onClick={retry}
          className="ml-auto flex items-center gap-1 font-medium hover:underline cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          {t.syncRetry}
        </button>
      )}
    </div>
  );
}

const NOTICE_TONES = {
  neutral:
    "border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200",
  warning:
    "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200",
  error:
    "border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300",
};

function NoticeBar({
  tone,
  icon: Icon,
  text,
  action,
}: {
  tone: keyof typeof NOTICE_TONES;
  icon: typeof Cloud;
  text: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div
      className={`pointer-events-auto flex items-center gap-2 rounded-lg border px-3 py-2 text-xs shadow-sm ${NOTICE_TONES[tone]}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span className="flex-1">{text}</span>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="font-medium hover:underline cursor-pointer"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

/** Under the header, where they cannot be missed, and in front of nothing. */
export function StorageNotices() {
  const { user } = useAuth();
  const { ready, status, error, reloadedFromServer, dismissReloadNotice, retry } = useSyncStatus();
  const loadFailed = !ready && status === "error";
  if (user?.canEdit && !reloadedFromServer && !loadFailed) return null;

  return (
    <div className="relative h-0 z-10">
      <div className="absolute top-0 left-12 right-0 space-y-2 px-6 pt-2 pointer-events-none">
        {!user?.canEdit && <NoticeBar tone="neutral" icon={Eye} text={t.readOnlyNotice} />}
        {reloadedFromServer && (
          <NoticeBar
            tone="warning"
            icon={RefreshCw}
            text={t.syncReloaded}
            action={{ label: t.syncDismiss, onClick: dismissReloadNotice }}
          />
        )}
        {loadFailed && (
          <NoticeBar
            tone="error"
            icon={CloudOff}
            text={error || t.syncLoadFailed}
            action={{ label: t.syncRetry, onClick: retry }}
          />
        )}
      </div>
    </div>
  );
}
