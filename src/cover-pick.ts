/* CSSOS_WAVE_2447 20261206 — 封面怎么挑
 *
 * ── 起因 ────────────────────────────────────────────────────────────────────
 * Jing 2026-12-06:「《白鹤报恩》开头混进了一个丑男, 还把这个丑男当成了封面」
 *                 「《声声慢》开头混进一个红衣丑女, 也是把这个红衣丑女当成封面」
 *                 「为什么整个视频里那么多美好的画面, 你都不用做封面,
 *                   偏偏用这些丑恶的画面做封面呢?」
 *
 * 根因不是审美, 是代码里写死了【第一张】: `plates[0]` / `ORDER BY created_at LIMIT 1`,
 * 四处同一个写法。封面 = 幻灯第一帧 = 开场镜头, 而开场在叙事上几乎必然是「苦」的那一张:
 * 背柴的老汉、愁坐的妇人、受伤的鹤。美好的画面全在后面, 系统一眼都没看过。
 *
 * (反讽: 本仓库从视频抽封面那条路早就写着「抽第 5 秒, 避开常见的黑场起手」——
 *  有人早知道开头靠不住, 但只防了黑场, 没防叙事, 而且只防了视频那一条路。)
 *
 * ── 为什么光换个位置救不了 ──────────────────────────────────────────────────
 * 2026-12-06 退役的七张里有三张的毛病【与位置无关】:
 *   · 《声声慢》(李清照, 宋朝)里一张现代女孩站在公路上
 *   · 同一部里一个现代浓妆网红脸 + 红上衣出现四次
 *   · 《白鹤报恩》(雪夜日本民间故事)里一张现代男人的脸, 青绿影棚光, 像别的电影剧照
 * 换成「取第 3 张」只会换一张错的。这是【画面不属于这个故事】, 不是【位置挑错了】。
 *
 * ── 于是三层 ────────────────────────────────────────────────────────────────
 *   第 1 层 pickCoverByRule     规则, 零成本, 永不失败 —— 不取第一张, 偏好 21:9, 取中段
 *   第 2 层 pickCoverByVision   让模型在全部帧里挑, 判据第一条是【合不合这个年代/这个故事】
 *   第 3 层 auditCoverFit       存量体检: 这一张到底属不属于这部作品(只报告, 不改)
 *
 * 第 2/3 层的第一条判据就是【文明智能联动】在画面上的延伸 —— 宪法里那六个人物
 * 讲的本来就是这件事, 过去只管了歌词语言, 没管画面。
 *
 * ── 本模块不碰数据库, 不 import index.ts ────────────────────────────────────
 * LLM 调用由调用方注入(CallLlm), 否则和 index.ts 循环依赖。
 */

/* 能看图的 provider —— 2026-12-06 在 api-vm 上逐个真调出来的, 不是查文档猜的。
 *
 *   kie_gemini  /gemini-4-carbon-openai/v1/chat/completions  image_url
 *               ✅ 认对了图, 非流式回 461 字节干净 JSON, 一次 0.20 credits
 *   kie_gpt     /codex/v1/responses                          input_image
 *               ✅ 认对了图, 但走 SSE, 同一问题回了 12KB 要自己聚合
 *   kie(Claude) /claude/v1/messages                          image block
 *               ❌ url / base64 × webp / jpeg 四种组合全部 "Internal error";
 *                  同一时刻同一把 key 的纯文字请求完全正常 → 不是余额也不是鉴权
 *
 * 顺序照这个实测结果排: 干净便宜的在前, SSE 那个兜底。
 * **别把 "kie" 或 "anthropic" 加回来** —— 前者看不了图, 后者在本平台是故意不充值的死号;
 * 加回去的后果不是报错, 是模型【看不到图却照样答】, 等于拿瞎猜冒充审核。
 * (第一版我就是照着「Messages 格式应该支持图」写的, 没验, 差点上线。) */
const VISION_PREFER = ["kie_gemini", "kie_gpt"];

/** 一帧幻灯。createdAt 只用来定「哪张是开场」, 没有就按数组顺序。 */
export type Frame = { id?: string; url: string; createdAt?: string | Date | null };

