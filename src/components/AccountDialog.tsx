"use client";

import { useId, useState, type ComponentProps } from "react";
import { Edit, Info, KeyRound, Loader2, Trash2, UserPlus } from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ACCOUNT_ROLES,
  ALL_FIELDS,
  MIN_PASSWORD_LENGTH,
  ROLE_ACCESS,
  ROLE_TITLES,
  hasAllFields,
  normalizeUsername,
  type AccountRole,
  type PublicAccount,
} from "@/lib/auth";
import { t } from "@/lib/translations";
import {
  createAccount,
  deleteAccount,
  updateAccount,
  type AccountInput,
  type AccountResult,
  type FieldName,
} from "@/lib/use-accounts";

/**
 * Adding or editing one person, used by both the team panel and the Users page
 * so there is a single form behind the single list.
 *
 * The sign-in part is optional and sits at the bottom: a person can be in the
 * directory without a way in, and an administrator can hand them one here
 * later. Profile fields are open to the person themselves; role, field access
 * and credentials are administrators only, which is also what the API enforces.
 */

interface AccountFormProps {
  /** Null adds somebody new. */
  account: PublicAccount | null;
  /** The fields there are to be responsible for. */
  fields: FieldName[];
  /** Told what was changed, for the message shown after it. */
  onDone: (message: string) => void;
}

export default function AccountDialog({
  open,
  onOpenChange,
  ...form
}: AccountFormProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px] p-6 max-h-[90vh] overflow-y-auto">
        {/* Mounted with each opening, so it starts on whoever opened it. */}
        <AccountForm key={form.account?.id ?? "new"} {...form} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

interface FormState {
  name: string;
  email: string;
  phone: string;
  role: AccountRole;
  assignedFieldIds: string[];
  allFields: boolean;
  username: string;
  password: string;
}

function formFor(account: PublicAccount | null): FormState {
  return {
    name: account?.name ?? "",
    email: account?.email ?? "",
    phone: account?.phone ?? "",
    role: account?.role ?? "agronomist",
    assignedFieldIds: account && !hasAllFields(account) ? account.assignedFieldIds : [],
    allFields: account ? hasAllFields(account) : true,
    username: account?.username ?? "",
    password: "",
  };
}

