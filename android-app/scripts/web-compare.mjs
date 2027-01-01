// The live site against this checkout's changed public/ files, in WebKit and Chromium at iPhone and desktop sizes.
// Read-only towards the site: every request that is not a GET is dropped, and so are the trackers.
// Run: node web-compare.mjs <scenario> <outDir>     (CHANGED = repo paths under public/)
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const { webkit, chromium, devices } = createRequire(process.cwd() + "/pw/")("playwright");
const [name, out] = process.argv.slice(2), changed = (process.env.CHANGED || "").split(/\s+/).filter((f) => /\.(js|css)$/.test(f));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The page-side measuring functions are the ones the emulator probe uses.
const src = readFileSync("android-app/scripts/layout-probe.mjs", "utf8");
const { instrument, geometry, smooth } = new Function(src.slice(src.indexOf("const instrument"), src.indexOf("const call")) + "; return { instrument, geometry, smooth };")();

const { defaultBrowserType: _, ...ip } = devices["iPhone 14"], full = { width: 390, height: 844 };
const S = {
  "iphone-app": { b: webkit, app: true, ctx: { ...ip, viewport: full, userAgent: ip.userAgent + " cssos-ios" } },
  "iphone-safari": { b: webkit, turn: true, ctx: ip },
  "desktop-webkit": { b: webkit, ctx: { viewport: { width: 1440, height: 900 } } },
  "desktop-chromium": { b: chromium, ctx: { viewport: { width: 1440, height: 900 } } },
  "narrow-chromium": { b: chromium, ctx: { viewport: { width: 600, height: 900 } } },
}[name];

/* Ten looks over five seconds: where the player's pieces sit, and whether any of them keeps moving house. */
const player = async () => {
  const ids = ["watch-video", "watch-svg", "cssos-watch-bottomflow", "cssos-watch-priceline", "cssos-lang-fold", "cssos-watch-subline", "watch-subtitle", "cssos-up-next-strip", "cssos-create-cta", "watch-author-avatar", "watch-playlist-pill", "cssos-watch-social-rail", "watch-search-box"];
  const seen = {}, order = {}, home = {};
  for (let i = 0; i < 50; i++) {
    for (const id of ids) {
      const e = document.getElementById(id); if (!e) { (seen[id] ||= {}).none = 1; continue; }
      const r = e.getBoundingClientRect(), s = getComputedStyle(e), k = s.display === "none" || s.visibility === "hidden" ? "hidden" : [r.left, r.top, r.width, r.height].map(Math.round).join(",");
      (seen[id] ||= {})[k] = (seen[id][k] || 0) + 1;
    }
    const f = document.getElementById("cssos-watch-bottomflow"), o = f ? [...f.children].map((e) => e.id || e.className).join(" > ") : "none"; order[o] = (order[o] || 0) + 1;
    const a = document.getElementById("watch-author-avatar")?.parentNode, h = a ? a.id || a.className : "none"; home[h] = (home[h] || 0) + 1;
    await new Promise((r) => setTimeout(r, 100));
  }
  const v = document.getElementById("watch-video");
  return { view: [innerWidth, innerHeight], sys: document.documentElement.getAttribute("data-cssos-sys-landscape"), panel: document.getElementById("watch-panel")?.className, title: document.querySelector("#watch-panel .panel-title, #watch-title")?.textContent?.trim().slice(0, 40), playing: !!v && !v.paused, t: v?.currentTime, order, avatarIn: home, seen };
};
const filters = () => {
  const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ground = (e) => { let c = [255, 255, 255]; const chain = []; for (let x = e; x; x = x.parentElement) chain.unshift(getComputedStyle(x).backgroundColor); for (const s of chain) { const m = s.match(/[\d.]+/g).map(Number), a = m[3] ?? 1; c = c.map((v, i) => v * (1 - a) + m[i] * a); } return `rgb(${c.map(Math.round)})`; };
  const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); };
  return { theme: document.documentElement.dataset.theme, controls: [...document.querySelectorAll("#foryou-panel .panel-search-input, #foryou-panel .panel-search-select")].map(box),
    pills: [...document.querySelectorAll("#foryou-panel .panel-filter-pill")].slice(0, 4).map((e) => { const s = getComputedStyle(e), g = ground(e), a = lum(s.color), b = lum(g); return { text: e.textContent.trim().slice(0, 24), color: s.color, ground: g, contrast: +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2), box: box(e) }; }) };
};

