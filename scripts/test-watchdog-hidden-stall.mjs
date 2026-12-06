#!/usr/bin/env node
/* W2446 回归 —— 看门狗在【隐藏态】也检测并救「未暂停但 currentTime 冻住」的卡死
 *
 * 2026-12-06 现场: 音频在隐藏标签页里冻在 t=209 / dur=229(离结尾还差 20 秒),
 * 从 11:03:46 一直死到 15:18 Jing 解锁 —— 整整四小时。osc 探针零 pause 事件,
 * 所以三条【事件驱动】的救活路径(index.html resume / 音频权威 / resume-after-kill)
 * 从头到尾没被叫起来; 唯一按时钟轮询、判据恰好对症的就是这道看门狗,
 * 被它开头那行 `if (document.visibilityState !== "visible") … return;` 放走了。
 *
 * 这份回归盯三件事, 缺一件就会悄悄退回去:
 *   ① 那一行不许复活(它的理由「后台挂起是正常的」写在正文里, 很诱人照着加回来)
 *   ② 三档全开 —— 尤其第②档 ENDED_S: 不放开的话隐藏页里一首放完就彻底停住
 *   ③ 画面那只眼【仍然】只在可见态睁(W2424 的理由没变), 别顺手一起放开
 *
 * 跑法:  node scripts/test-watchdog-hidden-stall.mjs
 * 校准:  CALIBRATE=1 node scripts/test-watchdog-hidden-stall.mjs
 *        —— 读 git HEAD 的旧版本, 必须【失败】。全绿说明判据没咬住代码。
 */

import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CAL = process.env.CALIBRATE === "1";

function source(rel) {
  if (CAL) {
    try {
      return execSync(`git show HEAD:${rel}`, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    } catch {
      return "";
    }
  }
  return readFileSync(join(ROOT, rel), "utf8");
}

/* 判据只许取【代码】, 不许取散文 —— 本文件要断言的那一行恰好被原样抄进了
 * 被改文件的注释里(留档, 防止下一个人照旧正文加回去)。不剥注释, 第①组必然假红。
 * W2442 栽过反向的一次: indexOf 命中了我自己写的注释, 把正确的代码判成错的。 */
function code(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

let pass = 0;
const red = [];
function ok(name, cond, detail) {
  if (cond) { pass += 1; return; }
  red.push(detail ? `${name} — ${detail}` : name);
}

/* 顺序断言必须先确认两头都真的存在 —— 两个 indexOf 都是 -1 时 `a < b` 仍会给出
 * 一个毫无意义的绿(见 test-watch-reopen-restore.mjs 同样的 before())。 */
function before(hay, a, b, name) {
  const ia = hay.indexOf(a);
  const ib = hay.indexOf(b);
  ok(`${name} · 前段存在`, ia >= 0, `找不到: ${a.slice(0, 56)}`);
  ok(`${name} · 后段存在`, ib >= 0, `找不到: ${b.slice(0, 56)}`);
  if (ia < 0 || ib < 0) return;
  ok(name, ia < ib, `顺序反了 (${ia} vs ${ib})`);
}

const WD = "public/app.watch-playback-watchdog.js";
const wdRaw = source(WD);
const wd = code(wdRaw);

ok("读到了看门狗源码", wdRaw.length > 2000, `只读到 ${wdRaw.length} 字节`);

/* ───────── 第一组 · 那道闸不许复活 ───────── */

/* 旧那一行有两个可识别特征: 不可见就 return, 并且把 sameFor 归零。
 * 分开判, 因为「改成不归零但仍 return」和「改成归零但不 return」是两种不同的退化。 */
const OLD_GATE = 'if (document.visibilityState !== "visible") { sameFor = 0;';
ok("旧那一行没有复活", !wd.includes(OLD_GATE), "整行原样回来了");
ok(
  "不可见时不再 return(循环照常往下走)",
  !/visibilityState\s*!==\s*"visible"\s*\)\s*\{[^}]*\breturn\b/.test(wd),
  "出现了「不可见就 return」"
);
ok(
  "不可见时不再把主判据 sameFor 归零",
  !/visibilityState\s*!==\s*"visible"\s*\)\s*\{[^}]*\bsameFor\s*=\s*0/.test(wd),
  "sameFor 又被不可见分支归零了 —— 回到可见也会从 0 数, 认不出已经卡了四小时"
);
ok("改成了取布尔 vis", /var vis = \(document\.visibilityState === "visible"\);/.test(wd));

/* ───────── 第二组 · 三档全开(放开的那一侧) ───────── */

/* 三档的落点各自判一次。只判「vis 没出现在它们那一行」不够 ——
 * 真正要保证的是这三个动作所在的分支里压根没有可见性条件。 */
const stallIdx = wd.indexOf("if (sameFor >= STALL_S)");
const endedIdx = wd.indexOf("if (endedFor >= ENDED_S)");
ok("① 卡死判据还在", stallIdx >= 0);
ok("② 放完没换歌判据还在", endedIdx >= 0);

