import { NextRequest } from "next/server";

import { toSessionUser } from "@/lib/auth";
import { ensureReady } from "@/lib/server/auth-store";
import {
  accountFromRequest,
  clearSessionCookie,
  destroyCurrentSession,
  noStoreJson,
  refuseCrossSite,
  storeFailure,
} from "@/lib/server/session";

// Reads the account file on every request; never prerender or cache it.
export const dynamic = "force-dynamic";

/**
 * Who this browser is. A visitor with no cookie is not an error — it is the
 * guest state the app opens in — so this answers `{ user: null }` with a 200
 * rather than a 401 the client would have to special-case.
 */
export async function GET(request: NextRequest) {
  try {
    // Makes sure a fresh installation has an administrator before anybody tries
    // to sign in; the very first page load creates the account database.
    await ensureReady();
    const account = await accountFromRequest(request);
    return noStoreJson({ user: account ? toSessionUser(account) : null });
  } catch (error) {
    return storeFailure(error);
  }
}

/** Signs out: the session record goes, and so does the cookie. */
export async function DELETE(request: NextRequest) {
  const refused = refuseCrossSite(request);
  if (refused) return refused;

  // The cookie goes even if the record could not be removed; a browser holding
  // a token the server no longer honours is worse than a stale row.
  await destroyCurrentSession(request).catch((error) =>
    console.error("Could not clear the session record:", error)
  );
  return clearSessionCookie(noStoreJson({ user: null }), request);
}