/** 作品的身份 —— 第 2/3 层判「合不合」全靠它。 */
export type WorkCtx = {
  title?: string | null;
  civilization?: string | null;
  era?: string | null;
  /** 主角/人物, 有就给, 没有就算 */
  who?: string | null;
};

export type Pick = {
  url: string | null;
  /** 为什么挑它 —— 一定要能说出来, 不然下次又变成黑盒 */
  why: string;
  /** 实际参与挑选的候选数 */
  considered: number;
};

export type VisionPick = Pick & {
  /** 模型判定【不属于这个故事】的帧, 连理由 —— 这是体检的副产品, 白拿的 */
  rejected: Array<{ url: string; why: string }>;
  /** 模型没回话 / 解析失败时为 true, 此时 url 来自第 1 层兜底 */
  fellBackToRule: boolean;
};

/** 调用方注入的 LLM 入口(index.ts 的 callLlm)。images 走 W2447 新增的那个可选字段。 */
export type CallLlm = (req: {
  messages: Array<{ role: string; content: string }>;
  images?: string[];
  max_tokens?: number;
  temperature?: number;
  prefer?: string[];
  prefer_model?: Record<string, string>;
  timeout_ms?: number;
}) => Promise<{ ok: boolean; content: string; error?: string; provider?: string; model?: string }>;

/* ───────────────────────── 第 1 层 · 规则 ───────────────────────── */

/** 画幅铁律: 21:9 = 2.3333。越接近越好; 竖图(<1)最差。 */
const TARGET_AR = 21 / 9;

export type Sized = Frame & { width?: number | null; height?: number | null };

/**
 * 第 1 层。纯函数, 不联网, 永不抛错。
 *
 * 规则(按顺序):
 *   1. 没有帧 → null(调用方该保留原封面, 别写空)
 *   2. 只有一帧 → 就它(总比没有封面好)
 *   3. 两帧以上 → 【去掉开场那一张】, 在剩下的里挑:
 *        a. 有尺寸信息时, 只在「横图」里挑(接近 21:9 优先); 全是竖图才用竖图
 *        b. 取中段 —— 故事的中间通常是戏肉, 开头是「苦」, 结尾常是空镜/字幕板
 *
 * 为什么是「去掉第一张」而不是「取第 5 秒」: 幻灯不是视频, 没有秒。
 * 为什么不取最后一张: 结尾帧经常是淡出/空景, 同样不适合当门面。
 */
export function pickCoverByRule(frames: Sized[]): Pick {
  const list = (frames || []).filter((f) => f && typeof f.url === "string" && f.url.trim());
  const only = list[0];
  if (!only) return { url: null, why: "没有在役幻灯", considered: 0 };
  if (list.length === 1) {
    return { url: only.url, why: "只有一帧, 别无选择", considered: 1 };
  }

  const ordered = sortByOpening(list);
  const afterOpening = ordered.slice(1);           // ← 整条规则的核心: 开场那一张出局

  // 有尺寸就优先横图(画幅铁律: 生成侧一律 21:9, 竖图多半是另一条路混进来的)
  const landscape = afterOpening.filter((f) => aspect(f) !== null && (aspect(f) as number) >= 1);
  const pool = landscape.length ? landscape : afterOpening;
  const poolNote = landscape.length && landscape.length !== afterOpening.length
    ? `(${afterOpening.length - landscape.length} 张竖图已让位)` : "";

  // 池子里先按「离 21:9 多远」分档, 同档再取中段。
  // 不直接取最接近 21:9 的那一张, 是因为生成侧本来就全是 21:9 —— 那样等于按浮点噪声排序。
  const best = pool.slice().sort((a, b) => arDistance(a) - arDistance(b));
  const head = best[0];
  if (!head) return { url: only.url, why: "候选被筛空, 退回第一帧", considered: list.length };
  const bestD = arDistance(head);
  const tier = pool.filter((f) => Math.abs(arDistance(f) - bestD) < 0.05);
  const chosen = tier[Math.floor((tier.length - 1) / 2)] ?? head;

  return {
    url: chosen.url,
    why: `共 ${list.length} 帧, 去掉开场后在 ${pool.length} 张里取中段${poolNote}`,
    considered: list.length,
  };
}