function AccountForm({ account, fields, onDone, onClose }: AccountFormProps & { onClose: () => void }) {
  const { user, showProfile } = useAuth();
  const [form, setForm] = useState<FormState>(() => formFor(account));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const roleId = useId();

  const isAdmin = user?.isAdmin === true;
  const isSelf = account?.id === user?.id;

  const patch = (changes: Partial<FormState>) => setForm({ ...form, ...changes });

  /** One request at a time; the dialog closes on what went through. */
  const run = async (request: Promise<AccountResult>, message: string, name: string) => {
    setBusy(true);
    setError(null);
    const result = await request;
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // The session holds a copy of the profile, which the header is drawn from.
    if (isSelf && result.account) showProfile(result.account);
    onDone(message.replace("{name}", name));
    onClose();
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const name = form.name.trim();
    if (!name) {
      setError(t.team.nameRequired);
      return;
    }
    const profile = { name, email: form.email.trim(), phone: form.phone.trim() };
    const access = {
      role: form.role,
      assignedFieldIds: form.allFields ? [ALL_FIELDS] : form.assignedFieldIds,
      // Sending the username unchanged is harmless; sending an empty one is
      // how a login is taken away again, which the store handles.
      username: normalizeUsername(form.username),
      ...(form.password && { password: form.password }),
    };
    if (account) {
      const input: Partial<AccountInput> = isAdmin ? { ...profile, ...access } : profile;
      void run(updateAccount(account.id, input), t.team.personUpdated, name);
    } else {
      void run(createAccount({ ...profile, ...access }), t.team.personAdded, name);
    }
  };

  const handleDelete = () => {
    if (!account || !window.confirm(t.team.confirmRemove.replace("{name}", account.name))) return;
    void run(deleteAccount(account.id), t.team.personRemoved, account.name);
  };

  const TitleIcon = account ? Edit : UserPlus;

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center justify-between text-base font-bold text-zinc-900 dark:text-zinc-100">
          <span className="flex items-center gap-2">
            <TitleIcon className="w-5 h-5 text-brand-600" />
            {account ? t.team.editPerson : t.team.addPerson}
          </span>
          {account && isAdmin && !isSelf && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={busy}
              className="mr-6 text-xs text-rose-600 hover:text-rose-700 flex items-center gap-1 p-1 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded transition-colors cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t.deleteBtn}
            </button>
          )}
        </DialogTitle>
        <DialogDescription className="text-xs text-zinc-500 dark:text-zinc-400">
          {isAdmin ? t.team.formHintAdmin : t.team.formHintSelf}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4 mt-3">
        <ProfileField
          label={t.team.name}
          required
          placeholder={t.team.namePlaceholder}
          value={form.name}
          onChange={(name) => patch({ name })}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ProfileField
            label={t.team.email}
            type="email"
            placeholder="ayse@example.com"
            value={form.email}
            onChange={(email) => patch({ email })}
          />
          <ProfileField label={t.team.phone} value={form.phone} onChange={(phone) => patch({ phone })} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={roleId} className="text-xs font-semibold">
            {t.team.role}
          </Label>
          <select
            id={roleId}
            value={form.role}
            disabled={!isAdmin || isSelf}
            onChange={(event) => patch({ role: event.target.value as AccountRole })}
            className="w-full h-9 px-2.5 bg-background border border-input rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-500 disabled:opacity-60"
          >
            {ACCOUNT_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_TITLES[role]}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
            {isSelf && isAdmin ? t.team.ownRole : ROLE_ACCESS[form.role]}
          </p>
        </div>

        <FieldAssignment
          fields={fields}
          disabled={!isAdmin}
          allFields={form.allFields}
          assigned={form.assignedFieldIds}
          onChange={patch}
        />

        {/* Sign-in. Optional: somebody can be on the team without an account. */}
        {isAdmin && (
          <div className="space-y-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
              <KeyRound className="w-3.5 h-3.5 text-brand-600" />
              {t.team.signInSection}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ProfileField
                label={t.team.username}
                placeholder={t.team.usernamePlaceholder}
                disabled={isSelf}
                value={form.username}
                onChange={(username) => patch({ username: normalizeUsername(username) })}
              />
              <ProfileField
                label={account?.hasLogin ? t.newPasswordLabel : t.team.password}
                type="password"
                autoComplete="new-password"
                placeholder={account?.hasLogin ? t.team.passwordPlaceholder : ""}
                disabled={isSelf}
                value={form.password}
                onChange={(password) => patch({ password })}
              />
            </div>
            <p className="flex items-start gap-2 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-brand-600" />
              <span>
                {isSelf
                  ? t.team.ownCredentials
                  : t.team.credentialsHint.replace("{n}", String(MIN_PASSWORD_LENGTH))}
              </span>
            </p>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
          >
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose} className="h-9 text-xs cursor-pointer">
            {t.cancelBtn}
          </Button>
          <Button
            type="submit"
            disabled={busy}
            className="h-9 text-xs bg-primary hover:bg-primary/90 text-primary-foreground font-semibold cursor-pointer"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {account ? t.team.saveChanges : t.team.addPerson}
          </Button>
        </div>
      </form>
    </>
  );
}

function ProfileField({
  label,
  onChange,
  ...input
}: { label: string; onChange: (value: string) => void } & Omit<ComponentProps<"input">, "onChange" | "id">) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-semibold">
        {label}
      </Label>
      <Input
        id={id}
        className="h-9 text-xs"
        onChange={(event) => onChange(event.target.value)}
        {...input}
      />
    </div>
  );
}

/** Which fields this person is responsible for. */
function FieldAssignment({
  fields,
  disabled,
  allFields,
  assigned,
  onChange,
}: {
  fields: FieldName[];
  disabled: boolean;
  allFields: boolean;
  assigned: string[];
  onChange: (changes: { allFields?: boolean; assignedFieldIds: string[] }) => void;
}) {
  return (
    <div className="space-y-2 p-3 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold leading-none">{t.team.assignedFields}</span>
        <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={allFields}
            disabled={disabled}
            onChange={(event) =>
              onChange({
                allFields: event.target.checked,
                assignedFieldIds: event.target.checked ? [] : fields.map((field) => field.id),
              })
            }
            className="rounded text-brand-600 focus:ring-brand-500"
          />
          {t.team.allFields}
        </label>
      </div>
      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">{t.team.assignmentHint}</p>

      {!allFields && (
        <div className="space-y-1.5 max-h-32 overflow-y-auto pt-1">
          {fields.length === 0 && <p className="text-[11px] text-zinc-400">{t.team.noFields}</p>}
          {fields.map((field) => (
            <label
              key={field.id}
              className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
            >
              <input
                type="checkbox"
                disabled={disabled}
                checked={assigned.includes(field.id)}
                onChange={(event) =>
                  onChange({
                    assignedFieldIds: event.target.checked
                      ? [...assigned, field.id]
                      : assigned.filter((id) => id !== field.id),
                  })
                }
                className="rounded text-brand-600 focus:ring-brand-500"
              />
              <span>{field.name}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
