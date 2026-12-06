#!/usr/bin/env node
/* CSSOS_WAVE_2450 20261206 — 回归: 一个 transform 函数的同一个分量里不许混单位。
 *
 * 为什么要有这条: 混单位的 translate(`calc(-50% + var(--dx))`)让 WebKit 无法把两端
 * 并成一个单位, 只能【每帧新造一棵 calc 表达式树】(blendMixedTypes → Calculation::blend)。
 * Jing 这台 Mac 上实测: 带着它 Safari 以 +180~300 MB/分 涨, 十几分钟 2.6GB 被重载
 * (「半首歌都播放不完」); 拆成两个同单位 translate 之后 +1.9 MB/分 且会回落。
 *
 * 画面一帧不变 —— translate(-50%,-50%) translate(dx,dy) 与
 * translate(calc(-50%+dx), …) 合成位移完全相同。
 *
 * 跑: node scripts/test-no-mixed-unit-transform.mjs
 * 校准: CALIBRATE=1 node scripts/test-no-mixed-unit-transform.mjs   (读 git HEAD 的旧版, 必须红)
 */
import { readFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";

const CAL = process.env.CALIBRATE === "1";
const ROOT = path.resolve(import.meta.dirname, "..");
const PUB = path.join(ROOT, "public");

/* 单位正则: % 与长度单位同时出现在【同一个 translate 分量】里才算混。
 * 注意判据是【同一个函数的同一个分量】, 不是「整条关键帧里出现过哪些单位」——
 * cssmvEmoBubble 看着像混(%,calc,em)但 translateX 全程恒为 -50%(无需插值),
 * translateY 两端都是 em, 它不是。 */
const MIXED = /translate[XY]?\(([^()]|\([^()]*\))*\bcalc\(([^()]|\([^()]*\))*%([^()]|\([^()]*\))*(px|em|rem|vw|vh|var\()/;

function cssFiles() {
  return readdirSync(PUB).filter((f) => f.endsWith(".css")).sort();
}
function readFile(f) {
  if (!CAL) return readFileSync(path.join(PUB, f), "utf8");
  try { return execSync(`git show HEAD~1:public/${f}`, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 }); }
  catch { return ""; }
}

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log("  ❌ " + m); } };

console.log(CAL ? "=== CALIBRATE: 读 HEAD~1(修复前), 应该红 ===" : "=== W2450 混单位 transform 回归 ===");

for (const f of cssFiles()) {
  const src = readFile(f);
  if (!src) continue;
  const hits = src.split("\n")
    .map((l, i) => ({ l, n: i + 1 }))
    .filter((x) => MIXED.test(x.l));
  ok(hits.length === 0, `${f}: ${hits.length} 处混单位 translate` +
     (hits.length ? " → " + hits.slice(0, 3).map((h) => `:${h.n}`).join(" ") : ""));
}

/* 两条当年真正烧钱的关键帧, 单独点名钉死 —— 文件被改名/合并时上面的全目录扫描会漏掉。 */
const named = [
  ["style.watch.css", "cssfxSparkOut"],
  ["style.css", "cssosSprayFly"],
];
for (const [f, kf] of named) {
  const src = readFile(f);
  const m = src.match(new RegExp(`@keyframes\\s+${kf}\\s*\\{([\\s\\S]*?)\\n\\}`));
  ok(!!m, `${f}: 找得到 @keyframes ${kf}`);
  if (!m) continue;
  ok(!MIXED.test(m[1]), `${kf}: 关键帧内不得有混单位 translate`);
  /* 拆开之后每个关键帧都应有【两个】translate —— 少一个说明 0% 没补 translate(0px,0px),
     函数列表对不齐, WebKit 会退回矩阵插值, 等于没拆。 */
  for (const line of m[1].split("\n")) {
    if (!/transform:/.test(line)) continue;
    const n = (line.match(/\btranslate\(/g) || []).length;
    ok(n === 2, `${kf}: 每个 transform 要恰好 2 个 translate(实得 ${n}) → ${line.trim().slice(0, 72)}`);
  }
}

console.log(`\n${pass} 绿 / ${fail} 红`);
if (CAL) {
  console.log(fail > 0 ? "✅ 校准通过(旧版确实是红的, 判据有效)" : "❌ 校准失败: 旧版也绿 = 这条测试判不出东西");
  process.exit(fail > 0 ? 0 : 1);
}
process.exit(fail === 0 ? 0 : 1);
