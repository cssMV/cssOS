#!/usr/bin/env node
/* W2452 回归 —— 生成入口的画面阶段为什么一次都没成功过。
 *
 * 四头都要判, 缺一头这个测试就没用:
 *   (A) 客户端发的键名 == 后端读的键名。这是真 bug: 后端读 prompt / image_url,
 *       客户端发 prompt_text / prompt_image_url → 恒 400 empty_prompt。
 *   (B) 后端那个闸还在(不是靠删掉 empty_prompt 守卫来"修好"的)。
 *       W861 的空烧闸是保护, 不许为了让测试绿而拆它。
 *   (C) app.mv-pipeline-panel.js 里【没有裸 NUL 字节】。
 *       一个裸 NUL 就让 BSD grep 把整个 612KB 文件当二进制静默跳过 ——
 *       那正是这个 bug 活了这么久、也是我连查四五轮都得出
 *       「全仓库没有任何代码调用 /api/mv/video」这个错误结论的原因。
 *   (D) 两个 ?v= 都 bump 了。只 bump 面板文件不 bump manifest 等于没 bump:
 *       浏览器拿到缓存的旧 manifest, 里面还指着旧的面板 ?v=。
 *
 * CALIBRATE=1 读 git HEAD 的旧版本, 必须【红】。
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CAL = process.env.CALIBRATE === "1";
const SERVER_REL = ["src", "index.ts"].join("/");

/* maxBuffer 必须显式给大 —— 后端那个文件 3.6MB, execSync 默认 1MB 会抛,
 * 被 catch 成空串 → A2/B 那几条在校准里【假红】。
 * 第一版就是这样: 11 绿 / 校准 9 红看着漂亮, 其中 3 条红是我的测试自己坏了,
 * 不是旧代码错了(A2/B 断言的是一个本轮没动过的文件, 校准里本该是绿)。
 * 假红比假绿更阴 —— 它让人以为校准通过了。 */
function read(rel) {
  if (CAL) {
    try {
      return execSync(`git show HEAD:${rel}`, {
        cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024
      });
    } catch (e) {
      console.log(`  ⚠ 读不到 HEAD:${rel} —— ${String(e && e.message).slice(0, 80)}`);
      return "";
    }
  }
  return readFileSync(join(ROOT, rel), "utf8");
}

const PANEL = read("public/app.mv-pipeline-panel.js");
const SERVER = read(SERVER_REL);
const MANIFEST = read("public/app.panel-manifest.js");
const HTML = read("public/index.html");

let pass = 0, fail = 0;
const ok = (cond, label) => {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label}`); }
};

console.log(CAL ? "W2452 回归 (CALIBRATE: 读 git HEAD, 应见红)" : "W2452 回归");

/* _videoBody 那一块的原文 —— 断言只看它, 不看全文件, 否则别处出现同名键会假绿 */
const body = (PANEL.match(/const _videoBody = \{[\s\S]{0,400}?\n      \};/) || [""])[0];

console.log("\n── A · 客户端键名对上后端 ──");
ok(/\bprompt:\s*state\.prompt/.test(body),
   "_videoBody 发 prompt(后端读的就是这个名字)");
ok(/\bimage_url:\s*state\.coverUrl/.test(body),
   "_videoBody 发 image_url(后端读 image_url || cover_url)");
ok(/prompt_image_url:/.test(body) && /prompt_text:/.test(body),
   "旧键名原样保留(别的调用方/旧客户端可能还在看它们)");

console.log("\n── A2 · 后端确实只读这两个名字(断言的前提, 不是假设) ──");
ok(/const prompt = \(String\(\(body as any\)\.prompt \|\| ""\)/.test(SERVER),
   "后端 prompt 来自 body.prompt");
ok(/let imageUrl = String\(\(body as any\)\.image_url \|\| \(body as any\)\.cover_url/.test(SERVER),
   "后端 imageUrl 来自 body.image_url || body.cover_url");
ok(!/\(body as any\)\.prompt_text/.test(SERVER) && !/\(body as any\)\.prompt_image_url/.test(SERVER),
   "后端【不读】prompt_text / prompt_image_url —— 所以光发旧键名必然 400");

console.log("\n── B · W861 空烧闸没被拆掉 ──");
ok(/error: "empty_prompt", hint: "no prompt\/image/.test(SERVER),
   "empty_prompt 守卫仍在(修法是对上键名, 不是拆保护)");

console.log("\n── C · 文件里没有裸 NUL(否则 grep 整个文件都搜不到) ──");
ok(!PANEL.includes("\u0000"),
   "app.mv-pipeline-panel.js 不含裸 NUL 字节");
ok(/\/\^\[\\s\\x00\]\+\//.test(PANEL),
   "那个正则改用 \\x00 转义, 行为不变");

console.log("\n── D · 两个 ?v= 都 bump 了 ──");
ok(/app\.mv-pipeline-panel\.js\?v=20261208-w245\d/.test(MANIFEST),
   "manifest 里面板的 ?v= 已 bump");
ok(/app\.panel-manifest\.js\?v=20261208-w245\d/.test(HTML),
   "index.html 里 manifest 自己的 ?v= 也已 bump(漏这个等于没 bump)");

console.log("\n── E · W2453 右上角 ♪1/♪2 切换器: 两个创建点都堵死 ──");
/* 这颗按钮被"删"过两轮都活了过来, 所以断言必须盯【创建点】, 不是盯"有没有删除代码"。
 * 全平台只有这两处会 createElement 它, 两处都在 app.mv-pipeline-panel.js 里。 */
{
  const creates = [...PANEL.matchAll(/toggle\.id = "watch-take-toggle";/g)].map((m) => m.index);
  ok(creates.length === 2, `createElement 它的地方仍是 2 处(实际 ${creates.length} 处) —— 多了就是又冒出新的复活点`);

  const gate1 = PANEL.indexOf("if (false && watchScreen && state.altAudioUrl)");
  ok(gate1 > -1 && creates[0] > gate1,
     "创建点 1(内联)被 if (false) 闸在前面");

  const injector = PANEL.indexOf("globalThis.__cssosInjectTakeToggle = function(opts)");
  const gate2 = PANEL.indexOf("/* eslint-disable no-unreachable */", injector);
  ok(injector > -1 && gate2 > injector && creates[1] > gate2,
     "创建点 2(注入器重定义)被 return 闸在前面 —— 它原本把 :408 W439 的纯移除器盖掉了");

  ok(/CSSOS_WAVE_439[\s\S]{0,400}?__cssosInjectTakeToggle = function\(\)\s*\{[\s\S]{0,200}?removeChild/.test(PANEL),
     ":408 W439 的纯移除器原样还在(这次没碰它, 只是让它不再被盖掉)");

  ok(/function switchToTake|__cssosWatchTakeSwitcher/.test(PANEL),
     "switchToTake / __cssosWatchTakeSwitcher 保留(键盘 Shift+←/→ 与胶囊条还在用)");
}

console.log(`\n${fail === 0 ? "✅" : "❌"}  ${pass} 绿 / ${fail} 红`);
if (CAL) {
  console.log(fail > 0
    ? "✅ 校准通过: 旧版本确实红, 这些断言不是恒真的。"
    : "❌ 校准失败: 旧版本也全绿 = 断言测了个寂寞, 必须重写。");
  process.exit(fail > 0 ? 0 : 1);
}
process.exit(fail === 0 ? 0 : 1);
