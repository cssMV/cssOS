#!/usr/bin/env node
/* W2442 回归 —— 展开演员卡不得再杀掉主播放器
 *
 * Jing 2026-12-03 拍板:「只暂停, 不静音不拔源」。
 *
 * 这份测试同时守【正向】和【反向】:
 *   正向: 主对(watch-video / watch-audio-preview)从静音/断源/load 里豁免出去了
 *   反向: 暂停仍然落在主对身上; 背景媒体仍然走全套(W1645 省 6 路解码内存没丢);
 *         原有两个子树豁免(画廊 root / 同框层)没被我顺手动掉
 *
 * ⚠ 取材一律【剥注释之后】。第一版校验器就是因为没剥, 把我自己注释里那句
 *   "而 m.muted = true 没有任何地方还原" 当成了代码, 判出假 ❌。
 *   见 audit-must-report-its-own-gaps「判据取材里混进散文」。
 *
 * ⚠ 凡用下标判先后, 必须先断言两端都存在 —— indexOf 找不到返回 -1,
 *   而 -1 < 正数 为真, 断言会在【没有这个功能的旧版上】是绿的。
 *
 * 校准: CALIBRATE=1 读 git HEAD(改动之前)的文件, 正向那几条必须全红。
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const CAL = process.env.CALIBRATE === "1";
const REF = process.env.CALIBRATE_REF || "HEAD";
const read = (p) => CAL
  ? execSync(`git show ${REF}:${p}`, { encoding: "utf8", maxBuffer: 64 << 20 })
  : readFileSync(p, "utf8");

let pass = 0, fail = 0;
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.log(`  ❌ ${name}${detail ? "  — " + detail : ""}`); }
};

const AG = read("public/app.actor-gallery.js");
const HTML = read("public/index.html");

/* ---- 取出 _agPauseBgMedia 的函数体, 并剥掉注释 ---- */
const m = /function _agPauseBgMedia\(\)\s*\{/.exec(AG);
ok("找到 _agPauseBgMedia", !!m);
let CODE = "";
if (m) {
  const start = m.index + m[0].length;
  const rest = AG.slice(start);
  const nxt = /\n  (?:function |var \w+ = function)/.exec(rest);
  const body = rest.slice(0, nxt ? nxt.index : 4000);
  CODE = body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  ok("剥注释后函数体非空", CODE.trim().length > 100, `剥后 ${CODE.length} 字节`);
}

const at = {
  pause: CODE.indexOf("if (!m.paused) m.pause()"),
  exempt: CODE.indexOf('m.id === "watch-video"'),
  mute: CODE.indexOf("m.muted = true"),
  strip: CODE.indexOf('m.removeAttribute("src")'),
  load: CODE.indexOf("m.load()"),
};
const have = (k) => at[k] >= 0;

/* ---- 正向 ---- */
ok("① 主对豁免那一行存在", have("exempt") &&
   /if \(m\.id === "watch-video" \|\| m\.id === "watch-audio-preview"\) return;/.test(CODE),
   `实测位置 ${at.exempt}`);

ok("② 静音【排在豁免之后】(主对不会被静音)",
   have("exempt") && have("mute") && at.exempt < at.mute,
   `豁免=${at.exempt} 静音=${at.mute}` + (!have("exempt") ? " (豁免根本不存在)" : "") + (!have("mute") ? " (静音那笔不见了 —— 背景媒体也不静音了?)" : ""));

ok("③ 断源【排在豁免之后】(主对播放位置保住)",
   have("exempt") && have("strip") && at.exempt < at.strip,
   `豁免=${at.exempt} 断源=${at.strip}` + (!have("exempt") ? " (豁免根本不存在)" : "") + (!have("strip") ? " (断源那笔不见了)" : ""));

ok("④ load() 【排在豁免之后】",
   have("exempt") && have("load") && at.exempt < at.load,
   `豁免=${at.exempt} load=${at.load}`);

/* ---- 反向安全闸 ---- */
ok("⑤ 暂停仍然【排在豁免之前】(主对照旧被暂停, W1643 本意保住)",
   have("pause") && have("exempt") && at.pause < at.exempt,
   `暂停=${at.pause} 豁免=${at.exempt}` + (!have("pause") ? " (连 pause 都没了 —— MV 会在背景续播)" : ""));

ok("⑥ 背景媒体仍然走全套三笔(W1645 省解码内存的收益没丢)",
   have("mute") && have("strip") && have("load"),
   `muted=${at.mute} strip=${at.strip} load=${at.load}`);

ok("⑦ 原有两个子树豁免未动(画廊 root / 同框层)",
   /root && root\.contains\(m\)/.test(CODE) && /ov && ov\.contains\(m\)/.test(CODE));

ok("⑧ 豁免只写了一处, 没被喷到别处",
   (CODE.match(/watch-audio-preview/g) || []).length === 1,
   `实测 ${(CODE.match(/watch-audio-preview/g) || []).length} 处`);

ok("⑨ 豁免在 _agPauseBgMedia 【函数体内】, 不是全局乱加的",
   CODE.includes('m.id === "watch-video"'));

/* ---- 缓存版本必须 bump(独立 script 改内容不 bump = 浏览器照用旧文件) ---- */
const tag = /app\.actor-gallery\.js\?v=([^"']+)/.exec(HTML);
ok("⑩ index.html 的 actor-gallery 带 ?v= 版本号", !!tag, tag ? `v=${tag[1]}` : "没有版本号");
// W2460: 原判据写死 /w2442/, 之后任何正常的版本号推进都会把它判红; 改为「日期不早于 W2442 那次(20261203)」, 本意不变。
ok("⑪ 版本号不早于 w2442(20261203)", !!tag && /^(\d{8})/.test(tag[1]) && +tag[1].slice(0, 8) >= 20261203,
   tag ? `实测 v=${tag[1]}` : "");

console.log(`\n${fail ? "❌" : "✅"} ${pass} 过 / ${fail} 红${CAL ? `   (CALIBRATE=1 读 ${REF}, 正向那几条【应该】是红的)` : ""}`);
process.exit(CAL ? 0 : (fail ? 1 : 0));
