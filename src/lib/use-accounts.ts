"use client";

import useSWR, { mutate } from "swr";

import { type AccountRole, type PublicAccount } from "@/lib/auth";
import { readError } from "@/lib/http";
import { t } from "@/lib/translations";

/**
 * The one list of people, shared by the team panel and the Users page.
 *
 * SWR keeps a single cache entry behind `/api/accounts`, so both views show the
 * same rows and a change made in either refreshes the other — the whole point
 * of merging the directory and the accounts into one record is undone if two
 * components each keep their own copy.
 */

const ENDPOINT = "/api/accounts";
const FIELDS_ENDPOINT = "/api/fields";

const NOBODY: PublicAccount[] = [];

async function fetchAccounts(url: string): Promise<PublicAccount[]> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response, t.couldNotLoadTeam));
  return ((await response.json()) as { accounts: PublicAccount[] }).accounts;
}

export function useAccounts(enabled = true) {
  const { data, error, isLoading, isValidating } = useSWR<PublicAccount[], Error>(
    enabled ? ENDPOINT : null,
    fetchAccounts,
    { revalidateOnFocus: false }
  );
  return { accounts: data ?? NOBODY, isLoading, isValidating, error: error?.message ?? null };
}

export function refreshAccounts(): void {
  void mutate(ENDPOINT);
}

export interface FieldName {
  id: string;
  name: string;
}

const NO_FIELDS: FieldName[] = [];

async function fetchFieldNames(url: string): Promise<FieldName[]> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response, t.couldNotLoadFields));
  return ((await response.json()) as { fields: FieldName[] }).fields;
}

/** The fields to assign, for a page the workspace is not loaded on. */
export function useFieldNames(enabled: boolean): FieldName[] {
  const { data } = useSWR(enabled ? FIELDS_ENDPOINT : null, fetchFieldNames, {
    revalidateOnFocus: false,
  });
  return data ?? NO_FIELDS;
}

export interface AccountInput {
  name: string;
  email?: string;
  phone?: string;
  role: AccountRole;
  assignedFieldIds?: string[];
  username?: string;
  password?: string;
}

export type AccountResult = { ok: true; account?: PublicAccount } | { ok: false; error: string };

async function send(url: string, method: string, payload?: unknown): Promise<AccountResult> {
  try {
    const response = await fetch(url, {
      method,
      ...(payload !== undefined && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    });
    if (!response.ok) return { ok: false, error: await readError(response, t.couldNotSave) };
    const body = (await response.json().catch(() => null)) as { account?: PublicAccount } | null;
    await mutate(ENDPOINT);
    return { ok: true, account: body?.account };
  } catch {
    return { ok: false, error: t.couldNotReachServer };
  }
}

export const createAccount = (input: AccountInput) => send(ENDPOINT, "POST", input);
export const updateAccount = (id: string, input: Partial<AccountInput>) =>
  send(`${ENDPOINT}/${id}`, "PATCH", input);
export const deleteAccount = (id: string) => send(`${ENDPOINT}/${id}`, "DELETE");
