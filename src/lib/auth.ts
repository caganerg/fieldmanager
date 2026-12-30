import { USER_ROLES, type UserRole } from "@/lib/team";

/**
 * One record per person: the profile the team panel shows *and* the credentials
 * they sign in with.
 *
 * There used to be two lists — a team directory in the workspace document and a
 * set of login accounts — and keeping them apart meant adding somebody to the
 * farm twice. They are one thing now. What varies is whether a person has a way
 * in: an account with a username and a password can sign in, one without is a
 * directory entry an administrator can hand a login to later.
 *
 * Like `field-data.ts` this module is deliberately isomorphic — no `node:fs`,
 * no `node:crypto` — so the login form, the route handlers and the store all
 * validate against one definition. The hashing and the file live in
 * `@/lib/server/auth-store`, which never reaches the browser bundle.
 */

export const ACCOUNT_ROLES = USER_ROLES;
export type AccountRole = UserRole;

/** Seeded on first run, and announced in README.md so it can be changed. */
export const DEFAULT_ADMIN_USERNAME = "admin";
export const DEFAULT_ADMIN_PASSWORD = "admin";

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;
export const MAX_USERNAME_LENGTH = 32;

/**
 * Every field a person is assigned to, rather than a list of ids.
 *
 * An assignment says who is responsible for what, and nothing more: every
 * account may see every field, and every one that edits may edit them all. The
 * screens say so, because a list of fields beside a role reads like a limit.
 */
export const ALL_FIELDS = "all";

/**
 * What the browser is allowed to see about a person: never the hash.
 *
 * `lastLoginAt` and `mustChangePassword` are filled in for administrators only
 * — everyone signed in can see the directory, but which accounts are still on a
 * password somebody else chose is not everyone's business.
 */
export interface PublicAccount {
  id: string;
  /** Empty when this person has no way to sign in yet. */
  username: string;
  hasLogin: boolean;
  name: string;
  email: string;
  phone: string;
  role: AccountRole;
  /** Either the single entry "all" or specific field ids. */
  assignedFieldIds: string[];
  createdAt: string;
  lastLoginAt?: string;
  mustChangePassword?: boolean;
}

/** The signed-in account plus what this session may do with it. */
export interface SessionUser extends PublicAccount {
  canEdit: boolean;
  isAdmin: boolean;
  mustChangePassword: boolean;
}

/**
 * Viewers read the workspace but never write it. Enforced on the server in
 * `/api/data`; the client uses the same helper only to grey out the controls
 * that would fail.
 */
export function roleCanEdit(role: AccountRole): boolean {
  return role !== "viewer";
}

export function toSessionUser(account: PublicAccount): SessionUser {
  return {
    ...account,
    mustChangePassword: account.mustChangePassword === true,
    canEdit: roleCanEdit(account.role),
    isAdmin: account.role === "admin",
  };
}

/**
 * Usernames are compared case-insensitively and limited to characters that
 * survive a URL, a shell and a JSON file unchanged.
 */
export function normalizeUsername(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, MAX_USERNAME_LENGTH);
}

export function validateUsername(value: string): string | null {
  if (value.length < 3) return "Kullanıcı adı en az 3 karakter olmalıdır.";
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(value)) {
    return "Kullanıcı adında harf, rakam, nokta, tire ve alt çizgi kullanılabilir; harf veya rakamla başlamalıdır.";
  }
  return null;
}

/**
 * Deliberately a length rule and nothing else. Composition rules push people
 * towards `Passw0rd!`; the honest defence here is length plus the fact that the
 * app is meant to sit on a trusted network.
 */
export function validatePassword(value: string): string | null {
  if (value.length < MIN_PASSWORD_LENGTH) {
    return `Parola en az ${MIN_PASSWORD_LENGTH} karakter olmalıdır.`;
  }
  if (value.length > MAX_PASSWORD_LENGTH) {
    return `Parola en fazla ${MAX_PASSWORD_LENGTH} karakter olabilir.`;
  }
  return null;
}

/** An assignment out of a request; one that is not a list is every field. */
export function readAssignedFields(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return [ALL_FIELDS];
  return value.filter((id): id is string => typeof id === "string");
}

export function isAccountRole(value: unknown): value is AccountRole {
  return typeof value === "string" && (ACCOUNT_ROLES as readonly string[]).includes(value);
}

/* Presentation. Derived rather than stored: two lists of people drifting apart
   is exactly what this module exists to prevent, and a stored initial or colour
   is one more thing that can disagree with the name it belongs to. */

export const ROLE_TITLES: Record<AccountRole, string> = {
  admin: "Sistem Yöneticisi",
  agronomist: "Ziraat Mühendisi",
  operator: "Saha ve Ekipman Operatörü",
  viewer: "Saha Gözlemcisi",
};

/** The short form, for badges where the full title does not fit. */
export const ROLE_SHORT_TITLES: Record<AccountRole, string> = {
  admin: "Yönetici",
  agronomist: "Ziraat Mühendisi",
  operator: "Operatör",
  viewer: "Gözlemci",
};

/** What the role means in this app — the rules the server actually enforces. */
export const ROLE_ACCESS: Record<AccountRole, string> = {
  admin: "Tam erişim; kişileri ve hesapları yönetebilen tek rol.",
  agronomist: "Tüm çalışma alanını görür ve düzenler: tarlalar, gruplar ve kayıtlar.",
  operator: "Tüm çalışma alanını görür ve düzenler: tarlalar, gruplar ve kayıtlar.",
  viewer: "Çalışma alanını görür. Sunucu bu rolden gelen değişiklikleri reddeder.",
};

/** The longer description shown on the Roles tab. */
export const ROLE_DESCRIPTIONS: Record<AccountRole, string> = {
  admin: "Tarla sınırlarını çizer ve yönetir, grup ekler ve kaldırır, kişileri davet eder, çalışma alanını yapılandırır.",
  agronomist: "Sulama, gübreleme ve toprak kayıtlarını oluşturur ve yönetir; hava durumu ile bitki sağlığını izler.",
  operator: "Tarlalardaki günlük işleri yürütür ve yapılanları kaydeder. Tarla ataması sorumluluğu gösterir, erişimi kısıtlamaz.",
  viewer: "Hiçbir şeyi değiştirmeden tarla sınırlarını ve durum bilgilerini izler.",
};

/** The bordered role badge beside a name, in the team panel and on the Users page. */
export const ROLE_BADGES: Record<AccountRole, string> = {
  admin: "bg-brand-100 text-brand-800 dark:bg-brand-950/70 dark:text-brand-300 border-brand-200 dark:border-brand-800",
  agronomist: "bg-brand-100 text-brand-800 dark:bg-brand-950/70 dark:text-brand-300 border-brand-200 dark:border-brand-800",
  operator: "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  viewer: "bg-zinc-100 text-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800",
};

export const ROLE_COLORS: Record<AccountRole, string> = {
  admin: "bg-brand-600 text-white",
  agronomist: "bg-brand-600 text-white",
  operator: "bg-amber-600 text-white",
  viewer: "bg-zinc-600 text-white",
};

/** First and last initial, falling back to the username, then to a dash. */
export function initialsFor(account: { name?: string; username?: string }): string {
  const source = (account.name || account.username || "").trim();
  if (!source) return "–";
  const parts = source.split(/\s+/);
  const initials =
    parts.length > 1
      ? parts[0][0] + parts[parts.length - 1][0]
      : parts[0].slice(0, 2);
  return initials.toUpperCase();
}

export function hasAllFields(account: { assignedFieldIds: string[] }): boolean {
  return account.assignedFieldIds.includes(ALL_FIELDS);
}