if (stallIdx >= 0) {
  const stallBlock = wd.slice(stallIdx, stallIdx + 520);
  ok("① 卡死续播不带可见性条件", !/\bvis\b/.test(stallBlock), "第①档又被 vis 挡住了");
  ok("① 仍然是 m.play()", stallBlock.includes("m.play()"));
  ok("③ 续播无效仍走强制前进", /advance\("卡住且续播/.test(stallBlock));
  ok("③ 强制前进不带可见性条件", !/vis\s*&&[^\n]*advance\(/.test(stallBlock));
}
if (endedIdx >= 0) {
  const endedLine = wd.slice(endedIdx, endedIdx + 200);
  ok(
    "② 放完换歌不带可见性条件(隐藏页里一首放完就停住正是这一档没放开)",
    !/\bvis\b/.test(endedLine),
    "第②档被 vis 挡住了"
  );
}

ok(
  "强制前进仍然只经 watchQueueAdvanceModule 一个出口",
  (wd.match(/watchQueueAdvanceModule/g) || []).length === 2,
  `出现 ${(wd.match(/watchQueueAdvanceModule/g) || []).length} 次(一行里判在+调用 = 2)`
);

/* ───────── 第三组 · 画面那只眼【仍然】只在可见态睁 ───────── */

ok(
  "画面眼只在可见态调用(W2424 的理由没变, 别顺手一起放开)",
  /if \(vis && m\.id === "watch-audio-preview"\) checkVideoCompanion\(m, advanced\);/.test(wd),
  "checkVideoCompanion 的可见性前提被去掉了"
);
ok(
  "不可见时仍把画面眼那两个计数归零",
  /if \(!vis\) \{ vSameFor = 0; vLastT = -1; \}/.test(wd),
  "少了这一步, 切回前台第一个 tick 会拿后台攒的 vSameFor 立刻误判一次"
);

/* ───────── 第四组 · 记账走真实流逝 ───────── */

/* 这一条不是锦上添花: 隐藏页里 setInterval 被节流到几十秒一次,
 * 仍按 TICK_MS=5 记账会把 STALL_S=30 拖成几分钟才到 —— 放开了也救得很晚。 */
ok("有真实流逝变量", /var lastTickAt = 0;/.test(wd) && /var tickDt = TICK_MS \/ 1000;/.test(wd));
ok("每 tick 用真实间隔覆写 tickDt", /tickDt = lastTickAt \? \(now0 - lastTickAt\) \/ 1000 : TICK_MS \/ 1000;/.test(wd));
ok("夹了上限(主线程卡顿迟到一次不该把判据撑爆)", /if \(tickDt > 60\) tickDt = 60;/.test(wd));
ok("夹了下限/异常值", /if \(!\(tickDt > 0\)\) tickDt = TICK_MS \/ 1000;/.test(wd));
ok(
  "三个计数器全部改用 tickDt, 没有漏网的 TICK_MS / 1000",
  !/(sameFor|endedFor|vSameFor)\s*\+=\s*TICK_MS/.test(wd),
  "还有计数器在按 TICK_MS 记账"
);
before(wd, "lastTickAt = now0;", 'var vis = (document.visibilityState', "记账在可见性判断【之前】(任何 early-return 都已记过)");

/* ───────── 第五组 · 原有的安全闸一个都不许丢 ───────── */

ok("面板关着仍然不管", /if \(!panelOpen\(\)\)/.test(wd));
ok("用户主动暂停仍然让开", /if \(intentPaused\(\)\) \{ sameFor = 0; return; \}/.test(wd));
ok("试听墙刻意停的仍然让开(W2420)", wd.includes('cssosLimitPaused === "1"'));
ok("冷却仍在", /function cool\(\)/.test(wd) && /if \(cool\(\)\) return;/.test(wd));
ok("同一首续播次数仍有上限", /resumes < RESUME_MAX/.test(wd));
ok("看门狗自己仍然不许抛错", /catch \(e\) \{ \/\* 看门狗自己绝不能抛错影响播放 \*\/ \}/.test(wdRaw));

/* ───────── 第六组 · 缓存与正文 ───────── */

const html = source("public/index.html");
ok(
  "index.html 的 ?v= 已 bump(独立脚本改内容不 bump = 浏览器继续吃旧文件)",
  /app\.watch-playback-watchdog\.js\?v=20261206-w2446-hidden-stall/.test(html),
  "?v= 还是旧值"
);
ok(
  "文件头正文不再写「页面不可见 → 不管」",
  !/·\s*页面不可见\(浏览器本来就会挂起后台媒体/.test(wdRaw),
  "正文和代码对不上 —— 下一个人会照正文把闸加回去(宪法第 4/5 条都是这么被「恢复」过的)"
);
ok("正文留了作废标注", /W2446 已删掉, 不要照着旧正文加回来/.test(wdRaw));

/* ───────── 汇总 —— 必须打印【清单 N / 实际 M】 ───────── */

const total = pass + red.length;
console.log(`${CAL ? "【校准 · 读 git HEAD】" : "【W2446 回归】"} 断言 ${total} 条 · 绿 ${pass} · 红 ${red.length}`);
for (const r of red) console.log("  ❌ " + r);

if (CAL) {
  if (red.length === 0) {
    console.log("\n校准失败: 旧版本居然全绿 —— 判据没咬住代码, 这份回归是假的。");
    process.exit(1);
  }
  console.log(`\n校准通过: 旧版本红 ${red.length} 条, 判据确实咬住了改动。`);
  process.exit(0);
}

process.exit(red.length === 0 ? 0 : 1);
