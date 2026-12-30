"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Clock,
  Edit,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { useFieldData } from "@/components/FieldDataProvider";
import { Avatar, RoleBadge, YouBadge, personName } from "@/components/Person";
import {
  ACCOUNT_ROLES,
  ROLE_ACCESS,
  ROLE_DESCRIPTIONS,
  ROLE_SHORT_TITLES,
  ROLE_TITLES,
  hasAllFields,
  type AccountRole,
  type PublicAccount,
  type SessionUser,
} from "@/lib/auth";
import { formatShortDate } from "@/lib/format";
import { nameKey } from "@/lib/records";
import type { ActivityItem, ActivityType } from "@/lib/team";
import { t } from "@/lib/translations";
import { useAccounts } from "@/lib/use-accounts";
import { useFarmActions } from "@/lib/use-farm-actions";

/**
 * The team panel in the header: who is on this farm, what each role may do, and
 * what has happened lately.
 *
 * The list it shows is the account list — one record per person, profile and
 * sign-in together — read through `useAccounts`, the same hook the Users page
 * uses. Who you are is the session, and it is shown at the top.
 */

type Tab = "team" | "roles" | "activity";

interface TeamPanelProps {
  user: SessionUser;
  /** What was just changed. */
  notice: string | null;
  onDismissNotice: () => void;
  onClose: () => void;
  onChangePassword: () => void;
  /** Null adds somebody new. */
  onEditPerson: (account: PublicAccount | null) => void;
}

