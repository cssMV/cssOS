/* W2547 回归: 右侧栏点按 / 自动隐藏 / ⋯ 让位 / 随机音符。
 * 传统字幕不闪那一项不在这里判, 要在浏览器里实测(数 #watch-subtitle 被清空与整行重写的次数)。
 * 用法: node scripts/test-rail-notes-steady.mjs */
import { readFileSync } from "node:fs";
import vm from "node:vm";
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
let bad = 0, n = 0;
const ok = (name, pass) => { n++; if (!pass) bad++; console.log((pass ? "✓ " : "✗ ") + name); };

const rail = read("public/app.watch-social-rail.js");
ok("右侧栏自己认 touchend(iOS 会吞掉空闲后第一下的 click)", /addEventListener\("touchend"[\s\S]{0,900}?\.click\(\)/.test(rail));
ok("鼠标微抖不算操作", /realMouseMove\(e\)/.test(rail));
ok("播放器由关到开会重新计时", /function noteOpenState\(\)[\s\S]{0,400}bumpIdle\(\)/.test(rail));
const land = read("public/app.mv-chrome-landscape.js");
ok("⋯ 与搜索框会给右侧栏让位", (land.match(/clearRail: ?true/g) || []).length === 2);
ok("播放器重新打开时, 全局 ＋ 会再次藏起来", /clsSet\(body, "cssos-watch-on", watchOpen &&/.test(read("public/app.has-class-bridge.js")));

/* 引擎里的两个函数取出来真跑, 不靠看源码猜。 */
const eng = read("public/app.emotion-subtitle-engine.js");
const a = eng.indexOf("  var NOTE_GLYPHS"), b = eng.indexOf("  // ── Convert subtitle JSON");
if (a < 0 || b < a) ok("引擎有随机音符与补空档", false);
else {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(eng.slice(a, b) + ";this.make=makeMusicCue;this.fill=fillMusicGaps;", ctx);
  const runs = Array.from({ length: 200 }, () => ctx.make(0, 20, "calm").words);
  ok("一簇 3–6 个", runs.every((w) => w.length >= 3 && w.length <= 6));
  ok("相邻音符不重样", runs.every((w) => w.every((x, i) => !i || x.text !== w[i - 1].text)));
  ok("同一簇颜色各不相同", runs.every((w) => new Set(w.map((x) => x.note_color)).size === w.length));
  ok("段与段之间真的随机", new Set(runs.map((w) => w.map((x) => x.text).join(""))).size > 50);
  const lyr = (s, e) => ({ start_s: s, end_s: e, text: "la", words: [], _hasRealTiming: true });
  const out = ctx.fill([lyr(10, 14), lyr(15, 20), lyr(40, 44)], 60);
  ok("片头 / 间奏 / 片尾都补上, 换气(1s)不补", out.map((c) => c.text[0]).join("") === "[ll[l[");
  ok("补出来的不与歌词重叠", out.every((c, i) => !i || c.start_s >= out[i - 1].end_s));
  const fake = [{ start_s: 0, end_s: 3, text: "la", words: [] }, { start_s: 30, end_s: 33, text: "la", words: [] }];
  ok("占位假时间轴不补", ctx.fill(fake, 60).length === 2);
}
ok("音符按自己的随机色上色, 不再被灰白规则压掉", /\.is-adlib\.is-note \{[\s\S]{0,260}var\(--note-c\)/.test(read("public/style.watch.css")));
const cin = read("public/app.cinema-mount.js"), sh = read("public/app.share-dialog.js");
ok("转横屏时, 右侧栏弹窗按横幅画布定位", /if \(_placeRotated\(el, rail, vw, vh, gap, opts\.alignTo\)\) return;/.test(cin));
ok("分享框: Dock 隐藏时不压扁, 转横屏后不改位置", /!dockR\.height\) return/.test(sh) && /rotate\/\.test\(card\.style\.transform\)\) return/.test(sh));
ok("分享框左右跟搜索框对齐(避开灵动岛)", /alignTo: "watch-search-box"/.test(sh));
ok("对齐的是看得见的输入条, 不是两边多出 52px 的外层", /querySelector\("#watch-search-inputwrap"\)/.test(cin));
const idx = read("public/index.html"), srch = read("public/app.watch-search.js");
ok("手指触摸: 抬手后才放出按钮(否则 iOS 吞掉第一下点击)", /if \(!isTouch\(e\)\) showChrome\(\);/.test(idx) && /_railHidden && \(ev === "touchstart"/.test(rail));
ok("抬手后一定会放出来(有 click / 没 click 两条路)", /showAfterTap\(400\)/.test(idx) && /"click", function \(\) \{ showAfterTap\(0\)/.test(idx) && /bumpAfterTap\(400\)/.test(rail));
ok("搜索框转横屏时, 显隐不许冲掉旋转", /data-mv-chrome-rot"\) === "1"\) return;\s*box\.style\.transform = v;/.test(srch) && (srch.match(/box\.style\.transform/g) || []).length === 1);
ok("搜索框 / ⋯ 露面或变高, 画出来之前就摆正", /if \(spec\.clearRail\) watchSize\(el, spec\);/.test(land));
ok("搜索结果列表不伸出横屏画布", /#watch-search-results\{' \+\s*'max-height:min\(62vh,calc\(100vmin - 65px\)\) !important/.test(land));
console.log(`\n${n - bad}/${n} 通过`);
process.exit(bad ? 1 : 0);
