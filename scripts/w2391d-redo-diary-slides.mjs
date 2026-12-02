#!/usr/bin/env node
/* CSSOS_WAVE_2391d 20261202 — 《The Diary of an Old》(078cb56e) 两张【把提示词画进画面】的幻灯重做。
 *
 * Jing 2026-12-02 明确「Yes」(W2086 铁律要求的那一声)。
 *
 * ── 这两张是怎么来的 ────────────────────────────────────────────────────────
 * 它们不是 W2391b 修好的那条路产出的。W2391b 的根治(deriveVisualBrief)只落在
 * `enqueueSlideshowPoolGeneration` 上; 这个作品的幻灯来自【另一条】
 * `generateCoverPoolForWork`(meta.source = "cover-pool-pipeline"), 那条到今天仍是:
 *
 *     basePrompt = [title, style, lyrics_preview.slice(0,200)].join(" — ")
 *
 * 画面上印出来的那一串 "The Diary a Old — post-punk as a haif, half remembered dream —
 * [Vesse 1] I sit abandoned on the cold brownstone stair…" 连破折号都对得上, 逐字就是它。
 * **同一个病, 第二个调用点。**(代码侧的修法另报 Jing, 不在这一波的授权范围内。)
 *
 * ── 为什么不直接调那个 admin 端点 ───────────────────────────────────────────
 * `/api/admin/works/:id/cover-pool` 会先
 *     DELETE FROM work_assets WHERE work_id=$1 AND asset_type='slideshow_frame'
 * 把【整池】删掉重来 —— 这一作品 4 张里有 2 张是干净的, 调它等于连干净的一起删,
 * 直接违反「完整的只增版本, 不覆盖」与「多出来的版本一律不删」。
 * 所以这里只做【换掉那两张】, 旧行一张不删。
 *
 * ── 落盘与命名 ─────────────────────────────────────────────────────────────
 * 写进平台自己的稳定目录 /srv/cssos/artifacts/mv-fallback/, 文件名用【内容哈希】
 * (命名铁律 · Jing 2026-09-11: 固定名=重新生成必然原地覆盖; 哈希名想覆盖也覆盖不了)。
 * 厂商临时地址(tempfile.aiquickdraw.com, 24h 过期)绝不入库 —— 那正是本作品 idx 0 已经
 * 404 的原因。
 *
 * 用法(在 api-vm 上跑):
 *   node w2391d-redo-diary-slides.mjs            # 干跑: 只出图, 不写库, 打印本地文件
 *   node w2391d-redo-diary-slides.mjs --apply    # 出图 + 落盘(库仍由人工 SQL 换, 见输出)
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const APPLY = process.argv.includes("--apply");
const OUT_DIR = "/srv/cssos/artifacts/mv-fallback";
const PUBLIC_BASE = "https://cssstudio.app/artifacts/mv-fallback";

/* 逐字取自 src/index.ts 的同名常量 —— 平台已有的东西不另造一份(「不许重复造轮子」)。
 * 改这里之前先去那边 diff, 别手敲近似值(W1983 的教训)。 */
const CINEMA_FRAMING =
  "widescreen 21:9 cinematic composition, subject framed for panoramic cinema scope, " +
  "environment visible on both sides, horizontal letterbox bars absent, " +
  "cinemascope widescreen aspect ratio, " +
  "COMPOSITION: full-body or wide medium shot with generous negative space, " +
  "never a tight face close-up, never a cropped or partial head, " +
  "subject occupies at most one third of the frame width and is placed off-center " +
  "on a rule-of-thirds line, the remaining two thirds carry meaningful environment, " +
  "clear foreground / midground / background depth layers. " +
  "ART DIRECTION: painterly cinematic still with intentional art direction — " +
  "motivated directional lighting, deliberate restrained color palette, " +
  "atmospheric depth (haze, light shafts, weather), film-grade tonal contrast, " +
  "the composition of a poster or a gallery print rather than a snapshot";
const PHONE_FRAMING =
  "phone fullscreen device-fit portrait composition, " +
  "fills device screen edge-to-edge without letterboxing";
