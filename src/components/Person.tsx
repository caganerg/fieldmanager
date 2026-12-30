"use client";

import { ROLE_BADGES, ROLE_COLORS, ROLE_SHORT_TITLES, initialsFor, type AccountRole } from "@/lib/auth";
import { t } from "@/lib/translations";

/** How a person is drawn, in the header, in the team panel and on the Users page. */

interface PersonLike {
  name: string;
  username: string;
  role: AccountRole;
}

/** The name, or what they sign in with while there is none. */
export function personName(person: Pick<PersonLike, "name" | "username">): string {
  return person.name || person.username;
}

const AVATAR_SIZES = {
  xs: "w-6 h-6 text-[11px]",
  sm: "w-8 h-8 text-xs",
  md: "w-10 h-10 text-sm",
};

export function Avatar({ person, size }: { person: PersonLike; size: keyof typeof AVATAR_SIZES }) {
  return (
    <span
      aria-hidden
      className={`shrink-0 rounded-full flex items-center justify-center font-bold ${AVATAR_SIZES[size]} ${ROLE_COLORS[person.role]}`}
    >
      {initialsFor(person)}
    </span>
  );
}

export function RoleBadge({ role, label = ROLE_SHORT_TITLES[role] }: { role: AccountRole; label?: string }) {
  return (
    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ROLE_BADGES[role]}`}>
      {label}
    </span>
  );
}

/** Beside the row that is the reader's own. */
export function YouBadge() {
  return (
    <span className="shrink-0 rounded bg-brand-100 px-1.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-900/60 dark:text-brand-300">
      {t.team.you}
    </span>
  );
}
