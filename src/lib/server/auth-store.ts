import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";

import {
  ALL_FIELDS,
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_ADMIN_USERNAME,
  isAccountRole,
  normalizeUsername,
  type AccountRole,
  type PublicAccount,
} from "@/lib/auth";
import { dataDir, openDatabase } from "@/lib/server/sqlite";

/**
 * The people in a workspace — profile and credentials in one record — kept in
 * their own database next to the field data.
 *
 * A separate file rather than more tables beside the fields on purpose: the
 * field document is read and rewritten wholesale by every browser that is signed
 * in, and password hashes must never be anywhere near that trip. It also means
 * deleting this file is the documented way back from a lost administrator
 * password, and that costs no field data. Nothing here is ever handed to a
 * client except through `toPublicAccount`, which leaves the hash behind.
 *
 * An account without a `passwordHash` is a person who cannot sign in yet. Every
 * other thing about them — role, assigned fields — is the same record the login
 * uses.
 *
 * Password hashing is deliberately slow and must stay outside the transactions
 * here: they hold the write lock and block the process until they finish. So a
 * function hashes first and checks second, inside the transaction, against
 * whatever is true by then.
 *
 * Only import this from a route handler or another server module.
 */

const FILE_NAME = "fieldmanager-auth.db";

/** Append-only; see `openDatabase`. */
const MIGRATIONS = [
  `
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    role TEXT NOT NULL,
    assigned_field_ids TEXT NOT NULL,
    password_hash TEXT NOT NULL DEFAULT '',
    must_change_password INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  );
  -- An empty username is a directory entry that cannot sign in, and there may be
  -- many of those, so the rule only covers the ones that can.
  CREATE UNIQUE INDEX accounts_username ON accounts (username) WHERE username <> '';

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_account ON sessions (account_id);
  CREATE INDEX sessions_expiry ON sessions (expires_at);
  `,
];

/** How long a browser stays signed in after logging in. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const MAX_ACCOUNTS = 500;

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number
) => Promise<Buffer>;

const SCRYPT_KEY_BYTES = 64;

interface StoredAccount {
  id: string;
  /** Empty for a person who has no way to sign in yet. */
  username: string;
  name: string;
  email: string;
  phone: string;
  role: AccountRole;
  assignedFieldIds: string[];
  /** Empty when there is no login; never leaves this module. */
  passwordHash: string;
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

interface AccountRow {
  id: string;
  username: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  assigned_field_ids: string;
  password_hash: string;
  must_change_password: number;
  created_at: string;
  last_login_at: string | null;
}

function database() {
  return openDatabase(FILE_NAME, MIGRATIONS);
}

const MAX_ASSIGNED_FIELDS = 2000;

function sanitizeAssignedFields(value: unknown): string[] {
  if (!Array.isArray(value)) return [ALL_FIELDS];
  const ids = value
    .slice(0, MAX_ASSIGNED_FIELDS)
    .filter((id): id is string => typeof id === "string" && id !== "")
    .map((id) => id.slice(0, 64));
  // "all" is exclusive: keeping it alongside single ids would leave two
  // answers to the same question.
  return ids.includes(ALL_FIELDS) ? [ALL_FIELDS] : ids;
}

function toAccount(row: AccountRow): StoredAccount {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    email: row.email,
    phone: row.phone,
    // An unreadable role falls back to the least privileged one, never to admin.
    role: isAccountRole(row.role) ? row.role : "viewer",
    assignedFieldIds: JSON.parse(row.assigned_field_ids) as string[],
    passwordHash: row.password_hash,
    mustChangePassword: row.must_change_password === 1,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? undefined,
  };
}

function findAccount(id: string): StoredAccount | null {
  const row = database().query("SELECT * FROM accounts WHERE id = ?").get(id) as AccountRow | null;
  return row ? toAccount(row) : null;
}

function usernameTaken(username: string, exceptId = ""): boolean {
  return (
    database()
      .query("SELECT 1 FROM accounts WHERE username = ? AND id <> ?")
      .get(username, exceptId) !== null
  );
}

function adminCount(): number {
  const { count } = database()
    .query("SELECT COUNT(*) AS count FROM accounts WHERE role = 'admin'")
    .get() as { count: number };
  return count;
}

function accountCount(): number {
  const { count } = database().query("SELECT COUNT(*) AS count FROM accounts").get() as {
    count: number;
  };
  return count;
}

