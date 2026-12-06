#!/usr/bin/env node
/* W2447 回归 —— 封面不再取【第一张】
 *
 * Jing 2026-12-06:「为什么整个视频里那么多美好的画面, 你都不用做封面,
 *                   偏偏用这些丑恶的画面做封面呢?」
 * 根因: 四处写死 `plates[0]` / `ORDER BY created_at LIMIT 1`。
 *
 * 这份回归和本仓库多数 test-*.mjs 不一样: 它【真的把模块编译出来跑】, 不是 grep 源码。
 * 因为第 1 层是纯函数 —— 纯函数能被真正测出对错, 用静态断言去猜它是浪费。
 * (接线那部分仍然是静态断言, 那部分没法脱离 express/pg 跑。)
 *
 * 跑法:  node scripts/test-cover-pick.mjs
 * 校准:  CALIBRATE=1 node scripts/test-cover-pick.mjs
 *        —— 读 git HEAD 的旧版本, 必须【失败】。全绿说明判据没咬住代码。
 */

import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CAL = process.env.CALIBRATE === "1";

function source(rel) {
  if (CAL) {
    try {
      return execSync(`git show HEAD:${rel}`, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    } catch { return ""; }
  }
  try { return readFileSync(join(ROOT, rel), "utf8"); } catch { return ""; }
}

let pass = 0;
const red = [];
function ok(name, cond, detail) {
  if (cond) { pass += 1; return; }
  red.push(detail ? `${name} — ${detail}` : name);
}
function eq(name, got, want) {
  ok(name, got === want, `得到 ${JSON.stringify(got)}, 期望 ${JSON.stringify(want)}`);
}

/* ═════════════ 第一部分 · 真跑第 1 层(纯函数) ═════════════ */

const tsSrc = source("src/cover-pick.ts");
let mod = null;
let whyNoMod = "";

if (!tsSrc.trim()) {
  whyNoMod = "src/cover-pick.ts 不存在";
} else {
  const dir = mkdtempSync(join(tmpdir(), "cssos-coverpick-"));
  try {
    writeFileSync(join(dir, "cover-pick.ts"), tsSrc);
    execSync(
      `npx tsc "${join(dir, "cover-pick.ts")}" --outDir "${dir}" --module es2022 --target es2022 ` +
      `--moduleResolution bundler --skipLibCheck --types node`,
      { cwd: ROOT, stdio: "pipe" },
    );
    mod = await import(pathToFileURL(join(dir, "cover-pick.js")).href);
  } catch (e) {
    whyNoMod = "编译/加载失败: " + String(e?.stdout || e?.message || e).slice(0, 300);
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* no-op */ }
  }
}

