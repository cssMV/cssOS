// Opens For You and Works on an emulator, photographs them, and measures overlap, overflow and smoothness.
// Signed out: Works is filled with public works inside this page only. Nothing is sent or saved.
// Run: node layout-probe.mjs <apk> <outDir> <density:fontScale,...> [overrides.js]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const [apk, out, variants, overrides] = process.argv.slice(2);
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
        ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d); wait.delete(d.id); };
        const send = (method, params = {}) => new Promise((ok, no) => {
          const n = ++id; wait.set(n, (d) => (d.error ? no(new Error(JSON.stringify(d.error))) : ok(d.result)));
          setTimeout(() => no(new Error(`timeout ${method}`)), 45000);
          ws.send(JSON.stringify({ id: n, method, params }));
        });
        const js = async (expression) => {
          const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
          if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails));
          return r.result.value;
        };
        return { send, js };
      }
    } catch {}
    await sleep(1000);
  }
  throw new Error("page never opened");
}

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
  const first = panel.querySelector(".panel-body .work-card, .panel-body .market-card");
  return { panel: R(pr), view: [innerWidth, innerHeight, devicePixelRatio], cards: panel.querySelectorAll(".work-card").length,
    rootFont: getComputedStyle(document.documentElement).fontSize, wide: wide.slice(0, 20), overlap: overlap.slice(0, 20), clipped: clipped.slice(0, 20),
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
for (const v of variants.split(",")) {
  const [density, font] = v.split(":"), tag = `d${density}-f${font}`, r = (report[tag] = {});
  const shot = (n) => writeFileSync(`${out}/${tag}-${n}.png`, adb("exec-out", "screencap", "-p"));
  try {
    adb("shell", "am", "force-stop", PKG);
    adb("shell", "wm", "density", density); adb("shell", "settings", "put", "system", "font_scale", font); await sleep(2500);
    adb("shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`); await sleep(5000);
    const p = await connect(); await sleep(14000);
    if (overrides) await p.js(readFileSync(overrides, "utf8") + ";1");
    shot("0-home");
    r.playing = await p.js(call(smooth, "", false));
    r.playingProfile = await profile(p, "player", 4000);
    await p.js("document.getElementById('watch-exit-cinema')?.click(); 1"); await sleep(1500);
    await p.js("if (!document.getElementById('watch-panel').classList.contains('hidden')) document.querySelector('#watch-panel .panel-actions [data-i18n-aria="action.close"]')?.click(); 1"); await sleep(1500);
    shot("1-closed");
    await p.js("document.querySelector('#dock [data-action=foryou]').click(); 1"); await sleep(6000);
    shot("2-foryou"); r.foryou = await p.js(call(geometry, "#foryou-panel"));
    r.foryouIdle = await p.js(call(smooth, "#foryou-panel", false)); r.foryouScroll = await p.js(call(smooth, "#foryou-panel", true));
    await sleep(1500); shot("3-foryou-scrolled"); r.foryouAfterScroll = (({ overlap, wide, clipped }) => ({ overlap, wide, clipped }))(await p.js(call(geometry, "#foryou-panel")));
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
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