/** 开场 = createdAt 最早的那一张; 都没有 createdAt 就按数组顺序。 */
function sortByOpening(list: Sized[]): Sized[] {
  const hasTime = list.some((f) => f.createdAt);
  if (!hasTime) return list.slice();
  return list.slice().sort((a, b) => ts(a.createdAt) - ts(b.createdAt));
}
function ts(v: string | Date | null | undefined): number {
  if (!v) return Number.MAX_SAFE_INTEGER;   // 没时间的排最后, 不让它冒充开场
  const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
  return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
}
function aspect(f: Sized): number | null {
  const w = Number(f.width || 0), h = Number(f.height || 0);
  if (!(w > 0 && h > 0)) return null;
  return w / h;
}
/** 离 21:9 多远。没有尺寸时给一个中性值, 让它既不占优也不吃亏。 */
function arDistance(f: Sized): number {
  const a = aspect(f);
  if (a === null) return 0.5;
  return Math.abs(a - TARGET_AR) / TARGET_AR;
}

/* ──────────────────── 尺寸探针(best-effort, 失败就当不知道) ──────────────────── */

/** 从字节解宽高。生产由 index.ts 注入 sharp —— 本模块【刻意不自己解头】。
 *
 * 第一版我手写了 WebP(VP8/VP8L/VP8X) + JPEG SOF + PNG IHDR 的解析, 六十行。
 * 那正是平台铁律说的重复造轮子: `sharp` 早就在依赖里, 久经考验, 一行就够,
 * 而手写的 VP8 位序错了也不会报错 —— 只会悄悄把横图当成竖图, 挑错封面。 */
export type SizeFromBuffer = (buf: Buffer) => Promise<{ width: number; height: number } | null>;

/**
 * 只取图片开头几 KB 解出宽高 —— 为的是第 1 层的「偏好横图」。失败一律 null, 绝不抛。
 *
 * 为什么不整张下载: 一部作品十几帧, 每张几百 KB, 挑个封面不值当。
 * 为什么不信 meta: 库里绝大多数 slideshow_frame 的 meta 只有 derived_from, 没有尺寸。
 */
export async function probeImageSize(
  url: string,
  sizeFromBuffer: SizeFromBuffer,
  opts?: { fetchImpl?: typeof fetch; timeoutMs?: number; bytes?: number },
): Promise<{ width: number; height: number } | null> {
  const f = opts?.fetchImpl || fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts?.timeoutMs ?? 6000);
  try {
    const n = opts?.bytes ?? 32767;
    const r = await f(url, { headers: { Range: `bytes=0-${n}` }, signal: ctl.signal });
    if (!r.ok && r.status !== 206) return null;
    return await sizeFromBuffer(Buffer.from(await r.arrayBuffer()));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 给一批帧补上尺寸(并发受限, 失败的那张保持 undefined —— 第 1 层对未知尺寸是中性的)。 */
export async function withSizes(
  frames: Frame[],
  sizeFromBuffer: SizeFromBuffer,
  opts?: { concurrency?: number; fetchImpl?: typeof fetch },
): Promise<Sized[]> {
  const out: Sized[] = frames.map((f) => ({ ...f }));
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      const item = out[i];
      if (!item) return;
      const s = await probeImageSize(item.url, sizeFromBuffer,
        opts?.fetchImpl ? { fetchImpl: opts.fetchImpl } : {});
      if (s) { item.width = s.width; item.height = s.height; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(opts?.concurrency ?? 4, out.length) }, worker));
  return out;
}

/* ───────────────────────── 第 2 层 · 让模型挑 ───────────────────────── */

/** 描述作品身份的一句话。三处(挑封面/体检/日志)共用, 免得各写各的。 */
export function describeWork(ctx: WorkCtx): string {
  const bits: string[] = [];
  if (ctx.title) bits.push(`《${ctx.title}》`);
  if (ctx.civilization) bits.push(`文明/地域: ${ctx.civilization}`);
  if (ctx.era) bits.push(`年代: ${ctx.era}`);
  if (ctx.who) bits.push(`主角: ${ctx.who}`);
  return bits.join(" · ") || "(这部作品没有填身份信息)";
}