if (!mod) {
  red.push(`跑不了第 1 层 —— ${whyNoMod}`);
} else {
  const { pickCoverByRule, parsePick } = mod;
  ok("导出了 pickCoverByRule", typeof pickCoverByRule === "function");
  ok("导出了 parsePick", typeof parsePick === "function");

  if (typeof pickCoverByRule === "function") {
    const F = (u, t, w, h) => ({ url: u, createdAt: t, width: w, height: h });

    /* ① 整条规则的核心: 开场那一张【绝不】当封面。
     * 这正是 Jing 两次撞上的东西 —— 背柴老汉、红衣女都是各自作品的第 1 帧。 */
    const six = [
      F("a", "2026-09-22T16:56:30Z", 2520, 1080),
      F("b", "2026-09-22T16:56:46Z", 2520, 1080),
      F("c", "2026-09-22T16:57:54Z", 2520, 1080),
      F("d", "2026-09-22T16:58:10Z", 2520, 1080),
      F("e", "2026-09-22T16:58:18Z", 2520, 1080),
      F("f", "2026-09-22T16:58:27Z", 2520, 1080),
    ];
    const p6 = pickCoverByRule(six);
    ok("六帧时不选开场那一张", p6.url !== "a", `选了开场 ${p6.url}`);
    // 去掉开场后剩 [b,c,d,e,f], 正中间是 d。
    // (第一版这里我写的是 c —— 忘了开场已经出局, 按六个算中点。实现是对的, 测试错了。)
    eq("六帧时取中段", p6.url, "d");
    eq("报出参与挑选的帧数", p6.considered, 6);
    ok("说得出为什么选它", typeof p6.why === "string" && p6.why.length > 0);

    /* ② 乱序输入也要认得出谁是开场 —— 库里 ORDER BY 不保证到了这里还有序。 */
    const shuffled = [six[3], six[0], six[5], six[1], six[4], six[2]];
    eq("乱序输入仍按时间认开场", pickCoverByRule(shuffled).url, "d");

    /* ③ 只有一帧: 宁可用开场, 也不能让作品没有封面。 */
    eq("只有一帧时就用它(有封面 > 完美封面)", pickCoverByRule([six[0]]).url, "a");

    /* ④ 没有帧: 必须返回 null, 让调用方保留原封面 —— 绝不能写空。
     * 《声声慢》退役后就是 0 帧, 这条真会被走到。 */
    eq("没有帧时返回 null", pickCoverByRule([]).url, null);
    eq("null 时 considered 为 0", pickCoverByRule([]).considered, 0);

    /* ⑤ 画幅铁律: 有横有竖时, 竖图让位。 */
    const mixed = [
      F("open", "2026-01-01T00:00:00Z", 2520, 1080),
      F("tall", "2026-01-01T00:01:00Z", 720, 1280),
      F("wide", "2026-01-01T00:02:00Z", 2520, 1080),
    ];
    eq("有横图时不选竖图", pickCoverByRule(mixed).url, "wide");

    /* ⑥ 全是竖图: 不能因为没有横图就挑不出来。 */
    const allTall = [
      F("t1", "2026-01-01T00:00:00Z", 720, 1280),
      F("t2", "2026-01-01T00:01:00Z", 720, 1280),
      F("t3", "2026-01-01T00:02:00Z", 720, 1280),
    ];
    ok("全是竖图时仍挑得出(且不是开场)",
      pickCoverByRule(allTall).url && pickCoverByRule(allTall).url !== "t1",
      `选了 ${pickCoverByRule(allTall).url}`);

    /* ⑦ 尺寸量不到是常态(探针 best-effort), 不能因此瘫掉。 */
    const noSize = [
      { url: "n1", createdAt: "2026-01-01T00:00:00Z" },
      { url: "n2", createdAt: "2026-01-01T00:01:00Z" },
      { url: "n3", createdAt: "2026-01-01T00:02:00Z" },
    ];
    ok("没有尺寸信息时仍挑得出, 且不是开场",
      pickCoverByRule(noSize).url && pickCoverByRule(noSize).url !== "n1",
      `选了 ${pickCoverByRule(noSize).url}`);

    /* ⑧ 两帧: 唯一的非开场就是第二帧。 */
    eq("两帧时选第二帧", pickCoverByRule([six[0], six[1]]).url, "b");

    /* ⑨ 脏输入不许抛 —— 这条路在「挂载失败不影响出图」的语境里。 */
    let threw = false;
    try { pickCoverByRule([null, undefined, { url: "" }, { url: "ok" }]); } catch { threw = true; }
    ok("脏输入不抛错", !threw);
  }

  if (typeof parsePick === "function") {
    /* 模型输出的解析 —— 这类代码最容易悄悄坏掉, 坏了就静默回落规则, 没人发现。 */
    const good = '{"pick":3,"why":"中段构图完整","rejected":[{"n":1,"why":"现代公路"}]}';
    eq("能解出 pick", parsePick(good, 6)?.pick, 3);
    eq("能解出 rejected", parsePick(good, 6)?.rejected?.length, 1);
    eq("带 ```json 围栏也能解", parsePick("```json\n" + good + "\n```", 6)?.pick, 3);
    eq("前后带废话也能解", parsePick("好的:\n" + good + "\n以上。", 6)?.pick, 3);
    eq("序号越界判为失败", parsePick('{"pick":9}', 6), null);
    eq("序号为 0 判为失败(我们是 1-based)", parsePick('{"pick":0}', 6), null);
    eq("不是 JSON 判为失败", parsePick("我觉得第三张好", 6), null);
    eq("空字符串判为失败", parsePick("", 6), null);
    eq("rejected 缺失时给空数组", parsePick('{"pick":2}', 6)?.rejected?.length, 0);
  }
}

/* ═════════════ 第二部分 · 接线(静态断言) ═════════════ */

const idx = source("src/index.ts");
/* 判据只许取代码, 不许取散文 —— 本波在注释里【原样抄了旧写法】留档,
 * 不剥注释的话「旧写法没复活」那几条必然假红。(W2442 栽过反向的一次。) */
const code = idx.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

ok("index.ts 导入了 cover-pick", /from "\.\/cover-pick"/.test(code));
ok("四处旧写法收敛到一个函数", /async function promoteCoverFromFrames\(/.test(code));

/* 旧写法的三个指纹, 一个都不许留在代码里 */
ok("不再有 plateUrls[0] 升格", !/cover_image=\$2[\s\S]{0,160}plateUrls\[0\]/.test(code), "plateUrls[0] 还在当封面");
ok("不再有 plates[0] 升格", !/cover_image = \$2[\s\S]{0,200}plates\[0\]\]\)\)/.test(code), "plates[0] 还在当封面");
ok("不再有「取第一帧」的 SQL",
  !/asset_type='slideshow_frame'\s*\n?\s*ORDER BY created_at LIMIT 1/.test(code),
  "ORDER BY created_at LIMIT 1 还在");

