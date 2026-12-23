#!/usr/bin/env node
/* 批量生成演员封面(在 api-vm 上跑)。默认干跑, 加 --apply 才花积分。
 *   node actor-covers-batch.mjs --cands batch7-candidates.json --looks batch7-looks-w1.psv \
 *        --log /srv/cssos/shared/ops-keep/covers-batch7.jsonl --cap 1500 [--limit 5] [--apply]
 * · 上限跨多次运行累计: 每建一个任务就先记账(失败也算), 账 + 下一张 > cap 即停。
 *   同一批的所有组必须用同一个 --log, 否则上限各算各的。
 * · 任务号先落盘再轮询; 中断后重跑会接着取原任务, 不会重复付钱。
 * · 不自动换模型: 单价不同, 换了账就不准。 串行。 */
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i < 0 ? d : process.argv[i + 1]; };
const APPLY = process.argv.includes("--apply");
const CAP = Number(arg("cap", "0")), LIMIT = Number(arg("limit", "9999")), PRICE = Number(arg("price", "3"));
const LOG = arg("log", ""), OUT = "/srv/cssos/artifacts/mv-fallback", RESERVE = 500;
const MODEL = "gpt-image-2-text-to-image", API = "https://api.kie.ai/api/v1";
if (!(CAP > 0) || !(PRICE > 0) || !(LIMIT > 0) || !LOG) throw new Error("--cap / --price / --limit / --log 有误或缺失");
const cands = new Map(JSON.parse(fs.readFileSync(arg("cands"), "utf8")).map((c) => [c.actor_id, c]));
const jobs = fs.readFileSync(arg("looks"), "utf8").split("\n").filter(Boolean).map((l) => {
  const i = l.indexOf("|"), id = "act-ext-" + l.slice(0, i), c = cands.get(id);
  if (!c) throw new Error("名单里没有 " + id);
  if (c.needs_jing_decision) throw new Error("待 Jing 决定, 不能生成 " + id);
  // 中国人物沿用原句; 外国人物不能穿成中式
  const dress = c.civilization.startsWith("中华") ? "Chinese clothing" : "clothing true to the character's own culture and period";
  return { id, name: c.name_zh, prompt:
    `Cinematic photorealistic character portrait, waist-up, facing the camera with a direct gaze: ${l.slice(i + 1)}. ` +
    "Exactly one person. Original face and costume design based only on the period and the character, " +
    "not resembling any real person, actor, film, television, painting or illustration. Historically plausible " +
    `${dress}, natural skin texture, soft directional light, shallow depth of field, muted rich colours. ` +
    "Fully clothed, dignified. Full-bleed scene, no text, no writing, no watermark, no border." };
});
const rows = fs.existsSync(LOG) ? fs.readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const put = (r) => { const x = { t: new Date().toISOString(), ...r }; rows.push(x); fs.appendFileSync(LOG, JSON.stringify(x) + "\n"); };
const spent = () => rows.filter((r) => r.ev === "task").reduce((s, r) => s + r.credits, 0);
const done = (id) => rows.some((r) => r.ev === "ok" && r.id === id);
const pending = (id) => { const t = rows.filter((r) => r.ev === "task" && r.id === id).at(-1);
  return t && !rows.some((r) => r.ev === "fail" && r.task === t.task) ? t.task : null; };
const todo = jobs.filter((j) => !done(j.id)).slice(0, LIMIT);
console.log(`共 ${jobs.length} · 待做 ${todo.length} · 已记账 ${spent()} / 上限 ${CAP}`);
if (!APPLY) { console.log(`干跑: 预计再花 ${todo.filter((j) => !pending(j.id)).length * PRICE}\n示例: ${todo[0]?.prompt ?? "无"}`); process.exit(0); }
const m = fs.readFileSync("/etc/cssos.env", "utf8").match(/^KIE_API_KEY=(.*)$/m);
if (!m) throw new Error("/etc/cssos.env 里没有 KIE_API_KEY");
const H = { Authorization: "Bearer " + m[1].trim().replace(/^["']|["']$/g, ""), "content-type": "application/json" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (u, o = {}) => (await fetch(API + u, { ...o, headers: H, signal: AbortSignal.timeout(30000) })).json();
let bad = 0;
for (const j of todo) {
  let task = pending(j.id);
  if (!task) {
    if (spent() + PRICE > CAP) { console.log("到积分上限, 停"); break; }
    const b = await call("/chat/credit"), bal = Number(b?.data?.credits ?? b?.data ?? NaN);
    if (b?.code !== 200 || !(bal >= RESERVE + PRICE)) { console.log("余额读不到或低于留底 " + RESERVE + ", 停"); break; }
    let c; // 建任务请求若超时, 不知道扣没扣: 按扣了记账并停下, 不自动重发
    try { c = await call("/jobs/createTask", { method: "POST", body: JSON.stringify({ model: MODEL, input: { prompt: j.prompt, aspect_ratio: "1:1" } }) }); }
    catch (e) { put({ ev: "task", id: j.id, task: "unknown-" + Date.now(), credits: PRICE }); put({ ev: "fail", id: j.id, task: rows.at(-1).task, error: "建任务结果不明: " + e.message }); break; }
    task = c?.data?.taskId;
    if (!task) { console.log(`✗ ${j.name}: ${c?.code} ${c?.msg}`); if (++bad >= 3 || c?.code === 402) break; continue; }
    put({ ev: "task", id: j.id, task, credits: PRICE, balance_before: bal });
  }
  let url = null, err = null;
  for (let i = 0; i < 100 && !url && !err; i++) {
    await sleep(3000);
    const p = await call("/jobs/recordInfo?taskId=" + encodeURIComponent(task)).catch(() => null), s = p?.data?.state;
    if (s === "success") { try { url = JSON.parse(p.data.resultJson).resultUrls[0]; } catch { err = "成功但没有图片地址"; } }
    else if (s === "fail" || s === "failed") err = String(p.data.failMsg || "fail");
  }
  if (err) { put({ ev: "fail", id: j.id, task, error: err }); console.log(`✗ ${j.name}: ${err}`); if (++bad >= 3) { console.log("累计失败 3 次, 停"); break; } continue; }
  if (!url) { console.log(`… ${j.name}: 5 分钟没出图, 停; 重跑会接着取这张`); break; }
  const r = await fetch(url, { signal: AbortSignal.timeout(60000) }), buf = Buffer.from(await r.arrayBuffer());
  const hex = buf.subarray(0, 4).toString("hex"), ext = hex === "89504e47" ? "png" : hex.startsWith("ffd8") ? "jpg" : hex === "52494646" ? "webp" : "";
  if (!r.ok || !ext || buf.length < 4096) { console.log(`… ${j.name}: 下载的不是图片, 停; 重跑会接着取这张`); break; }
  const file = `cov-${crypto.createHash("sha1").update(buf).digest("hex").slice(0, 24)}.${ext}`, dest = path.join(OUT, file);
  if (!fs.existsSync(dest)) fs.writeFileSync(dest, buf, { mode: 0o644 });
  put({ ev: "ok", id: j.id, name: j.name, task, file, bytes: buf.length }); console.log(`✓ ${j.name} ${file} · 累计 ${spent()}`);
}
console.log(`结束 · 完成 ${jobs.filter((j) => done(j.id)).length}/${jobs.length} · 记账 ${spent()} / ${CAP}`);