/* 判据刻意【正面描述】, 不写「不要 XX」。
 * W2391/W2391b 的教训: 否定式约束在图像/视觉链上基本无效, 模型会把禁止项当成关键词。
 * 见 memory: generation-constraints-must-be-per-shot-and-positive。 */
const PICK_SYSTEM =
  "You are the art director choosing the single cover image for a music work. " +
  "You will be shown every available frame, in order, numbered from 1. " +
  "Judge in this priority order:\n" +
  "  (1) BELONGING — the frame must depict the same world as the work: the same era, the same " +
  "culture, the same characters, the same setting. Clothing, architecture, objects, hairstyle, " +
  "lighting style and props all have to be consistent with the work described below. A frame that " +
  "shows a modern road, a modern studio portrait, contemporary make-up or a person who does not " +
  "belong to this story fails this test no matter how pretty it is.\n" +
  "  (2) COMPOSITION — a clear main subject, complete framing, good light, something a viewer would " +
  "want to click.\n" +
  "  (3) SHAPE — a wide cinematic frame (about 21:9) is preferred over a tall one.\n" +
  "Prefer a frame from the middle of the story over the very first one: an opening shot is usually " +
  "the 'before' state (hardship, grief, a wound) and makes a poor cover.\n" +
  "Answer with STRICT JSON only, no prose, no code fence:\n" +
  '{"pick": <number>, "why": "<one short sentence, Chinese>", ' +
  '"rejected": [{"n": <number>, "why": "<why it does not belong, Chinese, one short clause>"}]}\n' +
  "Put in `rejected` ONLY the frames that fail test (1) — belonging. Leave it empty if they all belong.";

/**
 * 第 2 层。模型在全部帧里挑一张, 并顺带说出哪些帧【不属于这个故事】。
 *
 * 失败一律回落到第 1 层(fellBackToRule=true), 绝不抛错、绝不返回空 ——
 * 挑封面这件事不允许因为模型抽风就没有结果。
 */
export async function pickCoverByVision(
  ctx: WorkCtx,
  frames: Sized[],
  callLlm: CallLlm,
  opts?: { maxFrames?: number; timeoutMs?: number },
): Promise<VisionPick> {
  const rule = pickCoverByRule(frames);
  const list = (frames || []).filter((f) => f && f.url).slice(0, opts?.maxFrames ?? 20);
  if (list.length < 2) {
    return { ...rule, rejected: [], fellBackToRule: true };
  }

  const ordered = sortByOpening(list);
  const manifest = ordered
    .map((f, i) => `${i + 1}. ${shapeOf(f)}`)
    .join("\n");

  let res: Awaited<ReturnType<CallLlm>>;
  try {
    res = await callLlm({
      messages: [
        { role: "system", content: PICK_SYSTEM },
        {
          role: "user",
          content:
            `作品: ${describeWork(ctx)}\n\n` +
            `共 ${ordered.length} 帧, 按故事顺序给出(第 1 张是开场):\n${manifest}\n\n` +
            `挑出最适合做封面的一张。`,
        },
      ],
      images: ordered.map((f) => f.url),
      max_tokens: 900,
      temperature: 0.2,
      // 见本文件末尾 VISION_PREFER 的实测记录 —— 能看图的只有这两格。
      prefer: VISION_PREFER,
      timeout_ms: opts?.timeoutMs ?? 90_000,
    });
  } catch (e) {
    return { ...rule, why: rule.why + ` (模型挑选抛错, 回落规则: ${short(e)})`, rejected: [], fellBackToRule: true };
  }

  if (!res.ok || !res.content) {
    return { ...rule, why: rule.why + ` (模型挑选失败, 回落规则: ${String(res.error || "").slice(0, 80)})`, rejected: [], fellBackToRule: true };
  }

  const parsed = parsePick(res.content, ordered.length);
  if (!parsed) {
    return { ...rule, why: rule.why + " (模型回了无法解析的内容, 回落规则)", rejected: [], fellBackToRule: true };
  }

  const picked = ordered[parsed.pick - 1];
  if (!picked) return { ...rule, why: rule.why + " (模型给的序号越界, 回落规则)", rejected: [], fellBackToRule: true };

  const rejected: Array<{ url: string; why: string }> = [];
  for (const r of parsed.rejected) {
    const f = ordered[r.n - 1];
    if (f) rejected.push({ url: f.url, why: r.why });
  }
  return {
    url: picked.url,
    why: parsed.why || "模型挑选",
    considered: ordered.length,
    rejected,
    fellBackToRule: false,
  };
}

