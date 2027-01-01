/* cssOS Android shell, page side. Injected by MainActivity before any page script.
 * Covers what the live site only does for iOS: app look, payment gate, sign-in, landscape, back button.
 * Every user-visible string goes through tr() (English source). */
(function () {
  "use strict";
  if (window !== window.top || window.__cssosAndroidShell) return;
  window.__cssosAndroidShell = true;

  var docEl = document.documentElement;

  function tr(s) {
    try { if (typeof globalThis.tr === "function") return globalThis.tr(s) || s; } catch (_e) {}
    return s;
  }
  function plugin(name) {
    try { return (globalThis.Capacitor && globalThis.Capacitor.Plugins && globalThis.Capacitor.Plugins[name]) || null; } catch (_e) { return null; }
  }
  function toast(s) {
    try { if (typeof globalThis.showToast === "function") return globalThis.showToast(tr(s)); } catch (_e) {}
  }
  function whenRoot(fn) {
    if (document.documentElement) return fn(document.documentElement);
    new MutationObserver(function (_m, ob) {
      if (document.documentElement) { ob.disconnect(); fn(document.documentElement); }
    }).observe(document, { childList: true });
  }
  function onReady(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn, { once: true });
    else fn();
  }

  /* 1. App look: the site sizes the player for "cssos-app". */
  whenRoot(function (el) {
    docEl = el;
    el.classList.add("cssos-app");
    el.setAttribute("data-android-native", "1");
  });

  /* 1b. The strips around the page follow the page: theme colour, or near-black behind the player. */
  onReady(function () {
    var last = "", due = 0;
    function soon() { if (!due) due = setTimeout(function () { due = 0; paint(); }, 300); }
    function paint() {
      var top = document.elementFromPoint(innerWidth / 2, 8), watch = !!(top && top.closest("#watch-panel"));
      var c = watch ? "#020302" : getComputedStyle(docEl).getPropertyValue("--bg").trim();
      if (!/^#[0-9a-f]{6}$/i.test(c) || c === last) return;
      var p = plugin("CssosShell");
      if (!p || !p.setFrameColor) return soon();
      last = c;
      p.setFrameColor({ color: c });
    }
    var ob = new MutationObserver(soon);
    ob.observe(docEl, { attributes: true, attributeFilter: ["class", "data-theme"] });
    document.querySelectorAll(".panel").forEach(function (p) { ob.observe(p, { attributes: true, attributeFilter: ["class"] }); });
    paint();
  });

  /* 2. Payment gate. Same surfaces as app.ios-native-gate.js: inside a Google Play app, digital goods
   *    may not be sold through cards, WeChat or Alipay. */
  var HIDE = [
    '#cssos-watch-price-strip [data-kind="wechat"]',
    '[data-market-action="tip-nihaopay"]', '[data-market-action="tip"]', '[data-watch-market-action="tip"]',
    '[data-market-tip-input]', '[data-notification-buy-background-nihaopay]', '[data-creator-boost-nihaopay-vendor]',
    '[data-payment-vendor="alipay"]', '[data-payment-vendor="wechatpay"]', '[data-payment-vendor="unionpay"]',
    '[data-watch-market-action="buyout"]', '[data-watch-market-action="listen"]',
    '[data-market-action="buyout"]', '[data-market-action="listen-paid"]',
    '[data-subscription-direct-tier]', '[data-subscription-select-tier]',
    '[data-subscription-panel-nihaopay-row]', '[data-subscription-nihaopay-row]',
    '[data-subscription-buy-boost]', '[data-subscription-boost-nihaopay-vendor]',
    '.pay-group', '[data-pay-stripe-wallet]', '.pay-wallet', '.pay-stripe',
    /* Same as app.ios-app-store-hardening.js */
    '[data-lyrics-input-tab="uploads"]', '#lyrics-input-pane-uploads', '#cssos-mem-hud', '#panel-3btn-debug-badge'
  ];
  onReady(function () {
    var st = document.createElement("style");
    st.textContent = HIDE.map(function (s) { return 'html[data-android-native="1"] ' + s; }).join(",") +
      "{display:none !important;visibility:hidden !important}" +
      // Opens our own Google Play sheet once billing is on; until then there is nothing to open.
      'html[data-android-native="1"]:not([data-android-billing]) .cssos-agent-overflow-menu [data-act="topup"],' +
      'html[data-android-native="1"]:not([data-android-billing]) [data-cssos-account-row="topup"]{display:none !important}' +
      // Same rules as in public/style.css on this branch, so the phone shows them before the site has them. Drop them once it does.
      "@media (max-width:640px){#foryou-panel .foryou-search-shell{flex-direction:column;align-items:stretch;gap:10px}#foryou-panel .panel-search-input{flex:1 1 100%}" +
      "#foryou-panel .panel-search-select{flex:1 1 calc(50% - 4px);min-width:0}.works-search-shell .panel-filter-bar{margin-top:8px}" +
      ".panel:not(.search-revealed) .panel-pull-search{padding-top:0;padding-bottom:0;border-width:0}}" +
      'html[data-theme="light"] .panel-filter-pill{color:#14241c}html[data-theme="light"] .panel-filter-pills.is-empty::before{color:rgba(20,36,28,.6)}' +
      ".work-card{contain-intrinsic-size:0px auto 92px}" +
      'html[data-cssos-sys-landscape="1"] #watch-panel.is-cssmv-fullscreen .watch-screen > #watch-video,html[data-cssos-sys-landscape="1"] #watch-panel.is-cssmv-fullscreen .watch-screen > #watch-svg{height:100% !important;aspect-ratio:auto !important}' +
      // The dock is 10% green over whatever scrolls beneath it, and phones get no blur: give it a solid base.
      'html[data-android-native="1"] #dock[data-pill-bar]{--dk:rgb(9,24,18)}html[data-android-native="1"][data-theme="light"] #dock[data-pill-bar]{--dk:rgb(226,243,229)}' +
      'html[data-android-native="1"] #dock[data-pill-bar]{background:radial-gradient(circle 14px at 100% 100%,var(--dk) 14px,transparent 14.5px) 0 14px/14px 14px no-repeat,' +
      "radial-gradient(circle 14px at 0% 100%,var(--dk) 14px,transparent 14.5px) 100% 14px/14px 14px no-repeat," +
      "linear-gradient(var(--dk),var(--dk)) 14px 14px/calc(100% - 28px) 14px no-repeat,linear-gradient(var(--dk),var(--dk)) 0 28px/100% calc(100% - 28px) no-repeat !important}" +
      '#cssos-android-buy{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.72)}' +
      "#cssos-android-buy .box{max-width:420px;width:100%;max-height:86vh;overflow:auto;box-sizing:border-box;padding:20px;border-radius:18px;background:#0e1a16;color:#e8fdf4;border:1px solid rgba(0,245,160,.3);font:15px/1.5 system-ui,sans-serif}" +
      "#cssos-android-buy h2{margin:0 0 4px;font-size:20px}#cssos-android-buy h3{margin:16px 0 6px;font-size:14px;opacity:.75}#cssos-android-buy p{margin:12px 0 0;font-size:12px;opacity:.7}" +
      "#cssos-android-buy .row{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;min-height:48px;margin-top:8px;padding:0 16px;border:1px solid rgba(0,245,160,.3);border-radius:12px;background:rgba(255,255,255,.04);color:inherit;font:600 15px system-ui,sans-serif}" +
      "#cssos-android-buy .row[disabled]{opacity:.5}#cssos-android-buy .row b{color:#5effc9}" +
      "#cssos-android-buy .close{display:block;width:100%;min-height:48px;margin-top:14px;border:1px solid rgba(255,255,255,.25);border-radius:999px;background:transparent;color:inherit;font:600 16px system-ui,sans-serif}" +
      'html[data-android-native="1"] #cssos-android-signin{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.72)}' +
      "#cssos-android-signin .box{max-width:360px;width:100%;box-sizing:border-box;padding:24px;border-radius:18px;text-align:center;background:#0e1a16;color:#e8fdf4;border:1px solid rgba(0,245,160,.3);font:15px/1.5 system-ui,sans-serif}" +
      "#cssos-android-signin h2{margin:0 0 8px;font-size:20px}" +
      "#cssos-android-signin .code{margin:14px 0;font:700 32px/1 ui-monospace,monospace;letter-spacing:.14em;color:#5effc9}" +
      "#cssos-android-signin button{display:block;width:100%;min-height:48px;margin-top:10px;border:0;border-radius:999px;font:600 16px system-ui,sans-serif;background:hsl(155,68%,40%);color:#fff}" +
      "#cssos-android-signin button.ghost{background:transparent;color:inherit;border:1px solid rgba(255,255,255,.25)}";
    (document.head || docEl).appendChild(st);
  });
  function paymentsOff() {
    if (billing) return openBuySheet();
    toast("Purchases are not available in this version yet.");
  }

  // The card form is in-page, so hiding buttons is not enough: refuse to start a payment at all.
  var PAY = /^\/api\/(stripe\/(payment-intent|checkout)\/create|payments\/checkout|premium\/subscribe(-cn)?|cssmv\/boosts\/checkout\/create|credits\/topup\/start|billing\/(checkout|membership\/change))\b/;
  var realFetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      var u = new URL(typeof input === "string" ? input : (input && input.url) || String(input), location.href);
      if (/(^|\.)cssstudio\.app$/.test(u.hostname) && PAY.test(u.pathname)) {
        paymentsOff();
        return Promise.resolve(new Response(JSON.stringify({ ok: false, code: "ANDROID_PURCHASES_OFF", error: "ANDROID_PURCHASES_OFF" }),
          { status: 403, headers: { "content-type": "application/json" } }));
      }
    } catch (_e) {}
    return realFetch.apply(this, arguments);
  };

  /* No Meta Pixel inside the app: the page's loader stops when fbq already exists. */
  window.fbq = window.fbq || function () {};

  /* 3. Landscape. app.system-landscape.js posts to the iOS message handler; answer under the same name. */
  try {
    window.webkit = window.webkit || {};
    window.webkit.messageHandlers = window.webkit.messageHandlers || {};
    window.webkit.messageHandlers.cssosOrientation = {
      postMessage: function (mode) { var p = plugin("CssosShell"); if (p) p.setOrientation({ mode: String(mode) }); }
    };
  } catch (_e) {}

  /* 4. Sign-in. */
  var poll = null;
  function closeSheet() {
    if (poll) { clearInterval(poll); poll = null; }
    var el = document.getElementById("cssos-android-signin");
    if (el) { el.remove(); return true; }
    return false;
  }
  async function post(path, body) {
    var r = await realFetch.call(window, path, {
      method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {})
    });
    return r.json();
  }
  // Until the site vouches for this app (assetlinks.json), sign in like cssTV does: a code typed in the browser.
  async function codeSignIn() {
    closeSheet();
    var d;
    try { d = await post("/api/auth/device/code"); } catch (_e) {}
    if (!d || !d.ok) return toast("Sign-in could not start. Please try again.");
    var el = document.createElement("div");
    el.id = "cssos-android-signin";
    el.innerHTML = '<div class="box"><h2></h2><div class="how"></div><div class="code"></div>' +
      '<button class="go"></button><button class="ghost"></button></div>';
    el.querySelector("h2").textContent = tr("Sign in with your browser");
    el.querySelector(".how").textContent = tr("Sign in on the page that opens, then enter this code there. If you had to sign in first, tap Open browser once more.");
    el.querySelector(".code").textContent = d.user_code;
    el.querySelector(".go").textContent = tr("Open browser");
    el.querySelector(".ghost").textContent = tr("Cancel");
    el.querySelector(".go").onclick = function () {
      try { navigator.clipboard.writeText(d.user_code).catch(function () {}); } catch (_e) {}
      var b = plugin("Browser");
      if (b) b.open({ url: location.origin + "/tv" });
    };
    el.querySelector(".ghost").onclick = closeSheet;
    document.body.appendChild(el);
    poll = setInterval(async function () {
      var s;
      try { s = await post("/api/auth/device/poll", { device_code: d.device_code }); } catch (_e) { return; }
      if (s && s.status === "authorized") {
        closeSheet();
        var b = plugin("Browser");
        if (b && b.close) { try { b.close(); } catch (_e) {} }
        location.replace("/");
      } else if (s && s.status === "expired" && document.getElementById("cssos-android-signin")) {
        closeSheet();
        toast("The code expired. Please try again.");
      }
    }, Math.max(3, Number(d.interval) || 3) * 1000);
  }
  async function signIn(provider) {
    var mode = null;
    try { mode = await plugin("CssosShell").getSignInMode(); } catch (_e) {}
    if (mode && mode.appLinks) {
      plugin("Browser").open({ url: location.origin + "/auth/" + encodeURIComponent(provider) + "?intent=android-app" });
    } else {
      codeSignIn();
    }
  }
  var usedHandoff = null;
  async function onAppUrl(url) {
    try {
      var u = new URL(String(url));
      if (u.protocol !== "https:" || u.hostname !== "cssstudio.app" || u.pathname !== "/auth/return") return;
      var token = u.searchParams.get("handoff");
      if (!token || token === usedHandoff) return;
      usedHandoff = token;
      var j = await post("/api/auth/handoff/exchange", { handoff: token });
      if (j && j.ok) location.replace("/");
      else toast("Sign-in could not finish. Please try again.");
    } catch (_e) { toast("Sign-in could not finish. Please try again."); }
  }

  /* 4b. Google Play purchases. Off until the server has its Play key (enabled:false), so this is inert today.
   *     The server reads every purchase back from Google and finishes it there; the app never grants anything. */
  var billing = null;
  async function startBilling() {
    try {
      var np = plugin("NativePurchases");
      if (!np) return;
      var a = await (await realFetch.call(window, "/api/iap/google/account", { credentials: "include" })).json();
      if (!a || !a.ok || !a.enabled) return;
      if (!(await np.isBillingSupported()).isBillingSupported) return;
      billing = { np: np, account: a.account_token };
      docEl.setAttribute("data-android-billing", "1");
      // The site's own top-up dialog sells through Stripe and may load after this; ours stays in place.
      Object.defineProperty(globalThis, "cssosOpenCreditsTopup", { configurable: true, get: function () { return openBuySheet; }, set: function () {} });
      // A purchase can outlive the app (killed mid-way, paid later in cash): settle what Google still holds open.
      var open = (await np.getPurchases({ appAccountToken: billing.account })).purchases || [];
      for (var i = 0; i < open.length; i++) {
        if (String(open[i].purchaseState) === "1" && open[i].isAcknowledged !== true) await settle(open[i].productIdentifier, open[i].purchaseToken);
      }
    } catch (_e) {}
  }
  async function settle(productId, token) {
    try { return await post("/api/iap/google/verify", { product_id: productId, purchase_token: token }); } catch (_e) { return null; }
  }
  function closeBuySheet() {
    var el = document.getElementById("cssos-android-buy");
    if (el) { el.remove(); return true; }
    return false;
  }
  var TIER_NAMES = { starter: "Starter", pro: "Pro", studio: "Studio" };
  async function openBuySheet() {
    if (!billing) return paymentsOff();
    closeBuySheet();
    var el = document.createElement("div");
    el.id = "cssos-android-buy";
    el.innerHTML = '<div class="box"><h2></h2><div class="list"></div><p></p><button class="close"></button></div>';
    el.querySelector("h2").textContent = tr("Plans and credits");
    el.querySelector("p").textContent = tr("Plans renew automatically until you cancel. Cancel any time in Google Play, under Subscriptions.");
    el.querySelector(".close").textContent = tr("Close");
    el.querySelector(".close").onclick = closeBuySheet;
    document.body.appendChild(el);
    var list = el.querySelector(".list");
    list.textContent = tr("Loading...");
    try {
      var items = (await (await realFetch.call(window, "/api/iap/products")).json()).products;
      var ids = function (kind) { return items.filter(function (p) { return p.kind === kind; }).map(function (p) { return p.id; }); };
      var got = await Promise.all([
        billing.np.getProducts({ productIdentifiers: ids("subscription"), productType: "subs" }).catch(function () { return {}; }),
        billing.np.getProducts({ productIdentifiers: ids("credit_pack"), productType: "inapp" }).catch(function () { return {}; })
      ]);
      // On Android a plan carries its product id in planIdentifier and its base plan id in identifier.
      var store = {};
      (got[0].products || []).forEach(function (p) { if (!store[p.planIdentifier]) store[p.planIdentifier] = { price: p.priceString, basePlan: p.identifier }; });
      (got[1].products || []).forEach(function (p) { store[p.identifier] = { price: p.priceString }; });
      list.textContent = "";
      [["subscription", 30, "Monthly plans"], ["subscription", 365, "Yearly plans"], ["credit_pack", null, "Credits"]].forEach(function (g) {
        var rows = items.filter(function (p) { return store[p.id] && p.kind === g[0] && (!g[1] || p.period_days === g[1]); });
        if (!rows.length) return;
        var h = document.createElement("h3");
        h.textContent = tr(g[2]);
        list.appendChild(h);
        rows.forEach(function (p) {
          var b = document.createElement("button"), price = document.createElement("b");
          b.className = "row";
          b.textContent = p.kind === "subscription" ? TIER_NAMES[p.tier] || p.tier : p.credits + " " + tr("credits");
          price.textContent = store[p.id].price;
          b.appendChild(price);
          b.onclick = function () { buy(p, store[p.id], b); };
          list.appendChild(b);
        });
      });
      if (!list.children.length) list.textContent = tr("Nothing is on sale right now. Please try again later.");
    } catch (_e) { list.textContent = tr("Could not load prices. Please try again."); }
  }
  async function buy(p, offer, button) {
    button.disabled = true;
    try {
      var o = { productIdentifier: p.id, productType: p.kind === "subscription" ? "subs" : "inapp", appAccountToken: billing.account, autoAcknowledgePurchases: false };
      if (p.kind === "subscription") {
        o.planIdentifier = offer.basePlan;
        // Changing plans replaces the running one, so nobody pays for two.
        var held = ((await billing.np.getPurchases({ productType: "subs", appAccountToken: billing.account })).purchases || [])
          .filter(function (h) { return String(h.purchaseState) === "1"; })[0];
        if (held && held.productIdentifier === p.id) return toast("You already have this plan.");
        if (held) { o.oldPurchaseToken = held.purchaseToken; o.oldProductIdentifier = held.productIdentifier; o.replacementMode = "WITH_TIME_PRORATION"; }
      }
      var t = await billing.np.purchaseProduct(o);
      var r = await settle(p.id, t.purchaseToken);
      if (r && r.ok) { closeBuySheet(); toast("Purchase complete."); }
      else if (r && r.error === "purchase_pending") toast("Your payment is still being processed. It will show up here once it goes through.");
      else toast("Google took the payment but we could not confirm it yet. Reopen the app to try again.");
    } catch (e) {
      var code = String((e && e.code) || "");
      if (code === "PURCHASE_PENDING") toast("Your payment is still being processed. It will show up here once it goes through.");
      else if (code !== "USER_CANCELED") toast("The purchase did not go through. Please try again.");
    } finally { button.disabled = false; }
  }

  /* 5. Back button: close what is on top, then the open panel, then leave the app. */
  function visible(el) {
    if (!el || el.hidden) return false;
    var s = getComputedStyle(el), r = el.getBoundingClientRect();
    return s.display !== "none" && s.visibility !== "hidden" && r.width > 0 && r.height > 0;
  }
  function overlays() {
    return Array.prototype.filter.call(document.body.children, function (el) {
      return !/^(SCRIPT|STYLE|LINK)$/.test(el.tagName) && getComputedStyle(el).position === "fixed" && visible(el);
    }).length;
  }
  function onBack(ev) {
    if (closeSheet() || closeBuySheet()) return;
    if (location.pathname !== "/" && ev && ev.canGoBack) return history.back();
    var before = overlays();
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
    setTimeout(function () {
      if (overlays() < before) return;
      var open = Array.prototype.filter.call(document.querySelectorAll(".panel:not(.hidden):not(#logo-panel)"), visible)
        .sort(function (a, b) { return (Number(getComputedStyle(b).zIndex) || 0) - (Number(getComputedStyle(a).zIndex) || 0); })[0];
      if (open && typeof globalThis.minimizeToDock === "function") return globalThis.minimizeToDock(open);
      var app = plugin("App");
      if (app) app.minimizeApp();
    }, 120);
  }

  onReady(function () {
    var tries = 0;
    (function wire() {
      var shell = plugin("CssosShell"), app = plugin("App");
      if (!shell || !app) { if (++tries < 40) setTimeout(wire, 250); return; }
      shell.addListener("signIn", function (e) { signIn((e && e.provider) || "google"); });
      shell.addListener("paymentBlocked", paymentsOff);
      app.addListener("appUrlOpen", function (e) { onAppUrl(e && e.url); });
      app.addListener("backButton", onBack);
      startBilling();
      if (app.getLaunchUrl) app.getLaunchUrl().then(function (e) { if (e && e.url) onAppUrl(e.url); }).catch(function () {});
    })();
  });
})();
