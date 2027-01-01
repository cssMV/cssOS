/* Web memberships billed by Stripe.
 *
 * Stripe is the record. Notices arrive late, twice or out of order, so none of them is trusted to
 * say what a member has: each one only makes us read the member's subscriptions back from Stripe.
 * billing_accounts holds the result, next to what Apple, Google or an admin gave (see iap-apple.ts).
 *
 * A move to a lower plan takes effect at the next renewal. Until then the subscription carries
 * paid_tier, paid_cents and paid_until in its metadata: what the member has already paid for. */
import type Stripe from "stripe";
import { withClient } from "./db/index";
import { ensureOtherPlanColumns } from "./iap-apple";

export type PaidTier = "starter" | "pro" | "studio" | "enterprise";
type Sub = Stripe.Subscription;

const ORDER = ["guest", "free", "starter", "pro", "studio", "enterprise", "vip", "admin"];
export const tierRank = (tier: unknown): number => ORDER.indexOf(String(tier || ""));
const PAID = new Set(["starter", "pro", "studio", "enterprise"]);
/** past_due: Stripe is still retrying the card, so access stays. unpaid and canceled: it gave up. */
const LIVE = new Set(["active", "trialing", "past_due"]);
/** Written by this file or by the web checkout before it. Any other source is not ours to lower. */
const WEB_SOURCES = new Set(["stripe_checkout", "stripe_subscription_deleted", "self_serve_downgrade"]);

const isLive = (s: Sub) => LIVE.has(s.status);
const isPremium = (s: Sub) => s.metadata?.plan_kind === "premium_monthly";
const isPlan = (s: Sub) => !isPremium(s) && PAID.has(String(s.metadata?.membership_tier || ""));
const newestFirst = (a: Sub, b: Sub) => b.created - a.created || (a.id < b.id ? 1 : -1);

/** The period moved from the subscription to its items in API 2025-03-31. */
export function periodEnd(sub: Sub): number {
  return Number((sub.items?.data?.[0] as any)?.current_period_end || (sub as any).current_period_end || 0);
}

const changesLater = (s: Sub) => Number(s.metadata?.paid_until || 0) * 1000 > Date.now();
/** The plan this subscription pays for today. */
export const planOf = (s: Sub): PaidTier =>
  String((changesLater(s) && s.metadata?.paid_tier) || s.metadata?.membership_tier) as PaidTier;

/* One member's changes run one after another, so an older reading cannot overwrite a newer one. */
const queue = new Map<string, Promise<unknown>>();
export function oneAtATime<T>(userId: string, job: () => Promise<T>): Promise<T> {
  const run = (queue.get(userId) || Promise.resolve()).then(job, job);
  const tail = run.catch(() => {});
  queue.set(userId, tail);
  void tail.then(() => { if (queue.get(userId) === tail) queue.delete(userId); });
  return run;
}

/** Every subscription of this member, ended ones included. A member can have more than one Stripe customer. */
export async function readSubscriptions(stripe: Stripe, userId: string): Promise<Sub[]> {
  const known = await withClient((c) => c.query<{ customer: string }>(
    `SELECT stripe_customer_id AS customer FROM stripe_customers WHERE user_id = $1::uuid
     UNION
     SELECT payload->'data'->'object'->>'customer' FROM stripe_webhook_events
      WHERE event_type LIKE 'customer.subscription.%'
        AND payload->'data'->'object'->'metadata'->>'buyer_user_id' = $1::text`, [userId]));
  const all: Sub[] = [];
  for (const { customer } of known.rows) {
    if (!customer) continue;
    const page = await stripe.subscriptions.list({ customer, status: "all", limit: 100 }).catch((err: any) => {
      if (err?.code === "resource_missing") return { data: [] as Sub[] }; // customer deleted at Stripe
      throw err;
    });
    all.push(...page.data.filter((s) => s.metadata?.buyer_user_id === userId));
  }
  return all.sort(newestFirst);
}

