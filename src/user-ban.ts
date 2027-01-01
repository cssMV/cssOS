/* Banned accounts.
 *
 * users.banned_at is the record. The ids are kept in memory, so every request can be checked
 * without a query. A banned account is treated as signed out: it can look at public pages like any
 * visitor and do nothing that needs an account. Its works, sales and purchases stay as they are,
 * and after an unban it signs in again and finds everything in place. */
import type express from "express";
import { withClient } from "./db/index";

let banned = new Set<string>();

export const isBanned = (userId: unknown): boolean => banned.size > 0 && banned.has(String(userId || ""));

export async function refreshBans(): Promise<void> {
  const r = await withClient((c) => c.query<{ id: string }>(`SELECT id::text FROM users WHERE banned_at IS NOT NULL`));
  banned = new Set(r.rows.map((x) => x.id));
}

/** Mount right after the session. Every way of signing in ends in req.session.user_id. */
export const banGate: express.RequestHandler = (req, _res, next) => {
  const s = req.session as any;
  if (banned.size && s) {
    if (isBanned(s.user_id)) {
      for (const k of ["user_id", "passkey_subject_key", "auth_provider"]) delete s[k];
    }
    if (Array.isArray(s.known_user_ids) && s.known_user_ids.some(isBanned)) {
      s.known_user_ids = s.known_user_ids.filter((id: string) => !isBanned(id));
    }
  }
  next();
};

export type BanResult = "ok" | "not_found" | "is_admin";

/** `who` is a user id or a username. */
export async function setBan(
  who: string, ban: boolean, isAdminEmail: (email: string | null) => boolean,
): Promise<{ result: BanResult; userId?: string }> {
  const found = await withClient((c) => c.query<{ id: string; email: string | null }>(
    `SELECT id::text, email FROM users WHERE id::text = lower($1) OR lower(username) = lower($1)
      ORDER BY (id::text = lower($1)) DESC LIMIT 1`, [who.trim()]));
  const user = found.rows[0];
  if (!user) return { result: "not_found" };
  if (ban && isAdminEmail(user.email)) return { result: "is_admin", userId: user.id };
  await withClient((c) => c.query(
    ban ? `UPDATE users SET banned_at = COALESCE(banned_at, now()) WHERE id = $1::uuid`
        : `UPDATE users SET banned_at = NULL WHERE id = $1::uuid`, [user.id]));
  await refreshBans();
  if (ban) {
    // The Rust service reads these two tables itself, so end the sessions there as well.
    for (const q of [
      `DELETE FROM "session" WHERE sess->>'user_id' = $1`,
      `UPDATE sessions SET revoked_at = now() WHERE user_id::text = $1 AND revoked_at IS NULL`,
    ]) {
      await withClient((c) => c.query(q, [user.id])).catch((err) => {
        if (err?.code !== "42P01" && err?.code !== "42703") throw err; // the table or column is not there
      });
    }
  }
  return { result: "ok", userId: user.id };
}
