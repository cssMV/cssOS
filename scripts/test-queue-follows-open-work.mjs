// W2538 — 「放什么都串到《時代を売らない》」的回归。
// 判的是: 打开一首歌之后, 「下一首」必须从【这一首】往下走, 不许从队首开始。
// 校准: CALIBRATE=1 读 git HEAD~ 的旧代码(或 BASE=<ref>), 必须失败。
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
const F = "public/app.playlists.js";
const base = process.env.BASE || "4e4ff711";
const src = process.env.CALIBRATE ? execFileSync("git", ["show", `${base}:${F}`], { encoding: "utf8", maxBuffer: 1 << 26 }) : fs.readFileSync(F, "utf8");

const M = (id, o = {}) => ({ id, title: id, preview_video_url: `v/${id}`, audio_track_1_url: `a/${id}`, created_at: "2026-12-01", ...o });
const tree = (root, n, o = {}) => ({ id: root, title: root, work_type: "triptych", created_at: "2026-09-01", ...o,
  children: Array.from({ length: n }, (_, i) => M(`${root}-${i + 1}`, { root_work_id: root, sequence_index: i + 1, created_at: `2026-09-0${i + 1}`, ...(o.child?.(i) || {}) })) });
const opera = { id: "OP", title: "opera", created_at: "2026-12-16", children: [1, 2].map((a) => ({ id: `OP-a${a}`, root_work_id: "OP", sequence_index: a, created_at: "2026-12-16",
  children: [1, 2].map((s) => M(`OP-${a}${s}`, { root_work_id: "OP", sequence_index: s, created_at: "2026-12-16" })) })) };
const market = [M("PIN"), opera, M("solo1"), M("solo2"),
  tree("TANG", 3, { child: (i) => ({ is_real_video_mv: i === 0 }) }), tree("SHENG", 3)];

