"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  KeyRound,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RotateCcw,
  ShieldAlert,
  Users,
} from "lucide-react";

import AccountDialog from "@/components/AccountDialog";
import ChangePasswordDialog from "@/components/ChangePasswordDialog";
import { useAuth } from "@/components/AuthProvider";
import { Avatar, RoleBadge, YouBadge, personName } from "@/components/Person";
import { Button } from "@/components/ui/button";
import {
  ACCOUNT_ROLES,
  ROLE_ACCESS,
  ROLE_TITLES,
  hasAllFields,
  type PublicAccount,
} from "@/lib/auth";
import { formatMoment } from "@/lib/format";
import { t } from "@/lib/translations";
import { deleteAccount, refreshAccounts, useAccounts, useFieldNames } from "@/lib/use-accounts";
import { useNotice } from "@/lib/use-notice";


/**
 * The Users page: the same list of people as the panel on the map, with room to
 * see all of it at once.
 *
 * One record per person — profile, role, assigned fields and the sign-in they
 * use if they have one — read through `useAccounts`, so a change made here
 * shows up in the panel and the other way round.
 */

export default function UsersPage() {
  const router = useRouter();
  const { user, status, ready, logout } = useAuth();
  const signedIn = status === "authenticated";

  const { accounts, isLoading, isValidating, error } = useAccounts(signedIn);

  const [editing, setEditing] = useState<PublicAccount | null>(null);
  const [isAccountDialogOpen, setIsAccountDialogOpen] = useState(false);
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  const fields = useFieldNames(user !== null);
  const { message: notice, show: showNotice } = useNotice();
  const [actionError, setActionError] = useState<string | null>(null);

  const isAdmin = user?.isAdmin === true;

  // A guest has nothing to manage here, and no way to be told anything useful
  // on this page, so send them to sign in.
  useEffect(() => {
    if (ready && status === "guest") router.replace("/login");
  }, [ready, status, router]);

  /** Null adds somebody new. */
  const openForm = (account: PublicAccount | null) => {
    setEditing(account);
    setIsAccountDialogOpen(true);
  };

  const removeAccount = async (account: PublicAccount) => {
    if (!window.confirm(t.team.confirmRemove.replace("{name}", account.name))) return;
    const result = await deleteAccount(account.id);
    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    setActionError(null);
    showNotice(t.team.personRemoved.replace("{name}", account.name));
  };

  if (!user) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-zinc-100 dark:bg-zinc-950">
        <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
      </div>
    );
  }

  const me = accounts.find((account) => account.id === user.id);

  return (
    <div className="min-h-dvh bg-zinc-100 dark:bg-zinc-950">
      <header className="h-16 border-b border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/80">
        <div className="mx-auto flex h-full max-w-5xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-1.5 text-sm font-medium text-zinc-500 hover:text-brand-600 dark:text-zinc-400 dark:hover:text-brand-400"
            >
              <ArrowLeft className="w-4 h-4" />
              {t.backToMap}
            </Link>
            <span className="h-4 w-px bg-zinc-200 dark:bg-zinc-700" />
            <h1 className="flex items-center gap-2 text-base font-semibold text-zinc-800 dark:text-zinc-100">
              <Users className="w-4 h-4 text-brand-600 dark:text-brand-400" />
              {t.accountsTitle}
            </h1>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => logout().then(() => router.replace("/login"))}
          >
            <LogOut className="w-3.5 h-3.5" />
            {t.signOutBtn}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-8 space-y-8">
        {notice && (
          <p className="rounded-lg border border-brand-200 dark:border-brand-900 bg-brand-50 dark:bg-brand-950/60 px-3 py-2 text-xs text-brand-700 dark:text-brand-300">
            {notice}
          </p>
        )}

        {/* Your own record: the one thing every role can act on. */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <Avatar person={user} size="md" />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
                  {personName(user)}
                  <span className="ml-2 text-xs font-normal text-zinc-500 dark:text-zinc-400">
                    {t.hasLoginLabel} @{user.username}
                  </span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <RoleBadge role={user.role} label={ROLE_TITLES[user.role]} />
                  {user.mustChangePassword && (
                    <span className="flex items-center gap-1 rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                      <ShieldAlert className="w-3 h-3" />
                      {t.defaultPasswordBadge}
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {ROLE_ACCESS[user.role]}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {me && (
                <Button size="lg" variant="outline" onClick={() => openForm(me)}>
                  <Pencil className="w-4 h-4" />
                  {t.editUserBtn}
                </Button>
              )}
              <Button size="lg" variant="outline" onClick={() => setIsPasswordOpen(true)}>
                <KeyRound className="w-4 h-4" />
                {t.changePasswordBtn}
              </Button>
            </div>
          </div>
        </section>

        {/* Everyone, and what each of them may do. */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 px-6 py-4">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                <Users className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                {t.usersTitle} ({accounts.length})
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{t.accountsDesc}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={refreshAccounts} disabled={isValidating}>
                {isValidating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                {t.team.refresh}
              </Button>
              {isAdmin && (
                <Button size="sm" onClick={() => openForm(null)}>
                  <Plus className="w-3.5 h-3.5" />
                  {t.addAccountBtn}
                </Button>
              )}
            </div>
          </div>

          {!isAdmin && (
            <p className="border-b border-zinc-200 dark:border-zinc-800 px-6 py-3 text-xs text-zinc-500 dark:text-zinc-400">
              {t.accountsAdminOnly}
            </p>
          )}

          {(error || actionError) && (
            <p className="m-6 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {actionError || error}
            </p>
          )}

          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {accounts.map((account) => {
              const isMe = account.id === user.id;
              return (
                <li
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-6 py-4"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar person={account} size="sm" />
                    <div className="min-w-0 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-zinc-900 dark:text-zinc-50">
                        {personName(account)}
                        {isMe && <YouBadge />}
                        <RoleBadge role={account.role} />
                        {account.hasLogin ? (
                          <span className="flex items-center gap-1 text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                            <KeyRound className="w-3 h-3" />@{account.username}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 rounded-full border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:text-amber-300">
                            <KeyRound className="w-3 h-3" />
                            {t.noLoginBadge}
                          </span>
                        )}
                        {account.mustChangePassword && (
                          <span className="rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                            {t.defaultPasswordBadge}
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                        {account.email || "—"} ·{" "}
                        {hasAllFields(account)
                          ? t.allFieldsAccess
                          : t.team.fieldCount.replace("{n}", String(account.assignedFieldIds.length))}
                        {isAdmin && ` · ${t.lastSignIn}: ${formatMoment(account.lastLoginAt) || t.neverSignedIn}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    {(isAdmin || isMe) && (
                      <Button variant="ghost" size="sm" onClick={() => openForm(account)}>
                        <Pencil className="w-3.5 h-3.5" />
                        {t.editUserBtn}
                      </Button>
                    )}
                    {isAdmin && !isMe && (
                      <Button variant="destructive" size="sm" onClick={() => removeAccount(account)}>
                        {t.deleteBtn}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
            {accounts.length === 0 && !isLoading && (
              <li className="px-6 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
                {t.team.empty}
              </li>
            )}
          </ul>
        </section>

        {/* What the roles mean — the same rules the server enforces. */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
            {t.usersTabRoles}
          </h2>
          <dl className="grid gap-3 sm:grid-cols-2">
            {ACCOUNT_ROLES.map((role) => (
              <div
                key={role}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3"
              >
                <dt className="flex items-center justify-between text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                  {ROLE_TITLES[role]}
                  <RoleBadge
                    role={role}
                    label={String(accounts.filter((account) => account.role === role).length)}
                  />
                </dt>
                <dd className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {ROLE_ACCESS[role]}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </main>

      <AccountDialog
        open={isAccountDialogOpen}
        onOpenChange={setIsAccountDialogOpen}
        account={editing}
        fields={fields}
        onDone={showNotice}
      />
      <ChangePasswordDialog open={isPasswordOpen} onOpenChange={setIsPasswordOpen} />
    </div>
  );
}
