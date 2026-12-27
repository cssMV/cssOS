// W2540 — 情绪字幕: 文字用自己文明的字体; 关键词大、虚词小。
import fs from "node:fs";
import vm from "node:vm";
const src = fs.readFileSync(new URL("../public/app.civ-emotion-fonts.js", import.meta.url), "utf8");
let fail = 0, pass = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "✅ " : "❌ ") + m); };
function boot(work, playing) {
  const loaded = new Set();
  const w = { console, Date, Math, document: { getElementById: () => ({ currentSrc: "a" }), querySelector: () => null },
    cssosAssetCoord: () => ({ lang: playing || "" }), currentWatchPreviewWork: work,
    civToLanguageModule: (c) => ({ "日本": "ja", "中华": "zh", "波斯": "fa", "德意志": "de" })[c] || "",
    cssosEnsureFontLoaded: (f) => loaded.add(f), cssosPickFontForChar: () => "POOL", matchMedia: () => ({ matches: false }), innerWidth: 1400 };
  w.globalThis = w; vm.runInNewContext(src, w); w.loaded = loaded; return w;
}
const fams = (w, t, n = 300) => new Set(Array.from({ length: n }, () => w.cssosPickEmotionFont(t)));
const only = (w, t, list) => { const f = [...fams(w, t)]; return f.length > 0 && f.every((x) => list.some((l) => x.includes(l))); };
ok(only(boot({ civilization: "日本" }), "時", ["Yuji", "Dela", "Potta", "Reggae"]), "日本作品的汉字 → 日文字体");
ok(only(boot({ civilization: "中华" }), "時", ["Ma Shan", "Long Cang", "Zhi Mang", "ZCOOL", "Liu Jian"]), "中华作品的汉字 → 中文书法字体");
ok(only(boot({ civilization: "日本" }, "zh"), "時", ["Ma Shan", "Long Cang", "Zhi Mang", "ZCOOL", "Liu Jian"]), "日本作品切到中文轨 → 跟着正在唱的语言走");
ok(only(boot({ civilization: "日本" }, "orig"), "時", ["Yuji", "Dela", "Potta", "Reggae"]), "轨语言是占位标记 → 退回文明");
ok(only(boot({ civilization: "波斯" }), "عشق", ["Lalezar", "Gulzar", "Mirza"]), "波斯 → 波斯体, 不是通用阿拉伯体");
ok(only(boot({}), "ความรัก", ["Charmonman", "Itim", "Chonburi", "Sriracha"]), "没有文明信息也按文字本身选(泰文)");
const de = fams(boot({ civilization: "德意志" }), "Freude");
ok(de.has("POOL") && [...de].some((f) => f.includes("Unifraktur")), "德语 → 哥特体与原来的花体池混用");
ok([...fams(boot({}, "pl"), "miłość")].join() === "POOL", "没有传统字体的拉丁语言 → 照旧");
const S = (work, lang, t, prev) => boot(work, lang).cssosIsSmallWord(t, prev);
ok("The Lord of the Rings".split(" ").map((x) => S({}, "en", x) ? "s" : "B").join("") === "sBssB", "The Lord of the Rings → 小大小小大");
ok(!S({}, "en", "not") && !S({}, "zh", "不"), "否定词不缩");
ok(S({}, "de", "die") && !S({}, "en", "die"), "die: 德语是冠词, 英语是实词");
ok(S({}, "ja", "の", "桜") && !S({}, "ja", "の", "") && !S({}, "ja", "桜", "の"), "日语助词只在汉字后面才缩");
ok(S({}, "zh", "的") && !S({}, "zh", "月"), "中文「的」小、「月」大");
ok(S({}, "en", "the,"), "带标点也认得");
// 每款字体必须真在 Google Fonts 上: 名单与 --live 联网核对
const names = [...new Set([...src.matchAll(/"([A-Z][A-Za-z0-9 ]+)"/g)].map((m) => m[1]))];
if (process.argv.includes("--live")) {
  const bad = [];
  await Promise.all(names.map(async (n) => { const r = await fetch("https://fonts.googleapis.com/css2?family=" + n.replace(/ /g, "+")); if (!r.ok) bad.push(n + " " + r.status); }));
  ok(!bad.length, "Google Fonts 上 " + names.length + " 款全部可用 " + bad.join(", "));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