const CLEAN_FRAME_POSITIVE =
  "every part of the image is the scene itself: the corners and the outermost edges carry only more " +
  "of the same scene, which runs full-bleed and continues past all four edges of the frame; " +
  "the surface is untitled and unmarked, with nothing written, printed, captioned, stamped or drawn " +
  "anywhere upon it (no text, no watermark)";

/* ── 视觉简报 ───────────────────────────────────────────────────────────────
 * deriveVisualBrief() 做的那一步, 在这里由人做了一次: 把标题/曲风/歌词**读懂**之后
 * 写成纯视觉英文, 原文一个字不进提示词。
 * 这首歌的主角是【一台被遗弃的老打字机】("the QWERTY teeth wait for fingers long gone"),
 * 不是人 —— 原来那两张画的都是人脸, 本来就跑题了。 */
const JOBS = [
  {
    idx: 3,
    orientation: "landscape",
    replaces: "ba7603b8-a611-4e43-8f02-c1a32eff5782",
    w: 2520, h: 1080,
    brief:
      "An abandoned vintage manual typewriter left on the cold weathered stone steps of an old " +
      "city row house, damp late-autumn afternoon, wet fallen leaves gathered around its base, " +
      "its inked ribbon slack and dried, the emptied street receding behind it under flat grey " +
      "light, muted desaturated palette of slate blue, rust and faded ochre, quiet and unvisited",
  },
  {
    idx: 2,
    orientation: "portrait",
    replaces: "06d6a09c-5c62-41e5-9a8a-1b54a6e8dee6",
    w: 1170, h: 2532,
    brief:
      "A vintage manual typewriter standing alone on the stone stoop of an old brownstone at blue " +
      "hour, seen from street level, wet pavement mirroring a single streetlamp, thin autumn mist, " +
      "a faint highlight along its round keys, nobody present for a long way in any direction, " +
      "the softness of a half-remembered dream, muted post-punk palette",
  },
];

/* KIE 图像链 —— 逐字跟 src/index.ts 的 KIE_IMAGE_GEN_MODELS 走, 顺序也一样。
 * ideogram/v3 与 google/imagen4-fast 已在 W2391b 被踢出(文字渲染型), 这里同样没有。 */
const CHAIN = [
  { model: "gpt-image-2-text-to-image", widest: "21:9" },
  { model: "grok-imagine/text-to-image", widest: "16:9" },
  { model: "nano-banana-2-1", widest: "21:9" },
];

function kieAspect(w, h) {
  const r = w / Math.max(1, h);
  if (r >= 2.2) return "21:9";
  if (r > 1.25) return "16:9";
  if (r < 0.8) return "9:16";
  return "1:1";
}

function readKey() {
  const txt = fs.readFileSync("/etc/cssos.env", "utf8");
  const m = txt.match(/^KIE_API_KEY=(.*)$/m);
  if (!m) throw new Error("KIE_API_KEY not found in /etc/cssos.env");
  return m[1].trim().replace(/^["']|["']$/g, "");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callKie(key, model, input) {
  const cr = await fetch("https://api.kie.ai/api/v1/jobs/createTask", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model, input }),
  });
  const cj = await cr.json().catch(() => ({}));
  /* KIE 一律回 HTTP 200, 真状态在体里的 code —— 余额耗尽是 200+402。 */
  if (cj?.code && cj.code !== 200) return { ok: false, error: `create code=${cj.code} ${cj.msg || ""}` };
  const taskId = cj?.data?.taskId;
  if (!taskId) return { ok: false, error: `no taskId: ${JSON.stringify(cj).slice(0, 200)}` };
  for (let i = 0; i < 150; i++) {
    await sleep(2000);
    const pr = await fetch(
      `https://api.kie.ai/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`,
      { headers: { Authorization: `Bearer ${key}` } },
    );
    const pj = await pr.json().catch(() => ({}));
    const st = String(pj?.data?.state || "");
    if (st === "success") {
      let rj = pj?.data?.resultJson;
      if (typeof rj === "string") { try { rj = JSON.parse(rj); } catch { rj = null; } }
      const urls = rj?.resultUrls || rj?.result_urls || [];
      if (urls.length) return { ok: true, url: String(urls[0]) };
      return { ok: false, error: `success but no url: ${JSON.stringify(rj).slice(0, 200)}` };
    }
    if (st === "fail" || st === "failed") {
      return { ok: false, error: String(pj?.data?.failMsg || "fail") };
    }
  }
  return { ok: false, error: "timeout" };
}