/* Every 300 ms: is the picture running, is the right-hand rail showing, and where the language row sits. */
const watch = async (ms) => {
  const line = [], t0 = performance.now(), v = document.getElementById("watch-video");
  const o = (id) => { const e = document.getElementById(id); return e ? +(+getComputedStyle(e).opacity).toFixed(1) : null; };
  while (performance.now() - t0 < ms) {
    line.push([Math.round((performance.now() - t0) / 100) / 10, +(v.currentTime || 0).toFixed(1), v.paused ? "paused" : "runs", o("cssos-watch-social-rail"), o("cssos-watch-backbtn"), o("cssos-lang-fold")]);
    await new Promise((r) => setTimeout(r, 300));
  }
  return line;
};
const why = () => {
  if (window !== top) return; const log = (window.__why = []), at = () => Math.round(performance.now());
  for (const n of ["error", "stalled", "abort", "waiting", "emptied", "playing", "pause"]) document.addEventListener(n, (e) => { if (e.target.id === "watch-video") log.push(`${at()} ${n} ready${e.target.readyState} err${e.target.error?.code || 0} t${e.target.currentTime.toFixed(1)}`); }, true);
  const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { const p = play.apply(this, arguments); p?.catch?.((e) => { if (this.id === "watch-video") log.push(`${at()} play refused ${e.name}`); }); return p; };
  const add = DOMTokenList.prototype.add; DOMTokenList.prototype.add = function (...a) { if (a.includes("watch-screen-audio-fallback") && !this.contains("watch-screen-audio-fallback")) log.push(`${at()} PICTURE HIDDEN by ${(new Error().stack || "").split("\n").map((l) => l.match(/([\w.-]+\.js)[^:]*:(\d+)/)).filter(Boolean).slice(1, 5).map((m) => m[1] + ":" + m[2]).join(" < ")}`); return add.apply(this, a); };
};

const report = [];
const browser = await S.b.launch();
console.log(name, browser.version(), changed);
const list = await (await fetch("https://cssstudio.app/api/works/market?limit=24")).json();
const lists = []; (function dig(x, d) { if (!x || typeof x !== "object" || d > 4) return; if (Array.isArray(x) && x[0]?.id) lists.push(x); Object.values(x).forEach((y) => dig(y, d + 1)); })(list, 0);
const works = lists.sort((a, b) => b.length - a.length)[0] || [], video = (w) => Object.entries(w).some(([k, v]) => /video/i.test(k) && typeof v === "string" && v);
console.log(Object.keys(list), works.length, Object.keys(works[0] || {}).join(" "));
const langs = (w) => (Array.isArray(w.available_langs) ? w.available_langs.length : 0);
const pick = works.find(video) || works[0], many = works.filter(video).sort((a, b) => langs(b) - langs(a))[0] || pick;
console.log("many languages:", many.id, langs(many));

