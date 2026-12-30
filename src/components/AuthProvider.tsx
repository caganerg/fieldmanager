"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { unload } from "swr";

import { type PublicAccount, type SessionUser } from "@/lib/auth";
import { readError } from "@/lib/http";
import { t } from "@/lib/translations";

/**
 * Who this browser is signed in as.
 *
 * The session itself is an httpOnly cookie the browser cannot read, so this
 * asks the server once on mount and keeps the answer. Nothing here is
 * persisted: a reload asks again, which is what makes a revoked account or a
 * reset password take effect without the client having to be told.
 *
 * `status` starts at "loading" so no page has to guess whether an empty user
 * means guest or means the answer has not arrived — the difference matters,
 * since one of them redirects.
 */

const SESSION_ENDPOINT = "/api/auth/session";

export type AuthStatus = "loading" | "guest" | "authenticated";

interface AuthContextValue {
  status: AuthStatus;
  user: SessionUser | null;
  /** True once the first session request has come back, either way. */
  ready: boolean;
  error: string | null;
  login: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  /** The signed-in person changed their own profile; the session shows it. */
  showProfile: (account: PublicAccount) => void;
  /** Re-reads the session; used after a 401 from another endpoint. */
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>.");
  return value;
}

interface SessionAnswer {
  user: SessionUser | null;
  error: string | null;
}

/**
 * Asks the server who this browser is. Kept outside the component and free of
 * state so both the first read and every later refresh go through one path.
 */
async function fetchSession(): Promise<SessionAnswer> {
  try {
    const response = await fetch(SESSION_ENDPOINT, { cache: "no-store" });
    if (!response.ok) throw new Error(t.serverResponded.replace("{status}", String(response.status)));
    const body = (await response.json()) as { user: SessionUser | null };
    return { user: body.user, error: null };
  } catch (sessionError) {
    console.error("Could not read the session:", sessionError);
    // An unreachable server is treated as signed out. Showing the workspace
    // shell to somebody the server will refuse anyway only misleads them.
    return {
      user: null,
      error: sessionError instanceof Error ? sessionError.message : t.couldNotReachServer,
    };
  }
}

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Every change of who is signed in goes through here, because what SWR holds
   * was fetched as somebody: the directory with an administrator's extra
   * fields, the model list, the weather. The cache lives as long as the page, so
   * the next person on this computer would be shown it.
   *
   * `unload` rather than a `mutate` over every key: that leaves the requests of
   * the last few minutes marked as made, and the weather, which is asked for
   * once in ten, would stay empty for whoever comes next.
   */
  const identityRef = useRef<string | null>(null);
  const showUser = useCallback((next: SessionUser | null) => {
    const identity = next ? `${next.id}:${next.role}` : null;
    if (identityRef.current !== null && identityRef.current !== identity) {
      unload({ revalidate: false });
    }
    identityRef.current = identity;
    setUser(next);
    setStatus(next ? "authenticated" : "guest");
  }, []);

  // What stays on screen after a change of role is asked for again, once the
  // new role is drawn: before that, a list only an administrator may read would
  // be asked for by somebody who no longer is one.
  const identity = user ? `${user.id}:${user.role}` : null;
  const drawnIdentityRef = useRef<string | null>(null);
  useEffect(() => {
    const previous = drawnIdentityRef.current;
    drawnIdentityRef.current = identity;
    if (previous !== null && identity !== null && previous !== identity) {
      unload({ revalidate: true });
    }
  }, [identity]);

  // The profile and nothing else: what the session may do is the session's to say.
  const showProfile = useCallback(({ id, name, email, phone }: PublicAccount) => {
    setUser((prev) => (prev?.id === id ? { ...prev, name, email, phone } : prev));
  }, []);

  const applySession = useCallback((answer: SessionAnswer) => {
    showUser(answer.user);
    setError(answer.error);
    setReady(true);
  }, [showUser]);

  const refresh = useCallback(async () => {
    applySession(await fetchSession());
  }, [applySession]);

  useEffect(() => {
    let cancelled = false;
    fetchSession().then((answer) => {
      if (!cancelled) applySession(answer);
    });
    return () => {
      cancelled = true;
    };
  }, [applySession]);

  const login = useCallback(async (username: string, password: string) => {
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!response.ok) {
        return { ok: false, error: await readError(response, t.couldNotSignIn) };
      }
      const body = (await response.json()) as { user: SessionUser };
      showUser(body.user);
      setError(null);
      return { ok: true };
    } catch (loginError) {
      console.error("Could not sign in:", loginError);
      return { ok: false, error: t.couldNotReachServer };
    }
  }, [showUser]);

  const logout = useCallback(async () => {
    try {
      await fetch(SESSION_ENDPOINT, { method: "DELETE" });
    } catch (logoutError) {
      console.error("Could not sign out cleanly:", logoutError);
    }
    showUser(null);
  }, [showUser]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      try {
        const response = await fetch("/api/auth/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        if (!response.ok) {
          return { ok: false, error: await readError(response, t.couldNotChangePassword) };
        }
        const body = (await response.json()) as { user: SessionUser };
        showUser(body.user);
        return { ok: true };
      } catch (passwordError) {
        console.error("Could not change the password:", passwordError);
        return { ok: false, error: t.couldNotReachServer };
      }
    },
    [showUser]
  );

  return (
    <AuthContext.Provider
      value={{ status, user, ready, error, login, logout, changePassword, showProfile, refresh }}
    >
      {children}
    </AuthContext.Provider>
  );
}