const livePlans = (subs: Sub[]) => subs.filter((s) => isLive(s) && isPlan(s));
/** The live subscription that gives the highest plan. */
export const topPlan = (subs: Sub[]): Sub | undefined =>
  [...livePlans(subs)].sort((a, b) => tierRank(planOf(b)) - tierRank(planOf(a)) || newestFirst(a, b))[0];

/** Put the web plan where it belongs. `tier` null means the web plan has ended. */
async function setWebPlan(userId: string, tier: PaidTier | null, chosen: boolean): Promise<void> {
  await ensureOtherPlanColumns();
  await withClient(async (c) => {
    await c.query("BEGIN");
    try {
      await c.query(`INSERT INTO billing_accounts (user_id) VALUES ($1::uuid) ON CONFLICT (user_id) DO NOTHING`, [userId]);
      const acc = (await c.query<{ membership_tier: string; membership_source: string; other_tier: string | null; other_source: string | null }>(
        `SELECT membership_tier, membership_source, other_tier, other_source FROM billing_accounts
          WHERE user_id = $1::uuid FOR UPDATE`, [userId])).rows[0]!;
      const waiting = acc.membership_source === "apple_iap"; // an Apple plan is on; the web plan sits behind it
      const now = waiting
        ? { tier: acc.other_tier || "free", source: acc.other_source || "" }
        : { tier: acc.membership_tier, source: acc.membership_source };
      let next: { tier: string; source: string } | null = null;
      if (acc.membership_source === "admin_freeze") next = null;
      // Rows from the earlier flow keep their state until the member picks a plan.
      else if (now.source === "self_serve_downgrade" && tier && !chosen) next = null;
      else if (tier && (WEB_SOURCES.has(now.source) || tierRank(now.tier) < tierRank(tier))) next = { tier, source: "stripe_checkout" };
      else if (!tier && WEB_SOURCES.has(now.source)) next = { tier: "free", source: "stripe_subscription_deleted" };
      if (next && (next.tier !== now.tier || next.source !== now.source)) {
        await c.query(
          waiting
            ? `UPDATE billing_accounts SET other_tier = NULLIF($2, 'free'), other_source = CASE WHEN $2 = 'free' THEN NULL ELSE $3 END,
                      updated_at = now() WHERE user_id = $1::uuid`
            : `UPDATE billing_accounts SET membership_tier = $2, membership_source = $3, membership_updated_at = now(),
                      updated_at = now() WHERE user_id = $1::uuid`,
          [userId, next.tier, next.source]);
      }
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => {});
      throw err;
    }
  });
}

export type After = (userId: string) => Promise<unknown>;

/** Make the web plan match Stripe. `chosen`: the member has just picked a plan. Call inside oneAtATime. */
async function settle(userId: string, subs: Sub[], after: After, chosen = false): Promise<void> {
  if (!subs.some(isPlan)) return; // nothing on file at Stripe proves nothing
  const top = topPlan(subs);
  await setWebPlan(userId, top ? planOf(top) : null, chosen);
  await after(userId); // an Apple plan may now be the higher one
}

export function syncStripeMembership(stripe: Stripe, userId: string, after: After): Promise<void> {
  return oneAtATime(userId, async () => settle(userId, await readSubscriptions(stripe, userId), after));
}

const product = (tier: PaidTier) => `cssstudio_${tier}_monthly`;
async function priceFor(stripe: Stripe, tier: PaidTier, name: string, cents: number, like: Sub) {
  // Checkout makes a throwaway product each time, and a later price change needs a lasting one.
  await stripe.products.create({ id: product(tier), name, metadata: { membership_tier: tier } })
    .catch((err: any) => { if (err?.code !== "resource_already_exists") throw err; });
  const was = like.items.data[0]!.price;
  return {
    currency: was.currency, product: product(tier), unit_amount: cents,
    recurring: { interval: was.recurring?.interval || "month", interval_count: was.recurring?.interval_count || 1 },
  } as const;
}

