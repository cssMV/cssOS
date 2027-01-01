// Drives the purchase sheet in headless Chrome with a fake Play store and a fake cssOS server.
// Run: CHROME=google-chrome node android-app/scripts/billing-sheet-check.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const root = new URL("../../", import.meta.url).pathname;
const shell = readFileSync(join(root, "android-app/android/app/src/main/assets/cssos-android-shell.js"), "utf8");
const line = /^\s+"(app\.cssstudio\.studio\.[^"]+)":\s+\{.*?kind: "(\w+)",\s+(?:tier: "(\w+)"|credits: (\d+)),.*?(?:period_days: (\d+) )?\}/gm;
const products = [...readFileSync(join(root, "src/index.ts"), "utf8").matchAll(line)]
  .map((m) => ({ id: m[1], kind: m[2], tier: m[3], credits: Number(m[4]) || undefined, period_days: Number(m[5]) || undefined }));
assert.equal(products.length, 10, "product catalog");

let enabled = true, verified = [];
const server = http.createServer((q, r) => {
  const json = (o) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(o)); };
  if (q.url === "/api/iap/google/account") return json({ ok: true, enabled, account_token: "acct" });
  if (q.url === "/api/iap/products") return json({ ok: true, products });
  if (q.url === "/api/iap/google/verify") {
    let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => { verified.push(JSON.parse(b)); json({ ok: true }); }); return;
  }
  r.setHeader("content-type", "text/html");
  r.end('<html><body><div data-cssos-account-row="topup">Top up</div></body></html>');
}).listen(0);
const origin = `http://127.0.0.1:${server.address().port}`;

const fakeApp = () => {
  const held = [{ productIdentifier: "app.cssstudio.studio.starter.monthly", purchaseToken: "old", purchaseState: "1", isAcknowledged: false }];
  const none = () => ({});
  window.toasts = []; window.bought = []; window.showToast = (s) => window.toasts.push(s);
  window.Capacitor = { Plugins: {
    CssosShell: { addListener: none }, App: { addListener: none },
    NativePurchases: {
      isBillingSupported: async () => ({ isBillingSupported: true }),
      getPurchases: async () => ({ purchases: held }),
      getProducts: async (o) => ({ products: o.productIdentifiers.map((id) => o.productType === "subs"
        ? { planIdentifier: id, identifier: "base", priceString: "$X" } : { identifier: id, priceString: "$Y" }) }),
      purchaseProduct: async (o) => { window.bought.push(o); if (window.fail) throw Object.assign(new Error("x"), { code: window.fail }); return { purchaseToken: "new" }; },
    },
  } };
};

const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=9377",
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "chrome-"))}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let code = 1;
try {
  let tab;
  for (let i = 0; i < 60 && !tab; i++) {
    await sleep(500);
    tab = await fetch("http://127.0.0.1:9377/json").then((r) => r.json()).then((l) => l.find((t) => t.type === "page")).catch(() => null);
  }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waits = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waits.get(m.id)?.(m); };
  const send = (method, params) => new Promise((r) => { waits.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async (expression) => {
    const m = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    assert.ok(!m.result.exceptionDetails, JSON.stringify(m.result.exceptionDetails));
    return m.result.result.value;
  };
  await send("Page.enable", {});
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${fakeApp})();\n${shell}` });
  const rowShown = () => js("getComputedStyle(document.querySelector('[data-cssos-account-row]')).display !== 'none'");

  enabled = false;
  await send("Page.navigate", { url: origin }); await sleep(1500);
  assert.equal(await rowShown(), false, "no entry while the server has billing off");
  assert.equal(verified.length, 0);

  enabled = true;
  await send("Page.navigate", { url: origin + "/?on" }); await sleep(1500);
  assert.equal(await rowShown(), true, "entry shows once billing is on");
  assert.deepEqual(verified, [{ product_id: "app.cssstudio.studio.starter.monthly", purchase_token: "old" }], "interrupted purchase is settled at start");

  await js("cssosOpenCreditsTopup = () => { throw new Error('Stripe dialog') }; cssosOpenCreditsTopup(); 1"); await sleep(500);
  const rows = await js("[...document.querySelectorAll('#cssos-android-buy .row')].map(e => e.textContent)");
  assert.equal(rows.length, 10); assert.deepEqual(rows.slice(0, 2), ["Starter$X", "Pro$X"]); assert.equal(rows[6], "100 credits$Y");
  const tap = async (i) => { await js(`document.querySelectorAll('#cssos-android-buy .row')[${i}].click()`); await sleep(400); };
  await tap(0);
  assert.equal(await js("toasts.pop()"), "You already have this plan."); assert.equal(await js("bought.length"), 0);
  await js("window.fail = 'USER_CANCELED'; 1"); await tap(6);
  assert.equal(await js("toasts.length"), 0, "cancelling is silent"); assert.equal(verified.length, 1);
  await js("window.fail = ''; 1"); await tap(1);
  const o = await js("bought.pop()");
  assert.deepEqual(o, { productIdentifier: "app.cssstudio.studio.pro.monthly", productType: "subs", appAccountToken: "acct", autoAcknowledgePurchases: false,
    planIdentifier: "base", oldPurchaseToken: "old", oldProductIdentifier: "app.cssstudio.studio.starter.monthly", replacementMode: "WITH_TIME_PRORATION" });
  assert.deepEqual(verified.at(-1), { product_id: "app.cssstudio.studio.pro.monthly", purchase_token: "new" });
  assert.equal(await js("toasts.pop()"), "Purchase complete."); assert.equal(await js("!!document.getElementById('cssos-android-buy')"), false);
  console.log("billing sheet: all checks passed");
  code = 0;
} catch (e) { console.error(e); }
chrome.kill();
process.exit(code);
