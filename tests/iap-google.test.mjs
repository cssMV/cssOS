// Reads purchases from a fake Google. Run: node --experimental-strip-types --test tests/iap-google.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = JSON.stringify({
  client_email: "test@example.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
});
process.env.GOOGLE_PLAY_RTDN_TOKEN = "s3cret";
const g = await import("../src/iap-google.ts");

let reply = {};
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || "GET" });
  if (String(url).includes("oauth2.googleapis.com")) {
    const [h, p, sig] = new URLSearchParams(init.body).get("assertion").split(".");
    assert.ok(crypto.verify("RSA-SHA256", Buffer.from(`${h}.${p}`), publicKey, Buffer.from(sig, "base64url")));
    return Response.json({ access_token: "t", expires_in: 3600 });
  }
  return Response.json(reply);
};
const future = new Date(Date.now() + 864e5).toISOString(), past = new Date(Date.now() - 864e5).toISOString();
const sub = (state, expiryTime) => ({
  subscriptionState: `SUBSCRIPTION_STATE_${state}`, startTime: past, latestOrderId: "GPA.1..2",
  acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING",
  externalAccountIdentifiers: { obfuscatedExternalAccountId: g.googleAccountToken("u1") },
  lineItems: [{ productId: "app.cssstudio.studio.pro.monthly", expiryTime, latestSuccessfulOrderId: "GPA.1..1" }],
});

test("subscription states", async () => {
  for (const [state, exp, want] of [["ACTIVE", future, "active"], ["CANCELED", future, "active"], ["IN_GRACE_PERIOD", future, "active"],
    ["CANCELED", past, "inactive"], ["EXPIRED", past, "inactive"], ["ON_HOLD", past, "inactive"], ["PAUSED", future, "inactive"], ["PENDING", undefined, "pending"]]) {
    reply = sub(state, exp);
    assert.equal((await g.readGoogleSubscription("tok")).state, want, state);
  }
  const p = await (reply = sub("ACTIVE", future), g.readGoogleSubscription("tok"));
  assert.equal(p.orderId, "GPA.1..1");
  assert.equal(p.finished, false);
  assert.equal(p.accountToken, g.googleAccountToken("u1"));
  assert.notEqual(p.accountToken, g.googleAccountToken("u2"));
});

test("credit pack states", async () => {
  for (const [purchaseState, want] of [[0, "active"], [1, "inactive"], [2, "pending"]]) {
    reply = { purchaseState, orderId: "GPA.9", purchaseTimeMillis: "1", consumptionState: 0 };
    assert.equal((await g.readGoogleProduct("p", "tok")).state, want);
  }
});

test("finish: plans are acknowledged, packs are consumed", async () => {
  reply = {};
  await g.finishGooglePurchase("subscription", "s", "a/b");
  assert.match(calls.at(-1).url, /subscriptions\/s\/tokens\/a%2Fb:acknowledge$/);
  await g.finishGooglePurchase("credit_pack", "c", "tok");
  assert.match(calls.at(-1).url, /products\/c\/tokens\/tok:consume$/);
  assert.equal(calls.at(-1).method, "POST");
});

test("notification secret", () => {
  assert.equal(g.googleRtdnAuthorized("s3cret"), true);
  assert.equal(g.googleRtdnAuthorized(""), false);
});