async function genOne(key, job) {
  const ar = kieAspect(job.w, job.h);
  const wantsWide = /^(21:9|32:9)$/.test(ar);
  const prompt = [
    job.brief,
    job.orientation === "landscape" ? CINEMA_FRAMING : PHONE_FRAMING,
    CLEAN_FRAME_POSITIVE,
  ].join(". ");
  for (const spec of CHAIN) {
    const input = { prompt: prompt.slice(0, 5000) };
    input.aspect_ratio = wantsWide && spec.widest ? spec.widest : ar;
    process.stdout.write(`  [idx ${job.idx}] ${spec.model} ar=${input.aspect_ratio} … `);
    const r = await callKie(key, spec.model, input);
    if (r.ok) { console.log("ok"); return { ...r, model: spec.model }; }
    console.log(`失败: ${String(r.error).slice(0, 120)}`);
    if (/insufficient|402|credit/i.test(String(r.error))) break;
  }
  return { ok: false, error: "whole chain failed" };
}

async function main() {
  const key = readKey();
  const results = [];
  for (const job of JOBS) {
    console.log(`\n── idx ${job.idx} (${job.orientation}, 替换 ${job.replaces}) ──`);
    const g = await genOne(key, job);
    if (!g.ok) { console.log(`  ✗ ${g.error}`); results.push({ job, ok: false }); continue; }
    const resp = await fetch(g.url);
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 4096) { console.log(`  ✗ 字节太少 (${buf.length})`); results.push({ job, ok: false }); continue; }
    /* 命名铁律: 内容哈希。跳过 a1/a2 那种固定名。 */
    const sha = crypto.createHash("sha1").update(buf).digest("hex").slice(0, 24);
    const ext = buf.slice(0, 4).toString("hex") === "89504e47" ? "png"
      : buf.slice(0, 2).toString("hex") === "ffd8" ? "jpg" : "webp";
    const name = `cov-${sha}.${ext}`;
    const dest = path.join(OUT_DIR, name);
    if (APPLY) {
      if (fs.existsSync(dest)) console.log(`  · 目标已存在, 字节相同, 幂等跳过写入`);
      else { fs.writeFileSync(dest, buf); fs.chmodSync(dest, 0o644); }
    }
    const url = `${PUBLIC_BASE}/${name}`;
    console.log(`  ✓ ${buf.length} 字节 · ${g.model} · ${APPLY ? dest : "(干跑, 未写)"}`);
    console.log(`    ${url}`);
    results.push({ job, ok: true, url, model: g.model, bytes: buf.length });
  }

  console.log("\n────────── 库里怎么换(新行先进, 旧行只改 asset_type, 一个字节都不删) ──────────");
  for (const r of results) {
    if (!r.ok) continue;
    const tag = crypto.randomBytes(5).toString("hex");
    console.log(`
INSERT INTO work_assets (work_id, asset_type, url, meta) VALUES
  ('078cb56e-c3f9-4eda-930f-4ed3373df196', 'slideshow_frame', '${r.url}',
   '{"idx": ${r.job.idx}, "source": "cover-pool-pipeline", "orientation": "${r.job.orientation}",
     "model": "${r.model}", "w2391d": true, "replaces": "${r.job.replaces}"}'::jsonb);
UPDATE work_assets SET asset_type='retired_slideshow_frame_w2391d_${tag}',
  meta = meta || jsonb_build_object(
    'retired_at', now()::text, 'retired_from', 'slideshow_frame', 'retired_w2391d', true,
    'retired_reason', 'prompt text painted into the plate (title/style/lyrics via generateCoverPoolForWork)',
    'restore_sql', 'UPDATE work_assets SET asset_type=''slideshow_frame'' WHERE id=''${r.job.replaces}'';')
  WHERE id='${r.job.replaces}';`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
