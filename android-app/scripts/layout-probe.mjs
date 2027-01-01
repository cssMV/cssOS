// Opens For You and Works on an emulator, photographs them, and measures overlap, overflow and smoothness.
// Signed out: Works is filled with public works inside this page only. Nothing is sent or saved.
// Run: node layout-probe.mjs <apk> <outDir> <density:fontScale[:fixed],...>
// ":fixed" serves this checkout's changed public/ files in place of the live ones, inside this emulator only.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const [apk, out, variants] = process.argv.slice(2);
const changed = (process.env.CHANGED || "").split(/\s+/).filter(Boolean); // repo paths under public/
const PKG = "app.cssstudio.studio";
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 26, timeout: 60000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};

async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const pid = adb("shell", "pidof", PKG).toString().trim();
      adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${pid}`);
      const p = (await (await fetch("http://127.0.0.1:9333/json")).json()).find((x) => x.type === "page" && x.url.startsWith("https://cssstudio.app"));
      if (p) {
        const ws = new WebSocket(p.webSocketDebuggerUrl);
        await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
        let id = 0; const wait = new Map();
        ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method) return on[d.method]?.(d.params); wait.get(d.id)?.(d); wait.delete(d.id); };
        const on = {}; const send = (method, params = {}) => new Promise((ok, no) => {
          const n = ++id; wait.set(n, (d) => (d.error ? no(new Error(JSON.stringify(d.error))) : ok(d.result)));
          setTimeout(() => no(new Error(`timeout ${method}`)), 45000);
          ws.send(JSON.stringify({ id: n, method, params }));
        });
        const js = async (expression) => {
          const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
          if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails));
          return r.result.value;
        };
        return { send, js, on };
      }
    } catch {}
    await sleep(1000);
  }
  throw new Error("page never opened");
}

/* Runs before any page script: who spends the main thread, and who keeps changing the page. */
const instrument = () => {
  if (window !== top) return;
  const cost = (window.__cost = {}), site = () => ((new Error().stack || "").split("\n").slice(2).map((l) => l.match(/\/([\w.-]+\.js)[^:]*:(\d+)/)).filter((m) => m && !/memory-probe|bundle\.min/.test(m[1]))[0] || ["", "?", ""]).slice(1).join(":");
  const wrap = (kind, f) => { if (typeof f !== "function") return f; const k = kind + " " + site(); return function () { const t = performance.now(); try { return f.apply(this, arguments); } finally { const c = (cost[k] ||= [0, 0]); c[0] += performance.now() - t; c[1]++; } }; };
  for (const n of ["setTimeout", "setInterval", "requestAnimationFrame"]) { const o = window[n]; window[n] = (f, ...a) => o.call(window, wrap(n, f), ...a); }
  const MO = window.MutationObserver; window.MutationObserver = class extends MO { constructor(f) { super(wrap("observer", f)); } };
  window.__spend = async (ms) => {
    for (const k in cost) delete cost[k];
    const muts = {}; const o = new MO((l) => l.forEach((m) => { const e = m.target, k = (m.attributeName || m.type) + " @ " + (e.id ? "#" + e.id : (e.nodeName || "").toLowerCase() + "." + String(e.className?.baseVal ?? e.className ?? "").split(" ")[0]); muts[k] = (muts[k] || 0) + 1; }));
    o.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    await new Promise((r) => setTimeout(r, ms)); o.disconnect();
    const top = (x, f) => Object.entries(x).sort((a, b) => f(b[1]) - f(a[1]));
    return { callbacksMs: top(cost, (v) => v[0]).slice(0, 30).map(([k, v]) => `${Math.round(v[0])}ms x${v[1]} ${k}`), mutations: top(muts, (v) => v).slice(0, 30).map(([k, v]) => `${v} ${k}`) };
  };
};
/* What the player shows over 14 s: any picture layer that does not fill its frame. */
const stage = async () => {
  const seen = {}, box = () => document.querySelector("#watch-panel .watch-screen");
  for (let t = 0; t < 70; t++) {
    const b = box()?.getBoundingClientRect(); if (!b) break;
    for (const e of document.querySelectorAll("#watch-panel .watch-video, #watch-panel .watch-svg, #watch-panel .cssmv-cover-slide, #watch-panel .watch-screen-backdrop")) {
      const s = getComputedStyle(e), r = [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight];
      const k = `${e.id || e.className.split(" ").slice(0, 2).join(".")} ${s.display} op${(+s.opacity).toFixed(1)} ${r} of ${Math.round(b.width)}x${Math.round(b.height)} fit=${s.objectFit} inline=[${e.getAttribute("style")?.slice(0, 260)}]`;
      seen[k] = (seen[k] || 0) + 1;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  const p = document.getElementById("watch-panel");
  return { view: [innerWidth, innerHeight], sys: document.documentElement.getAttribute("data-cssos-sys-landscape"), panel: p?.className, rotated: p?.dataset.mediaRotated, seen: Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 30) };
};
/* Runs in the page. */
const geometry = (sel) => {
  const panel = document.querySelector(sel), pr = panel.getBoundingClientRect(), R = (r) => [r.left, r.top, r.width, r.height].map(Math.round);
  const name = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + "." + String(e.className?.baseVal ?? e.className).trim().split(/\s+/).slice(0, 3).join(".");
  const shown = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.opacity !== "0"; };
  const wide = [], overlap = [], clipped = [];
  const all = [...panel.querySelectorAll("*")].filter(shown);
  for (const e of all) {
    const r = e.getBoundingClientRect();
    if (r.right > innerWidth + 1 || r.left < -1) wide.push([name(e), R(r)]);
    if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === "visible" && e.clientWidth) clipped.push([name(e), e.scrollWidth, e.clientWidth, e.textContent.trim().slice(0, 30)]);
  }
  const leaves = all.filter((e) => /^(BUTTON|INPUT|SELECT|IMG)$/.test(e.tagName) || (!e.children.length && e.textContent.trim()));
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length && j < i + 60; j++) {
    const a = leaves[i], b = leaves[j];
    if (a.contains(b) || b.contains(a) || a.tagName === "IMG" || b.tagName === "IMG") continue;
    const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
    const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 3 && h > 3) overlap.push([name(a), a.textContent.trim().slice(0, 20), name(b), b.textContent.trim().slice(0, 20), Math.round(w), Math.round(h)]);
  }
  const body = panel.querySelector(".panel-body"), bs = getComputedStyle(body), top = [...body.children].slice(0, 6).map((e) => [name(e), R(e.getBoundingClientRect()), getComputedStyle(e).margin]);
  const first = panel.querySelector(".panel-body .work-card, .panel-body .market-card");
  return { panel: R(pr), view: [innerWidth, innerHeight, devicePixelRatio], cards: panel.querySelectorAll(".work-card").length, cardWidths: [...new Set([...panel.querySelectorAll(".work-card")].map((e) => Math.round(e.getBoundingClientRect().width)))],
    bodyTop: { pad: bs.padding, gap: bs.gap, display: bs.display, top }, theme: document.documentElement.dataset.theme, bg: [document.documentElement, document.body, panel, body].map((e) => getComputedStyle(e).backgroundColor), rootFont: getComputedStyle(document.documentElement).fontSize, wide: wide.slice(0, 20), overlap: overlap.slice(0, 20), clipped: clipped.slice(0, 20),
    firstCard: first && [...first.querySelectorAll("*")].filter(shown).slice(0, 45).map((e) => [name(e), R(e.getBoundingClientRect()), getComputedStyle(e).fontSize]) };
};
const smooth = async (sel, scroll) => {
  const body = sel && [...document.querySelectorAll(sel + ", " + sel + " *")].filter((e) => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.clientHeight - a.clientHeight)[0];
  const long = []; let po; try { po = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(Math.round(e.duration)))); po.observe({ type: "longtask" }); } catch {}
  const t = []; let last = performance.now(), end = last + 4000;
  await new Promise((done) => requestAnimationFrame(function f(now) { t.push(now - last); last = now; if (scroll && body) body.scrollTop += 12; now < end ? requestAnimationFrame(f) : done(); }));
  po?.disconnect(); t.sort((a, b) => a - b);
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
  const all = [...document.querySelectorAll("*")], anim = document.getAnimations().filter((a) => a.playState === "running");
  return { frames: t.length, fps: +(t.length / 4).toFixed(1), p95ms: Math.round(t[Math.floor(t.length * 0.95)]), worstMs: Math.round(t.at(-1)), longTasks: long.length, longTaskMs: long.reduce((a, b) => a + b, 0),
    scroller: body && (body.id || body.className), nodes: all.length, media: [...document.querySelectorAll("video,audio")].filter((v) => !v.paused).map((v) => v.id || v.className),
    animations: anim.length, animNames: Object.entries(anim.reduce((m, a) => { const e = a.effect?.target; const k = (a.animationName || a.transitionProperty) + " @ " + (e ? e.tagName.toLowerCase() + "." + String(e.className?.baseVal ?? e.className).split(" ")[0] : "?") + (e && vis(e) ? "" : " offscreen"); m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 25),
    backdrop: all.filter((e) => vis(e) && (getComputedStyle(e).backdropFilter || "none") !== "none").map((e) => (e.id || e.className) + " " + getComputedStyle(e).backdropFilter).slice(0, 20),
    filters: all.filter((e) => vis(e) && /blur|drop-shadow/.test(getComputedStyle(e).filter)).map((e) => (e.id || String(e.className?.baseVal ?? e.className)) + " " + getComputedStyle(e).filter.slice(0, 60)).slice(0, 20),
    images: [...document.images].filter((i) => i.naturalWidth && vis(i) && i.naturalWidth > i.clientWidth * devicePixelRatio * 1.6).map((i) => [i.currentSrc.slice(0, 110), i.naturalWidth + "x" + i.naturalHeight, i.clientWidth + "x" + i.clientHeight]).slice(0, 12) };
};
const call = (f, ...a) => `(${f})(${a.map((x) => JSON.stringify(x)).join(",")})`;

async function profile(p, label, ms) {
  await p.send("Profiler.enable"); await p.send("Profiler.setSamplingInterval", { interval: 1000 }); await p.send("Profiler.start");
  const a = await p.send("Performance.enable").then(() => p.send("Performance.getMetrics")); await sleep(ms);
  const b = await p.send("Performance.getMetrics"); const { profile: pr } = await p.send("Profiler.stop");
  const m = (x, k) => x.metrics.find((i) => i.name === k)?.value || 0, self = {}, byId = new Map(pr.nodes.map((n) => [n.id, n]));
  pr.samples.forEach((s, i) => { const c = byId.get(s).callFrame, k = `${c.functionName || "(anon)"} ${c.url.split("/").pop().split("?")[0]}:${c.lineNumber + 1}`; self[k] = (self[k] || 0) + (pr.timeDeltas[i] || 0) / 1000; });
  return { label, secs: ms / 1000, ...Object.fromEntries(["TaskDuration", "ScriptDuration", "LayoutDuration", "RecalcStyleDuration", "LayoutCount", "RecalcStyleCount"].map((k) => [k, +(m(b, k) - m(a, k)).toFixed(2)])),
    top: Object.entries(self).sort((x, y) => y[1] - x[1]).slice(0, 22).map(([k, v]) => `${Math.round(v)}ms ${k}`) };
}

adb("install", "-r", apk);
// Same as the phone in hand: gesture bar, and a camera cutout at the top.
for (const o of ["com.android.internal.systemui.navbar.gestural", "com.android.internal.display.cutout.emulation.double", "com.android.internal.display.cutout.emulation.tall"]) { try { adb("shell", "cmd", "overlay", "enable", o); } catch (e) { console.log("no overlay", o); } }
for (const v of variants.split(",")) {
  const [density, font, fixed] = v.split(":"), tag = `d${density}-f${font}${fixed ? "-fixed" : ""}`, r = (report[tag] = {});
  const shot = (n) => writeFileSync(`${out}/${tag}-${n}.png`, adb("exec-out", "screencap", "-p"));
  try {
    adb("shell", "am", "force-stop", PKG);
    adb("shell", "wm", "density", density); adb("shell", "settings", "put", "system", "font_scale", font); await sleep(2500);
    adb("shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`); await sleep(5000);
    const p = await connect();
    await p.send("Page.enable"); await p.send("Page.addScriptToEvaluateOnNewDocument", { source: call(instrument) });
    if (fixed && changed.length) {
      const swapped = (r.swapped = new Set());
      p.on["Fetch.requestPaused"] = (e) => {
        const f = changed.find((c) => new URL(e.request.url).pathname === "/" + c.replace(/^public\//, ""));
        if (!f) return p.send("Fetch.continueRequest", { requestId: e.requestId }).catch(() => {});
        swapped.add(f);
        p.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: 200, body: readFileSync(f).toString("base64"),
          responseHeaders: [{ name: "content-type", value: f.endsWith(".css") ? "text/css" : "text/javascript" }] }).catch(() => {});
      };
      await p.send("Fetch.enable", { patterns: changed.map((c) => ({ urlPattern: "*" + c.replace(/^public\//, "/") + "*" })) });
      await p.send("Network.enable"); await p.send("Network.setCacheDisabled", { cacheDisabled: true }); await p.send("Network.setBypassServiceWorker", { bypass: true });
    }
    await p.send("Page.reload"); await sleep(16000);
    shot("0-home");
    r.stage = await p.js(call(stage)); r.seam = await p.js(`(() => { const v = document.getElementById("watch-video"), h = () => v.offsetHeight + " of " + innerHeight + ", landscape " + document.documentElement.getAttribute("data-cssos-sys-landscape"); const a = h(); v.style.height = "100%"; return [a, h()]; })()`);
    r.effects = await p.js("[...document.querySelectorAll('[id^=cssfx],[class*=cssfx],[class*=cssmv-anim-glyph]')].length"); r.webview = adb("shell", "dumpsys", "webviewupdate").toString().match(/Current WebView package[^\n]*/)?.[0];
    r.playingSpend = await p.js("__spend(5000)"); shot("0-home-later");
    r.playing = await p.js(call(smooth, "", false));
    r.playingProfile = await profile(p, "player", 4000);
    await p.js("document.getElementById('watch-exit-cinema')?.click(); 1"); await sleep(1500);
    await p.js("if (!document.getElementById('watch-panel').classList.contains('hidden')) [...document.querySelectorAll('#watch-panel .panel-actions button')].at(-1)?.click(); 1"); await sleep(1500);
    shot("1-closed");
    await p.js("openPanel(document.getElementById('foryou-panel')); 1"); await sleep(1500); r.openedIn = await p.js("innerWidth + 'x' + innerHeight"); await sleep(5000);
    // The case that broke: the list was laid out in landscape first, then the phone turned back.
    await p.js("Capacitor.Plugins.CssosShell.setOrientation({mode:'landscape'}).then(() => 1)"); await sleep(3000); r.landscapeList = await p.js("innerWidth + 'x' + innerHeight");
    await p.js("Capacitor.Plugins.CssosShell.setOrientation({mode:'portrait'}).then(() => 1)"); await sleep(3000);
    shot("2-foryou"); r.foryou = await p.js(call(geometry, "#foryou-panel"));
    r.foryouIdle = await p.js(call(smooth, "#foryou-panel", false)); r.foryouScroll = await p.js(call(smooth, "#foryou-panel", true));
    await sleep(1500); shot("3-foryou-scrolled"); r.foryouAfterScroll = (({ overlap, wide, clipped }) => ({ overlap, wide, clipped }))(await p.js(call(geometry, "#foryou-panel")));
    r.foryouSpend = await p.js("__spend(5000)");
    r.foryouProfile = await profile(p, "For You idle", 4000);
    // A signed-in look without an account: the page believes there is a user, and "my works" answers with public ones.
    await p.js(`(() => { const f = window.fetch; window.fetch = async function (u, o) {
      const s = String(u?.url || u); if (!/\\/api\\/works\\/mine/.test(s)) return f.apply(this, arguments);
      const j = await (await f('/api/works/market?limit=12')).json(); return new Response(JSON.stringify({ ...j, ok: true }), { headers: { 'content-type': 'application/json' } }); };
      authState.user = { id: 'probe', name: 'Probe', email: 'probe@example.com', tier: 'pro' }; openWorksPanelModule(); })(); 1`);
    await sleep(7000); shot("4-works"); r.works = await p.js(call(geometry, "#works-panel"));
    r.worksScroll = await p.js(call(smooth, "#works-panel", true)); await sleep(1500); shot("5-works-scrolled");
    r.worksAfterScroll = (({ overlap, wide, clipped }) => ({ overlap, wide, clipped }))(await p.js(call(geometry, "#works-panel")));
  } catch (e) { r.error = String(e.stack || e); try { shot("error"); } catch {} }
  console.log(tag, r.error || "ok");
}
writeFileSync(`${out}/report.json`, JSON.stringify(report, (k, v) => (v instanceof Set ? [...v] : v), 1));