const centsOf = (s: Sub) => Number(s.items.data[0]?.price?.unit_amount || 0);

/** Lower plan from the next renewal on. Nothing is charged or refunded today. */
async function stepDown(stripe: Stripe, sub: Sub, to: PaidTier, name: string, cents: number): Promise<Sub> {
  const keep = changesLater(sub)
    ? {}
    : { paid_tier: planOf(sub), paid_cents: String(centsOf(sub)), paid_until: String(periodEnd(sub)) };
  return stripe.subscriptions.update(sub.id, {
    items: [{ id: sub.items.data[0]!.id, price_data: await priceFor(stripe, to, name, cents, sub) }],
    proration_behavior: "none",
    cancel_at_period_end: false,
    metadata: { ...keep, membership_tier: to },
  });
}

/** Undo a planned step down and a planned end. The price goes back to what the member was paying. */
async function carryOn(stripe: Stripe, sub: Sub, nameOf: (t: PaidTier) => string): Promise<Sub> {
  const back = changesLater(sub) ? planOf(sub) : null;
  if (!back && !sub.cancel_at_period_end) return sub;
  return stripe.subscriptions.update(sub.id, {
    cancel_at_period_end: false,
    ...(back ? {
      items: [{ id: sub.items.data[0]!.id, price_data: await priceFor(stripe, back, nameOf(back), Number(sub.metadata.paid_cents), sub) }],
      proration_behavior: "none" as const,
      metadata: { membership_tier: back, paid_tier: "", paid_cents: "", paid_until: "" },
    } : {}),
  });
}

/** After a new plan is paid for, the older ones stop. Days already paid for go to the customer's balance. */
async function retireOlder(stripe: Stripe, subs: Sub[], nameOf: (t: PaidTier) => string): Promise<void> {
  const [, ...older] = livePlans(subs).sort(newestFirst);
  for (let sub of older) {
    const paid = sub.status === "active"; // past_due has not paid for this period, so there is nothing to give back
    // The credit is worked out from the current price, so put back the price this period was paid at.
    if (paid && changesLater(sub)) sub = await carryOn(stripe, sub, nameOf);
    await stripe.subscriptions.cancel(sub.id, { prorate: paid, invoice_now: paid }).catch((err: any) => {
      if (err?.code !== "resource_missing") throw err; // already ended
    });
  }
}

/** checkout.session.completed for a plan. Safe to repeat. */
export function afterPlanPurchase(stripe: Stripe, userId: string, nameOf: (t: PaidTier) => string, after: After): Promise<void> {
  return oneAtATime(userId, async () => {
    const subs = await readSubscriptions(stripe, userId);
    if (!subs.some(isPlan)) throw new Error("stripe_subscription_not_visible_yet"); // Stripe sends the notice again
    await settle(userId, subs, after, true);
    if (livePlans(subs).length > 1) {
      await retireOlder(stripe, subs, nameOf);
      await settle(userId, await readSubscriptions(stripe, userId), after, true);
    }
  });
}

export type Change =
  | { kind: "checkout"; replaces: PaidTier | null }
  | { kind: "cancel_scheduled" | "downgrade_scheduled" | "resumed"; plan: PaidTier; next?: PaidTier; at: number }
  | { kind: "none" };

