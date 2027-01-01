/* Apple in-app purchases, server side.
 *
 * Two jobs:
 *   1. Check what Apple signed (StoreKit 2 transactions, App Store Server Notifications V2).
 *   2. Work out a member's tier from the receipts on file. billing_accounts.membership_tier is what
 *      resolveUserAccessProfile reads, so that is the only place a tier is written.
 *
 * No network calls, no secret: Apple's signature chain ends at a pinned root. */
import { X509Certificate, verify as verifySignature } from "node:crypto";
import { withClient } from "./db/index";

/** SHA-256 of "Apple Root CA - G3" (support.apple.com/en-us/103100). */
const APPLE_ROOT_SHA256 = "63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179";
/** Marker extensions Apple puts in the App Store leaf and its intermediate, DER encoded. */
const LEAF_MARKER = Buffer.from("060a2a864886f76364060b01", "hex");
const INTERMEDIATE_MARKER = Buffer.from("060a2a864886f76364060201", "hex");

export type AppleTransaction = {
  transactionId: string;
  originalTransactionId: string;
  productId: string;
  purchasedAt: Date;
  expiresAt: Date | null;
  revoked: boolean;
  environment: string;
  appAccountToken: string | null;
  raw: Record<string, unknown>;
};

function decodePart(part: string | undefined): any {
  return JSON.parse(Buffer.from(part || "", "base64url").toString("utf8"));
}

