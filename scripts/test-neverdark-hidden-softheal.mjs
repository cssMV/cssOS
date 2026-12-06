#!/usr/bin/env node
/* W2445 回归 —— 隐藏态也能走第①档 play() 自愈(Jing 2026-12-06 明确同意)
 *
 * 为什么有这份回归: 被改掉的那一行是【四小时停播】的直接原因, 而它看起来
 * 完全像一条正当的安全闸(「后台本来就该静默」)。下一个人读到它, 很可能原样加回去
 * —— 宪法第 4 条和第 5 条都是这么被"恢复"过的。所以要有一条断言把它钉死:
 * 那个字符串不许再出现。
 *
 * 同时钉住【只准第①档】这一半。只放开闸、不限制档位, 等于让它在后台
 * location.reload() —— 把用户正在看的东西刷掉, 比不救更糟。
 *
 * 跑法:  node scripts/test-neverdark-hidden-softheal.mjs
 * 校准:  CALIBRATE=1 node scripts/test-neverdark-hidden-softheal.mjs   ← 必须【失败】
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CAL = process.env.CALIBRATE === "1";
const src = (rel) => {
  if (CAL) { try { return execSync(`git show HEAD:${rel}`, { cwd: ROOT, encoding: "utf8", maxBuffer: 64e6 }); } catch { return ""; } }
  return readFileSync(join(ROOT, rel), "utf8");
};
/* 判据只取代码, 不取散文 —— 本文件的注释里【故意】原样引用了被删掉的那行,
 * 不剥注释的话断言 1 会命中自己的注释, 把对的判成错的。(W2442 栽过同一个坑。) */
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

let pass = 0; const red = [];
const ok = (name, cond, detail) => { if (cond) pass++; else red.push(detail ? `${name} — ${detail}` : name); };

const nd = code(src("public/app.never-dark.js"));
const ndRaw = src("public/app.never-dark.js");
const html = src("public/index.html");

/* ── 第一组: 那道闸不许再回来 ── */
ok("旧的可见性闸已不存在(代码里)",
   !/visibilityState\s*!==\s*"visible"\s*\)\s*\{\s*darkFor\s*=\s*0;\s*return;/.test(nd),
   "那行又回来了 —— 它就是四小时停播的原因");
ok("改成了取 vis 而不是 return", /var\s+vis\s*=\s*\(document\.visibilityState\s*===\s*"visible"\)/.test(nd));

/* ── 第二组: 只准第①档 ── */
ok("heal 收 softOnly 参数", /function\s+heal\s*\(\s*kind\s*,\s*softOnly\s*\)/.test(nd));
ok("softOnly 时白屏不刷页", /kind\s*===\s*"blank"\s*\)\s*\{\s*if\s*\(\s*!softOnly\s*\)\s*doReload/.test(nd));
ok("softOnly 在升级到第②档之前收手", /if\s*\(\s*softOnly\s*\)\s*\{[^}]*return;\s*\}/.test(nd));
{
  const i1 = nd.search(/if\s*\(\s*softOnly\s*\)\s*\{[^}]*return;\s*\}/);
  const i2 = nd.indexOf("cssosOpenWorkById(wid)");
  const i3 = nd.search(/doReload\(kind\)/);
  ok("softOnly 的收手点在第②档【之前】", i1 >= 0 && i2 > i1, `softOnly@${i1} vs 重开@${i2}`);
  ok("softOnly 的收手点在第③档【之前】", i1 >= 0 && i3 > i1, `softOnly@${i1} vs 刷新@${i3}`);
}
ok("paused 那支把 !vis 传进去", /heal\(\s*"paused"\s*,\s*!vis\s*\)/.test(nd));

/* ── 第三组: 隐藏态不许做的两件事 ── */
ok("白屏检测只在可见态做(隐藏时 rect 全 0 会误判成白屏→刷页)",
   /if\s*\(\s*vis\s*&&\s*looksBlank\(\)\s*\)/.test(nd));
ok("nosrc 只在可见态救(没有媒体元素时第①档无处下手, 必然掉到②/③)",
   /darkFor\s*>=\s*DARK_NOSRC_S\s*&&\s*vis/.test(nd));

/* ── 第四组: 缓存与文档 ── */
ok("index.html 的 ?v= 已 bump(独立脚本不 bump = 浏览器吃旧缓存)",
   /app\.never-dark\.js\?v=20261206-w2445/.test(html),
   "改了内容没 bump ?v=, 线上还是旧文件");
ok("文件头不再写「不可见时什么都不做」(正文和代码对不上, 下一个人会照正文改回去)",
   !/页面不可见时什么都不做/.test(ndRaw));

/* ── 第五组: 别把原有的安全闸顺手弄坏 ── */
ok("开机宽限还在", /Date\.now\(\)\s*-\s*bootAt\s*<\s*BOOT_GRACE_MS/.test(nd));
ok("用户静默闸还在", /Date\.now\(\)\s*-\s*lastUser\s*<\s*USER_QUIET_MS/.test(nd));
ok("有意暂停契约还在", /intentPaused\(\)/.test(nd));
ok("刷新预算(每小时上限)还在", /RELOAD_MAX_HOUR/.test(nd) && /reloadBudget\(\)/.test(nd));
ok("幻灯降级暂停仍不碰", /cssosW2392Paused/.test(nd));

const total = pass + red.length;
console.log(`${CAL ? "【校准 · 读 git HEAD】" : "【W2445 回归】"} 断言 ${total} 条 · 绿 ${pass} · 红 ${red.length}`);
for (const r of red) console.log("  ❌ " + r);
if (CAL) {
  if (!red.length) { console.log("\n校准失败: 旧版本全绿 —— 判据没咬住改动, 这份回归是假的。"); process.exit(1); }
  console.log(`\n校准通过: 旧版本红 ${red.length} 条。`); process.exit(0);
}
process.exit(red.length ? 1 : 0);
