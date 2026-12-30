"use client";

import { useEffect, useState, type ComponentType } from "react";
import { Loader2 } from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import GuestScreen from "@/components/GuestScreen";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/translations";

const loadDashboard = () => import("@/components/Dashboard");

function Waiting() {
  return (
    <div className="min-h-dvh flex items-center justify-center bg-zinc-100 dark:bg-zinc-950">
      <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
    </div>
  );
}

function Unavailable() {
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-3 bg-zinc-100 dark:bg-zinc-950 text-sm text-zinc-600 dark:text-zinc-300">
      <p role="alert">{t.dashboardUnavailable}</p>
      <Button onClick={() => window.location.reload()}>{t.reloadPage}</Button>
    </div>
  );
}

/**
 * The gate. A visitor is a guest until the server says otherwise, and the
 * dashboard — with the provider that reads and writes the workspace — is only
 * mounted for a session the server has recognised. It is mounted anew for another
 * person, who can take this tab over without a sign-out in it: the session
 * belongs to the browser, and the conversation with the assistant to one of them.
 */
export default function Page() {
  const { status, ready, user } = useAuth();

  const [Dashboard, setDashboard] = useState<ComponentType | null>(null);
  const [isMissing, setIsMissing] = useState(false);

  // Fetched while the session is being asked about rather than after the answer.
  // It is code, not data: a guest who downloads it has been told nothing. It is
  // fetched here, in the browser, because Leaflet needs `window`, and by hand
  // because `next/dynamic` goes through Suspense: React keeps a fallback up for
  // 300 ms once it has shown, and the map came that much later.
  useEffect(() => {
    loadDashboard().then(
      (module) => setDashboard(() => module.default),
      // The connection, or a page left open over an update of the server.
      () => setIsMissing(true)
    );
  }, []);

  if (!ready) return <Waiting />;
  if (status !== "authenticated") return <GuestScreen />;
  if (isMissing) return <Unavailable />;
  if (!Dashboard) return <Waiting />;
  return <Dashboard key={user?.id} />;
}
