// W2539 — App 真横屏: 只有播放器(横片源)与生成界面请求横屏, 其余竖屏; 浏览器/旧版 App/平板什么都不做。
import fs from "node:fs";
import vm from "node:vm";
const src = fs.readFileSync(new URL("../public/app.system-landscape.js", import.meta.url), "utf8");
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "✅ " : "❌ ") + m); };

function boot({ native = true, w = 440, h = 956 } = {}) {
  const sent = [], attrs = {}, timers = [], on = {};
  let now = 0;
  const el = (hidden) => ({ hidden: false, _h: hidden, a: {}, classList: { contains: () => false }, getAttribute(k) { return this.a[k] ?? null; } });
  const els = { "mv-pipeline-panel": el(true), "watch-panel": el(true), "watch-video": el(false), "cssos-cinema-stage": el(true) };
  const root = { getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
  const win = {
    innerWidth: w, innerHeight: h, screen: { width: w, height: h, orientation: { type: "portrait-primary" } }, console,
    Date: { now: () => now },
    document: { documentElement: root, getElementById: (i) => els[i] || null, createElement: () => ({}), head: { appendChild() {} } },
    getComputedStyle: (e) => ({ display: e._h ? "none" : "block" }),
    setInterval: (f) => timers.push(f), addEventListener: (k, f) => { on[k] = f; },
    webkit: native ? { messageHandlers: { cssosOrientation: { postMessage: (m) => sent.push(m) } } } : undefined,
  };
  win.window = win; win.globalThis = win;
  vm.runInNewContext(src, win);
  const tick = (ms = 250) => { now += ms; timers.forEach((f) => f()); };
  const size = (a, b) => { win.innerWidth = a; win.innerHeight = b; on.resize?.(); };
  return { win, sent, attrs, els, tick, size, timers };
}
const last = (t) => t.sent[t.sent.length - 1];
const A = "data-cssos-sys-landscape";

let t = boot();
ok(last(t) === "portrait" && !t.attrs[A], "首页 → 竖屏");
t.els["watch-panel"]._h = false; t.tick();
ok(last(t) === "portrait", "播放器里是竖片源 → 仍竖屏");
t.els["watch-video"].a["data-cssos-landscape"] = "1"; t.tick();
ok(last(t) === "landscape", "播放器里是横片源 → 横屏");
ok(t.win.cssosSysLandscape() === false, "系统还没转过来之前不算真横屏(画面仍由 CSS 转)");
t.size(956, 440);
ok(t.win.cssosSysLandscape() === true, "系统转过来之后才算真横屏");
const n = t.sent.length; t.tick(); t.tick();
ok(t.sent.length === n, "状态不变时不重复发消息");
t.els["mv-pipeline-panel"]._h = false; t.els["watch-panel"]._h = true; t.tick();
ok(last(t) === "landscape", "播放器关掉、生成界面还开着 → 保持横屏");
t.els["mv-pipeline-panel"]._h = true; t.tick();
ok(last(t) === "portrait" && t.attrs[A] === "1", "都关掉 → 请求竖屏, 转完之前保留标记(「请转回竖屏」不闪)");
t.size(440, 956);
ok(!t.attrs[A], "转回竖屏后撤掉标记");

t = boot({ native: false });
t.els["watch-panel"]._h = false; t.tick();
ok(!t.attrs[A] && t.sent.length === 0, "手机浏览器竖着拿、播放器开着 → 照旧由 CSS 转");
t.size(440, 300); t.tick(); t.size(440, 956);
ok(!t.attrs[A], "键盘把视口压扁不算横过手机");
t.win.screen.orientation.type = "landscape-primary"; t.size(956, 440);
ok(t.attrs[A] === "1" && t.win.cssosSysLandscape(), "手机横过来 → 播放器按真横屏排版, 不拦");
t.els["watch-panel"]._h = true; t.tick();
ok(!t.attrs[A], "横着拿时关掉播放器 → 撤标记, 首页照旧提示转回竖屏");
t = boot({ w: 820, h: 1180 });
ok(t.timers.length === 0 && t.sent.length === 0, "iPad → 什么都不做");

// W2545 — 生成中的全屏层(面板本身是藏起来的)
t = boot();
t.els["cssos-cinema-stage"]._h = false; t.tick();
ok(last(t) === "landscape", "生成中的全屏层开着, 还没有任何视频 → 横屏");
t.els["cssos-cinema-stage"]._h = true; t.tick();
ok(last(t) === "portrait", "全屏层关掉 → 竖屏");
t = boot({ native: false });
t.els["cssos-cinema-stage"]._h = false; t.tick();
ok(!t.attrs[A], "手机浏览器竖着拿、正在生成 → 由 CSS 转, 不打标记");
t.win.screen.orientation.type = "landscape-primary"; t.size(956, 440);
ok(t.attrs[A] === "1", "生成中把手机横过来 → 不弹「请转回竖屏」");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
