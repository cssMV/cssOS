// W2554 — 文明 → 母语: 前后端两份表必须给出同一答案, 每个语言码都要有英文名, 第十一批标签都要有母语和英文显示名。
// 可选参数: 标签清单(一行一个) [旧版前端表] —— 用库里真实标签核对, 并确认原来有映射的没有被改动。
import fs from "node:fs";
import vm from "node:vm";
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
let fail = 0;
const ok = (c, m) => { if (!c) fail++; console.log((c ? "✅ " : "❌ ") + m); };
const boot = (code) => {
  const w = { console, document: { documentElement: { lang: "en" } }, navigator: { language: "en" } };
  w.globalThis = w; vm.runInNewContext(code, w); return w;
};
const front = boot(read("public/app.civ-language-map.js"));
const src = read("src/index.ts");
const literal = (head, open, close) => {
  const i = src.indexOf(" = " + open, src.indexOf(head)) + 3;
  return vm.runInNewContext("(" + src.slice(i, src.indexOf("\n" + close + ";", i) + 2) + ")");
};
const table = literal("const CIV_LANGUAGE_ENTRIES", "[", "]");
const names = literal("const CIV_LANG_DISPLAY", "{", "}");
const back = (s) => { const l = s.toLowerCase(); for (const e of table) for (const k of e.match) if (l.includes(k.toLowerCase())) return e.lang; return ""; };

ok(table.length > 400, `后端表 ${table.length} 条`);
const noName = [...new Set(table.map((e) => e.lang))].filter((l) => !names[l]);
ok(!noName.length, "每个母语代码都有英文名 " + noName.join(" "));
const keys = table.flatMap((e) => e.match);
const diff = keys.filter((k) => back(k) !== front.civToLanguageModule(k));
ok(!diff.length, `前后端一致(${keys.length} 个关键词) ` + diff.join(" "));

const want = { "吉库尤": "ki", "威尔士": "cy", "泰米尔": "ta", "加泰罗尼亚": "ca", "埃维": "ee", "加拿大·克里": "cr", "加拿大": "en",
  "印尼·巴厘": "ban", "印尼爪哇": "id", "缅甸·掸": "shn", "缅甸": "my", "南苏丹·努尔": "nus", "苏丹": "ar", "日本都市": "ja",
  "尼泊尔·廓尔喀": "ne", "藏族/尼泊尔文明": "bo", "中华文明·契丹": "zh" };
for (const [k, v] of Object.entries(want)) ok(back(k) === v, `${k} → ${v}` + (back(k) === v ? "" : ` 实得 ${back(k)}`));

if (process.argv[2]) {
  const labels = fs.readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean);
  const miss = labels.filter((l) => !back(l)), two = labels.filter((l) => back(l) !== front.civToLanguageModule(l));
  console.log(`库内 ${labels.length} 个标签, 仍无母语 ${miss.length}: ${miss.join(" ")}`);
  ok(!two.length, "库内标签前后端一致 " + two.join(" "));
  const zh = labels.filter((l) => /[\u4e00-\u9fff]/.test(front.civDisplayName(l, "en")));
  console.log(`英文界面仍显示中文 ${zh.length}: ${zh.join(" ")}`);
  if (process.argv[3]) {
    const old = boot(fs.readFileSync(process.argv[3], "utf8"));
    const chg = labels.filter((l) => old.civToLanguageModule(l) && old.civToLanguageModule(l) !== back(l));
    const add = labels.filter((l) => !old.civToLanguageModule(l) && back(l));
    console.log(`新补 ${add.length}: ${add.map((l) => l + "=" + back(l)).join(" ")}`);
    console.log(`改变 ${chg.length}: ${chg.map((l) => `${l} ${old.civToLanguageModule(l)}→${back(l)}`).join(" | ")}`);
    const nm = labels.filter((l) => old.civDisplayName(l, "en") !== front.civDisplayName(l, "en") && !/[\u4e00-\u9fff]/.test(old.civDisplayName(l, "en")));
    console.log(`英文名改变 ${nm.length}: ${nm.map((l) => `${l}: ${old.civDisplayName(l, "en")} → ${front.civDisplayName(l, "en")}`).join(" | ")}`);
  }
}
process.exit(fail ? 1 : 0);
