/* W2580 — ♪1 replayed instead of ♪2: the audio authority finished its fetch after the player had
 * already moved on to ♪2, and loaded ♪1 over it. Loads the real module with a stubbed page and fetch. */
import fs from "node:fs";
const src = process.env.CALIBRATE
  ? (await import("node:child_process")).execSync("git show 94fe220a:public/app.watch-audio-authority.js").toString()
  : fs.readFileSync(new URL("../public/app.watch-audio-authority.js", import.meta.url), "utf8");
const W = "11111111-2222-3333-4444-555555555555", OTHER = "99999999-2222-3333-4444-555555555555";
const u = (n) => `https://cdn.cssstudio.app/artifacts/audio/aud-${n}.mp3`;
const TRACKS = [{ status: "ready", is_default: true, lang: "zh", voice: "orig", audio_url: u("one"), alt_audio_url: u("two"), instrumental_url: u("backing") }];
const el = () => ({ src: "", currentSrc: "", paused: true, readyState: 4, ended: false, style: {}, dataset: {}, loads: [],
  setAttribute() {}, getAttribute() { return this.src; }, removeAttribute() { this.src = this.currentSrc = ""; },
  addEventListener() {}, pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); },
  load() { this.currentSrc = this.src; this.loads.push(this.src); } });

async function run({ before, duringFetch, afterLoad, start = "", stem = "vocals" }) {
  const audio = el(), video = el(), timers = [];
  audio.src = audio.currentSrc = start;
  const els = { "watch-audio-preview": audio, "watch-video": video, "watch-panel": el() };
  const g = { __cssosChosenAudio: before || null };
  g.globalThis = g;
  const doc = { getElementById: (i) => els[i] || null, addEventListener() {}, documentElement: { classList: { contains: () => false } } };
  const store = { getItem: (k) => (k === "cssmv.stemPreference" ? stem : null), setItem() {} };
  const play = (c) => { g.__cssosChosenAudio = c; audio.src = c.url; audio.load(); audio.play(); };
  const fetch = async () => { if (duringFetch) play(duringFetch); return { ok: true, json: async () => ({ tracks: TRACKS }) }; };
  new Function("globalThis", "document", "window", "localStorage", "setTimeout", "setInterval", "console", "fetch", src)(
    g, doc, { addEventListener() {} }, store, (f) => timers.push(f), () => 0, { warn() {}, info() {}, log() {} }, fetch);
  await g.cssosWatchAudioAuthority(W);
  if (afterLoad) play(afterLoad);
  timers.splice(0).forEach((f) => f());
  await 0;
  return { audio, g };
}
const pick = (n, take, workId = W) => ({ workId, url: u(n), take, instrumental: u("backing") });
let bad = 0;
const ok = (name, got, want) => { const p = got === want; if (!p) bad++; console.log(`${p ? "✅" : "❌"} ${name}${p ? "" : `  got ${got}`}`); };

ok("nothing chosen yet → ♪1 of the default track", (await run({})).audio.src, u("one"));
ok("♪2 chosen while the track list was loading → stays ♪2", (await run({ duringFetch: pick("two", 2) })).audio.src, u("two"));
{ const { audio } = await run({ start: u("two"), before: pick("two", 2) });
  ok("♪2 already playing when re-checked → not reloaded", audio.loads.length, 0); }
{ const { audio, g } = await run({ afterLoad: pick("two", 2) });
  ok("♪2 chosen just after ♪1 was loaded → stays ♪2", audio.src, u("two"));
  ok("  … and the authority now guards ♪2", g.cssosAudioAuthorityState().enforcedUrl, u("two")); }
ok("another voice tapped right after opening → stays on it", (await run({ afterLoad: pick("male", 1) })).audio.src, u("male"));
ok("a choice made for another song is ignored", (await run({ before: pick("elsewhere", 2, OTHER) })).audio.src, u("one"));
ok("previous song still loaded → replaced", (await run({ start: u("previous") })).audio.src, u("one"));
ok("backing-track preference still plays the backing of ♪1", (await run({ stem: "instrumental" })).audio.src, u("backing"));
ok("backing-track preference does not turn ♪2 back into ♪1", (await run({ stem: "instrumental", before: pick("two", 2) })).audio.src, u("two"));

const pill = fs.readFileSync(new URL("../public/app.mv-language-pill.js", import.meta.url), "utf8");
ok("pill records the choice in switchToLanguage", /function switchToLanguage[\s\S]{0,1200}__cssosChosenAudio = \{/.test(pill), true);
ok("pill forgets it when the song closes", /__cssosChosenAudio = null;/.test(pill), true);
console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
