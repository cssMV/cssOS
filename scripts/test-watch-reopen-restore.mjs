#!/usr/bin/env node
/* W2443 回归 —— 关/最小化 MV 面板不再销毁【播放位置 + 队列】
 *
 * Jing 2026-12-03 拍板:「位置 + 队列都记下来」。面板宪法第一条:
 * Close = 折叠到 Dock, **never destroy state**。解码器照常释放(那是 W1645
 * 要的), 但位置和队列必须留下, 重开接回去。
 *
 * 这份回归存在的理由, 是 W2443 第一版的翻车:
 *   第一版把快照钩在 openWatchPreviewShellModule(preview 路径)上,
 *   而 Dock 的「▶ MV」走的是 ensureWatchCentered → openWatchPanelShellModule。
 *   静态断言当时 13/0 全绿, 真浏览器里点一下就露: 72秒 → 0。
 *   第二版又只钩了 stopWatchPanelPlaybackModule, 而【真正拆源的是
 *   index.html 里 MV 专用 close 分支自己那三行】, 从头到尾不经过它。
 *   → 所以本文件的前两组断言, 一组盯【咽喉在哪】, 一组盯【拆源那条路有没有补上】。
 *   两组都必须在, 少一组就回到当时那种「全绿而无效」。
 *
 * 跑法:  node scripts/test-watch-reopen-restore.mjs
 * 校准:  CALIBRATE=1 node scripts/test-watch-reopen-restore.mjs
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

/* 判据只许取【代码】, 不许取散文。
 * W2442 栽过: indexOf("m.muted = true") 命中的是我自己写的那条注释,
 * 于是正确的代码被判成错的。注释先剥掉再判。 */
