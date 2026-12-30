import { NextRequest } from "next/server";

import { readFieldNames } from "@/lib/server/data-store";
import { dataFailure, noStoreJson, requireAccount } from "@/lib/server/session";

export const dynamic = "force-dynamic";

/**
 * The fields by id and name. The Users page offers them for assignment and needs
 * nothing else of the document, which on a farm of some years is megabytes.
 */
export async function GET(request: NextRequest) {
  const auth = await requireAccount(request);
  if ("response" in auth) return auth.response;
  try {
    return noStoreJson({ fields: await readFieldNames() });
  } catch (error) {
    return dataFailure(error, "Kayıtlı veriler okunamadı.");
  }
}
