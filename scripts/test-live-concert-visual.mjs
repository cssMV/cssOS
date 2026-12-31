// W2556 — 现场版只配它对口型的那一版 ♪, 其它 ♪ 放普通版; 没有现场版的作品一切照旧。
import fs from "node:fs"; import vm from "node:vm"; import assert from "node:assert/strict";
const src = fs.readFileSync(new URL("../public/app.watch-visual-pills.js", import.meta.url), "utf8");
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > 0 && j > i, a); return src.slice(i, j); };
const code = "var curWorkId=()=> 'w1';" + cut("function versionList", "/* W2549") + cut("function liveTake", "function verKey");
const ctx = vm.createContext({}); vm.runInContext(code + ";this.pick=concertPick", ctx);
const live = { lang: "live-take1", url: "L", is_current: true }, normal = { lang: "reshoot", url: "N", is_current: true }, old = { lang: "original", url: "O", is_current: false };
const at = (take, versions, workId = "w1") => { ctx.__cssosActiveTakeCover = take ? { workId, take } : undefined; return ctx.pick({ video_versions: versions })?.url ?? null; };
const all = [old, live, normal];
assert.equal(at(0, all), "L"); assert.equal(at(1, all), "L"); assert.equal(at(2, all), "N"); assert.equal(at(3, all), "N");
assert.equal(at(2, all, "other"), "L");          // 上一首留下的 ♪ 号不能带过来
assert.equal(at(1, [old, normal]), null); assert.equal(at(2, []), null);
// W2558 — 手选的版本只管这一颗 ♪; 换 ♪ 就跟着换画面。♪2 有自己的现场版时放 ♪2 的那条。
const c2 = vm.createContext({}); vm.runInContext("var P='';var curWorkId=()=>'w1',pref=()=>P,curWork=()=>W,W;" + cut("function versionList", "/* W2549") + cut("function liveTake", "function verKey")
  + "function verKey(v){return 'ver:'+v.lang}" + cut("  var _pin = null", "/* 真正切换画面层")
  + ";this.run=(w,t,p,pin)=>{W=w;P=p;globalThis.__cssosActiveTakeCover={workId:'w1',take:t};if(pin)setPin(p);return chosen(w.video_versions.map(v=>({key:verKey(v)})).concat([{key:'slides'},{key:'video'}]))}", c2);
const live2 = { lang: "live-take2", url: "L2", is_current: true };
const run = (t, p, pin, vs = [old, live, live2, normal]) => c2.run({ video_versions: vs }, t, p, pin);
assert.equal(run(1, ""), "ver:live-take1"); assert.equal(run(2, ""), "ver:live-take2"); assert.equal(run(3, ""), "ver:reshoot");
assert.equal(run(1, "ver:reshoot"), "ver:live-take1");         // 以前存下的偏好不再钉死
assert.equal(run(1, "ver:reshoot", true), "ver:reshoot");      // 刚点的: 这一颗 ♪ 上听用户的
assert.equal(run(2, "ver:reshoot"), "ver:live-take2");         // 换 ♪ → 自动跟上
assert.equal(run(1, "ver:reshoot"), "ver:live-take1");         // 换走再换回 ♪1 → 仍是自动配对
assert.equal(run(1, "slides"), "slides");
assert.equal(run(2, "ver:original", false, [old, normal]), "ver:original");   // 没有现场版: 照旧
// W2579 — a film bound to one recording follows the audio file, not the take number.
const bound = { lang: "live-take1@44a57246de32e9a9d12a6a37", url: "B", is_current: true };
const setAudio = (c, f) => { c.document = { getElementById: () => (f ? { currentSrc: "https://cdn/artifacts/audio/" + f + "?t=1" } : null) }; };
const O = "aud-44a57246de32e9a9d12a6a37.mp3", R = "aud-4934caa5cea47efea42b352a.mp3";
for (const [file, take, want] of [[O, 1, "B"], [R, 1, "N"], [O, 2, "B"], ["", 1, "N"]]) { setAudio(ctx, file); assert.equal(at(take, [bound, normal]), want, file + take); }
setAudio(ctx, R); assert.equal(at(1, all), "L"); assert.equal(at(2, all), "N");      // unbound films: unchanged
setAudio(c2, O); assert.equal(run(1, "", false, [bound, normal]), "ver:" + bound.lang);
setAudio(c2, R); assert.equal(run(1, "ver:" + bound.lang, false, [bound, normal]), "ver:reshoot");
// W2579 — a stored "auto" voice is no choice: the default track wins; a real choice stays.
const pillSrc = fs.readFileSync(new URL("../public/app.mv-language-pill.js", import.meta.url), "utf8");
const authSrc = fs.readFileSync(new URL("../public/app.watch-audio-authority.js", import.meta.url), "utf8");
const part = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i > 0 && j > i, a); return s.slice(i, j); };
const c3 = vm.createContext({ localStorage: { getItem: () => c3.P } });
vm.runInContext(part(pillSrc, "function trackForPref", "/* W2579 — play one exact") + part(authSrc, "function pickTrack", "// CSSOS_WAVE_667") + ";this.a=trackForPref;this.b=pickTrack", c3);
const T = (lang, voice, d) => ({ lang, voice, is_default: !!d, status: "ready", audio_url: lang + voice });
const tang = [T("zh", "auto"), T("zh", "orig", 1)], multi = [T("en", "auto", 1), T("zh", "auto"), T("zh", "tenor")];
for (const [list, pref, want] of [[tang, ["zh", "auto"], "zhorig"], [tang, ["zh", "orig"], "zhorig"], [multi, ["zh", "auto"], "zhauto"], [multi, ["zh", "tenor"], "zhtenor"], [multi, ["en", "auto"], "enauto"]]) {
  const p = { lang: pref[0], voice: pref[1] }; c3.P = JSON.stringify(p);
  assert.equal(c3.a(list, p)?.audio_url, want); assert.equal(c3.b(list, "w").track.audio_url, want);
}
c3.P = "null"; assert.equal(c3.b(tang, "w").track.audio_url, "zhorig"); assert.equal(c3.a(tang, null), undefined);
console.log("ok live-concert visual");