function code(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

let pass = 0;
const red = [];
function ok(name, cond, detail) {
  if (cond) { pass += 1; return; }
  red.push(detail ? `${name} — ${detail}` : name);
}

/* 先断言取材本身拿到了东西。
 * 两个 indexOf 都是 -1 时 `a < b` 仍然是 false/true 的某一种,
 * 顺序断言会在【两头都不存在】时给出一个毫无意义的绿。 */
function before(hay, a, b, name) {
  const ia = hay.indexOf(a);
  const ib = hay.indexOf(b);
  ok(`${name} · 前段存在`, ia >= 0, `找不到: ${a.slice(0, 48)}`);
  ok(`${name} · 后段存在`, ib >= 0, `找不到: ${b.slice(0, 48)}`);
  if (ia < 0 || ib < 0) return;
  ok(name, ia < ib, `顺序反了 (${ia} vs ${ib})`);
}

const htmlRaw = source("public/index.html");
const html = code(htmlRaw);

let uiRaw = "";
let uiReadable = true;
try {
  uiRaw = source("public/app.watch-ui.js");
} catch (e) {
  uiReadable = false;
}
const ui = code(uiRaw);

/* ───────────── 第一组 · 拆源那条路补上了快照(W2443 第二版的翻车点) ───────────── */

const CLOSE_TEARDOWN = 'var vv = document.getElementById("watch-video");';
const SNAPSHOT_CALL = "globalThis.rememberWatchPlaybackForReopenModule";

ok("index.html 里仍有 MV 专用 close 的拆解块", html.includes(CLOSE_TEARDOWN));
ok("index.html 里有快照调用", html.includes(SNAPSHOT_CALL));
before(html, SNAPSHOT_CALL, CLOSE_TEARDOWN, "快照拍在拆源【之前】");

/* 解码器照常释放 —— 这三步一个字都不许被我"顺手"删掉。
 * 「只暂停不拔源」是【展开演员卡】那条(W2442)的结论, 不是关面板这条的。 */
ok("close 仍 pause 音轨", html.includes("aa.pause()"));
ok("close 仍拆音轨的 src", html.includes('aa.removeAttribute("src")'));
ok("close 仍拆画面的 src", html.includes('vv.removeAttribute("src")'));

ok(
  "快照只写一处(两处写同一个值, 下一个人必定改错那一个)",
  (html.match(/globalThis\.rememberWatchPlaybackForReopenModule/g) || []).length === 2,
  `出现 ${(html.match(/globalThis\.rememberWatchPlaybackForReopenModule/g) || []).length} 次(一行里判在+调用 = 2)`
);

/* ───────────── 第二组 · 咽喉在 openWatchPanelShellModule(W2443 第一版的翻车点) ───────────── */

if (uiReadable) {
  const shellIdx = ui.indexOf("function openWatchPanelShellModule");
  const previewIdx = ui.indexOf("function openWatchPreviewShellModule");
  ok("app.watch-ui.js 里有 openWatchPanelShellModule", shellIdx >= 0);
  ok("app.watch-ui.js 里有 openWatchPreviewShellModule", previewIdx >= 0);

  if (shellIdx >= 0 && previewIdx >= 0) {
    const shellBody = ui.slice(shellIdx, previewIdx);
    ok(
      "还原钩在 openWatchPanelShellModule 里(所有打开路径的唯一咽喉)",
      shellBody.includes("restoreWatchPlaybackAfterReopenModule()"),
      "preview 那条不是咽喉 —— Dock 走的是 ensureWatchCentered → openWatchPanelShellModule"
    );
  }

  ok(
    "还原只调一处",
    (ui.match(/^\s*restoreWatchPlaybackAfterReopenModule\(\);/gm) || []).length === 1,
    `调了 ${(ui.match(/^\s*restoreWatchPlaybackAfterReopenModule\(\);/gm) || []).length} 处`
  );

  /* ─────────── 第三组 · 快照/还原两个函数的性质 ─────────── */

  ok("有 rememberWatchPlaybackForReopenModule", ui.includes("function rememberWatchPlaybackForReopenModule"));
  ok("有 restoreWatchPlaybackAfterReopenModule", ui.includes("function restoreWatchPlaybackAfterReopenModule"));

  const remIdx = ui.indexOf("function rememberWatchPlaybackForReopenModule");
  const resIdx = ui.indexOf("function restoreWatchPlaybackAfterReopenModule");
  const stopIdx = ui.indexOf("function stopWatchPanelPlaybackModule");

  if (remIdx >= 0 && resIdx >= 0) {
    const rem = ui.slice(remIdx, resIdx);
    ok("空源不拍快照(别用空快照盖掉上一张)", /if \(!aSrc && !vSrc\) return;/.test(rem));
    ok("快照记位置", rem.includes("aTime") && rem.includes("vTime"));
    ok("快照记队列", rem.includes("currentStructuredWatchQueue"));
    ok("快照记【刚才在放没在放】", rem.includes("aWasPlaying") && rem.includes("vWasPlaying"));
  }

  if (resIdx >= 0 && stopIdx > resIdx) {
    const res = ui.slice(resIdx, stopIdx);
    ok("还原是一次性的(取完即置 null)", /_watchReopenSnap = null;/.test(res));
    ok("面板没开就不还原", /classList\.contains\("hidden"\)/.test(res));
    ok("已经有新源就放手(用户干预优先)", /if \(aNow \|\| vNow\) return;/.test(res));
    ok("队列只在空的时候还原, 不盖跑着的", /!globalThis\.currentStructuredWatchQueue/.test(res));
    ok("等 loadedmetadata 再写 currentTime", res.includes("loadedmetadata"));
    ok("监听是 once, 不留每次都 seek 的线", res.includes("{ once: true }"));
    /* 安全闸: 还原路径【一个字都不许碰静音状态】。
     * canonical 这一对的 muted 只归 watch-ui 自己那一套(W406/W407) ——
     * 第二个写手会造出「每隔几秒静音」。 */
    ok("还原路径不碰 muted", !/\.muted\s*=/.test(res), "还原里出现了对 muted 的写入");
  }

  if (stopIdx >= 0) {
    const stop = ui.slice(stopIdx, stopIdx + 1400);
    before(stop, "rememberWatchPlaybackForReopenModule()", 'removeAttribute("src")', "stop 里也是先拍后拆");
  }
} else {
  red.push("读不到 public/app.watch-ui.js —— 第二、三组断言没跑(不是通过)");
}

/* ───────────── 汇总 —— 必须打印【清单 N / 实际 M】 ───────────── */

const total = pass + red.length;
console.log(`${CAL ? "【校准 · 读 git HEAD】" : "【W2443 回归】"} 断言 ${total} 条 · 绿 ${pass} · 红 ${red.length}`);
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