const serve = (page, side) => page.route("**/*", (route) => {
  const q = route.request(), u = new URL(q.url());
  if (q.method() !== "GET" || /facebook|google-analytics|googletagmanager|doubleclick/.test(u.hostname)) return route.abort();
  const f = side === "fixed" && u.hostname === "cssstudio.app" && changed.find((c) => u.pathname === c.replace(/^public/, ""));
  return f ? route.fulfill({ body: readFileSync(f), contentType: f.endsWith(".css") ? "text/css" : "text/javascript" }) : route.continue();
});
if (process.env.ONLY === "starts") {
  // Does the work start, and does it keep going? Many short visits: untouched, then one tap. Odd shards begin with the other side.
  const shard = +(process.env.SHARD || 0);
  for (let i = 0; i < 12; i++) {
    const side = (i + (i >> 1) + shard) % 2 ? "live" : "fixed", r = { side, round: i }; report.push(r);
    const ctx = await browser.newContext({ ...S.ctx, colorScheme: "light", locale: "en-US", serviceWorkers: "block" }), page = await ctx.newPage();
    const state = () => page.evaluate(async () => {
      const m = () => [...document.querySelectorAll("video,audio")].filter((e) => e.currentSrc && !e.currentSrc.startsWith("data:")).map((e) => [e.id || e.className || e.tagName, e.currentTime]), a = m(); await new Promise((k) => setTimeout(k, 1500)); const b = m();
      return { moving: b.filter(([n, t], i) => a[i] && t !== a[i][1]).map(([n, t]) => `${n}@${t.toFixed(1)}`), still: b.filter(([n, t], i) => a[i] && t === a[i][1]).map(([n, t]) => `${n}@${t.toFixed(1)}`), cover: document.querySelector(".watch-screen").classList.contains("watch-screen-audio-fallback"), take: document.querySelector("#watch-language-pill .active")?.textContent?.trim().slice(0, 30), visual: document.getElementById("watch-video").style.visibility };
    });
    try {
      await serve(page, side); await page.addInitScript(why);
      if (S.app) {
        await page.exposeFunction("__turn", (w) => page.setViewportSize(w === "landscape" ? { width: full.height, height: full.width } : full));
        await page.addInitScript(() => { const h = { cssosOrientation: { postMessage: (w) => window.__turn(w) } }; try { Object.defineProperty(window, "webkit", { value: { messageHandlers: h }, configurable: true }); } catch { window.webkit.messageHandlers = h; } });
      }
      await page.goto(`https://cssstudio.app/?cssMV=${pick.id}`, { waitUntil: "domcontentloaded", timeout: 60000 }); await sleep(12000);
      r.untouched = await state(); const z = page.viewportSize(), x = z.width * 0.45, y = z.height * 0.35; await (S.ctx.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)); await sleep(3000); r.tapped = await state(); await sleep(3000); r.later = await state();
      r.why = await page.evaluate(() => window.__why.slice(-14));
    } catch (e) { r.error = String(e).slice(0, 300); }
    await ctx.close();
  }
  await browser.close(); writeFileSync(`${out}/report.json`, JSON.stringify({ name, report }, null, 1)); process.exit(0);
}
if (process.env.ONLY === "player") {
  // The player alone, eight times, the order swapped halfway so that "ran later" cannot pass for "ran changed".
  for (const [i, side] of ["fixed", "live", "live", "fixed", "fixed", "live", "live", "fixed"].entries()) {
    const r = { side, round: i, work: (i % 4 < 2 ? many : pick).id, media: [] }; report.push(r);
    const ctx = await browser.newContext({ ...S.ctx, colorScheme: "light", locale: "en-US", serviceWorkers: "block" }), page = await ctx.newPage(), t0 = Date.now();
    const shot = (n) => page.screenshot({ path: `${out}/${i}-${side}-${n}.jpg`, type: "jpeg", quality: 70, timeout: 20000 }).catch(() => {});
    try {
      await page.route("**/*", (route) => {
        const q = route.request(), u = new URL(q.url());
        if (q.method() !== "GET" || /facebook|google-analytics|googletagmanager|doubleclick/.test(u.hostname)) return route.abort();
        const f = side === "fixed" && u.hostname === "cssstudio.app" && changed.find((c) => u.pathname === c.replace(/^public/, ""));
        return f ? route.fulfill({ body: readFileSync(f), contentType: f.endsWith(".css") ? "text/css" : "text/javascript" }) : route.continue();
      });
      page.on("response", (x) => { if (/\.mp4|\.webm/.test(x.url()) && r.media.length < 12) r.media.push(`${Date.now() - t0} ${x.status()} ${x.url().split("/").pop().slice(0, 50)}`); });
      page.on("requestfailed", (x) => { if (/\.mp4|\.webm/.test(x.url()) && r.media.length < 12) r.media.push(`${Date.now() - t0} FAILED ${x.failure()?.errorText} ${x.url().split("/").pop().slice(0, 50)}`); });
      if (S.app) {
        await page.exposeFunction("__turn", (w) => page.setViewportSize(w === "landscape" ? { width: full.height, height: full.width } : full));
        await page.addInitScript(() => { const h = { cssosOrientation: { postMessage: (w) => window.__turn(w) } }; try { Object.defineProperty(window, "webkit", { value: { messageHandlers: h }, configurable: true }); } catch { window.webkit.messageHandlers = h; } });
      }
      await page.addInitScript(why);
      await page.goto(`https://cssstudio.app/?cssMV=${r.work}`, { waitUntil: "domcontentloaded", timeout: 60000 }); await sleep(7000);
      // As a person would: put the download card away, then tap the picture once.
      const go = page.getByText("Continue", { exact: true }).first(); if (await go.isVisible().catch(() => false)) await go.click({ timeout: 4000 }).catch(() => {}); await sleep(600);
      const tap = async () => { const z = page.viewportSize(), x = z.width * 0.45, y = z.height * 0.5; await (S.ctx.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)); };
      await tap(); r.untouched = await page.evaluate(watch, 15000); await shot("idle"); r.player = await page.evaluate(player);
      await tap(); r.tapped = await page.evaluate(watch, 2500); await shot("tapped"); r.why = await page.evaluate(() => window.__why.slice(0, 40));
    } catch (e) { r.error = String(e).slice(0, 400); }
    console.log(i, side, r.error || "ok"); await ctx.close();
  }
  await browser.close(); writeFileSync(`${out}/report.json`, JSON.stringify({ name, report }, null, 1)); process.exit(0);
}
for (const side of ["live", "fixed", "live", "fixed"]) {
  const r = { side, round: report.length >> 1, swapped: [], dropped: 0, errors: [] }; report.push(r);
  const tag = `${side}${r.round}`, ctx = await browser.newContext({ ...S.ctx, colorScheme: "light", locale: "en-US", serviceWorkers: "block" }), page = await ctx.newPage();
  const shot = (n) => r.round ? null : page.screenshot({ path: `${out}/${n}-${tag}.jpg`, type: "jpeg", quality: 70, timeout: 20000 }).catch((e) => r.errors.push("shot " + n + " " + e.message.slice(0, 80)));
  try {
    page.on("pageerror", (e) => r.errors.push(String(e).slice(0, 160)));
    await page.route("**/*", (route) => {
      const q = route.request(), u = new URL(q.url());
      if (q.method() !== "GET" || /facebook|google-analytics|googletagmanager|doubleclick/.test(u.hostname)) { r.dropped++; return route.abort(); }
      const f = side === "fixed" && u.hostname === "cssstudio.app" && changed.find((c) => u.pathname === c.replace(/^public/, ""));
      if (!f) return route.continue();
      r.swapped.push(f); return route.fulfill({ body: readFileSync(f), contentType: f.endsWith(".css") ? "text/css" : "text/javascript" });
    });
    if (S.app) {
      // The iPhone app turns the system when the page asks it to. Here the window turns instead.
      r.turns = []; await page.exposeFunction("__turn", async (w) => { r.turns.push(w); await page.setViewportSize(w === "landscape" ? { width: full.height, height: full.width } : full); });
      await page.addInitScript(() => { const h = { cssosOrientation: { postMessage: (w) => window.__turn(w) } }; try { Object.defineProperty(window, "webkit", { value: { messageHandlers: h }, configurable: true }); } catch { window.webkit.messageHandlers = h; } });
    }
    await page.addInitScript(instrument);
    await page.goto(`https://cssstudio.app/?cssMV=${pick.id || pick.work_id}`, { waitUntil: "domcontentloaded", timeout: 60000 }); await sleep(16000);
    r.appClass = await page.evaluate(() => document.documentElement.className);
    await shot("1-player"); r.player = await page.evaluate(player); r.playerSpend = await page.evaluate(() => __spend(5000)); await shot("2-player-later");
    if (S.turn) {
      await page.setViewportSize({ width: 750, height: 342 }); await sleep(5000); await shot("3-player-turned"); r.turned = await page.evaluate(player);
      await page.setViewportSize(ip.viewport); await sleep(3000); await shot("4-player-back"); r.back = await page.evaluate(player);
    }
    await page.evaluate(() => document.getElementById("watch-exit-cinema")?.click()); await sleep(1500);
    await page.evaluate(() => { const p = document.getElementById("watch-panel"); if (p && !p.classList.contains("hidden")) [...p.querySelectorAll(".panel-actions button")].at(-1)?.click(); }); await sleep(3500);
    await shot("5-closed"); r.closedSpend = await page.evaluate(() => __spend(5000));
    await page.evaluate(() => { openPanel(document.getElementById("foryou-panel")); }); await sleep(6000);
    await page.evaluate(() => document.getElementById("foryou-panel").scrollIntoView()); await sleep(800);
    await shot("6-foryou"); r.filters = await page.evaluate(filters); r.foryou = await page.evaluate(geometry, "#foryou-panel"); r.foryouSpend = await page.evaluate(() => __spend(5000));
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; document.body.dataset.theme = "dark"; }); await sleep(600); await shot("7-foryou-dark"); r.filtersDark = await page.evaluate(filters);
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; document.body.dataset.theme = "light"; });
    await page.evaluate(smooth.toString().replace(/^/, "(") + ")('#foryou-panel', true)"); await sleep(1200); await shot("8-foryou-scrolled");
    await page.evaluate(() => {
      const f = window.fetch; window.fetch = async function (u) {
        if (!/\/api\/works\/mine/.test(String(u?.url || u))) return f.apply(this, arguments);
        const j = await (await f("/api/works/market?limit=12")).json(); return new Response(JSON.stringify({ ...j, ok: true }), { headers: { "content-type": "application/json" } }); };
      authState.user = { id: "probe", name: "Probe", email: "probe@example.com", tier: "pro" }; openWorksPanelModule();
    }); await sleep(7000);
    await page.evaluate(() => document.getElementById("works-panel").scrollIntoView()); await sleep(800);
    await shot("9-works"); r.works = await page.evaluate(geometry, "#works-panel");
  } catch (e) { r.error = String(e.stack || e).slice(0, 900); await shot("error"); }
  console.log(tag, r.error || "ok", "swapped", r.swapped.length); await ctx.close();
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify({ name, work: pick.id, report }, null, 1));
