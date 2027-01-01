#!/usr/bin/env node
/**
 * CSSOS_WAVE_2483 — 从【已有的成片】抽帧补幻灯池。零厂商成本。
 *
 * 【为什么要有这个脚本】全库 2418 部里 1174 部(48.6%)一张 slideshow_frame 都没有,
 *   于是列表里永远只能显示那一张固定封面 —— Jing 看到的「每次都一样」就是它。
 *   轮换代码本身是好的(服务端 ORDER BY random() LIMIT 15 + 客户端洗牌 + ticker),
 *   缺的不是逻辑, 是素材。
 *
 * 【和 backfill-slideshow-pools.mjs 的区别 —— 别搞混】
 *   那个脚本调内部 admin 端点触发 AI 生成 → 花钱。
 *   这个脚本从作品【自己已经渲染好的 MV】里抽帧 → 只花我们自己的 CPU。
 *   约 530 部手里有 final_mv / canonical_mv, 它们走这条免费路;
 *   剩下约 600 部连视频都没有, 那才需要生成, 按 W2086 必须先问 Jing。
 *
 * 【三条铁律的落点】
 *   · 内容哈希命名(sld-<sha1(bytes)[:24]>.webp)—— 不同内容必然不同地址,
 *     想覆盖也覆盖不了; 相同内容写回同一地址, 幂等无副作用。
 *   · 纯新增, 不覆盖: 只处理【零帧】的作品, 且 INSERT 带 NOT EXISTS 去重。
 *     一个字节都不删, 一行都不 UPDATE。
 *   · 串行为主(默认并发 2): 这是本机 CPU + 自家 CDN, 不压厂商队列,
 *     但也不把 api-vm 的 CPU 吃光 —— 它同时在服务线上。
 *
 * 【为什么用 -ss 在 -i 之前】放在前面是 input seek, ffmpeg 对远程 mp4 发
 *   HTTP Range 只取需要的那几块; 放在后面是 output seek, 会从头解码整片。
 *   530 部 × 整片解码 = 几十 GB 流量 + 几小时 CPU, 那是另一个数量级。
 *
 * 用法(在 api-vm 上跑):
 *   node scripts/backfill-slides-from-mv.mjs                 # 干跑, 只列清单
 *   node scripts/backfill-slides-from-mv.mjs --run           # 真做
 *   node scripts/backfill-slides-from-mv.mjs --run --limit 5 # 先试 5 部
 *
 * 可断点续跑: 每次都重新查「零帧」的作品, 做过的自然不再出现。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";

const exec = promisify(execFile);

const DB_URL = process.env.DATABASE_URL;
if (!DB_URL) { console.error("DATABASE_URL not set"); process.exit(1); }

const RUN         = process.argv.includes("--run");
const LIMIT       = Number((process.argv.find((a) => a.startsWith("--limit=")) || "").split("=")[1] || 0)
                 || Number(process.argv[process.argv.indexOf("--limit") + 1]) || 0;
const FRAMES      = Number(process.env.SLIDES_PER_WORK || 8);
const CONCURRENCY = Number(process.env.SLIDES_CONCURRENCY || 2);
/* 落在 mv-fallback: 这是【已经验证对外可服务】的那个目录(Node 静态挂载,
 * 24,992 个文件, 在 releases 之外, 部署不会删)。另起 mv-slides 的第一版线上
 * 直接 404 —— nginx 只有 `location ^~ /artifacts/mv/`, 接不住新目录。
 * 文件名是内容哈希 sld-<sha>.webp, 与封面的 cover-bf-* / audio-* 不会撞。 */
const OUT_DIR     = process.env.SLIDES_DIR || "/srv/cssos/artifacts/mv-fallback";
const PUBLIC_BASE = process.env.CSSOS_PUBLIC_BASE || "https://cssstudio.app";

const pool = new pg.Pool({ connectionString: DB_URL });

/* 选片: 零幻灯帧 + 非真视频 + 手里确实有一条成片可抽。
 * final_mv 优先于 canonical_mv —— final 是最终交付的那一版。 */