function insertAccount(account: StoredAccount): void {
  database()
    .query(
      `INSERT INTO accounts (id, username, name, email, phone, role, assigned_field_ids,
         password_hash, must_change_password, created_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      account.id,
      account.username,
      account.name,
      account.email,
      account.phone,
      account.role,
      JSON.stringify(account.assignedFieldIds),
      account.passwordHash,
      account.mustChangePassword ? 1 : 0,
      account.createdAt,
      account.lastLoginAt ?? null
    );
}

function writeAccount(account: StoredAccount): void {
  database()
    .query(
      `UPDATE accounts SET username = ?, name = ?, email = ?, phone = ?, role = ?,
         assigned_field_ids = ?, password_hash = ?, must_change_password = ?
       WHERE id = ?`
    )
    .run(
      account.username,
      account.name,
      account.email,
      account.phone,
      account.role,
      JSON.stringify(account.assignedFieldIds),
      account.passwordHash,
      account.mustChangePassword ? 1 : 0,
      account.id
    );
}

function endSessions(accountId: string): void {
  database().query("DELETE FROM sessions WHERE account_id = ?").run(accountId);
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, SCRYPT_KEY_BYTES);
  return `scrypt$${salt.toString("base64")}$${derived.toString("base64")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltPart, hashPart] = stored.split("$");
  if (scheme !== "scrypt" || !saltPart || !hashPart) return false;
  const expected = Buffer.from(hashPart, "base64");
  const derived = await scrypt(password, Buffer.from(saltPart, "base64"), expected.length);
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

/** What a session token is stored as, so the file cannot be replayed. */
export function sessionTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * The client's view of a person. `full` is for administrators and for the
 * account itself: everybody signed in may see the directory, but when somebody
 * last signed in, and which accounts still carry a password they did not
 * choose, is not everybody's business.
 */
export function toPublicAccount(account: StoredAccount, full = false): PublicAccount {
  return {
    id: account.id,
    username: account.username,
    hasLogin: account.passwordHash !== "",
    name: account.name,
    email: account.email,
    phone: account.phone,
    role: account.role,
    assignedFieldIds: account.assignedFieldIds,
    createdAt: account.createdAt,
    ...(full
      ? {
          lastLoginAt: account.lastLoginAt,
          mustChangePassword: account.mustChangePassword,
        }
      : {}),
  };
}

/**
 * Creates the first administrator if there are no accounts yet.
 *
 * The password is `FIELDMANAGER_ADMIN_PASSWORD` when the operator set one, and
 * the documented default otherwise. Landing on the default flags the account so
 * every sign-in asks for a new password until it is changed — the app is
 * reachable the moment it starts, and it keeps saying so until it is not.
 *
 * Cheap enough to run per request now that "are there accounts" is one query.
 * Two first requests can both get past that check and both hash; the second
 * check, inside the transaction, is what leaves one administrator.
 */
export async function ensureReady(): Promise<void> {
  if (accountCount() > 0) return;

  const configured = (process.env.FIELDMANAGER_ADMIN_PASSWORD || "").trim();
  const password = configured || DEFAULT_ADMIN_PASSWORD;
  const passwordHash = await hashPassword(password);

  const created = database()
    .transaction(() => {
      if (accountCount() > 0) return false;
      insertAccount({
        id: randomUUID(),
        username: DEFAULT_ADMIN_USERNAME,
        name: "Yönetici",
        email: "",
        phone: "",
        role: "admin",
        assignedFieldIds: [ALL_FIELDS],
        passwordHash,
        mustChangePassword: configured === "",
        createdAt: new Date().toISOString(),
      });
      return true;
    })
    .immediate();

  if (created) {
    console.info(
      configured
        ? `Field Manager: created the "${DEFAULT_ADMIN_USERNAME}" account with FIELDMANAGER_ADMIN_PASSWORD.`
        : `Field Manager: created the "${DEFAULT_ADMIN_USERNAME}" account with the default password "${DEFAULT_ADMIN_PASSWORD}". Change it after signing in.`
    );
  }
}

export async function listAccounts(full = false): Promise<PublicAccount[]> {
  await ensureReady();
  const rows = database().query("SELECT * FROM accounts").all() as AccountRow[];
  return rows
    .map((row) => toPublicAccount(toAccount(row), full))
    .sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username));
}