/** A member picks a plan on the web. Anything that needs a payment is left to Checkout. */
export function choosePlan(
  stripe: Stripe, userId: string, target: PaidTier | "free",
  nameOf: (t: PaidTier) => string, centsFor: (t: PaidTier) => number, after: After,
): Promise<Change> {
  return oneAtATime(userId, async (): Promise<Change> => {
    const subs = await readSubscriptions(stripe, userId);
    const top = topPlan(subs);
    if (!top) return target === "free" ? { kind: "none" } : { kind: "checkout", replaces: null };
    const plan = planOf(top);
    const at = periodEnd(top);
    if (target === "free") {
      for (const s of livePlans(subs)) {
        if (!s.cancel_at_period_end) await stripe.subscriptions.update(s.id, { cancel_at_period_end: true });
      }
      await settle(userId, subs, after, true);
      return { kind: "cancel_scheduled", plan, at };
    }
    if (tierRank(target) > tierRank(plan)) return { kind: "checkout", replaces: plan };
    if (target === plan) {
      await carryOn(stripe, top, nameOf);
      await settle(userId, subs, after, true);
      return { kind: "resumed", plan, at };
    }
    await stepDown(stripe, top, target, nameOf(target), centsFor(target));
    await settle(userId, subs, after, true);
    return { kind: "downgrade_scheduled", plan, next: target, at };
  });
}

export type WebSubscription = {
  id: string; kind: "plan" | "premium"; tier: PaidTier | null; next_tier: PaidTier | null; amount_cents: number;
  currency: string; period_end: number; ends: boolean; past_due: boolean;
};

/** What the member is billed for on the web, one entry per subscription. */
export async function listWebSubscriptions(stripe: Stripe, userId: string): Promise<WebSubscription[]> {
  return (await readSubscriptions(stripe, userId)).filter((s) => isLive(s) && (isPlan(s) || isPremium(s))).map((s) => ({
    id: s.id,
    kind: isPremium(s) ? "premium" : "plan",
    tier: isPremium(s) ? null : planOf(s),
    next_tier: !isPremium(s) && changesLater(s) ? (s.metadata.membership_tier as PaidTier) : null,
    amount_cents: centsOf(s),
    currency: s.currency,
    period_end: periodEnd(s),
    ends: s.cancel_at_period_end,
    past_due: s.status === "past_due",
  }));
}

/** Stop or keep the renewal of one subscription. False when it is not this member's or has ended. */
export function setRenewal(
  stripe: Stripe, userId: string, subscriptionId: string, renew: boolean, nameOf: (t: PaidTier) => string, after: After,
): Promise<boolean> {
  return oneAtATime(userId, async () => {
    const subs = await readSubscriptions(stripe, userId);
    const sub = subs.find((s) => s.id === subscriptionId && isLive(s) && (isPlan(s) || isPremium(s)));
    if (!sub) return false;
    if (renew) await carryOn(stripe, sub, nameOf);
    else if (!sub.cancel_at_period_end) await stripe.subscriptions.update(sub.id, { cancel_at_period_end: true });
    if (isPlan(sub)) await settle(userId, subs, after, true);
    return true;
  });
}

/** For an account that is deleted or banned: no further charges. What was paid for is not refunded here. */
export function stopRenewals(stripe: Stripe, userId: string): Promise<number> {
  return oneAtATime(userId, async () => {
    const due = (await readSubscriptions(stripe, userId)).filter((s) => isLive(s) && !s.cancel_at_period_end);
    for (const s of due) await stripe.subscriptions.update(s.id, { cancel_at_period_end: true });
    return due.length;
  });
}

/** Once a day: pick up anything a lost notice left behind. */
export async function sweepStripeMembers(stripe: Stripe, after: After): Promise<void> {
  const rows = (await withClient((c) => c.query<{ user_id: string; closed: boolean }>(
    `SELECT s.user_id::text, COALESCE(GREATEST(u.deleted_at, u.banned_at) > now() - interval '3 days', false) AS closed
       FROM stripe_customers s JOIN users u ON u.id = s.user_id`))).rows;
  for (const { user_id, closed } of rows) {
    try {
      if (closed) await stopRenewals(stripe, user_id);
      await syncStripeMembership(stripe, user_id, after);
    } catch (err) {
      console.warn("[stripe-membership] sweep:", (err as Error)?.message || err);
    }
  }
}