export default function TeamPanel({
  user,
  notice,
  onDismissNotice,
  onClose,
  onChangePassword,
  onEditPerson,
}: TeamPanelProps) {
  const { accounts, isLoading, error } = useAccounts();
  const { activities } = useFieldData();
  const [activeTab, setActiveTab] = useState<Tab>("team");

  const tabs: { id: Tab; label: string; icon: LucideIcon }[] = [
    { id: "team", label: t.team.tab.replace("{n}", String(accounts.length)), icon: Users },
    { id: "roles", label: t.team.rolesTab, icon: Shield },
    {
      id: "activity",
      label: t.team.activityTab + (activities.length > 0 ? ` (${activities.length})` : ""),
      icon: Clock,
    },
  ];

  return (
    <div className="absolute top-full right-0 mt-2 w-[340px] sm:w-[410px] rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 p-4 shadow-2xl z-50 animate-in fade-in-0 zoom-in-95 duration-150">
      <SessionCard user={user} onClose={onClose} onChangePassword={onChangePassword} />

      <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl mb-3 border border-zinc-200/60 dark:border-zinc-700/50 text-xs font-medium">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            aria-pressed={activeTab === id}
            className={`flex-1 py-1.5 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
              activeTab === id
                ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs font-semibold"
                : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {activeTab === "team" && (
        <PeopleTab
          user={user}
          accounts={accounts}
          isLoading={isLoading}
          error={error}
          onEditPerson={onEditPerson}
        />
      )}
      {activeTab === "roles" && <RolesTab accounts={accounts} />}
      {activeTab === "activity" && <ActivityTab activities={activities} canClear={user.isAdmin} />}

      {notice && (
        <div
          role="status"
          className="mt-3 p-2 bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-[11px] font-medium rounded-lg flex items-center justify-between animate-in fade-in duration-150"
        >
          <span>{notice}</span>
          <button
            onClick={onDismissNotice}
            aria-label={t.closeBtn}
            className="text-zinc-400 hover:text-white dark:hover:text-zinc-900 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}

/** The session, and the ways out of it. */
function SessionCard({
  user,
  onClose,
  onChangePassword,
}: Pick<TeamPanelProps, "user" | "onClose" | "onChangePassword">) {
  const { logout } = useAuth();
  return (
    <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-700/60 mb-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar person={user} size="md" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {personName(user)}
              </h4>
              <RoleBadge role={user.role} />
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate flex items-center gap-1 mt-0.5">
              <Mail className="w-3 h-3 opacity-70" />
              {user.email || `@${user.username}`}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/50 dark:hover:bg-zinc-700/50 transition-colors"
          title={t.closeBtn}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {user.mustChangePassword && (
        <button
          onClick={onChangePassword}
          className="mt-2.5 w-full flex items-center gap-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-2 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer"
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1 text-left">{t.changePasswordPrompt}</span>
        </button>
      )}

      <div className="mt-2.5 pt-2.5 border-t border-zinc-200/60 dark:border-zinc-700/50 flex items-center justify-between text-[11px]">
        <span className="text-brand-600 dark:text-brand-400 font-medium">{t.activeUser}</span>
        <div className="flex items-center gap-1">
          <button
            onClick={onChangePassword}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md text-zinc-600 dark:text-zinc-300 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 transition-colors cursor-pointer"
          >
            <KeyRound className="w-3 h-3" />
            {t.changePasswordBtn}
          </button>
          <button
            onClick={() => logout()}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md text-zinc-600 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
          >
            <LogOut className="w-3 h-3" />
            {t.signOutBtn}
          </button>
        </div>
      </div>
    </div>
  );
}

function matches(account: PublicAccount, query: string): boolean {
  const wanted = nameKey(query);
  return [account.name, account.email, account.username, ROLE_TITLES[account.role]].some((text) =>
    nameKey(text).includes(wanted)
  );
}

function PeopleTab({
  user,
  accounts,
  isLoading,
  error,
  onEditPerson,
}: {
  accounts: PublicAccount[];
  isLoading: boolean;
  error: string | null;
} & Pick<TeamPanelProps, "user" | "onEditPerson">) {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<"all" | AccountRole>("all");
  const shown = accounts.filter(
    (account) => (role === "all" || account.role === role) && matches(account, query)
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.team.search}
            aria-label={t.team.search}
            className="w-full pl-8 pr-3 py-1.5 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/80 rounded-lg text-xs outline-none focus:ring-1 focus:ring-brand-500 dark:focus:ring-brand-400 text-zinc-800 dark:text-zinc-200"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              aria-label={t.team.clearSearch}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        <select
          value={role}
          aria-label={t.team.role}
          onChange={(event) => setRole(event.target.value as "all" | AccountRole)}
          className="py-1.5 px-2 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/80 rounded-lg text-xs outline-none text-zinc-700 dark:text-zinc-300 cursor-pointer"
        >
          <option value="all">{t.team.allRoles}</option>
          {ACCOUNT_ROLES.map((option) => (
            <option key={option} value={option}>
              {ROLE_SHORT_TITLES[option]}
            </option>
          ))}
        </select>
      </div>

      <div className="max-h-[260px] overflow-y-auto space-y-1.5 pr-0.5">
        {isLoading ? (
          <div className="flex items-center justify-center py-6 text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
        ) : error ? (
          <div className="text-center py-6 text-xs text-rose-600 dark:text-rose-400">{error}</div>
        ) : shown.length === 0 ? (
          <div className="text-center py-6 text-zinc-400 text-xs">{t.team.noMatch}</div>
        ) : (
          shown.map((account) => (
            <PersonRow key={account.id} account={account} user={user} onEdit={() => onEditPerson(account)} />
          ))
        )}
      </div>

      {user.isAdmin && (
        <button
          onClick={() => onEditPerson(null)}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-primary hover:bg-primary/90 active:scale-[0.99] text-primary-foreground rounded-xl text-xs font-semibold transition-all shadow-sm cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>{t.team.addPerson}</span>
        </button>
      )}

      <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400 text-center px-1">
        {t.teamNotice}{" "}
        <Link href="/users" className="font-medium text-brand-600 dark:text-brand-400 hover:underline">
          {t.manageUsersBtn}
        </Link>
      </p>
    </div>
  );
}

function PersonRow({
  account,
  user,
  onEdit,
}: {
  account: PublicAccount;
  user: SessionUser;
  onEdit: () => void;
}) {
  const isMe = account.id === user.id;
  const editLabel = isMe && !user.isAdmin ? t.team.editProfile : t.team.editPermissions;
  return (
    <div
      className={`flex items-center justify-between p-2 rounded-xl border transition-all ${
        isMe
          ? "bg-brand-50/50 dark:bg-brand-950/30 border-brand-200 dark:border-brand-800/70 shadow-xs"
          : "bg-white dark:bg-zinc-800/40 border-zinc-200/80 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700"
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <Avatar person={account} size="sm" />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-zinc-800 dark:text-zinc-100 truncate">
              {personName(account)}
            </span>
            {isMe && <YouBadge />}
          </div>
          <div className="flex items-center gap-2 text-[10px] text-zinc-400 mt-0.5">
            <RoleBadge role={account.role} />
            <span className="truncate">
              {hasAllFields(account)
                ? t.team.allFields
                : t.team.fieldCount.replace("{n}", String(account.assignedFieldIds.length))}
            </span>
            {/* Whether this person can get in at all is part of the same row
                now, not a separate list. */}
            <span
              className={`flex items-center gap-0.5 ${account.hasLogin ? "" : "text-amber-600 dark:text-amber-400"}`}
              title={
                account.hasLogin
                  ? t.team.signsInAs.replace("{username}", account.username)
                  : t.team.noSignIn
              }
            >
              <KeyRound className="w-3 h-3" />
              {account.hasLogin ? `@${account.username}` : t.noLoginBadge}
            </span>
          </div>
        </div>
      </div>

      {(user.isAdmin || isMe) && (
        <button
          onClick={onEdit}
          className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700/60 rounded-md transition-colors cursor-pointer"
          title={editLabel}
          aria-label={`${personName(account)} — ${editLabel}`}
        >
          <Edit className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

const ROLE_ICONS: Record<AccountRole, LucideIcon> = {
  admin: ShieldCheck,
  agronomist: Layers,
  operator: UserCheck,
  viewer: Shield,
};

/** What each role may actually do. */
function RolesTab({ accounts }: { accounts: PublicAccount[] }) {
  return (
    <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5">
      {ACCOUNT_ROLES.map((role) => {
        const Icon = ROLE_ICONS[role];
        const count = accounts.filter((account) => account.role === role).length;
        return (
          <div
            key={role}
            className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/30"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-bold flex items-center gap-1.5 text-zinc-800 dark:text-zinc-100">
                <Icon className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                {ROLE_TITLES[role]}
              </span>
              <RoleBadge role={role} label={t.team.personCount.replace("{n}", String(count))} />
            </div>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {ROLE_DESCRIPTIONS[role]}
            </p>
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 leading-relaxed mt-1">
              {ROLE_ACCESS[role]}
            </p>
          </div>
        );
      })}
    </div>
  );
}

const ACTIVITY_ICONS: Record<ActivityType, LucideIcon> = {
  field_add: Plus,
  field_edit: Edit,
  field_delete: Trash2,
  group_add: Layers,
  group_delete: Trash2,
  user_add: UserPlus,
  user_edit: UserCheck,
  import: MapPin,
  default: ShieldCheck,
};

const REMOVALS: readonly ActivityType[] = ["field_delete", "group_delete"];

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function formatRelativeTime(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 45) return t.activity.justNow;
  if (seconds < HOUR) {
    return t.activity.minutesAgo.replace("{n}", String(Math.max(1, Math.floor(seconds / MINUTE))));
  }
  if (seconds < DAY) return t.activity.hoursAgo.replace("{n}", String(Math.floor(seconds / HOUR)));
  if (seconds < 2 * DAY) return t.activity.yesterday;
  return formatShortDate(timestamp);
}

function ActivityTab({ activities, canClear }: { activities: ActivityItem[]; canClear: boolean }) {
  const { clearLog } = useFarmActions();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-1 text-[11px] text-zinc-500">
        <span>{t.team.recentActivity}</span>
        {activities.length > 0 && canClear && (
          <button
            onClick={clearLog}
            className="flex items-center gap-1 text-[10px] text-zinc-400 hover:text-rose-600 transition-colors cursor-pointer"
            title={t.team.clearActivity}
          >
            <RotateCcw className="w-3 h-3" />
            {t.team.clear}
          </button>
        )}
      </div>

      <div className="max-h-[270px] overflow-y-auto space-y-1.5 pr-0.5">
        {activities.length === 0 && (
          <div className="text-center py-8 text-zinc-400 text-xs">{t.team.activityEmpty}</div>
        )}
        {activities.map((activity) => {
          const type = activity.type ?? "default";
          const Icon = ACTIVITY_ICONS[type];
          return (
            <div
              key={activity.id}
              className="flex items-start gap-2.5 p-2 rounded-xl border border-zinc-200/70 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/30"
            >
              <Icon
                className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                  REMOVALS.includes(type) ? "text-rose-600 dark:text-rose-400" : "text-zinc-500 dark:text-zinc-400"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate">
                    {activity.user}
                  </span>
                  <span className="text-[10px] text-zinc-400 whitespace-nowrap">
                    {formatRelativeTime(activity.timestamp)}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5 leading-snug">
                  {activity.action}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
