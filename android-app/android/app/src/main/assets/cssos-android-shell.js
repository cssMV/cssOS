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
    '.cssos-agent-overflow-menu [data-act="topup"]', '[data-cssos-account-row="topup"]',
    /* Same as app.ios-app-store-hardening.js */
    '[data-lyrics-input-tab="uploads"]', '#lyrics-input-pane-uploads', '#cssos-mem-hud', '#panel-3btn-debug-badge'
  ];
  onReady(function () {
    var st = document.createElement("style");
    st.textContent = HIDE.map(function (s) { return 'html[data-android-native="1"] ' + s; }).join(",") +
      "{display:none !important;visibility:hidden !important}" +
      'html[data-android-native="1"] #cssos-android-signin{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.72)}' +
      "#cssos-android-signin .box{max-width:360px;width:100%;box-sizing:border-box;padding:24px;border-radius:18px;text-align:center;background:#0e1a16;color:#e8fdf4;border:1px solid rgba(0,245,160,.3);font:15px/1.5 system-ui,sans-serif}" +
      "#cssos-android-signin h2{margin:0 0 8px;font-size:20px}" +
      "#cssos-android-signin .code{margin:14px 0;font:700 32px/1 ui-monospace,monospace;letter-spacing:.14em;color:#5effc9}" +
      "#cssos-android-signin button{display:block;width:100%;min-height:48px;margin-top:10px;border:0;border-radius:999px;font:600 16px system-ui,sans-serif;background:hsl(155,68%,40%);color:#fff}" +
      "#cssos-android-signin button.ghost{background:transparent;color:inherit;border:1px solid rgba(255,255,255,.25)}";
    (document.head || docEl).appendChild(st);
  });
  function paymentsOff() { toast("Purchases are not available in this version yet."); }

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
    if (closeSheet()) return;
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
      if (app.getLaunchUrl) app.getLaunchUrl().then(function (e) { if (e && e.url) onAppUrl(e.url); }).catch(function () {});
    })();
  });
})();
