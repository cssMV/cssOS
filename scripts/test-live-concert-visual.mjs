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
console.log("ok live-concert visual");