/** Returns the payload, or throws when the text was not signed by Apple. */
export function readAppleJws(jws: string, rootSha256: string = APPLE_ROOT_SHA256): any {
  const [head, body, sig, extra] = String(jws || "").split(".");
  if (!head || !body || !sig || extra !== undefined) throw new Error("apple_jws_malformed");
  const header = decodePart(head);
  const chain = Array.isArray(header.x5c) ? header.x5c : [];
  if (header.alg !== "ES256" || chain.length !== 3) throw new Error("apple_jws_malformed");
  const [leaf, mid, root] = chain.map((c: unknown) => new X509Certificate(Buffer.from(String(c), "base64"))) as
    [X509Certificate, X509Certificate, X509Certificate];
  if (root.fingerprint256.replace(/:/g, "") !== rootSha256) throw new Error("apple_jws_untrusted_root");
  if (!mid.ca || !mid.checkIssued(root) || !mid.verify(root.publicKey)) throw new Error("apple_jws_bad_chain");
  if (!leaf.checkIssued(mid) || !leaf.verify(mid.publicKey)) throw new Error("apple_jws_bad_chain");
  if (!leaf.raw.includes(LEAF_MARKER) || !mid.raw.includes(INTERMEDIATE_MARKER)) throw new Error("apple_jws_wrong_certificate");
  const signed = verifySignature("sha256", Buffer.from(`${head}.${body}`),
    { key: leaf.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  if (!signed) throw new Error("apple_jws_bad_signature");
  const payload = decodePart(body);
  // Certificates are judged at the time of signing: an old purchase stays valid after its certificate expires.
  const at = Number(payload.signedDate || Date.now());
  for (const c of [leaf, mid]) {
    if (at < Date.parse(c.validFrom) || at > Date.parse(c.validTo)) throw new Error("apple_jws_certificate_expired");
  }
  return payload;
}

export function readAppleTransaction(jws: string, bundleId: string): AppleTransaction {
  const p = readAppleJws(jws);
  if (p.bundleId !== bundleId) throw new Error("apple_jws_other_app");
  if (!p.transactionId || !p.productId) throw new Error("apple_jws_malformed");
  return {
    transactionId: String(p.transactionId),
    originalTransactionId: String(p.originalTransactionId || p.transactionId),
    productId: String(p.productId),
    purchasedAt: new Date(Number(p.purchaseDate || p.signedDate || Date.now())),
    expiresAt: p.expiresDate ? new Date(Number(p.expiresDate)) : null,
    revoked: !!p.revocationDate,
    environment: String(p.environment || "Production"),
    appAccountToken: p.appAccountToken ? String(p.appAccountToken).toLowerCase() : null,
    raw: p,
  };
}

/** The account a purchase already belongs to, or null when nobody has claimed it. */
export async function appleReceiptOwner(transactionId: string, originalTransactionId: string): Promise<string | null> {
  const r = await withClient((c) => c.query<{ user_id: string }>(
    `SELECT user_id::text FROM iap_receipts
      WHERE transaction_id = $1 OR original_transaction_id = $2 ORDER BY created_at LIMIT 1`,
    [transactionId, originalTransactionId]));
  return r.rows[0]?.user_id || null;
}

const TIER_ORDER = ["guest", "free", "starter", "pro", "studio", "enterprise", "vip", "admin"];
const rank = (tier: string) => TIER_ORDER.indexOf(tier);

/* A renewal can reach us late, and Apple lets a member keep access while it retries a failed card.
 * So a lapsed period is honoured for 16 more days unless Apple has told us it ended.
 * Test purchases renew every few minutes and get one day. */
const ACTIVE_RECEIPT_SQL = `
  product_kind = 'subscription' AND environment NOT LIKE 'GooglePlay%'
  AND NOT refunded AND ended_at IS NULL
  AND COALESCE(expires_at, purchased_at + interval '30 days')
      + (CASE WHEN environment = 'Production' THEN interval '16 days' ELSE interval '1 day' END) > now()`;

/* Migration 135 adds these two. The start-up runner skips a file that fails, and a membership must
 * not hang on that, so make sure once per start, before the first use. */
let columns: Promise<unknown> | null = null;
export function ensureOtherPlanColumns(): Promise<unknown> {
  columns ??= withClient((c) => c.query(
    `ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS other_tier TEXT, ADD COLUMN IF NOT EXISTS other_source TEXT`,
  )).catch((err) => { columns = null; throw err; });
  return columns;
}

/** Make the member's tier match their Apple receipts. Safe to call any number of times. */
export async function syncAppleMembership(
  userId: string, tierOf: (productId: string) => string | undefined,
): Promise<{ before: string; after: string }> {
  await ensureOtherPlanColumns();
  return withClient(async (c) => {
    await c.query("BEGIN");
    try {
      await c.query(`INSERT INTO billing_accounts (user_id) VALUES ($1::uuid) ON CONFLICT (user_id) DO NOTHING`, [userId]);
      const acc = (await c.query<{ membership_tier: string; membership_source: string; other_tier: string | null; other_source: string | null }>(
        `SELECT membership_tier, membership_source, other_tier, other_source FROM billing_accounts WHERE user_id = $1::uuid FOR UPDATE`, [userId])).rows[0];
      const before = String(acc?.membership_tier || "free");
      const source = String(acc?.membership_source || "");
      // Newest purchase wins: on an upgrade Apple starts the new plan at once and the old one still shows a later expiry.
      const live = (await c.query<{ product_id: string }>(
        `SELECT product_id FROM iap_receipts WHERE user_id = $1::uuid AND ${ACTIVE_RECEIPT_SQL}
          ORDER BY purchased_at DESC LIMIT 1`, [userId])).rows[0];
      const paid = live ? tierOf(live.product_id) : undefined;
      // What the member has apart from Apple. The higher of the two counts, and the other one waits.
      const other = source === "apple_iap"
        ? { tier: acc?.other_tier || "free", source: acc?.other_source || "apple_iap_ended" }
        : { tier: before, source };
      let after = before;
      if (source !== "admin_freeze") {
        const apple = !!paid && rank(other.tier) < rank(paid);
        after = apple ? paid! : other.tier;
        const keep = apple && rank(other.tier) > rank("free") ? other : null;
        if (after !== before || (source === "apple_iap") !== apple) {
          await c.query(
            `UPDATE billing_accounts SET membership_tier = $2, membership_source = $3, other_tier = $4, other_source = $5,
                    membership_updated_at = now(), updated_at = now() WHERE user_id = $1::uuid`,
            [userId, after, apple ? "apple_iap" : other.source, keep?.tier || null, keep?.source || null]);
        }
      }
      await c.query("COMMIT");
      return { before, after };
    } catch (err) {
      await c.query("ROLLBACK").catch(() => {});
      throw err;
    }
  });
}

/** Members whose Apple plan has run out. Only looks at tiers that Apple purchases set. */
export async function sweepLapsedAppleMembers(tierOf: (productId: string) => string | undefined): Promise<number> {
  const due = await withClient((c) => c.query<{ user_id: string }>(
    `SELECT b.user_id::text FROM billing_accounts b
      WHERE b.membership_source = 'apple_iap' AND b.membership_tier <> 'free'
        AND NOT EXISTS (SELECT 1 FROM iap_receipts r WHERE r.user_id = b.user_id AND ${ACTIVE_RECEIPT_SQL})
      LIMIT 500`));
  for (const row of due.rows) await syncAppleMembership(row.user_id, tierOf);
  return due.rows.length;
}
