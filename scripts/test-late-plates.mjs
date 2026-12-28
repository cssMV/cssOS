/* W2546 — 晚到的画面也要存进作品。
 * 用面板源码里的 attachLatePlates 原文跑, 不另抄一份。 */
import fs from "node:fs";

const src = fs.readFileSync(new URL("../public/app.mv-pipeline-panel.js", import.meta.url), "utf8");
const server = fs.readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? "✅" : "❌"} ${name}`); };

const a = src.indexOf("function attachLatePlates(run) {");
const b = src.indexOf("async function runCoverStage(", a);
ok("源码里有 attachLatePlates", a > 0 && b > a);
const body = src.slice(a, b);
const make = (postJson) =>
  new Function("postJson", "setTimeout", body + "; return attachLatePlates;")(postJson, (f) => f());

{ // 排在首次存库之后, 且逐个发
  const log = []; let release;
  const run = { workId: "w1", urls: ["a", "b"], chain: new Promise((r) => { release = r; }) };
  const attach = make(async (url, body) => { log.push([url, body.slideshow_frames.join()]); });
  attach(run);
  run.urls.push("c"); attach(run);
  await Promise.resolve();
  ok("首次存库没完就不发", log.length === 0);
  release(); await run.chain;
  ok("存进的是这一首", log.length === 2 && log.every((l) => l[0] === "/api/works/w1/pipeline-assets"));
  ok("最后一次带齐全部画面", log[1][1] === "a,b,c");
}
{ // 失败重试一次; 再失败也不断链
  let n = 0;
  const run = { workId: "w2", urls: ["a"], chain: Promise.resolve() };
  const attach = make(async () => { n++; if (n <= 3) throw new Error("504"); });
  const warn = console.warn; console.warn = () => {};
  attach(run); await run.chain; ok("失败会再试一次", n === 2);
  attach(run); await run.chain; console.warn = warn;
  ok("前一张失败不挡后一张", n === 4);
}
ok("新一首开工前清空画面清单", /state\.coverUrl = null;\s*state\.plateUrls = \[\];/.test(src));
ok("晚到的图凭自己那一跑的作品号补存", src.includes("if (plateRun.workId) attachLatePlates(plateRun);"));
ok("封面池只退役开画之前的画面", server.includes("AND (created_at < $3::timestamptz OR url = ANY($4::text[]))"));
ok("等画面到齐再做幻灯视频", /slideshow_frame' AND wf\.created_at > now\(\) - interval '2 minutes'/.test(server));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
