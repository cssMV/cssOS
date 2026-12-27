#!/usr/bin/env node
/* W2493 回归 —— 演员卡显示「文明-《作品》」; 非中文界面不露中文; 笼统词不当作品名。
 * 只查前端与迁移; 列表接口是否返回 source_work 不在这里查。 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
let fail = 0;
const ok = (n, c, d) => { console.log((c ? "✅ " : "❌ ") + n + (c ? "" : "  → " + d)); if (!c) fail++; };
const eq = (n, got, want) => ok(n, got === want, JSON.stringify(got));
let loc = "zh";
const ctx = { CSSOS_I18N: { getCurrentLocale: () => loc }, tr: (s) => s };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(readFileSync("public/app.actor-work-titles.js", "utf8"), ctx);
vm.runInContext(readFileSync("public/app.civ-meta-i18n.js", "utf8"), ctx);
const line = (civilization, source_work) => ctx.cssosActorOriginLine({ civilization, source_work }, ctx.cssosCivDisplay);

eq("Jing 的例子", line("中华神话", "《西游记》"), "中华文明-《西游记》");
eq("中文·带作者的出处只取书名", line("中华文明", "元·王实甫《西厢记》"), "中华文明-《西厢记》");
eq("中文·笼统词不显示", line("中华神话", "Mythology"), "中华神话");
eq("中文·没有出处", line("中华文明", null), "中华文明");
loc = "en";
const en = line("中华神话", "《西游记》");
ok("英文·有英文书名", en.endsWith(" - Journey to the West"), en);
ok("英文·不露中文", !/[\u4e00-\u9fff]/.test(en), en);
ok("英文·没登记英文名的书不露中文", !/《|未/.test(line("中华文明", "《未登记之书》")), line("中华文明", "《未登记之书》"));
eq("没有文明也没有作品 → 空(调用方显示 Original)", line("", ""), "");
loc = "ja";
ok("日文走 tr(), 不露中文书名", !line("中华文明", "《红楼梦》").includes("《"), "");
ok("搜索中英文都能搜", /红楼梦 Dream of the Red Chamber/.test(ctx.cssosActorWorkSearchText({ source_work: "《红楼梦》" })), "");

const sql = readFileSync("migrations/131_actor_source_work_titles.sql", "utf8");
const rows = [...sql.matchAll(/^\s+\('(act-[^']+)', '(《[^》]+》)'\)/gm)];
ok("补录行数 = 300, 且一人一行", rows.length === 300 && new Set(rows.map((r) => r[1])).size === 300, rows.length);
ok("补录的每部作品都有英文名", rows.every((r) => /[a-zA-Z]{2}/.test(ctx.cssosActorWorkSearchText({ source_work: r[2] }))), "");
ok("不覆盖已有书名", /NOT LIKE '%《%'/.test(sql), "");
const g = readFileSync("public/app.actor-gallery.js", "utf8");
ok("卡片与展开头都接上了", (g.match(/originLine\(a\)/g) || []).length >= 4, "");
const h = readFileSync("public/index.html", "utf8");
const i = h.indexOf("app.actor-work-titles.js"), j = h.indexOf("app.actor-gallery.js");
ok("index.html 里先于画廊加载", i > 0 && j > 0 && i < j, `${i} ${j}`);
process.exit(fail ? 1 : 0);