const SELECT_SQL = `
  SELECT w.id, w.title,
         COALESCE(fm.url, cm.url) AS video_url,
         CASE WHEN fm.url IS NOT NULL THEN 'final_mv' ELSE 'canonical_mv' END AS src_kind
    FROM user_works w
    LEFT JOIN LATERAL (SELECT url FROM work_assets
                        WHERE work_id = w.id AND asset_type = 'final_mv'
                          AND url IS NOT NULL AND url <> '' LIMIT 1) fm ON true
    LEFT JOIN LATERAL (SELECT url FROM work_assets
                        WHERE work_id = w.id AND asset_type = 'canonical_mv'
                          AND url IS NOT NULL AND url <> '' LIMIT 1) cm ON true
   WHERE NOT w.is_real_video_mv
     AND COALESCE(fm.url, cm.url) IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM work_assets a
                      WHERE a.work_id = w.id AND a.asset_type = 'slideshow_frame')
   ORDER BY w.created_at DESC
   ${LIMIT > 0 ? `LIMIT ${LIMIT}` : ""}`;

/* 幂等新增。NOT EXISTS 按 (work_id, url) 去重 —— 内容哈希命名下,
 * 同一帧重跑会算出同一个 url, 于是第二次就是 no-op。 */
const INSERT_SQL = `
  INSERT INTO work_assets (work_id, asset_type, url, meta)
  SELECT $1::uuid, 'slideshow_frame', $2, $3::jsonb
   WHERE NOT EXISTS (SELECT 1 FROM work_assets WHERE work_id = $1::uuid AND url = $2)
  RETURNING 1`;

async function videoDuration(url) {
  const { stdout } = await exec("ffprobe", [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "format=duration", "-of", "csv=p=0", url,
  ], { timeout: 90_000, maxBuffer: 1 << 20 });
  const d = parseFloat(String(stdout).trim());
  return Number.isFinite(d) && d > 0 ? d : 0;
}

async function grabFrame(url, atSec) {
  /* -ss 在 -i 之前 = input seek(Range 请求, 只取需要的块)。
   * 输出到 stdout 走管道, 不落中间文件。 */
  const { stdout } = await exec("ffmpeg", [
    "-nostdin", "-v", "error",
    "-ss", atSec.toFixed(3),
    "-i", url,
    "-frames:v", "1",
    "-vf", "scale='min(1280,iw)':-2",
    "-q:v", "4",
    "-f", "image2", "-vcodec", "mjpeg",
    "pipe:1",
  ], { timeout: 120_000, maxBuffer: 24 << 20, encoding: "buffer" });
  return stdout;
}

async function toWebp(buf) {
  try {
    const sharp = (await import("sharp")).default;
    return { bytes: await sharp(buf, { failOn: "none" }).webp({ quality: 82 }).toBuffer(), ext: "webp" };
  } catch (_e) {
    return { bytes: buf, ext: "jpg" };  // sharp 不在就存 jpg, 不是错误
  }
}

/* W2483b — 片源有两种形态, 第一版只认了一种。
 *
 *   ① 绝对 URL (https://…/final_mv.mp4) .... ffprobe/ffmpeg 直接吃, 支持 Range
 *   ② 相对 R2 asset key (works/run_…/final_mv.mp4) .. 不是 URL, 原样喂给 ffprobe
 *      就是「量不到时长」—— 第一轮 26 个失败【全部】是这一种, 一个坏片都没有。
 *
 * ② 只能经 /api/work-assets/blob?asset_key= 取(sanitizeWorkAssetKey + fetchBucketObject)。
 * 那个端点是 res.end(buffer) —— 【不支持 Range】, 所以 -ss 的 input seek 退化成
 * 「每抽一帧整片下载一次」= 8 次。于是这里反过来: 整片落一个临时文件, 本地抽完再删。
 * 一次下载 vs 八次, 而且本地 seek 比 HTTP seek 快得多。
 *
 * 走 127.0.0.1:3000 而不是公网域名: 同机直连, 不过 nginx、不出网、不吃 CDN 缓存。 */
const NODE_ORIGIN = process.env.CSSOS_NODE_ORIGIN || "http://127.0.0.1:3000";

