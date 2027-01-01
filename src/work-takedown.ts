/* Works an admin has taken down.
 *
 * One row in work_takedowns hides a work and all its parts, everywhere this server answers:
 * lists lose the entry, links answer "not found". Nothing on the work itself is changed, so
 * lifting the takedown brings it back exactly as it was.
 *
 * Still see it: admins, its owner, and people who bought it.
 *
 * The check sits in front of the routes instead of in their ~170 queries, so a list added
 * later is covered too. While nothing is taken down it does no work. */
import type express from "express";
import { withClient } from "./db/index";

type Hidden = { owner: string; buyers: Set<string> };
let hidden = new Map<string, Hidden>();
/** person_mvs ids and /m share codes that lead to a hidden work. */
let aliases = new Map<string, string>();

const lookup = (id: unknown): Hidden | undefined => {
  const key = String(id || "");
  return hidden.get(key.toLowerCase()) || hidden.get(aliases.get(key) || "");
};

/** True for the public. Accepts a work id, a person-MV id or a share code. */
export function isTakenDown(id: unknown): boolean {
  return hidden.size > 0 && !!lookup(id);
}

export async function refreshTakedowns(): Promise<void> {
  await withClient(async (c) => {
    const works = await c.query<{ id: string; owner: string; buyers: string[] | null }>(
      `SELECT w.id::text, w.user_id::text AS owner,
              (SELECT json_agg(DISTINCT o.buyer_user_id) FROM work_orders o
                WHERE o.work_id IN (w.id, w.root_work_id, w.parent_work_id) AND o.buyer_user_id IS NOT NULL
                  AND o.order_kind IN ('listen','buyout') AND o.status IN ('paid','completed','fulfilled')) AS buyers
         FROM work_takedowns t
         JOIN user_works w ON t.work_id IN (w.id, w.root_work_id, w.parent_work_id)
        WHERE t.lifted_at IS NULL`);
    const next = new Map<string, Hidden>();
    for (const r of works.rows) next.set(r.id, { owner: r.owner, buyers: new Set(r.buyers || []) });
    const links = next.size
      ? await c.query<{ id: string; work_id: string }>(
          `SELECT mv_id::text AS id, work_id::text FROM person_mvs WHERE work_id = ANY($1::uuid[])
           UNION ALL
           SELECT s.shortcode, pm.work_id::text FROM mv_shares s JOIN person_mvs pm ON pm.mv_id = s.mv_id
            WHERE pm.work_id = ANY($1::uuid[])`, [[...next.keys()]])
      : { rows: [] };
    hidden = next;
    aliases = new Map(links.rows.map((r) => [r.id, r.work_id]));
  });
}

/** Reports name either the work or the person-MV made from it. */
async function resolveWorkId(id: string): Promise<string | null> {
  const r = await withClient((c) => c.query<{ id: string }>(
    `SELECT id::text FROM user_works WHERE id::text = $1
     UNION SELECT work_id::text FROM person_mvs WHERE mv_id::text = $1 LIMIT 1`, [id.trim().toLowerCase()]));
  return r.rows[0]?.id || null;
}

/** Returns the work id, or null when there is no such work. */
export async function takeDownWork(id: string, by: string | null, reportId: string | null): Promise<string | null> {
  const workId = await resolveWorkId(id);
  if (!workId) return null;
  await withClient((c) => c.query(
    `INSERT INTO work_takedowns (work_id, taken_down_by, report_id) VALUES ($1::uuid, $2::uuid, $3::uuid)
     ON CONFLICT (work_id) DO UPDATE
        SET taken_down_by = EXCLUDED.taken_down_by, report_id = EXCLUDED.report_id, taken_down_at = now(),
            lifted_at = NULL, lifted_by = NULL
      WHERE work_takedowns.lifted_at IS NOT NULL`, [workId, by, reportId]));
  await refreshTakedowns();
  return workId;
}

export async function restoreWork(id: string, by: string | null): Promise<string | null> {
  const workId = await resolveWorkId(id);
  if (!workId) return null;
  await withClient((c) => c.query(
    `UPDATE work_takedowns SET lifted_at = now(), lifted_by = $2::uuid WHERE work_id = $1::uuid AND lifted_at IS NULL`, [workId, by]));
  await refreshTakedowns();
  return workId;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const GUARDED = /^\/(api|cssapi|m|embed)\//i;
/** Replies that are records, not listings: an order or a chat message must not vanish with the work. */
const RECORDS = /^\/api\/(admin|cssmv|orders|billing|credits|wallet|dm|rooms|reports|user\/blocks)(\/|$)/i;

function namedIds(req: express.Request): unknown[] {
  const ids: unknown[] = req.path.match(UUID) || [];
  const code = /^\/(?:m|embed)\/([0-9a-zA-Z]+)/i.exec(req.path);
  if (code) ids.push(code[1]);
  ids.push(...Object.values(req.query));
  const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
  ids.push(body.work_id, body.workId, body.mv_id);
  return ids;
}

function withoutHidden(value: unknown, blocked: (v: unknown) => boolean): unknown {
  if (Array.isArray(value)) return value.filter((v) => !blocked(v)).map((v) => withoutHidden(v, blocked));
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === "object" && blocked(v) ? null : withoutHidden(v, blocked)]));
}

/** Mount after the session and body parsers, before the routes (and after the API key on /api/v1). */
export function takedownGate(isAdmin: (req: express.Request) => Promise<boolean>): express.RequestHandler {
  return async (req, res, next) => {
    if (!hidden.size || !GUARDED.test(req.path) || req.path.startsWith("/api/admin/")) return next();
    const viewer = String((req as any).cssosApiUser?.id || (req.session as any)?.user_id || "");
    if (viewer && (await isAdmin(req).catch(() => false))) return next();
    const closed = (id: unknown): boolean => {
      const h = typeof id === "string" ? lookup(id) : undefined;
      return !!h && !(viewer && (h.owner === viewer || h.buyers.has(viewer)));
    };
    if (namedIds(req).some(closed)) {
      res.setHeader("Cache-Control", "no-store");
      if (/^\/(m|embed)\//i.test(req.path)) {
        return void res.status(404).type("html").send("<!doctype html><meta charset=utf-8><title>Not found</title><p>This work is not available.</p>");
      }
      return void res.status(404).json({ ok: false, code: "WORK_NOT_FOUND" });
    }
    if (!RECORDS.test(req.path)) {
      const json = res.json.bind(res);
      const blocked = (v: any): boolean =>
        typeof v === "string" ? closed(v) : !!v && typeof v === "object" && !Array.isArray(v) && (closed(v.work_id) || closed(v.id));
      res.json = (body: any) => {
        if (blocked(body) || blocked(body?.data)) {
          res.status(404);
          return json({ ok: false, code: "WORK_NOT_FOUND" });
        }
        return json(withoutHidden(body, blocked));
      };
    }
    return next();
  };
}
