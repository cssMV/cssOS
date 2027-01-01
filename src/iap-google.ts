/* Google Play Billing, server side.
 *
 * The app sends only a purchase token. Everything that decides a grant (product, state, expiry, order id,
 * which account bought it) is read back from Google, never from the app.
 *
 * Env (all unset = feature off, every route answers iap_not_configured):
 *   GOOGLE_PLAY_SERVICE_ACCOUNT_JSON  service-account key with access to the Play Developer API
 *   GOOGLE_PLAY_PACKAGE               default app.cssstudio.studio
 *   GOOGLE_PLAY_RTDN_TOKEN            shared secret in the Pub/Sub push URL
 */
import crypto from "node:crypto";

export type GooglePurchase = {
  state: "active" | "pending" | "inactive";
  productId: string;
  /** Unique per charge. Renewals get their own. */
  orderId: string;
  /** Same for the first purchase and all its renewals. */
  familyId: string;
  purchasedAt: Date;
  expiresAt: Date | null;
  accountToken: string;
  test: boolean;
  finished: boolean;
  raw: unknown;
};

type ServiceAccount = { client_email: string; private_key: string };

const PACKAGE = (process.env.GOOGLE_PLAY_PACKAGE || "app.cssstudio.studio").trim();
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(PACKAGE)}`;

function serviceAccount(): ServiceAccount | null {
  try {
    const j = JSON.parse(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON || "");
    return j && j.client_email && j.private_key ? j : null;
  } catch {
    return null;
  }
}

export function googlePlayConfigured(): boolean {
  return serviceAccount() !== null;
}

/** Opaque id handed to Google at purchase time, so a token bought by one account cannot be claimed by another. */
export function googleAccountToken(userId: string): string {
  return crypto.createHash("sha256").update(`cssos-google-play:${userId}`).digest("hex");
}

export function googleFamilyId(purchaseToken: string): string {
  return "gp:" + crypto.createHash("sha256").update(purchaseToken).digest("hex").slice(0, 40);
}

export function googleRtdnAuthorized(given: string): boolean {
  const want = (process.env.GOOGLE_PLAY_RTDN_TOKEN || "").trim();
  if (!want) return false;
  const a = crypto.createHash("sha256").update(want).digest();
  const b = crypto.createHash("sha256").update(given).digest();
  return crypto.timingSafeEqual(a, b);
}

let cached: { token: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token;
  const sa = serviceAccount();
  if (!sa) throw new Error("google_play_not_configured");
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/androidpublisher",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const assertion = `${head}.${crypto.sign("RSA-SHA256", Buffer.from(head), sa.private_key).toString("base64url")}`;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
  });
  const j: any = await r.json().catch(() => null);
  if (!r.ok || !j?.access_token) throw new Error(`google_token_${r.status}`);
  cached = { token: String(j.access_token), until: Date.now() + Math.max(60, Number(j.expires_in || 3600) - 120) * 1000 };
  return cached.token;
}

async function api(path: string, method: "GET" | "POST" = "GET"): Promise<any> {
  const r = await fetch(API + path, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    ...(method === "POST" ? { body: "{}" } : {}),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`google_play_${r.status}`);
  return text ? JSON.parse(text) : {};
}

const PAID_STATES = new Set([
  "SUBSCRIPTION_STATE_ACTIVE",
  "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
  // Cancelled = will not renew. What was paid for still runs to expiryTime.
  "SUBSCRIPTION_STATE_CANCELED",
]);

export async function readGoogleSubscription(purchaseToken: string): Promise<GooglePurchase> {
  const j = await api(`/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`);
  const line = (Array.isArray(j.lineItems) ? j.lineItems : [])[0] || {};
  const expiresAt = line.expiryTime ? new Date(line.expiryTime) : null;
  const paid = PAID_STATES.has(String(j.subscriptionState)) && !!expiresAt && expiresAt.getTime() > Date.now();
  return {
    state: paid ? "active" : j.subscriptionState === "SUBSCRIPTION_STATE_PENDING" ? "pending" : "inactive",
    productId: String(line.productId || ""),
    orderId: String(line.latestSuccessfulOrderId || j.latestOrderId || ""),
    familyId: googleFamilyId(purchaseToken),
    purchasedAt: new Date(j.startTime || Date.now()),
    expiresAt,
    accountToken: String(j.externalAccountIdentifiers?.obfuscatedExternalAccountId || ""),
    test: !!j.testPurchase,
    finished: j.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
    raw: j,
  };
}

export async function readGoogleProduct(productId: string, purchaseToken: string): Promise<GooglePurchase> {
  const j = await api(`/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`);
  const state = Number(j.purchaseState ?? 0); // 0 purchased, 1 cancelled, 2 pending
  return {
    state: state === 0 ? "active" : state === 2 ? "pending" : "inactive",
    productId,
    orderId: String(j.orderId || ""),
    familyId: googleFamilyId(purchaseToken),
    purchasedAt: new Date(Number(j.purchaseTimeMillis || Date.now())),
    expiresAt: null,
    accountToken: String(j.obfuscatedExternalAccountId || ""),
    test: j.purchaseType === 0,
    finished: Number(j.consumptionState || 0) === 1,
    raw: j,
  };
}

/** Tell Google the goods were delivered. Without this Google refunds the buyer after three days. */
export async function finishGooglePurchase(kind: "subscription" | "credit_pack", productId: string, purchaseToken: string): Promise<void> {
  const tok = encodeURIComponent(purchaseToken);
  const id = encodeURIComponent(productId);
  if (kind === "subscription") await api(`/purchases/subscriptions/${id}/tokens/${tok}:acknowledge`, "POST");
  else await api(`/purchases/products/${id}/tokens/${tok}:consume`, "POST");
}
