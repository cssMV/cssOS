/* W2581 — modules that re-check the song a few seconds after a change must respect the chosen ♪ / voice.
 * Loads the real modules with a stubbed page. CALIBRATE=1 loads the previous version, which must fail. */
import fs from "node:fs";
import { execSync } from "node:child_process";
const read = (f) => process.env.CALIBRATE
  ? execSync(`git show ece79187:public/${f}`).toString()
  : fs.readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");
const W = "11111111-2222-3333-4444-555555555555", OTHER = "99999999-2222-3333-4444-555555555555";
const u = (n) => `https://cdn.cssstudio.app/artifacts/audio/aud-${n}.mp3`;
const WORK = { id: W, audio_track_1_url: u("one"), preview_video_url: "https://cdn.cssstudio.app/artifacts/mv/vid-default.mp4" };
let bad = 0;
const ok = (name, got, want) => { const p = got === want; if (!p) bad++; console.log(`${p ? "✅" : "❌"} ${name}${p ? "" : `  got ${got}`}`); };

const between = (s, a, b) => { const i = s.indexOf(a); return i < 0 ? "" : s.slice(i, s.indexOf(b, i)); };
const wantedSrc = between(read("app.mv-language-pill.js"), "globalThis.cssosWantedAudio = function", "function unmount()");
const ownsSrc = between(read("app.market-commerce.js"), "globalThis.structuredQueueOwnsCurrentWorkModule = function", "async function advanceStructured");

async function settle(file, { chosen, visual, start }) {
  class El {
    constructor(id) { this.id = id; this.currentSrc = this._s = ""; this.paused = false; this.readyState = 4; this.dataset = {}; this.style = {}; }
    get src() { return this._s; } set src(v) { this._s = v; }
    load() { this.currentSrc = this._s; } play() { return Promise.resolve(); } pause() {}
    getAttribute() { return this._s; } removeAttribute() { this._s = ""; } addEventListener() {}
  }
  const a = new El("watch-audio-preview"), v = new El("watch-video");
  a.src = start; a.load(); v.src = WORK.preview_video_url; v.load();
  const timers = [], handlers = {};
  const on = (n, f) => (handlers[n] ||= []).push(f);
  const g = { __cssosChosenAudio: chosen, cssosRootWorkId: (i) => String(i).split("__")[0], addEventListener: on };
  g.globalThis = g;
  if (visual) g.cssosVisualWant = () => visual;
  const doc = { getElementById: (i) => ({ "watch-audio-preview": a, "watch-video": v })[i] || null, querySelector: () => null,
    querySelectorAll: () => [], addEventListener() {}, body: { classList: { contains: () => false } }, documentElement: { classList: { contains: () => false } } };
  const run = (code) => new Function("globalThis", "window", "document", "setTimeout", "setInterval", "console", "fetch", "HTMLMediaElement", "location", code)(
    g, g, doc, (f) => timers.push(f), () => 0, { warn() {}, info() {}, log() {} },
    async () => ({ ok: true, json: async () => ({ data: { work: WORK } }) }), El, { href: "https://x/" });
  run(wantedSrc); run(read(file));
  for (const f of handlers["cssos:work-id-changed"] || []) f({ detail: { workId: W, work: WORK } });
  await new Promise((r) => setTimeout(r, 5));
  timers.splice(0).forEach((f) => f());
  return { a, v };
}
const pick = (n, workId = W) => ({ workId, url: u(n), take: 2, instrumental: "" });
for (const f of ["app.playback-authority.js", "app.solo-player.js"]) {
  ok(`${f}: chosen ♪2 is kept`, (await settle(f, { chosen: pick("two"), start: u("two") })).a.src, u("two"));
  ok(`${f}: nothing chosen, previous song still loaded → ♪1`, (await settle(f, { start: u("previous") })).a.src, u("one"));
  ok(`${f}: a choice for another song is ignored`, (await settle(f, { chosen: pick("two", OTHER), start: u("previous") })).a.src, u("one"));
  ok(`${f}: chosen picture is kept`, (await settle(f, { visual: "https://cdn.cssstudio.app/artifacts/mv/vid-live.mp4", start: u("one") })).v.src, "https://cdn.cssstudio.app/artifacts/mv/vid-live.mp4");
}

const owns = (now, queue) => {
  const g = { cssosPlaybackAuthority: { currentWorkId: () => now }, cssosRootWorkId: (i) => String(i).split("__")[0] };
  g.globalThis = g; new Function("globalThis", ownsSrc)(g);
  return g.structuredQueueOwnsCurrentWorkModule?.(queue);
};
const q = (index, ...ids) => ({ index, items: ids.map((id) => ({ id })) });
ok("queue left over from another work has no turn", owns(W, q(0, OTHER, "x", "y")), false);
ok("trilogy queue on its current part keeps the turn", owns(W, q(1, OTHER, W, "y")), true);
ok("composite part ids still match their work", owns(`${W}__part_2`, q(0, `${W}__part_2`, "y")), true);
ok("current work unknown → as before", owns("", q(0, OTHER, "x")), true);
console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
