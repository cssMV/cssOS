/* CSSOS_WAVE_118 20260513 — Jing
 *
 * iOS native In-App Purchase bridge.
 *
 * When the cssOS web bundle runs inside the Capacitor iOS native
 * shell (Capacitor.isNativePlatform()===true && platform==='ios'),
 * we route all subscription / credit-pack purchases through Apple's
 * StoreKit instead of Stripe / NihaoPay — required for App Store
 * Guideline 3.1.1 compliance.
 *
 * Architecture:
 *   - This module exposes globalThis.cssosIapNative.
 *   - On native: hijacks subscription-panel + credit-pack purchase
 *     handlers, presents the StoreKit dialog via Capacitor plugin,
 *     POSTs the resulting receipt to /api/iap/apple/verify.
 *   - On web: this module is a no-op; existing Stripe/NihaoPay path
 *     handles everything.
 *
 * Capacitor plugin: `@capacitor-community/in-app-purchases`. The
 * cssOS iOS native project (Xcode) must add this plugin via:
 *     npm i @capacitor-community/in-app-purchases
 *     npx cap sync ios
 * App Store Connect must have the product IDs from /api/iap/products
 * pre-registered (status: "Ready for Sale" or "Ready to Submit").
 */
(function () {
  if (globalThis.cssosIapNative) return;

  function isIosNative() {
    try {
      var cap = globalThis.Capacitor;
      if (!cap) return false;
      if (typeof cap.isNativePlatform === "function" && !cap.isNativePlatform()) return false;
      var platform = typeof cap.getPlatform === "function" ? cap.getPlatform() : "";
      return String(platform).toLowerCase() === "ios";
    } catch (_) { return false; }
  }

  var __nativePurchasesProxy = null;
  function getPlugin() {
    try {
      var cap = globalThis.Capacitor;
      if (!cap) return null;
      // First check the auto-registered proxy table.
      if (cap.Plugins && cap.Plugins.NativePurchases) return cap.Plugins.NativePurchases;
      if (cap.Plugins && cap.Plugins.CapgoNativePurchases) return cap.Plugins.CapgoNativePurchases;
      if (cap.Plugins && cap.Plugins.InAppPurchases) return cap.Plugins.InAppPurchases;
      if (cap.Plugins && cap.Plugins.CapacitorIAP) return cap.Plugins.CapacitorIAP;
      // CSSOS_WAVE_123 20260513 — fix iap_plugin_missing.
      // Our shell loads https://cssstudio.app/ as-is; we never bundle
      // @capgo/native-purchases' JS, so Capacitor.Plugins.NativePurchases
      // is never populated by the plugin's auto-register hook. Capacitor
      // exposes registerPlugin() globally for exactly this case — it
      // returns a proxy bridged to the native side (compiled into the
      // app via Pods) as long as the native plugin is present. Cache it.
      if (__nativePurchasesProxy) return __nativePurchasesProxy;
      if (typeof cap.registerPlugin === "function") {
        try {
          __nativePurchasesProxy = cap.registerPlugin("NativePurchases");
          if (__nativePurchasesProxy) return __nativePurchasesProxy;
        } catch (err) {
          console.warn("[iap-native] registerPlugin failed:", err);
        }
      }
      return null;
    } catch (_) { return null; }
  }

  async function fetchProducts() {
    try {
      var r = await fetch("/api/iap/products", { credentials: "include" });
      var j = await r.json();
      if (!j.ok) return [];
      return Array.isArray(j.products) ? j.products : [];
    } catch (_) { return []; }
  }

  /* CSSOS_WAVE_814 20260616 — fetch the REAL localized StoreKit prices
   * so the in-app price labels exactly match what Apple charges (e.g.
   * "$14.99/mo", not the hardcoded "$15"). Apple 2.3.2: in-app price
   * display must match the actual IAP price. Returns { productId: "$14.99" }.
   * Empty object on web / no plugin / failure (caller keeps hardcoded). */
  async function getStoreKitPrices(productIds) {
    try {
      if (!isIosNative()) return {};
      var plugin = getPlugin();
      if (!plugin || typeof plugin.getProducts !== "function") return {};
      var res = await plugin.getProducts({ productIdentifiers: productIds });
      var list = (res && res.products) || [];
      var map = {};
      for (var i = 0; i < list.length; i++) {
        var p = list[i] || {};
        var id = p.identifier || p.productIdentifier || p.id;
        var ps = p.priceString || p.displayPrice || p.billingDisplayPrice;
        if (id && ps) map[id] = ps;
      }
      return map;
    } catch (_e) { return {}; }
  }

  /* Signed purchases wait here until the server has delivered them, so a dropped
   * connection right after Apple took the money loses nothing. */
  var PENDING_KEY = "cssos_iap_pending_v1";
  var KEEP = { grant_failed: 1, belongs_to_another_account: 1 };
  function readPending() {
    try { var a = JSON.parse(localStorage.getItem(PENDING_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (_) { return []; }
  }
  function writePending(list) {
    try { localStorage.setItem(PENDING_KEY, JSON.stringify(list.slice(-50))); } catch (_) {}
  }
  function addPending(jws) {
    if (jws && readPending().indexOf(jws) < 0) writePending(readPending().concat([jws]));
  }
  async function postSigned(list) {
    var r = await fetch("/api/iap/apple/verify", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jws_transactions: list }),
    });
    var j = await r.json().catch(function () { return null; });
    if (!r.ok || !j || !Array.isArray(j.transactions)) return { ok: false, error: (j && j.error) || "verify_failed", detail: j };
    // Same order as sent. Only what may work on a later try stays in the list.
    var settled = list.filter(function (_, i) { return !(j.transactions[i] && KEEP[j.transactions[i].reason]); });
    writePending(readPending().filter(function (x) { return settled.indexOf(x) < 0; }));
    return j;
  }

  /* Send the server every purchase this Apple ID holds: renewals, purchases made on another
   * device, and anything still waiting. Shows no Apple dialog. */
  async function syncEntitlements() {
    if (!isIosNative()) return { ok: false, error: "not_ios_native" };
    var list = readPending();
    try {
      var got = await getPlugin().getPurchases({ onlyCurrentEntitlements: true });
      ((got && got.purchases) || []).forEach(function (t) {
        if (t && t.jwsRepresentation && list.indexOf(t.jwsRepresentation) < 0) list.push(t.jwsRepresentation);
      });
    } catch (err) { console.warn("[iap-native] getPurchases failed:", err); }
    if (!list.length) return { ok: true, transactions: [], granted_count: 0 };
    var j = await postSigned(list);
    if (j.granted_count && typeof globalThis.fetchBillingStatus === "function") {
      try { await globalThis.fetchBillingStatus(); } catch (_) {}
    }
    return j;
  }

  async function accountToken() {
    try {
      var j = await (await fetch("/api/iap/products", { credentials: "include" })).json();
      return (j && j.account_token) || "";
    } catch (_) { return ""; }
  }

  /* Purchase a product by App Store Connect product_id. Returns
   *   { ok: true, receipt: <verify response> } on success
   *   { ok: false, error: "..." } on failure */
  async function purchase(productId) {
    if (!isIosNative()) {
      return { ok: false, error: "not_ios_native" };
    }
    var plugin = getPlugin();
    // CSSOS_WAVE_125 20260513 — diagnostics: when no proxy was obtained,
    // dump what IS on Capacitor.Plugins so the next iteration sees real
    // information instead of a generic "missing" error.
    if (!plugin) {
      var cap = globalThis.Capacitor;
      var available = [];
      try { available = cap && cap.Plugins ? Object.keys(cap.Plugins) : []; } catch (_) {}
      var hasRegFn = !!(cap && typeof cap.registerPlugin === "function");
      var detail = "Capacitor.registerPlugin=" + (hasRegFn ? "function" : typeof (cap && cap.registerPlugin))
        + "; available=" + JSON.stringify(available);
      console.warn("[iap-native] no plugin handle.", detail);
      return { ok: false, error: "iap_plugin_missing", detail: detail };
    }
    try {
      // CSSOS_WAVE_125 20260513 — call purchaseProduct via Capacitor's
      // generic proxy method regardless of typeof check. registerPlugin()
      // returns a Proxy whose `get(target, key)` always returns a function,
      // so `typeof plugin.purchaseProduct` is always "function". But on
      // older proxies, the function might be missing. So we always try
      // purchaseProduct first; if it throws "method not implemented" we
      // fall back. Any other throw bubbles up as a real error.
      var txnResult;
      try {
        // CSSOS_WAVE_118 20260513 — @capgo/native-purchases uses
        // `productType` (not `planType`). Sending both keys is safe;
        // plugins ignore unknown fields. Subscription products are
        // named like `pro.monthly` / `pro.annual` in our App Store
        // Connect catalog.
        var _productType = /\.(monthly|annual|weekly|yearly)$/.test(productId) ? "subs" : "inapp";
        var _purchase = {
          productIdentifier: productId,
          productType: _productType,
          planType: _productType,  // legacy field for older plugin builds
        };
        var _token = await accountToken();
        if (_token) _purchase.appAccountToken = _token;
        txnResult = await plugin.purchaseProduct(_purchase);
      } catch (errA) {
        var msgA = String((errA && errA.message) || errA || "");
        console.warn("[iap-native] purchaseProduct threw:", msgA);
        if (/not implemented|UNIMPLEMENTED|no method/i.test(msgA)) {
          if (typeof plugin.purchase === "function") {
            txnResult = await plugin.purchase({ productIdentifier: productId });
          } else if (typeof plugin.startPurchase === "function") {
            txnResult = await plugin.startPurchase({ productId: productId });
          } else {
            return { ok: false, error: "iap_plugin_api_unknown", detail: msgA };
          }
        } else {
          // Real StoreKit / network / cancel error — propagate the message.
          throw errA;
        }
      }
      if (!txnResult) return { ok: false, error: "iap_no_result" };
      if (txnResult.jwsRepresentation) {
        addPending(txnResult.jwsRepresentation);
        var signedJ = await postSigned([txnResult.jwsRepresentation]);
        return signedJ.ok ? { ok: true, receipt: signedJ } : { ok: false, error: signedJ.error, detail: signedJ };
      }
      // Extract receipt — different plugins call it different things.
      var receiptB64 = String(
        txnResult.receipt ||
        txnResult.receiptData ||
        txnResult.transactionReceipt ||
        (txnResult.transaction && txnResult.transaction.receipt) ||
        ""
      ).trim();
      if (!receiptB64) {
        // StoreKit 2 returns JWS — for v1 we still POST the wrapper and
        // let the server's structural check decide. Future 118B adds
        // proper JWS verification.
        receiptB64 = JSON.stringify(txnResult);
      }
      // POST to server for verify + grant.
      var verifyR = await fetch("/api/iap/apple/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          receipt_data: receiptB64,
          transaction_id: txnResult.transactionId || txnResult.transaction_id || "",
          product_id: productId,
          app_account_token: txnResult.appAccountToken || "",
        }),
      });
      var verifyJ = await verifyR.json();
      if (!verifyR.ok || !verifyJ.ok) {
        return { ok: false, error: verifyJ.error || "verify_failed", detail: verifyJ };
      }
      return { ok: true, receipt: verifyJ };
    } catch (err) {
      var msg = err && err.message ? err.message : String(err);
      if (/cancel/i.test(msg)) return { ok: false, error: "user_cancelled" };
      return { ok: false, error: msg };
    }
  }

  /* Open a native picker for a given product category. Convenience
   * wrapper that's called from web UI buttons; the underlying purchase
   * is handled by StoreKit's own UI. */
  /* A plan that still renews on the web would be billed next to the store's. When the answer does not
   * come, the purchase goes ahead. */
  async function webPlanRenews() {
    try {
      var r = await fetch("/api/billing/membership/subscriptions", { credentials: "include" });
      var j = await r.json();
      return ((j.data && j.data.subscriptions) || []).some(function (s) { return s.kind === "plan" && !s.ends; });
    } catch (_) { return false; }
  }

  async function purchaseSubscriptionTier(tier, period) {
    if (await webPlanRenews()) return { ok: false, error: "web_plan_active" };
    // tier ∈ "starter"|"pro"|"studio"; period ∈ "monthly"|"annual"
    var productId = "app.cssstudio.studio." + tier + "." + period;
    return purchase(productId);
  }

  async function purchaseCreditPack(credits) {
    var productId = "app.cssstudio.studio.credits." + credits;
    return purchase(productId);
  }

  /* Restore previous purchases (required by App Store guidelines —
   * every IAP app must have a "Restore Purchases" button). */
  async function restorePurchases() {
    if (!isIosNative()) return { ok: false, error: "not_ios_native" };
    var plugin = getPlugin();
    if (!plugin) return { ok: false, error: "iap_plugin_missing" };
    try {
      if (typeof plugin.restorePurchases === "function") {
        await plugin.restorePurchases();
      } else if (typeof plugin.restore === "function") {
        await plugin.restore();
      } else {
        return { ok: false, error: "iap_plugin_api_unknown" };
      }
      // The plugin answers restorePurchases() with nothing, so read the purchases back and let the
      // server settle them.
      var j = await syncEntitlements();
      var txns = j.transactions || [];
      var mine = txns.filter(function (t) { return t.granted || t.reason === "already_granted"; }).length;
      if (j.ok || mine) return { ok: true, receipt: j, transactions: txns, restored: mine };
      return { ok: false, error: j.error };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  globalThis.cssosIapNative = Object.freeze({
    isIosNative: isIosNative,
    fetchProducts: fetchProducts,
    getStoreKitPrices: getStoreKitPrices,
    purchase: purchase,
    purchaseSubscriptionTier: purchaseSubscriptionTier,
    purchaseCreditPack: purchaseCreditPack,
    restorePurchases: restorePurchases,
    syncEntitlements: syncEntitlements,
  });

  /* When running native, set a body attr so CSS / payment picker
   * components can hide non-IAP options. Used by app.ios-native-gate.js
   * to hide NihaoPay buttons. */
  if (isIosNative()) {
    try {
      document.documentElement.setAttribute("data-ios-native", "1");
    } catch (_) {}
    try {
      // Renewals and approvals that arrive while the app is open.
      getPlugin().addListener("transactionUpdated", function (t) {
        if (!t || !t.jwsRepresentation) return;
        addPending(t.jwsRepresentation);
        syncEntitlements().catch(function () {});
      });
    } catch (_) {}
    setTimeout(function () { syncEntitlements().catch(function () {}); }, 5000);
  }
})();
