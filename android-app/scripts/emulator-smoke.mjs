// Installs the test APK on a running emulator/phone and checks the shell against the live site, as a guest.
// Usage: node emulator-smoke.mjs <apk> <outDir>
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const [apk, out] = process.argv.slice(2);
const PKG = "app.cssstudio.studio";
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 26 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => writeFileSync(`${out}/${n}.png`, adb("exec-out", "screencap", "-p"));
let failed = 0;
const check = (name, ok, got) => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${got === undefined ? "" : "  -> " + JSON.stringify(got)}`); };

async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const pid = adb("shell", "pidof", PKG).toString().trim();
      adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${pid}`);
      const pages = await (await fetch("http://127.0.0.1:9333/json")).json();
      const p = pages.find((x) => x.type === "page" && x.url.startsWith("https://cssstudio.app"));
      if (p) {
        const ws = new WebSocket(p.webSocketDebuggerUrl);
        await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
        let id = 0; const wait = new Map();
        ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d); wait.delete(d.id); };
        return (expression) => new Promise((ok, no) => {
          const n = ++id; wait.set(n, (d) => (d.result?.exceptionDetails ? no(new Error(JSON.stringify(d.result.exceptionDetails))) : ok(d.result?.result?.value)));
          setTimeout(() => no(new Error("eval timeout")), 20000);
          ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
        });
      }
    } catch {}
    await sleep(1000);
  }
  throw new Error("page never opened");
}
const focus = () => adb("shell", "dumpsys", "activity", "activities").toString().match(/(?:topResumedActivity|ResumedActivity)[^\n]*/)?.[0] || "";

adb("install", "-r", apk);
adb("logcat", "-c");
// Android's own one-time "Viewing full screen" hint takes the first back press. A person taps it away once.
adb("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed");
adb("shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`);
await sleep(4000); shot("01-start");
let js = await connect();
await sleep(15000); shot("02-home");

check("page", true, await js("location.href + ' | ' + document.title"));
check("user agent", await js("navigator.userAgent.includes('cssos-android/1.0')"), await js("navigator.userAgent"));
check("app look + gate mark", await js("document.documentElement.classList.contains('cssos-app') && document.documentElement.dataset.androidNative === '1'"));
check("platform is android", await js("Capacitor.getPlatform()") === "android");
check("native plugins", await js("['App','Browser','CssosShell','NativePurchases'].every(k => !!Capacitor.Plugins[k])"), await js("Object.keys(Capacitor.Plugins)"));
check("not treated as iOS", await js("!(globalThis.cssosIsIosNative && cssosIsIosNative())"));
check("no App Store sheet", await js("!document.getElementById('cssos-mobile-app-cta')"));
check("visible payment buttons", await js(`(() => { const q='.pay-group,.pay-stripe,.pay-wallet,[data-subscription-direct-tier],[data-payment-vendor],[data-market-action="tip"],[data-watch-market-action="buyout"],[data-watch-market-action="listen"]'; return [...document.querySelectorAll(q)].filter(e => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0).length === 0; })()`));
check("starting a card payment is refused", await js("fetch('/api/stripe/payment-intent/create',{method:'POST'}).then(r => r.json()).then(j => j.code)") === "ANDROID_PURCHASES_OFF");
check("no Meta Pixel", await js("![...document.scripts].some(s => s.src.includes('connect.facebook.net')) && !performance.getEntriesByType('resource').some(r => r.name.includes('facebook'))"));
console.log("memory", adb("shell", "dumpsys", "meminfo", PKG).toString().match(/TOTAL PSS:\s+\d+/)?.[0], "webview", adb("shell", "dumpsys", "webviewupdate").toString().match(/Current WebView package[^\n]*/)?.[0]);
check("sign-in mode", true, await js("Capacitor.Plugins.CssosShell.getSignInMode()"));
await js("window.__kept = 1; location.href = '/auth/google'; 1"); await sleep(5000); shot("03-sign-in");
check("Google sign-in leaves the WebView and shows a code", await js("window.__kept === 1 && /^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(document.querySelector('#cssos-android-signin .code')?.textContent || '')"));
adb("shell", "input", "keyevent", "4"); await sleep(1500);
check("back closes the sign-in sheet", await js("!document.getElementById('cssos-android-signin')"));
await js("location.href = 'https://checkout.stripe.com/c/pay/test'; 1"); await sleep(2500);
check("Stripe checkout page is blocked", (await js("window.__kept === 1")) && focus().includes(PKG), focus());
await js("window.webkit.messageHandlers.cssosOrientation.postMessage('landscape'); 1"); await sleep(3000);
// The page's own 250 ms tick may turn it straight back, which is fine; ask the native side directly.
check("native rotation call", (await js("Capacitor.Plugins.CssosShell.setOrientation({mode:'landscape'}).then(() => 'ok')")) === "ok");
await sleep(2500); shot("04-landscape");
check("rotates to landscape", await js("innerWidth > innerHeight"), await js("[innerWidth, innerHeight]"));
await js("Capacitor.Plugins.CssosShell.setOrientation({mode:'portrait'}).then(() => 1)"); await sleep(2500);
check("rotates back", await js("innerWidth < innerHeight"), await js("[innerWidth, innerHeight]"));
const panels = "[...document.querySelectorAll('.panel:not(.hidden):not(#logo-panel)')].filter(e => e.getBoundingClientRect().width > 0).map(e => e.id)";
console.log("open panels", await js(panels));
const video = "[...document.querySelectorAll('video,audio')].map(v => [v.id || v.tagName, v.paused, Math.round(v.currentTime), v.muted, v.error && v.error.code])";
console.log("media", await js(video)); await sleep(4000); console.log("media +4s", await js(video));
for (let i = 1; i <= 4 && focus().includes(PKG); i++) { adb("shell", "input", "keyevent", "4"); await sleep(2000); shot(`05-back-${i}`); console.log(`after back ${i}`, focus().includes(PKG) ? await js(panels) : "left the app"); }
check("back finally leaves the app", !focus().includes(PKG), focus());
const crash = adb("logcat", "-d").toString().split("\n").filter((l) => /FATAL EXCEPTION|AndroidRuntime.*cssstudio/.test(l));
check("no crash", crash.length === 0, crash.slice(0, 3));
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