export interface CreateAccountInput {
  name: string;
  email?: string;
  phone?: string;
  role: AccountRole;
  assignedFieldIds?: string[];
  /** Both, or neither: a person can be added without a way to sign in. */
  username?: string;
  password?: string;
}

export type StoreResult<T> = { ok: true; value: T } | { ok: false; error: string; status: number };

const ONLY_ADMIN = {
  ok: false as const,
  error: "Tek yönetici bu hesap; önce başka bir hesabı yönetici yapın.",
  status: 409,
};

const NO_SUCH_ACCOUNT = {
  ok: false as const,
  error: "Böyle bir hesap yok.",
  status: 404,
};

const USERNAME_TAKEN = {
  ok: false as const,
  error: "Bu kullanıcı adı alınmış.",
  status: 409,
};

export async function createAccount(input: CreateAccountInput): Promise<StoreResult<PublicAccount>> {
  const username = normalizeUsername(input.username);
  const password = input.password || "";
  const passwordHash = password ? await hashPassword(password) : "";

  return database()
    .transaction((): StoreResult<PublicAccount> => {
      if (username && usernameTaken(username)) return USERNAME_TAKEN;
      if (accountCount() >= MAX_ACCOUNTS) {
        return { ok: false, error: "Hesap sınırına ulaşıldı.", status: 409 };
      }
      const account: StoredAccount = {
        id: randomUUID(),
        username,
        name: input.name.slice(0, 128),
        email: (input.email || "").slice(0, 128),
        phone: (input.phone || "").slice(0, 64),
        role: input.role,
        assignedFieldIds: sanitizeAssignedFields(input.assignedFieldIds ?? [ALL_FIELDS]),
        passwordHash,
        // Somebody else chose this password, so the owner is asked to replace it.
        mustChangePassword: password !== "",
        createdAt: new Date().toISOString(),
      };
      insertAccount(account);
      return { ok: true, value: toPublicAccount(account, true) };
    })
    .immediate();
}

export interface UpdateAccountInput {
  name?: string;
  email?: string;
  phone?: string;
  role?: AccountRole;
  assignedFieldIds?: string[];
  /** Gives a login to somebody who had none, or replaces an existing one. */
  username?: string;
  password?: string;
}

export async function updateAccount(
  id: string,
  input: UpdateAccountInput
): Promise<StoreResult<PublicAccount>> {
  const passwordHash = input.password ? await hashPassword(input.password) : "";

  return database()
    .transaction((): StoreResult<PublicAccount> => {
      const account = findAccount(id);
      if (!account) return NO_SUCH_ACCOUNT;

      if (input.role && input.role !== account.role && account.role === "admin") {
        // Demoting the last administrator would lock everybody out of account
        // management with no way back except editing the database by hand.
        if (adminCount() <= 1) return ONLY_ADMIN;
      }

      let sessionsEnd = false;

      if (input.username !== undefined) {
        const username = normalizeUsername(input.username);
        if (username && usernameTaken(username, id)) return USERNAME_TAKEN;
        // The two go together, as they do when a person is added: a username
        // alone is taken from everybody else and lets nobody in. One that is
        // already there without a password may stay, or that person could not
        // be edited at all.
        if (
          username &&
          username !== account.username &&
          account.passwordHash === "" &&
          !input.password
        ) {
          return {
            ok: false,
            error: "Kullanıcı adı verirken bir parola da belirleyin.",
            status: 400,
          };
        }
        account.username = username;
        // Taking the username away takes the login with it; leaving a hash
        // behind for a name nobody can type is just a stale secret.
        if (!username) {
          account.passwordHash = "";
          account.mustChangePassword = false;
          sessionsEnd = true;
        }
      }

      if (input.name !== undefined) account.name = input.name.slice(0, 128);
      if (input.email !== undefined) account.email = input.email.slice(0, 128);
      if (input.phone !== undefined) account.phone = input.phone.slice(0, 64);
      if (input.role !== undefined) account.role = input.role;
      if (input.assignedFieldIds !== undefined) {
        account.assignedFieldIds = sanitizeAssignedFields(input.assignedFieldIds);
      }
      if (input.password) {
        if (!account.username) {
          return {
            ok: false,
            error: "Parola belirlemeden önce bu kişiye kullanıcı adı verin.",
            status: 400,
          };
        }
        account.passwordHash = passwordHash;
        account.mustChangePassword = true;
        // A reset password ends the sessions the old one opened.
        sessionsEnd = true;
      }

      writeAccount(account);
      if (sessionsEnd) endSessions(id);
      return { ok: true, value: toPublicAccount(account, true) };
    })
    .immediate();
}

