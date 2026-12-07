#!/usr/bin/env node
/* W2451 回归 —— 自动播放自检 + 引导。
 *
 * 两头都要判, 缺一头这个测试就没用:
 *   (A) 引导这条路【在】: 自检 / iOS 豁免 / 两道克制闸 / 两个上报点 / index.html 三行。
 *   (B) 轮子没有被重造: 提示条必须走平台已有的 cssosGuidedToast(W588),
 *       不许本模块自己 createElement 一个浮层 —— 平台铁律「不许重复造轮子」。
 *
 * CALIBRATE=1 读 git HEAD 的旧版本, 必须【红】。
 * 不校准就发车, 等于把断言写在一个永远成立的条件上(今天上午刚在 W2450 上吃过)。
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CAL = process.env.CALIBRATE === "1";

function read(rel) {
  if (CAL) {
    try { return execSync(`git show HEAD:${rel}`, { cwd: ROOT, encoding: "utf8" }); }
    catch { return ""; }            // HEAD 上还没有这个文件 → 空 → 断言该红
  }
  return readFileSync(join(ROOT, rel), "utf8");
}

const GUIDE = read("public/app.autoplay-policy-guide.js");
const RESUME = read("public/app.resume-after-kill.js");
const WATCH = read("public/app.watch-ui.js");
const HTML = read("public/index.html");

let pass = 0, fail = 0;
const ok = (cond, label) => {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label}`); }
};

console.log(CAL ? "W2451 回归 (CALIBRATE: 读 git HEAD, 应全红)" : "W2451 回归");

console.log("\n── A · 自检这条路在不在 ──");
ok(/navigator\.getAutoplayPolicy/.test(GUIDE),
   "用浏览器权威 navigator.getAutoplayPolicy 自检");
ok(/mediaelement/.test(GUIDE),
   "问的是 mediaelement 策略(不是 audiocontext)");
ok(/__cssosIsIOSLike/.test(GUIDE),
   "iOS 豁免走平台唯一判据 __cssosIsIOSLike, 没另造一套");
ok(/MIN_INCIDENTS\s*=\s*([2-9]|\d{2,})/.test(GUIDE),
   "第一次被拦不算毛病 (MIN_INCIDENTS >= 2)");
ok(/COOLDOWN_MS\s*=\s*7\s*\*\s*24\s*\*\s*60\s*\*\s*60\s*\*\s*1000/.test(GUIDE),
   "一周最多提醒一次");
ok(/guideDismissed|K_DONE/.test(GUIDE),
   "按过「知道了」就永不再提");
for (const fn of ["policy", "verdict", "probeNow", "report", "show", "state", "reset"]) {
  ok(new RegExp(`\\b${fn}\\s*:`).test(GUIDE), `暴露 cssosAutoplayGuide.${fn}()`);
}

console.log("\n── A2 · 真探针(getAutoplayPolicy 在 Safari 上不存在, 必须有第二条路) ──");
ok(/function silentWavUrl/.test(GUIDE),
   "探针现场合成合法 WAV(data:URI 的 mp3 实测解不出来, 测到的是解码失败不是策略)");
ok(/setUint8\(44 \+ i, 128\)|setUint8\(44\+i,128\)/.test(GUIDE),
   "8-bit 静音写的是 0x80, 探针自己不会出声");
ok(/a\.muted\s*=\s*false/.test(GUIDE) && /a\.volume\s*=\s*0/.test(GUIDE),
   "问的是【有声】能不能自动播, 且音量 0");
ok(/revokeObjectURL/.test(GUIDE),
   "Blob URL 用完就撤(别给内存再加一笔)");
ok(/NotAllowedError/.test(GUIDE),
   "只认 NotAllowedError 这个正面检出");
ok(/isIOSLike\(\)\)\s*return;[\s\S]{0,300}probe\(\)/.test(GUIDE),
   "iOS 连探针都不跑(那边没有可指的路)");
ok(/只有一头验过|没能验证/.test(GUIDE),
   "诚实标注: 探针「被拦」那一支【未验证】这件事写在代码里");
ok(/Safari 17\+ 支持 —— 【错了】|typeof navigator\.getAutoplayPolicy === "undefined"/.test(GUIDE),
   "把「我以为 Safari 支持 getAutoplayPolicy」这个错记在原地");

console.log("\n── B · 轮子没被重造 ──");
ok(/globalThis\.cssosGuidedToast/.test(GUIDE),
   "提示条复用 W588 的 cssosGuidedToast");
ok(!/createElement\(\s*["']div["']\s*\)/.test(GUIDE),
   "本模块自己【没有】createElement 任何浮层");
ok(!/position\s*:\s*fixed/.test(GUIDE),
   "本模块自己【没有】写定位样式(那是 toast 的事)");

console.log("\n── C · 两个上报点 ──");
ok(/silent[\s\S]{0,400}cssosAutoplayGuide[\s\S]{0,200}report\(\s*["']resume_after_kill_silent["']/.test(RESUME),
   "resume-after-kill 的 silent 判定会上报(不再只写黑匣子)");
ok(/cssos-tap-to-play-overlay["']\)\)\s*return;[\s\S]{0,700}report\(\s*["']tap_for_sound["']/.test(WATCH),
   "Tap-for-sound 上报, 且在「已有蒙层就返回」之后(同一事故不重复计数)");

console.log("\n── D · 文案与加载 ──");
ok(!/cssosGuidedToast\(\s*["'][A-Za-z]/.test(GUIDE),
   "没有裸英文字面量直接喂给 toast(英文也必须走 tr)");
ok(/function t\(en\)[\s\S]{0,200}globalThis\.tr/.test(GUIDE),
   "文案统一经过 tr()");
ok(/app\.autoplay-policy-guide\.js\?v=/.test(HTML),
   "index.html 加载了本模块, 且带 ?v=");
ok(/app\.resume-after-kill\.js\?v=20261206-w2451/.test(HTML),
   "resume-after-kill 的 ?v= 已 bump(改了内容不 bump = 用户拿旧缓存)");
ok(/app\.watch-ui\.js\?v=20261206-w2451/.test(HTML),
   "watch-ui 的 ?v= 已 bump");

console.log(`\n${fail === 0 ? "✅" : "❌"}  ${pass} 绿 / ${fail} 红`);
if (CAL) {
  console.log(fail > 0
    ? "✅ 校准通过: 旧版本确实红, 这些断言不是恒真的。"
    : "❌ 校准失败: 旧版本也全绿 = 断言测了个寂寞, 必须重写。");
  process.exit(fail > 0 ? 0 : 1);
}
process.exit(fail === 0 ? 0 : 1);