function boot({ user = null, mine = [], delay = 5 } = {}) {
  const L = {};
  const g = { console: { warn() {}, info() {}, log() {} }, setTimeout, clearTimeout, Promise, Date, Math, JSON, Map, Set,
    localStorage: { getItem: () => null, setItem() {} }, authState: { user },
    addEventListener: (n, f) => (L[n] ||= []).push(f), CustomEvent: class {},
    fetch: async (u) => { await new Promise((r) => setTimeout(r, delay));
      const works = u.includes("/mine") ? mine : u.includes("/market") ? market : [];
      return { ok: true, status: 200, json: async () => ({ works: JSON.parse(JSON.stringify(works)), items: [] }) }; } };
  let cur = null;
  g.cssosBindToWorkId = (id, work) => { if (id === cur) return; cur = id; (L["cssos:work-id-changed"] || []).forEach((f) => f({ detail: { workId: id, work } })); };
  g.window = g.globalThis = g; g.document = { getElementById: () => null, addEventListener() {} };
  vm.createContext(g); vm.runInContext(src, g);
  // 打开流程: 与 openMarketWorkPreview 同一顺序(广播 → 选列表 → 定位)
  g.open = async (work, list) => {
    const pl = g.cssosPlaylists; g.cssosBindToWorkId(work.id, work);
    if (pl.getActive().id !== list) pl.setActive(list);
    if (pl.alignTo) pl.alignTo(work);
    else if (!pl.seekTo(work.id)) { await pl.refresh(); pl.seekTo(work.id); }
  };
  return g;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(ok ? "PASS" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const seq = async (g, n) => { const o = []; for (let i = 0; i < n; i++) o.push((await g.cssosPlaylists.next())?.id); return o; };

{ const g = boot(); await wait(60);                       // W2559 — 未登录访客: 默认列表 mine 是空的
  const w = M("shared", { audio_track_2_url: "a2/shared" }); await g.open(w, "mine");
  const it = await g.cssosPlaylists.next();
  eq("访客打开分享的歌 → 放完 ♪1 接着是它自己的 ♪2", [it?.id, g.__cssosPendingTake], ["shared", 2]);
  eq("♪2 放完才离开这首", (await seq(g, 1))[0] !== "shared", true); }
{ const g = boot(); await wait(60);
  await g.open(market[5], "for-you");
  eq("打开三部曲的根(容器) → 1→2→3 连播", await seq(g, 3), ["SHENG-1", "SHENG-2", "SHENG-3"]); }
{ const g = boot(); await wait(60);
  await g.open(market[4].children[0], "for-you");
  eq("第一部是真视频, 其余不是 → 仍然相邻连播", await seq(g, 2), ["TANG-2", "TANG-3"]); }
{ const g = boot({ delay: 80 });
  await g.open(market[4].children[0], "for-you");
  eq("列表还没拉完就打开 → 不落回队首", await seq(g, 1), ["TANG-2"]); }
{ const g = boot({ user: { id: "me" }, mine: [opera, M("own-old", { created_at: "2026-01-01" })] }); await wait(60);
  await g.open(M("own-new"), "mine");
  eq("自己的歌不在列表里 → 不从歌剧第一场开始", (await seq(g, 1))[0] === "OP-11", false);
  eq("游标落在打开的那一首", g.cssosPlaylists.items().some((x) => x.id === "own-new"), true); }
{ const g = boot({ user: { id: "me" }, mine: [opera] }); await wait(60);
  await g.open(opera, "mine");
  eq("歌剧按幕→场顺序", await seq(g, 4), ["OP-11", "OP-12", "OP-21", "OP-22"]); }
{ const g = boot(); await wait(60); await g.open(M("solo1"), "for-you"); await seq(g, 1); await g.cssosPlaylists.refresh();
  const n = g.cssosPlaylists.items().length; g.cssosPlaylists.populate("for-you", []);
  eq("面板给空数组 → 队列不被清空", g.cssosPlaylists.items().length, n);
  g.cssosPlaylists.alignTo?.({ id: "solo1__part_2", preview_video_url: "x" });
  eq("合成部件认回本曲, 不多塞一条", [g.cssosPlaylists.items().length, (await seq(g, 1))[0]], [n, "solo2"]); }
{ // 场自己有新的 ♪1/♪2 时, 旧的 take2 子行不进连播; 子行就是 ♪2 本身 / 场没有 ♪2 时照旧
  const old = (id, url, o) => M(id, { root_work_id: "OP2", audio_track_1_url: url, structure_role: "opera", ...o });
  const op2 = { id: "OP2", title: "op2", created_at: "2026-12-16", children: [
    M("S1", { root_work_id: "OP2", sequence_index: 1, structure_role: "scene", audio_track_2_url: "a/new2", children: [old("S1-old", "a/old")] }),
    M("S2", { root_work_id: "OP2", sequence_index: 2, structure_role: "scene", audio_track_2_url: "a/same", children: [old("S2-same", "a/same")] }),
    M("S3", { root_work_id: "OP2", sequence_index: 3, structure_role: "scene", children: [old("S3-only", "a/x")] })] };
  const g = boot({ user: { id: "me" }, mine: [op2] }); await wait(60);
  const ids = g.cssosPlaylists.items().map((x) => x.id).filter((x) => /^S\d/.test(x));
  eq("被替换的旧 ♪2 不进连播, 其余不变", ids, ["S1", "S2", "S2-same", "S3", "S3-only"]); }
{ const g = boot(); await wait(60);
  await g.open(M("solo1"), "for-you"); await g.cssosPlaylists.refresh();
  eq("重取列表后游标不丢", g.cssosPlaylists.current()?.id, "solo1"); }
{ const g = boot(); await wait(60);
  await g.open(market[5].children[0], "for-you"); g.cssosBindToWorkId("SHENG-3", market[5].children[2]);
  eq("别的模块换了歌 → 游标跟上", g.cssosPlaylists.current()?.id, "SHENG-3"); }
{ const g = boot(); await wait(60); const pl = g.cssosPlaylists;
  pl.populate("for-you", market); pl.setActive("for-you");
  eq("面板灌列表时三部曲不消失", pl.items().filter((x) => x.root_work_id === "SHENG").length, 3); }
{ const g = boot(); await wait(60); const pl = g.cssosPlaylists;   // W2565 — 手点 ♪2 放完又重放 ♪2
  const w = M("three", { audio_track_2_url: "a2/three", takes: [1, 2, 3].map((n) => ({ url: `a${n}/three` })) });
  await g.open(w, "for-you"); g.__cssosTakeState = { workId: "three", take: 2, count: 3, autoCount: 3 };
  pl.pickTake?.("three", 2);
  const a = await pl.next(); const at = g.__cssosPendingTake; const b = await pl.next();
  eq("手点 ♪2 → 放完接 ♪3, 再离开这首", [a?.id, at, b?.id !== "three"], ["three", 3, true]);
  await g.open(w, "for-you"); pl.pickTake?.("three", 3);
  eq("手点最后一版 → 放完去下一首的 ♪1", [(await pl.next())?.id !== "three", g.__cssosPendingTake], [true, 1]);
  await g.open(w, "for-you"); pl.pickTake?.("three", 3); pl.pickTake?.("three", 1); await pl.next();
  eq("点回 ♪1 → 放完接 ♪2", g.__cssosPendingTake, 2);
  await g.open(M("solo1"), "for-you"); await g.open(w, "for-you"); pl.pickTake?.("solo2", 3); await pl.next();   // 先换走再回来 = 从 ♪1 起
  eq("别的歌的点击不影响当前这首", g.__cssosPendingTake, 2); }
{ // W2566 — 访客默认列表 mine 是空的: 手点时游标还没到位, 也不能丢
  const w = M("solo1", { audio_track_2_url: "a2", takes: [1, 2, 3].map((n) => ({ url: `a${n}/s` })) });
  for (const [n, want] of [[2, ["solo1", 3]], [3, ["solo2", 1]]]) {
    const g = boot(); const pl = g.cssosPlaylists; g.cleared = []; g.cssosResume = { clear: (id) => g.cleared.push(id) };
    await wait(60); await g.open(w, "mine"); g.__cssosTakeState = { workId: "solo1", take: n, count: 3, autoCount: 3 };
    const empty = pl.items().length === 0; pl.pickTake?.("solo1", n); const it = await pl.next();
    eq(`列表还空着时手点 ♪${n} → 接得对`, [empty, it?.id, g.__cssosPendingTake], [true, ...want]);
    eq(`♪${n} 之后: 同首换版才清续播位置`, g.cleared, n < 3 ? ["solo1"] : []); }
  const g = boot(); const pl = g.cssosPlaylists; await wait(60); await g.open(w, "mine");
  g.__cssosTakeState = { workId: "solo1", take: 1, count: 3, autoCount: 3 };
  await pl.next(); pl.setActive("for-you"); pl.alignTo(w); g.__cssosPendingTake = 0;   // 播放器打开时换了列表
  const it = await pl.next();
  eq("接到 ♪2 时换了列表 → 之后仍接 ♪3", [it?.id, g.__cssosPendingTake], ["solo1", 3]); }
console.log(bad ? `${bad} FAILED` : "ALL PASS"); process.exit(bad ? 1 : 0);