export async function deleteAccount(id: string): Promise<StoreResult<true>> {
  return database()
    .transaction((): StoreResult<true> => {
      const account = findAccount(id);
      if (!account) return NO_SUCH_ACCOUNT;
      if (account.role === "admin" && adminCount() <= 1) return ONLY_ADMIN;
      // Its sessions go with it: the foreign key cascades.
      database().query("DELETE FROM accounts WHERE id = ?").run(id);
      return { ok: true, value: true };
    })
    .immediate();
}

/**
 * Replaces an account's own password. The current one must be given, so a
 * borrowed browser cannot be turned into a permanent account takeover.
 */
export async function changeOwnPassword(
  id: string,
  currentPassword: string,
  newPassword: string,
  keepTokenHash: string | null
): Promise<StoreResult<PublicAccount>> {
  const before = findAccount(id);
  if (!before) return NO_SUCH_ACCOUNT;
  const wrongPassword = {
    ok: false as const,
    error: "Mevcut parola hatalı.",
    status: 403,
  };
  if (!(await verifyPassword(currentPassword, before.passwordHash))) return wrongPassword;
  const passwordHash = await hashPassword(newPassword);

  return database()
    .transaction((): StoreResult<PublicAccount> => {
      const account = findAccount(id);
      if (!account) return NO_SUCH_ACCOUNT;
      // The hash that was verified above may have been replaced while the new
      // one was being computed, and the password given is then not current.
      if (account.passwordHash !== before.passwordHash) return wrongPassword;

      account.passwordHash = passwordHash;
      account.mustChangePassword = false;
      writeAccount(account);
      // Every other browser signed in as this account is signed out; the one
      // doing the changing stays.
      database()
        .query("DELETE FROM sessions WHERE account_id = ? AND token_hash <> ?")
        .run(id, keepTokenHash ?? "");
      return { ok: true, value: toPublicAccount(account, true) };
    })
    .immediate();
}

/** Verifies credentials. Returns the account, or null for any failure. */
export async function authenticate(
  username: string,
  password: string
): Promise<PublicAccount | null> {
  await ensureReady();
  const wanted = normalizeUsername(username);
  const row = wanted
    ? (database()
        .query("SELECT * FROM accounts WHERE username = ? AND password_hash <> ''")
        .get(wanted) as AccountRow | null)
    : null;
  if (!row) {
    // Hash anyway, so a missing username does not answer faster than a wrong
    // password and become a way to enumerate accounts.
    await hashPassword(password);
    return null;
  }
  const account = toAccount(row);
  if (!(await verifyPassword(password, account.passwordHash))) return null;
  return toPublicAccount(account, true);
}

export interface IssuedSession {
  token: string;
  expiresAt: Date;
}

export async function createSession(accountId: string): Promise<IssuedSession> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const now = new Date();
  const db = database();

  db.transaction(() => {
    // Nothing else removes a session that simply ran out.
    db.query("DELETE FROM sessions WHERE expires_at <= ?").run(now.getTime());
    db.query(
      "INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
    ).run(sessionTokenHash(token), accountId, now.toISOString(), expiresAt.getTime());
    db.query("UPDATE accounts SET last_login_at = ? WHERE id = ?").run(now.toISOString(), accountId);
  }).immediate();

  return { token, expiresAt };
}

/** The account a cookie belongs to, or null if it is unknown or expired. */
export async function accountForToken(token: string): Promise<PublicAccount | null> {
  if (!token) return null;
  // A login that has been taken away ends the session with it.
  const row = database()
    .query(
      `SELECT accounts.* FROM sessions
       JOIN accounts ON accounts.id = sessions.account_id
       WHERE sessions.token_hash = ? AND sessions.expires_at > ?
         AND accounts.password_hash <> ''`
    )
    .get(sessionTokenHash(token), Date.now()) as AccountRow | null;
  return row ? toPublicAccount(toAccount(row), true) : null;
}

export async function destroySession(token: string): Promise<void> {
  if (!token) return;
  database().query("DELETE FROM sessions WHERE token_hash = ?").run(sessionTokenHash(token));
}

/** Where the accounts are being kept, for start-up logging and error messages. */
export function authFileLocation(): string {
  return path.join(dataDir(), FILE_NAME);
}