function shapeOf(f: Sized): string {
  const a = aspect(f);
  if (a === null) return "(尺寸未知)";
  return `${f.width}×${f.height} ${a >= 1 ? "横" : "竖"}`;
}
function short(e: unknown): string {
  return String((e as Error)?.message || e).slice(0, 80);
}

/** 从模型回的文本里抠 JSON。导出以便单测 —— 这类解析最容易悄悄坏掉。 */
export function parsePick(
  text: string,
  n: number,
): { pick: number; why: string; rejected: Array<{ n: number; why: string }> } | null {
  const raw = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  // 模型偶尔在 JSON 前后带一句话 —— 取第一个 { 到最后一个 }
  const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let obj: any;
  try { obj = JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
  const pick = Number(obj?.pick);
  if (!Number.isInteger(pick) || pick < 1 || pick > n) return null;
  const rejected = Array.isArray(obj?.rejected)
    ? obj.rejected
        .map((r: any) => ({ n: Number(r?.n), why: String(r?.why || "").slice(0, 160) }))
        .filter((r: any) => Number.isInteger(r.n))
    : [];
  return { pick, why: String(obj?.why || "").slice(0, 200), rejected };
}

/* ───────────────────────── 第 3 层 · 存量体检 ───────────────────────── */

export type FitVerdict = "fits" | "mismatch" | "unsure";

const AUDIT_SYSTEM =
  "You are checking whether ONE image belongs to ONE music work. You are NOT judging whether it is " +
  "pretty. The only question is: does this image depict the same world as the work — the same era, " +
  "the same culture, the same kind of people, the same setting? Clothing, architecture, objects, " +
  "hairstyle, vehicles, signage and lighting style are the evidence.\n" +
  "Examples of a mismatch: a modern paved road or car in an ancient-dynasty work; a contemporary " +
  "studio headshot in a folk tale; present-day make-up and clothing on a historical figure; text or " +
  "UI painted into the plate.\n" +
  "Answer with STRICT JSON only, no prose, no code fence:\n" +
  '{"verdict": "fits" | "mismatch" | "unsure", "why": "<one short sentence, Chinese>"}';

/**
 * 第 3 层。一张图 × 一部作品, 判「属不属于」。
 * **只报告, 不改任何东西** —— 退哪张由 Jing 定(他说过: 不要删, 放在胶囊轨道里让用户选择)。
 * 判不准一律回 "unsure", 不许瞎猜 —— 体检报假阳性比漏报更费人。
 */
export async function auditCoverFit(
  ctx: WorkCtx,
  imageUrl: string,
  callLlm: CallLlm,
  opts?: { timeoutMs?: number },
): Promise<{ verdict: FitVerdict; why: string }> {
  if (!imageUrl) return { verdict: "unsure", why: "这部作品没有封面" };
  try {
    const res = await callLlm({
      messages: [
        { role: "system", content: AUDIT_SYSTEM },
        { role: "user", content: `作品: ${describeWork(ctx)}\n\n这张图属于这部作品吗?` },
      ],
      images: [imageUrl],
      max_tokens: 300,
      temperature: 0,
      prefer: VISION_PREFER,
      timeout_ms: opts?.timeoutMs ?? 60_000,
    });
    if (!res.ok || !res.content) return { verdict: "unsure", why: `模型没回话: ${String(res.error || "").slice(0, 80)}` };
    const raw = res.content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
    if (a < 0 || b <= a) return { verdict: "unsure", why: "模型回了无法解析的内容" };
    const obj = JSON.parse(raw.slice(a, b + 1));
    const v = String(obj?.verdict || "").toLowerCase();
    const verdict: FitVerdict = v === "fits" || v === "mismatch" ? v : "unsure";
    return { verdict, why: String(obj?.why || "").slice(0, 200) };
  } catch (e) {
    return { verdict: "unsure", why: `体检抛错: ${short(e)}` };
  }
}