async function materialize(videoUrl) {
  const raw = String(videoUrl || "").trim();
  if (/^https?:\/\//i.test(raw)) return { path: raw, cleanup: () => {} };

  const api = `${NODE_ORIGIN}/api/work-assets/blob?asset_key=${encodeURIComponent(raw)}`;
  const resp = await fetch(api);
  if (!resp.ok) throw new Error(`blob ${resp.status} ${raw}`);
  const bytes = Buffer.from(await resp.arrayBuffer());
  if (bytes.length < 4096) throw new Error(`blob too small (${bytes.length}B) ${raw}`);

  const tmp = path.join(
    process.env.TMPDIR || "/tmp",
    `w2483-${crypto.randomBytes(8).toString("hex")}.mp4`,
  );
  fs.writeFileSync(tmp, bytes, { mode: 0o600 });
  return { path: tmp, cleanup: () => { try { fs.unlinkSync(tmp); } catch (_e) {} } };
}

async function doWork(row) {
  const out = { id: row.id, title: (row.title || "").slice(0, 28), src: row.src_kind, added: 0, skipped: 0 };

  let media;
  try { media = await materialize(row.video_url); }
  catch (e) { out.error = `取不到片源: ${String(e.message || e).slice(0, 80)}`; return out; }

  try {
    return await extractFrom(row, media.path, out);
  } finally {
    media.cleanup();
  }
}

async function extractFrom(row, mediaPath, out) {
  const dur = await videoDuration(mediaPath);
  if (!dur) { out.error = "量不到时长"; return out; }

  /* 掐头去尾各 6%: 片头常是黑场/标题卡, 片尾常是淡出 —— 都不适合当封面。
   * 余下区间等分取 FRAMES 个点。 */
  const a = dur * 0.06, b = dur * 0.94;
  const points = Array.from({ length: FRAMES }, (_, i) => a + ((b - a) * (i + 0.5)) / FRAMES);

  for (const t of points) {
    let jpg;
    try { jpg = await grabFrame(mediaPath, t); }
    catch (e) { out.skipped++; continue; }
    if (!jpg || jpg.length < 2048) { out.skipped++; continue; }

    const { bytes, ext } = await toWebp(jpg);
    const sha = crypto.createHash("sha1").update(bytes).digest("hex").slice(0, 24);
    const fname = `sld-${sha}.${ext}`;
    const fpath = path.join(OUT_DIR, fname);
    const url = `${PUBLIC_BASE}/artifacts/mv-fallback/${fname}`;

    if (!RUN) { out.added++; continue; }

    if (!fs.existsSync(fpath)) {
      fs.mkdirSync(OUT_DIR, { recursive: true });
      fs.writeFileSync(fpath, bytes, { mode: 0o644 });
    }
    const meta = JSON.stringify({ derived_from: "mv_frame_extract_w2483", src: row.src_kind, at_sec: Number(t.toFixed(2)) });
    const r = await pool.query(INSERT_SQL, [row.id, url, meta]);
    if (r.rowCount) out.added++; else out.skipped++;
  }
  return out;
}

async function mapWithLimit(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      try { results[i] = await fn(items[i]); }
      catch (e) { results[i] = { id: items[i].id, error: String(e?.message || e).slice(0, 90) }; }
      const r = results[i];
      console.log(
        `  [${String(i + 1).padStart(4)}/${items.length}] ${r.error ? "✗" : "✓"} ` +
        `+${r.added ?? 0} 帧  ${r.error ? r.error : (r.src || "")}  ${r.title || r.id}`,
      );
    }
  }
  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}

const { rows } = await pool.query(SELECT_SQL);
console.log(`${RUN ? "🎬 真做" : "🔍 干跑"} — ${rows.length} 部作品可从成片抽帧 (每部 ${FRAMES} 帧, 并发 ${CONCURRENCY})`);
if (!rows.length) { await pool.end(); process.exit(0); }

const t0 = Date.now();
const res = await mapWithLimit(rows, CONCURRENCY, doWork);
const ok = res.filter((r) => !r.error);
const totalFrames = ok.reduce((s, r) => s + (r.added || 0), 0);
console.log(
  `\n════ ${RUN ? "完成" : "干跑完成"} ════\n` +
  `  作品 ${ok.length}/${rows.length} 成功, 失败 ${res.length - ok.length}\n` +
  `  新增帧 ${totalFrames}\n` +
  `  用时 ${((Date.now() - t0) / 1000 / 60).toFixed(1)} 分钟`,
);
await pool.end();