const nCalls = (code.match(/promoteCoverFromFrames\(/g) || []).length;
ok("四处站点都改过来了(1 处定义 + 4 处调用)", nCalls >= 5, `只找到 ${nCalls} 处`);

/* 版本铁律: 自动路径只在封面为空时写; 模型那一步必须 compare-and-swap */
ok("自动升格仍只在封面为空时写(版本铁律)",
  /COALESCE\(NULLIF\(cover_image,''\),''\)=''/.test(code));
ok("模型改选带 compare-and-swap(不冲掉期间别人设的封面)",
  /WHERE id=\$1::uuid AND cover_image=\$3/.test(code));
ok("模型那一步是异步的, 不拖慢出图", /void upgradeCoverByVision\(/.test(code));

/* 带图必须钉死在【实测看得见图】的那两格。
 *
 * 这几条是本波最该守住的: 第一版我照「Anthropic Messages 格式应该支持图」把图接在了
 * kie(Claude)通道上, 没验就差点上线。2026-12-06 在 api-vm 上真调才发现它对任何
 * image block 一律 Internal error(url/base64 × webp/jpeg 四种全试过), 而同一时刻
 * 纯文字完全正常。接错通道的后果不是报错 —— 是模型【看不到图却照样答】。 */
ok("callLlm 新增了 images 字段", /images\?: string\[\];/.test(code));
ok("OpenAI 兼容那一支认图(kie_gemini 走它)",
  /oaMessages\[mi\] = \{[\s\S]{0,220}type: "image_url"/.test(code));
ok("Responses 那一支认图(kie_gpt 兜底)",
  /rsInput\[mi\] = \{[\s\S]{0,220}type: "input_image"/.test(code));
ok("Responses 的文字块用 input_text(和 chat 格式不同名, 混用会被静默忽略)",
  /type: "input_text"/.test(code));
ok("不再把图接到 KIE 的 Claude 通道(实测看不了图)",
  !/kieMessages\[mi\] = \{/.test(code), "kie(Claude) 那一支又被接上图了");

const cp = source("src/cover-pick.ts");
/* 同样要剥注释: cover-pick 的文件头【特意写了】「第一版手写了 VP8/VP8L 解析, 那是造轮子」,
 * 不剥的话下面那条「没手写解析」会被自己的悔过书判成红。 */
const cpCode = cp.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
ok("视觉通道只认实测通过的那两格",
  /const VISION_PREFER = \["kie_gemini", "kie_gpt"\];/.test(cpCode),
  "VISION_PREFER 被改了 —— 改之前请先在 api-vm 上真调一次");
ok("挑封面和体检两处都用 VISION_PREFER",
  (cpCode.match(/prefer: VISION_PREFER,/g) || []).length === 2);
ok("看不了图的那两格没被加回视觉链",
  !/VISION_PREFER = \[[^\]]*"(kie|anthropic)"/.test(cpCode),
  "kie(Claude) 或 anthropic 又进了视觉链 —— 它们看不到图却会照样答");

/* 第 3 层只许报告 */
ok("有体检端点", /\/api\/admin\/cover-audit/.test(code));
ok("体检默认只扫置顶那批", /scope \|\| "pinned"/.test(code));
ok("体检认 admin_pinned_at", /admin_pinned_at IS NOT NULL/.test(code));
ok("体检串行跑(平台铁律: 不要几路并发)",
  /for \(const w of rows\.rows\) \{[\s\S]{0,200}await coverAuditFit/.test(code));
/* 「端点里没有 UPDATE」必须精确切出【这一个 handler】。
 * 第一版我用了「从 cover-audit 起 2600 字符」这种窗口 —— 它一路读进了下一个端点
 * (regen-cover, 那里本来就有 UPDATE), 于是报了假红。
 * 窗口式断言在一个 7 万行的文件里就是这样骗人的: 切到下一个 app.post 为止。 */
{
  const s = code.indexOf('app.post("/api/admin/cover-audit"');
  const e = s >= 0 ? code.indexOf("app.post(", s + 20) : -1;
  const body = s >= 0 ? code.slice(s, e > s ? e : undefined) : "";
  ok("切得出体检端点的函数体", body.length > 200, `切出 ${body.length} 字符`);
  ok("体检不改任何东西(它的函数体里没有 UPDATE)",
    body.length > 200 && !/UPDATE\s+user_works|UPDATE\s+work_assets/.test(body),
    "体检端点里出现了 UPDATE");
}

/* 重挑端点默认 dry-run —— 别一调就改库 */
ok("有重挑端点", /\/api\/admin\/repick-cover\//.test(code));
ok("重挑默认 dry-run", /\?\.apply === true/.test(code));

/* 不许重复造轮子: 尺寸交给 sharp, 模块自己不解文件头 */
ok("尺寸用 sharp, 不手写文件头解析",
  /sharp\(buf\)\.metadata\(\)/.test(code) && !/VP8L|readUInt16LE|readUInt32BE/.test(cpCode),
  "cover-pick 里还留着手写的图片头解析");

/* ═════════════ 汇总 —— 必须打印【清单 N / 实际 M】 ═════════════ */

const total = pass + red.length;
console.log(`${CAL ? "【校准 · 读 git HEAD】" : "【W2447 回归】"} 断言 ${total} 条 · 绿 ${pass} · 红 ${red.length}`);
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
