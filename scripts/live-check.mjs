// Looks at the live site the way visitors, search engines and share previews do. Every browser request that is not a GET is dropped.
import { writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const pw = createRequire(process.cwd() + "/pw/")("playwright"), { webkit, chromium, devices } = pw;
const S = "https://cssstudio.app", part = process.argv[2], out = "shots"; mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), R = { part, at: new Date().toISOString() };
const get = async (u, ua, accept = "text/html") => { const r = await fetch(S + u, { redirect: "manual", headers: { "user-agent": ua, accept } }); return [r.status, (r.headers.get("location") || "").replace(S, ""), await r.text()]; };
const B = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1", G = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", F = "facebookexternalhit/1.1", X = "Twitterbot/1.0";
const head = (h) => ({ title: h.match(/<title>([^<]*)/)?.[1], canonical: h.match(/rel="canonical" href="([^"]*)/)?.[1], og: h.match(/property="og:title" content="([^"]*)/)?.[1], image: !!h.match(/property="og:image" content="https/) });
const publicIds = []; for (let o = 0; o < 20000; o += 1000) { const j = await (await fetch(`${S}/api/actors?limit=1000&offset=${o}`)).json(), a = j.data?.actors || []; publicIds.push(...a.map((x) => [x.actor_id, x.owner_user_id, x.name_en])); if (a.length < 1000) break; }
const actor = publicIds.find((a) => !a[1] && a[2])?.[0];
if (part === "http") {
  const home = (await get("/", B))[2]; R.new = { abort: home.includes("20270101-abort"), css: home.includes("20261231-android-phone") };
  R.pages = {}; for (const u of ["/", "/?foryou", "/privacy", "/terms", "/api/works/market?limit=2", "/style.css", "/app.watch-bottom-stack.js?v=20261231-android-loop"]) { const r = await get(u, B, "*/*"); R.pages[u] = [r[0], r[2].length]; }
  R.auth = (await get("/auth/google", B)).slice(0, 2).map((x) => String(x).slice(0, 60)); R.me = (await get("/api/me", B, "application/json")).slice(0, 1);
  R.actor = actor; R.a = {}; for (const [n, ua] of Object.entries({ visitor: B, google: G, facebook: F, x: X })) { const r = await get(`/a/${actor}`, ua); R.a[n] = { code: r[0], to: r[1], ...(r[0] === 200 ? head(r[2]) : {}) }; }
  R.landing = { google: head((await get(`/?actor=${actor}`, G))[2]), visitor: head((await get(`/?actor=${actor}`, B))[2]) }; R.nobody = { google: (await get("/a/no-such-actor-xyz", G)).slice(0, 2), landing: head((await get("/?actor=no-such-actor-xyz", G))[2]) };
  const xml = (await get("/sitemap.xml", G, "*/*"))[2], locs = [...xml.matchAll(/<loc>([^<]*)/g)].map((m) => m[1]), ids = locs.map((l) => decodeURIComponent(l.match(/actor=([^&]*)/)?.[1] || "")).filter(Boolean), pub = new Map(publicIds.map((a) => [a[0], a[1]]));
  R.sitemap = { bytes: xml.length, urls: locs.length, actors: ids.length, publicActors: pub.size, notPublic: ids.filter((i) => !pub.has(i)).length, ownedByUser: ids.filter((i) => pub.get(i)).length, platformMissing: [...pub].filter(([i, o]) => !o && !ids.includes(i)).length };
} else {
  const b = await (part === "iphone" ? webkit : chromium).launch(), c = await b.newContext(part === "iphone" ? { ...devices["iPhone 14"], serviceWorkers: "block" } : { viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  const open = async (u) => { const p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(String(e).slice(0, 140))); p.bad = []; p.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(S)) p.bad.push(r.status() + " " + r.url().slice(S.length, S.length + 80)); });
    await p.route("**/*", (r) => (r.request().method() === "GET" && !/facebook|google-analytics|googletagmanager|doubleclick/.test(r.request().url()) ? r.continue() : r.abort())); await p.goto(S + u, { waitUntil: "domcontentloaded", timeout: 60000 }); await sleep(9000); return p; };
  const shot = (p, n) => p.screenshot({ path: `${out}/${part}-${n}.jpg`, type: "jpeg", quality: 65, timeout: 20000 }).catch(() => {});
  const cont = async (p) => { const g = p.getByText("Continue", { exact: true }).first(); if (await g.isVisible().catch(() => false)) await g.click({ timeout: 4000 }).catch(() => {}); };
  let p = await open("/"); await cont(p); await shot(p, "1-home"); const z = p.viewportSize(); await (part === "iphone" ? p.touchscreen.tap(z.width * 0.45, z.height * 0.5) : p.mouse.click(z.width * 0.45, z.height * 0.5)); await sleep(4000);
  const m = () => p.evaluate(() => [...document.querySelectorAll("video,audio")].filter((e) => e.currentSrc && !e.paused).map((e) => e.id + "@" + e.currentTime.toFixed(1))); R.play = [await m()]; await sleep(2000); R.play.push(await m()); await shot(p, "2-playing");
  await p.evaluate(() => { document.getElementById("watch-exit-cinema")?.click(); }); await sleep(1500); await p.evaluate(() => { const w = document.getElementById("watch-panel"); if (w && !w.classList.contains("hidden")) [...w.querySelectorAll(".panel-actions button")].at(-1)?.click(); }); await sleep(2000);
  const vis = (id) => p.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains("hidden") && e.getBoundingClientRect().height > 50; }, id);
  await p.evaluate(() => { openPanel(document.getElementById("foryou-panel")); }); await sleep(6000); await shot(p, "3-foryou"); R.foryou = [await vis("foryou-panel"), await p.evaluate(() => document.querySelectorAll("#foryou-panel .work-card").length)];
  await p.evaluate(() => { typeof openLoginPanel === "function" ? openLoginPanel() : openPanel(document.getElementById("login-panel")); }); await sleep(3000); await shot(p, "4-login"); R.login = [await vis("login-panel"), await p.evaluate(() => document.querySelectorAll("#login-list button").length)];
  await p.evaluate(() => { openWorksPanelModule(); }); await sleep(4000); await shot(p, "5-works"); R.works = await vis("works-panel"); R.worksOrLogin = await vis("login-panel"); R.errs = p.errs; R.bad = [...new Set(p.bad)].slice(0, 12);
  p = await open(`/a/${actor}`); await cont(p); await sleep(4000); await shot(p, "6-actor"); R.actor = { id: actor, name: publicIds.find((a) => a[0] === actor)[2], url: p.url(), title: await p.title(), shown: await p.evaluate((n) => document.body.innerText.includes(n), publicIds.find((a) => a[0] === actor)[2]), errs: p.errs, bad: [...new Set(p.bad)].slice(0, 8) };
  await b.close();
}
console.log("RESULT " + JSON.stringify(R)); writeFileSync(`${out}/${part}.json`, JSON.stringify(R, null, 1));
