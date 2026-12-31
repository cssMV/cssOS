/* W2567 回归 — Jing:「凡是有更新/更改的, 都应该算是新作品, 理应排在前面 ……
 *   《声声慢三部曲》就应该排在置顶的《白鹤报恩》之后。」
 * 真跑客户端的合并逻辑(服务端顺序由线上接口回读核对)。 */
import { readFileSync } from "node:fs";
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "  ✅ " : "  ❌ ") + n); };

const pl = readFileSync("public/app.playlists.js", "utf8");
const grab = (name) => { const i = pl.indexOf(`function ${name}(`); return i < 0 ? "" : pl.slice(i, pl.indexOf("\n  }\n", i) + 4); };
const merge = new Function(grab("freshTs") + "\n" + grab("mergeRootsByFresh") + "\nreturn mergeRootsByFresh;")();
const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
const market = [
  { id: "crane", admin_pinned_at: ago(90), created_at: ago(200), fresh_at: ago(20), is_real_video_mv: true },
  { id: "trilogy", created_at: ago(180), fresh_at: ago(1), is_real_video_mv: true },
  { id: "laozi", created_at: ago(230), fresh_at: ago(3) },
  { id: "old", created_at: ago(300), fresh_at: ago(300) },
];
const mine = [
  { id: "myDraft", created_at: ago(2), fresh_at: ago(2) },
  { id: "laozi", created_at: ago(230), fresh_at: ago(3), secret: 1 },
  { id: "myOld", created_at: ago(400) },
];
const out = merge(market, mine);
const ids = out.map((w) => w.id).join();
ok("置顶 → 三部曲 → 自己两天前的新作 → 其余: " + ids, ids === "crane,trilogy,myDraft,laozi,old,myOld");
ok("自己那份优先, 不重复", out.filter((w) => w.id === "laozi").length === 1 && out.find((w) => w.id === "laozi").secret === 1);
ok("市场拿不到时仍有自己的作品", merge([], mine).length === 3);
const fill = new Function(grab("fillEmpty") + "\nreturn fillEmpty;")();
const f = fill({ id: "a", audio_track_1_url: null, title: "own" }, { id: "a", audio_track_1_url: "x.mp3", title: "market" });
ok("自己那份缺音频时用市场的补齐, 其余仍以自己为准", f.audio_track_1_url === "x.mp3" && f.title === "own");
ok("合并队列真的用上了补齐", /flattenWorksTree\(_roots\)\.map\(\(w\) => fillEmpty\(/.test(pl));
ok("客户端不再按 created_at 重排", !/mktFlat\.sort|mineFlat\.sort/.test(pl));

const be = readFileSync("tvos/cssTV/CSSBackend.swift", "utf8");
const cv = readFileSync("tvos/cssTV/ContentView.swift", "utf8");
ok("cssTV 横幅与 Top Shelf 都取 featuredCount = 10",
  /static let featuredCount = 10/.test(be) && /works\.prefix\(featuredCount\)/.test(be)
  && /prefix\(CSSBackend\.featuredCount\)/.test(cv));
console.log(fail ? `❌ ${fail} 败` : "✅ 全过");
process.exit(fail ? 1 : 0);
