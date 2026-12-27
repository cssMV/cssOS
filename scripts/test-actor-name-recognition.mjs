#!/usr/bin/env node
/* W2494 回归 —— 写歌时按名字认演员: 只认已公开的; 日常词不误认; 该认的照样认。
 * 用法: node scripts/test-actor-name-recognition.mjs   (需要先 npm ci) */
import { readFileSync } from "node:fs";
import ts from "typescript";

let fail = 0;
const ok = (n, c, d = "") => { console.log((c ? "✅ " : "❌ ") + n + (c ? "" : "  → " + d)); if (!c) fail++; };

const js = ts.transpileModule(readFileSync("src/actor-name-match.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
}).outputText;
const m = { exports: {} };
new Function("module", "exports", js)(m, m.exports);
const { recognizableActorNames, matchActorName } = m.exports;

const lex = (actors) => actors
  .flatMap((a) => recognizableActorNames(a).map((name) => ({ id: a.id, name })))
  .sort((x, y) => y.name.length - x.name.length);
const L = lex([
  { id: "libai", name_zh: "李白", name_en: "Li Bai" },
  { id: "daji", name_zh: "妲己", name_en: "Daji" },
  { id: "bangja", name_zh: "房子", name_en: "Bangja", name_native: "방자" },
  { id: "viola", name_zh: "薇奥拉", name_en: "Viola" },
  { id: "io", name_zh: "伊俄", name_en: "Io", name_native: "Ἰώ" },
  { id: "shijin", name_zh: "史进", name_en: "Shi Jin" },
  { id: "roland", name_zh: "罗兰", name_en: "Roland" },
  { id: "yudhi", name_zh: "坚战", name_en: "Yudhishthira" },
  { id: "washington", name_zh: "华盛顿", name_en: "George Washington" },
  { id: "one", name_zh: "舜", name_en: "Shun of Yu" },
  { id: "var1", name_zh: "苏轼", name_variants: ["苏东坡", "明月"] },
  { id: "var2", name_zh: "唐伯虎", name_variants: "唐寅、清风" },
]);
const id = (t) => matchActorName(L, t)?.id ?? null;

for (const [t, want] of [
  ["李白 · 将进酒", "libai"], ["Li Bai under the moon", "libai"], ["妲己 · 千年狐", "daji"],
  ["Bangja's errand", "bangja"], ["薇奥拉的信", "viola"], ["Shi Jin of the Nine Dragons", "shijin"],
  ["Yudhishthira at dice", "yudhi"], ["George Washington crosses", "washington"],
  ["苏东坡赏月", "var1"], ["唐寅画扇", "var2"],
]) ok(`该认: ${t}`, id(t) === want, String(id(t)));

for (const t of [
  "海边的房子", "历史进程", "紫罗兰花开", "攻坚战", "华盛顿的樱花", "明月几时有", "清风徐来",
  "solo viola and piano", "Roland TR-808 drums", "io ti amo", "Li Bailey", "尧舜禹",
]) ok(`不误认: ${t}`, id(t) === null, String(id(t)));

/* 接线: 查询必须只取公开演员, 且真的用了上面这两个函数。 */
const src = readFileSync("src/index.ts", "utf8");
const at = src.indexOf("async function __loadActorVoiceLexicon");
const body = src.slice(at, src.indexOf("async function cssosApplyActorVoiceLinkage", at));
ok("词表只取公开演员", at > 0 && /AND visibility = 'public'/.test(body));
ok("词表走 recognizableActorNames", body.includes("recognizableActorNames(a)"));
ok("匹配走 matchActorName", body.includes("matchActorName(await __loadActorVoiceLexicon(), hay)"));

/* 隐藏演员不从这些接口露出来。 */
const route = (sig) => { const i = src.indexOf(sig); return i < 0 ? "" : src.slice(i, src.indexOf("\napp.", i + sig.length)); };
const count = (s, x) => s.split(x).length - 1;
const gates = route('app.get("/api/civilizations/gates"');
ok("文明列表: 封面和人数都只算公开演员", count(gates, "FROM digital_actors") === 2 && count(gates, "AND visibility = 'public'") === 2);
for (const [n, sig, reads] of [["提问", 'app.post("/api/actors/:id/ask"', 2], ["说话", 'app.post("/api/actors/:id/say"', 1],
  ["收藏", 'app.post("/api/actors/:id/wendao/save"', 1], ["分享", 'app.post("/api/actors/:id/wendao/share"', 1], ["上传片段", 'app.post("/api/actors/:id/wendao/clip"', 1]]) {
  const b = route(sig);
  ok(`${n}: 每次读演员后都查是否隐藏`, count(b, "FROM digital_actors") === reads && count(b, "await actorHiddenFromViewer(req,") === reads);
}

console.log(fail ? `\n❌ ${fail} 项失败` : "\n✅ 全部通过");
process.exit(fail ? 1 : 0);
