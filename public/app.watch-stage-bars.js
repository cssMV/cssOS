// app.watch-stage-bars.js
// CSSOS_PHASE2_BORDER_STAGE_ROTATE 20260420 — Jing: render mode now rotates
// through 6 full-perimeter stage bars every 5s instead of averaging.
// CSSOS_PHASE2_BORDER_NOTIF_WAVE 20260420 — Jing: "不要彩虹，要通知面板的
// 随机波动风格". Replaced the 7-stop 360° SMIL rainbow with the exact
// 6-stop seeded-hue palette the notifications panel uses, so the ring
// reads as a few flowing wave-colors instead of a full-spectrum rainbow.
//
// Spec (Phase-2):
//   * 6 pipeline stages share ONE full-perimeter rounded-rect bar:
//     cover → lyrics → music → video → subtitles → compose.
//   * Render mode rotates every ROTATION_MS (5 s). While a stage is
//     active, the bar reflects that stage's live pct (0–100%). When a
//     stage completes, its recorded pct stays at 100, so when the
//     rotation lands on it again the ring shows a closed loop — Jing's
//     "进度条驻留".
//   * Each stage gets its own hue SEED (STAGE_HUE below). The gradient
//     stops are computed as seed + {0, +36, +90, +180, +270, +360} and
//     rewritten on every rotation tick. This matches the notifications
//     panel's .notification-run-bar-fill gradient EXACTLY — same six
//     HSL stops, same hue-math. The only difference is surface (SVG
//     stroke on a rounded rect vs. DOM gradient on a horizontal bar).
//   * Period of the gradient is sized so only a sub-slice of the
//     palette is visible around the ring at any instant — the same
//     "bg-size 200%" trick the notification bar uses to avoid reading
//     as a full rainbow. As the tile translates, different triplets of
//     colors pass through, giving the "随机颜色波动" feel.
//   * Playback mode (video/audio #currentTime) still overrides rotation
//     and tracks time over the full perimeter, closing on `ended`.
//
// Public API (unchanged — app.mv-pipeline-panel.js call sites intact):
//   cssmvStageBarsShow()                    — show + start rotation
//   cssmvStageBarsHide()                    — fade out + stop rotation
//   cssmvStageBarsReset()                   — clear state, back to 0%
//   cssmvStageBarsSetProgress(key, pct)     — render-mode: record per-stage
//                                             progress, repaint if current
//   cssmvStageBarsSetDone(key)              — render-mode: mark stage 100%
//   cssmvStageBarsStageList()               — ordered stage id list

(function initWatchBorderSingleBarModule() {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  // Pipeline stage order. Source of truth lives in app.mv-pipeline-panel.js
  // (STAGE_ORDER); this array MUST stay in sync with it.
  // CSSOS_WAVE_157 20260514 — Jing: pipeline order is
  // 歌词→封面图→音乐→视频→字幕→合成. Lyrics first so the 京典 text
  // seeds the cover prompt, music mood, and subtitle timeline.
  /* CSSOS_WAVE_1875 (Jing:「我们平台根本不需要 Compose —— 歌词/音乐/视频都是分开的,
   * 不像传统的需要烧录在一起」) —— 进度条从 6 段改回 5 段。
   * 只改【展示】: 后端 CSSOS_MV_STAGE_ORDER 里的 compose 保留不动 —— 历史作品的
   * cost_breakdown / 通知主题 / 已存进度记录都带着这个键, 拔掉会让旧数据解析不上。
   * 用户看到的是 5 个胶囊, 库里的历史仍然完整。 */
  /* CSSOS_WAVE_2137 20260922 — cover 从展示清单删掉, 与 MV 面板一致(4 格)。
   * Jing:「删掉 cover 和 compose 这两个步骤, 只需要 4 个步骤就够了。」
   * 我上一轮只改了 MV 面板, 漏了这圈进度环 —— 于是面板显示 4 步、进度环却还在
   * 报「Cover 56%」, 两处自相矛盾。定妆照的进度已由 watchBarKeyForStage 并进 video。
   * 同 W1875 删 compose 的做法: 只改【展示】, 后端阶段顺序一个字不动。 */
  const STAGES = ["lyrics", "music", "video", "subtitles"];
  // Watch panel border-radius. Matches style.css --radius (24px) on
  // desktop. CSSOS_WAVE_297 20260521 — Jing: 全屏 App 里进度环贴边(inset:0)
  // 走 MV 边框, 四角要顺着【设备屏幕圆角】走, 否则直角会被设备圆角裁掉. 现代
  // iPhone 屏幕圆角约 47–55 CSS px; 默认 55, 可用 localStorage.cssos_mv_corner_radius
  // 就地微调到刚好贴合自己机型(在哪用就在哪改).
  const PANEL_RADIUS_PX = 24;
  // CSSOS_WAVE_319 20260521 — Jing: 无法读设备物理圆角(Web 无此 API), 改【按设备
  // 类别】给合理默认: iPhone 40 / iPad 20 / 安卓(手机+平板, 各家不一)统一 20 /
  // 桌面用面板原圆角(24). localStorage.cssos_mv_corner_radius 仍可就地覆写兜底.
  function panelRadiusPx() {
    var isApp = false;
    try { isApp = document.documentElement.classList.contains("cssos-app"); } catch (_e) {}
    if (!isApp) return PANEL_RADIUS_PX; // 桌面/普通浏览器
    // 手动覆写优先(在哪用就在哪改).
    try {
      var v = parseFloat(localStorage.getItem("cssos_mv_corner_radius"));
      if (isFinite(v) && v >= 0 && v <= 200) return v;
    } catch (_e) {}
    try {
      var ua = navigator.userAgent || "";
      // iPadOS 13+ 在 Safari 里伪装成 Macintosh, 用 maxTouchPoints 兜底识别.
      var isIPad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
      if (/Android/i.test(ua)) return 20;      // 安卓(手机/平板)统一 → 同 iPad
      if (isIPad) return 20;                    // iPad
      if (/iPhone|iPod/i.test(ua)) return 40;   // iPhone
      // 兜底: 按屏幕短边判平板/手机.
      var minSide = Math.min(window.innerWidth || 0, window.innerHeight || 0);
      return minSide >= 768 ? 20 : 40;
    } catch (_e) {}
    return 40;
  }
  // CSSOS_WAVE_1186 — Jing「iPhone/App 让进度条和边框重叠」: 把边框进度环用的【设备圆角】
  // 发布成 CSS 变量 --mv-corner-radius, App 端面板 --radius 跟它走(见 style.css), 这样
  // 面板边框圆角 == 边框进度环圆角 → 完全重叠。桌面不受影响(仍用 W1185 的 28)。
  try {
    if (document.documentElement.classList.contains("cssos-app")) {
      document.documentElement.style.setProperty("--mv-corner-radius", panelRadiusPx() + "px");
    }
  } catch (_eR) {}
  // Bar stroke thickness. Jing earlier: "尺寸小一半" — halved from 10 → 5.
  const TRAIL_STROKE_PX = 5;
  /* CSSOS_WAVE_2372 20261123 — 光晕改用【模糊】, 不再叠描边。
   *
   * Jing 看了 W2369/W2371 之后:「四层了? 绝对不对, 我要的是渐变式, 或者说散发式,
   * 而不是一层套一层的。」并排给了两张图: 叠出来的同心硬环(不要) vs 媒体框那种柔光(要)。
   *
   * ## 我前三版都错在同一个地方
   *
   * W2345 孪生一条 → W2369 叠三条 → W2371 想叠十六条。**全是在叠描边。**
   * 描边这个画法天生带一道干净的硬边缘 —— 叠 N 条就是 N 道同心硬边, 叠到十六条也还是
   * 十六道, 只是细一点。Jing 一次比一次准地指出这件事, 而我一次比一次更用力地叠。
   * **「散发」只有一种做法: 模糊。描边做不出来, 加多少条都做不出来。**
   *
   * ## 为什么现在敢用模糊了(W2345 那 80MB 不会回来)
   *
   * W2345 的实测结论是「filter 的离屏面按【元素包围盒】算」—— 当时被模糊的是一个
   * **铺满整个面板**的 <rect>, 所以 1680×1050@dpr2 要 80MB。
   * 包围盒大才是病根, 不是模糊本身。
   * 换成贴着每条边的【细条】之后, 包围盒就只有那条边那么宽;
   * 再进一步, 不透明矩形用 box-shadow **一块离屏面都不开**(逐像素算, 这是 W2345
   * 当时记下的另一条便宜路子, 一直没用上)。
   *
   * 而 box-shadow 正是图2 媒体框那圈用的同一个机制 —— 所以这不是"做个像的",
   * 是**把 W1983 那条声明原样拿过来用**。三层模糊互相重叠出来的是一条连续曲线,
   * 和三条硬描边完全是两回事: 一个没有边, 一个有三道边。
   *
   * ## 数值 = W1983 逐字(CLAUDE.md 媒体框宪法, 锁死)
   *     0 0 14px rgba(…,0.34)   0 0 38px rgba(…,0.22)   0 0 78px rgba(…,0.12)
   * 颜色不写死成绿色: 进度条是流动的彩虹, 取它当前的色相。 */
  /* CSSOS_WAVE_2374 20261123 — 不再「发光」, 改成真·渐变色带。
   *
   * Jing 把想要的(媒体框)和我做的(进度条)放大并排:
   *「看是有区别的…不要代码是可以做到的, 但是实际肉眼效果无法达到。」
   *
   * ## 差别一眼就看出来了: 他那张图里【根本没有亮线】
   *
   * 媒体框那条就是一条【由实渐虚的色带】—— 贴边一侧有色, 往画面里一路淡到透明, 完。
   * 而我做的, 主角是一条又亮又艳的 5px 细线, 光只是它旁边一团脏兮兮的晕。
   * 我一直在给那条线"加光", 而他要的是把那条线变成一条带子。
   *
   * ## 我还把「渐变」这个词理解窄了
   *
   * 「渐变式」在 CSS 里就是 linear-gradient —— 一头有色、一头透明, 天生连续,
   * 没有层、没有边、不开离屏面、不用模糊。我前四版(孪生描边 / 三条 / 十六环 /
   * box-shadow)全在"发光"这条路上绕, **从没用过最直接的那个工具。**
   *
   * ## 现在的做法
   *
   * 每条边 = 一条 BAND_PX 宽的带子, 贴着屏幕边, 背景是
   *     linear-gradient(往画面里, 实 → 半透 → 全透)
   * 长度仍然跟进度走(与描边同一套几何)。清晰的核仍由真描边负责(进度要读得准)。
   * 代价: 一个 linear-gradient 背景, 比 box-shadow 还便宜, 更不用说 filter。 */
  /* CSSOS_WAVE_2375 20261123 — Jing 把要求说死了:
   *「进度条是在从左向右移动, 颜色也在不断随机变化, 我要的是进度条的颜色是
   *  从上到下(不要太长)由实渐虚的色带。」
   *
   * 也就是说: 左右走 + 颜色流动【保持不变】, 变的只有【垂直方向】——
   * 从贴边那头的全实, 到画面那头的全透, 而且【不要太长】。
   *
   * 【实】贴边那头 1.0 —— 原来那条 5px 实心描边的角色, 现在由带子的实端承担,
   *       所以那条描边不再画出来(见下面 .cssmv-trail 的 opacity:0)。
   * 【虚】一路淡到 0, 中间压一站让"实"集中在靠边的一小段。
   * 【不要太长】22px —— 原来试过 46, Jing 看了说太长。 */
  const BAND_PX  = 11;      // 色带宽度(从屏幕边往画面里)。Jing 看过 46 说太长、22 还太高 → 减半到 11
  const BAND_A0  = 1.0;     // 贴边那头: 全实
  const BAND_A1  = 0.34;    // 中段
  /* ⚠ 这三个常量少一个就会【只画出一块实心彩虹】:
   * 构造遮罩字符串时引用到未声明的常量会抛 ReferenceError, 而抛出点恰好在
   * 写完 background-image 之后、写 mask 之前 —— 背景照常上色, 遮罩永远不上。
   * W2375 第一版就是这么挂的(我用两次 replace 改同一行, 第一次把声明整行换成了注释)。
   * 改这里之后, 一定要去真页面上读一次元素的 **内联 style 原文**,
   * 看 mask-image 在不在 —— 只看 computed 的 "none" 分不清是"没写"还是"写了没生效"。 */


  // CSSOS_PHASE2_BORDER_NOTIF_WAVE 20260420 — copy the notifications panel
  // .notification-run-bar-fill gradient exactly. Six HSL stops centered on
  // a per-stage hue SEED. Offsets in percent (matches the notifications
  // CSS: 0%, 22%, 44%, 66%, 88%, 100%).
  const HUE_OFFSETS = [0, 36, 90, 180, 270, 360];
  const STOP_OFFSETS = [0, 0.22, 0.44, 0.66, 0.88, 1.0];
  const STOP_LIGHT = [62, 60, 58, 58, 60, 62];
  const STOP_SATURATION = 92;

  // CSSOS_PHASE2_BORDER_STAGE_ROTATE 20260420 — render mode rotates through
  // the 6 stage bars every 5 seconds. Each stage "owns" the full-perimeter
  // ring for ROTATION_MS, showing its live pct. Previously 3s with the old
  // 6-arc chase; Jing bumped to 5s so the eye has time to read the label
  // and the done-state closed loops.
  const ROTATION_MS = 5000;

  // Per-stage hue seed. Matches the engine-card hues set in
  // app.watch-ui.js (CSSOS_PHASE2_WATCH_ENGINE_LIVE 20260420). Each stage's
  // full seeded palette is distinct but the gradient still covers six
  // HSL offsets so the in-stage bar flows through several colors.
  const STAGE_HUE = {
    cover: 320,      // magenta-pink — the cover art stage
    lyrics: 145,     // green — matches the lyrics engine card
    music: 210,      // blue — matches the music engine card
    video: 290,      // purple — matches the video engine card
    subtitles: 36,   // amber — matches the kara/subtitles engine card
    compose: 0,      // red — the final compose/render mixdown
  };

  // Scroll cadence (ms) for the gradient translate animation. Shorter than
  // the old HUE_FLOW_MS so the "wave" clearly reads as motion on short
  // stroke segments (e.g. 5–20% progress = only a few hundred perimeter px
  // visible). Matches the notifications panel's 1800ms cycle feel.
  const HUE_FLOW_MS = 1800;

  // Smooth transition on dasharray while the bar is driven by render
  // progress (pct updates arrive a few times per second). Disabled during
  // playback so the bar stays exactly in lock-step with currentTime.
  const TRAIL_TRANSITION_MS_RENDER = 380;
  // Opacity fade-in / fade-out when show/hide is toggled.
  const FADE_MS = 600;

  // Keep in sync with the 820ms @keyframes cssmvBorderEndBurst duration.
  const END_BURST_MS = 820;

  // --------- state --------------------------------------------------------
  //
  // Tracks wiring, current visual mode (render vs playback), per-stage
  // percentages, rotation, and media-source refs. This block was lost in
  // a prior edit — restoring it here.
  const state = {
    wired: false,
    panel: null,
    svg: null,
    trail: null,
    gradientId: "",
    // Refs to the six <stop> elements so we can rewrite stop-color on
    // every stage rotation without rebuilding the SVG.
    gradientStops: [],
    perimeter: 0,
    mode: "idle",              // "idle" | "render" | "playback"
    timeSource: null,          // HTMLMediaElement when mode === "playback"
    rafId: 0,
    resizeObserver: null,
    endBurstTimer: 0,
    // Render-mode progress bookkeeping.
    perStage: {},              // stage key -> 0–100 pct
    done: {},                  // stage key -> bool
    // Rotation (render-mode only).
    rotationIndex: 0,          // index into STAGES; which stage owns the ring
    rotationTimer: 0,          // setInterval id
    // W2377 — 换阶段时色相补间(见 tweenStageHue)。liveHue 是【当前真正画出来的】
    // 种子色相, 不是目标值 —— 补间途中被打断要从这里接着走, 否则会往回跳一下。
    liveHue: null,             // number | null(还没画过)
    hueTweenRaf: 0,            // requestAnimationFrame id, 0 = 没在补间
  };

  STAGES.forEach((k) => {
    state.perStage[k] = 0;
    state.done[k] = false;
  });

  ensureStyles();
  document.addEventListener("DOMContentLoaded", wireWhenReady, { once: true });
  if (document.readyState === "interactive" || document.readyState === "complete") {
    wireWhenReady();
  }

  function ensureStyles() {
    if (document.getElementById("cssmv-border-single-styles")) return;
    const st = document.createElement("style");
    st.id = "cssmv-border-single-styles";
    st.textContent = `
.cssmv-border-bar {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
  /* Sit above the panel's own .panel-active::before border-flow layer
     (z-index: 2) so the bar reads on top. */
  z-index: 3;
  opacity: 0;
  transition: opacity ${FADE_MS}ms ease-in-out;
}
.cssmv-border-bar.is-active { opacity: 1; }
.cssmv-border-bar.is-fading { opacity: 0; }
/* CSSOS_WAVE_372 20260523 — Jing「进度条钉到屏幕边」: App 全屏里把这条边框进度环
   从【面板坐标系】解放到【视口坐标系】—— position:fixed + 挂到 document.body(避开
   面板的 transform 把 fixed 困住), inset:0 即真·屏幕四边. 不再追求"面板边=屏幕边",
   直接沿屏幕走. z 抬到媒体(10060)之上、卡拉OK(10070)之下. */
html.cssos-app .cssmv-border-bar.is-viewport {
  position: fixed;
  inset: 0;
  z-index: 10065;
}

.cssmv-trail {
  fill: none;
  stroke-width: ${TRAIL_STROKE_PX};
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
  /* CSSOS_WAVE_2345 20261120 — 光晕从 drop-shadow 换成【孪生描边】。Jing 已同意。
   *
   * 为什么非换不可: filter 的离屏面按【元素包围盒】算, 不按光晕半径。
   * 这圈光只有 8px, 可这个 <rect> 是铺满整个面板的 —— 实测 1680×1050 @dpr2
   * 要 80MB(drop-shadow 还要多块中间面), 是整个页面单块最大的一项,
   * 而且随屏幕面积等比例涨。一圈细光付整屏的钱。
   *
   * 换法: 底下垫一条同样几何、但更宽更淡的 .cssmv-trail-glow 描边。
   * SVG 描边是直接画进当前层的, 不开离屏面。观感是同一圈柔光。 */
  filter: none;
  transition: stroke-dasharray ${TRAIL_TRANSITION_MS_RENDER}ms cubic-bezier(0.4, 0, 0.2, 1);
}

/* W2345 — 孪生光晕描边。几何/颜色/进度全部由 .cssmv-trail 的 setAttribute 镜像过来
   (闸门装在元素的 setAttribute 上, 见下面创建处), 所以这里【只管粗细与淡度】。

   CSSOS_WAVE_2369 20261123 — Jing:「我要的不是这种平整的散发光芒, 而是媒体框
   (注意不是面板边框)的那种渐变式的散发光芒。」

   W2345 当初从 drop-shadow 换成孪生描边, 换对了(省掉 80MB 离屏面), 但只垫了【一条】:
   一条等宽 + 通体等淡的描边, 画出来就是一条边缘齐齐的光带 —— 这就是「平整」。
   真正的「散发」靠的是【衰减】: 越往外越宽、越往外越淡。

   不自己配比例, 直接搬 W1983 媒体框那圈已经定稿的三层(CLAUDE.md 媒体框宪法):
       0 0 14px rgba(0,245,160,0.34)
       0 0 38px rgba(0,245,160,0.22)
       0 0 78px rgba(11,247,255,0.12)
   半径比 14 : 38 : 78 = 1 : 2.71 : 5.57   淡度比 0.34 : 0.22 : 0.12 = 1 : 0.65 : 0.35
   这里取 +8 / +22 / +46 (= 1 : 2.75 : 5.75) 与 k = 1 / 0.65 / 0.35, 比例一致。

   两处与 W1983 不同, 是有意的:
   1. 没有那层青色(rgba(11,247,255,...))。媒体框那圈本身是单色绿, 青色给它添层次;
      这条进度条本来就是流动的彩虹渐变, 再压一层青会把它染脏。
   2. 淡度写成【倍数】k 而不是绝对值 —— 因为 .is-done-static 那条规则会把
      --cssmv-glow-a 整个压成 0.26(优先级比这里高)。写绝对值的话, 一进 done 态
      三层会被拉平成同一个淡度, 「渐变」当场消失; 写倍数则三层按比例一起变淡。

   成本不变: SVG 描边直接画进当前层, 三条也不开任何离屏面 —— W2345 治的那 80MB
   是 filter 的离屏面, 跟描边条数无关。 */
/* W2372 — 光晕不再是描边, 而是贴着四条边的【不透明细条 + box-shadow】。
   细条本身不可见(被上面那条真描边盖住), 可见的只有它散出来的柔光。
   box-shadow 不开离屏面, 所以这一层比 W2345 的孪生描边还便宜, 却是真模糊。 */
.cssmv-glow-edges {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: visible;
  z-index: 2;                 /* 在真描边(z-index:3)之下 */
  opacity: 0;
  transition: opacity ${FADE_MS}ms ease-in-out;
}
.cssmv-glow-edges.is-active { opacity: 1; }
.cssmv-glow-edges.is-fading { opacity: 0; }
.cssmv-glow-edges.is-waiting { opacity: 0 !important; }
.cssmv-glow-edges.is-done-static { opacity: 0.76; }   /* 原 done 态 0.26/0.34 = 0.76 */
html.cssos-app .cssmv-glow-edges.is-viewport {
  position: fixed;
  inset: 0;
  z-index: 10064;             /* 紧贴描边那层(10065)之下 */
}
.cssmv-glow-edge {
  position: absolute;
  display: none;
  border-radius: 2px;
}
/* CSSOS_WAVE_2375 — 原来那条 5px 实心描边【不再画出来】。
 * Jing:「原先的硬边进度条还在, 必须做到由实渐虚的色带。」
 * 那条硬边就是它 —— 只要它还在, 带子再怎么渐变, 眼睛先看到的都是那条线。
 *
 * **元素不删, 只是不画。** 它还有两个不可替代的作用:
 *   1. 进度的唯一真源 —— 全文件 11 处往它身上写 stroke-dasharray;
 *   2. 闸门装在它的 setAttribute 上(W2345), 色带正是被它驱动的。
 * 删元素 = 色带再也不会动。所以这里只能是"看不见", 不能是"不存在"。
 * 用 opacity 而不是 display:none, 是因为 display:none 在部分浏览器上会让
 * SVG 子树停止参与布局/动画, 而 is-end-burst 等状态仍挂在它身上。 */
.cssmv-trail { opacity: 0 !important; }
.cssmv-glow-edges.is-end-burst {
  animation: cssmvBorderEndBurstGlow 820ms cubic-bezier(0.2, 0.6, 0.2, 1) forwards;
}
/* 终场闪光 —— 只动 transform/opacity, 一块离屏面都不开(与 W2345 的约束一致)。 */
@keyframes cssmvBorderEndBurstGlow {
  0%   { transform: scale(1);    opacity: 1; }
  35%  { transform: scale(1.06); opacity: 1; }
  70%  { transform: scale(1.10); opacity: 0.65; }
  100% { transform: scale(1.12); opacity: 0; }
}

/* During playback the bar must stay pixel-synced with currentTime, so we
   skip the smoothing transition — timeupdate is the animation. */
.cssmv-border-bar.mode-playback .cssmv-trail {
  transition: none;
}

/* CSSOS_PHASE2_MV_END_BURST 20260420 — 820ms "flash-then-gone" finale. */
@keyframes cssmvBorderEndBurst {
  0% {
    filter: brightness(1) saturate(1);   /* W2345/W2372 — drop-shadow 去掉; 光晕归 .cssmv-glow-edges */
    transform: scale(1);
    opacity: 1;
  }
  35% {
    filter: brightness(2.4) saturate(1.6);   /* W2345 — drop-shadow 已去掉(整屏离屏面); 闪光本身留着 */
    transform: scale(1.06);
    opacity: 1;
  }
  70% {
    filter: brightness(1.9) saturate(1.4);   /* W2345 — drop-shadow 已去掉(整屏离屏面); 闪光本身留着 */
    transform: scale(1.10);
    opacity: 0.85;
  }
  100% {
    filter: brightness(1) saturate(1);   /* W2345 — 同上 */
    transform: scale(1.12);
    opacity: 0;
  }
}

.cssmv-border-bar.is-end-burst .cssmv-trail {
  animation: cssmvBorderEndBurst 820ms cubic-bezier(0.2, 0.6, 0.2, 1) forwards;
  transition: none;
}

/* CSSOS_PHASE2_BORDER_WAITING_DOT_REMOVED 20260420 — Jing:
   "之前我说的输出未开始时，显示一个点随机颜色呼吸，现在你放在了媒体框
    上边框中间，太惹眼，请删除掉。"
   Kill the waiting-dot entirely. Keep the <circle> element in the DOM
   (removing it would require DOM surgery mid-render) but force-hide it
   and disable its animations/opacity under any state. */
.cssmv-border-dot,
.cssmv-border-bar.is-waiting .cssmv-border-dot {
  display: none !important;
  opacity: 0 !important;
  animation: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
/* When the ring is in the "waiting" state (pre-start, pct=0), show nothing
   at all — no ring, no dot. The panel stays quiet until output actually
   starts. */
.cssmv-border-bar.is-waiting .cssmv-trail {
  stroke-dasharray: 0 99999 !important;
  opacity: 0 !important;
}
@keyframes cssmvBorderDotPulse {
  0%, 100% { transform: scale(0.85); }
  50%      { transform: scale(1.25); }
}
@keyframes cssmvBorderDotHue {
  0%   { fill: hsl(0,   92%, 62%); filter: drop-shadow(0 0 10px hsl(0,   92%, 62%)); }
  16%  { fill: hsl(60,  92%, 62%); filter: drop-shadow(0 0 10px hsl(60,  92%, 62%)); }
  33%  { fill: hsl(120, 92%, 62%); filter: drop-shadow(0 0 10px hsl(120, 92%, 62%)); }
  50%  { fill: hsl(180, 92%, 62%); filter: drop-shadow(0 0 10px hsl(180, 92%, 62%)); }
  66%  { fill: hsl(240, 92%, 62%); filter: drop-shadow(0 0 10px hsl(240, 92%, 62%)); }
  83%  { fill: hsl(300, 92%, 62%); filter: drop-shadow(0 0 10px hsl(300, 92%, 62%)); }
  100% { fill: hsl(360, 92%, 62%); filter: drop-shadow(0 0 10px hsl(360, 92%, 62%)); }
}

/* CSSOS_PHASE2_BORDER_DONE_STATIC 20260420 — Jing: when a stage finishes
   (done=true) the ring should persist as a closed loop but stop flashing
   and stop the random-color wave. Swap the gradient stroke for a solid
   stage-seed HSL color (set from JS) and cancel any transition. */
.cssmv-border-bar.is-done-static .cssmv-trail {
  transition: none !important;
  /* W2345 — 这一条和基础那条一样是【常驻】的, 不是瞬态; 留着等于白改。
     光晕改由 .cssmv-glow-edges 的 box-shadow 表达(W2372)。 */
  filter: none;
}
/* CSSOS_WAVE_386 — desktop ⛶ true-fullscreen toggle (web only). */
.cssmv-fs-btn {
  position: absolute;
  top: 12px;
  right: 60px;
  z-index: 30;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 1px solid rgba(255,255,255,0.22);
  background: rgba(8,18,16,0.42);
  color: rgba(255,255,255,0.92);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  opacity: 0;
  transition: opacity 0.18s ease;
  pointer-events: auto;
}
.watch-screen:hover .cssmv-fs-btn,
.cssmv-fs-btn:focus-visible { opacity: 1; }
/* When the watch panel is the browser-fullscreen element, fill the whole
   screen with a black cinema mat; the media letterboxes inside (ultrawide
   → top/bottom black bars are expected). The ring (is-viewport) traces the
   real screen edge from inside the fullscreened panel. */
#watch-panel:fullscreen,
#watch-panel:-webkit-full-screen {
  width: 100vw !important;
  height: 100vh !important;
  max-width: none !important;
  max-height: none !important;
  inset: 0 !important;
  border-radius: 0 !important;
  background: #000 !important;
}
#watch-panel:fullscreen .watch-screen,
#watch-panel:-webkit-full-screen .watch-screen {
  position: absolute !important;
  inset: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  border-radius: 0 !important;
  background: #000 !important;
}
#watch-panel:fullscreen .cssmv-fs-btn { opacity: 0.6; }
`;
    document.head.appendChild(st);
  }

  function wireWhenReady() {
    if (state.wired) return;
    const panel = document.getElementById("watch-panel");
    if (!panel) return;
    const legacyLine = document.getElementById("watch-panel-progress-line");
    if (legacyLine) legacyLine.hidden = true;

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.classList.add("cssmv-border-bar");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("preserveAspectRatio", "none");

    // <defs> + <linearGradient>. Six stops, seeded-hue palette matching
    // .notification-run-bar-fill EXACTLY. gradientUnits="userSpaceOnUse"
    // with a long period + spreadMethod="repeat" so only a sub-slice of
    // the palette is visible along the ring at once (mirrors the
    // notifications bar's bg-size:200% reveal). Translate animation
    // scrolls the tile so different triplets pass through = "随机波动".
    const defs = document.createElementNS(SVG_NS, "defs");
    const gradientId = `cssmv-wave-${Math.random().toString(36).slice(2, 8)}`;
    const lg = document.createElementNS(SVG_NS, "linearGradient");
    lg.setAttribute("id", gradientId);
    lg.setAttribute("gradientUnits", "userSpaceOnUse");
    // Diagonal period — large enough that only ~1 tile is visible across
    // the ring's bounding box at any instant (so the palette reads as
    // "a few colors flowing" instead of a full rainbow). The tile's
    // actual on-screen extent depends on panel size; 520×310 works well
    // for typical Watch panel dimensions (≈ 700–900 × 500–700). The
    // scroll animation below translates by exactly one period so the
    // loop is seamless.
    const PERIOD_PX_X = 520;
    const PERIOD_PX_Y = 310;
    lg.setAttribute("x1", "0");
    lg.setAttribute("y1", "0");
    lg.setAttribute("x2", String(PERIOD_PX_X));
    lg.setAttribute("y2", String(PERIOD_PX_Y));
    lg.setAttribute("spreadMethod", "repeat");

    // Build six <stop>s with placeholder colors — real hues are written
    // on the first applyStageHue() call below.
    const stops = [];
    for (let i = 0; i < STOP_OFFSETS.length; i += 1) {
      const stop = document.createElementNS(SVG_NS, "stop");
      stop.setAttribute("offset", String(STOP_OFFSETS[i]));
      stop.setAttribute("stop-color", `hsl(0, ${STOP_SATURATION}%, ${STOP_LIGHT[i]}%)`);
      lg.appendChild(stop);
      stops.push(stop);
    }
    state.gradientStops = stops;

    // SMIL animateTransform on the gradient. Translate from (0,0) →
    // (PERIOD_PX_X, PERIOD_PX_Y). Because the tiling repeats exactly
    // every period, the end-state is visually identical to the start, so
    // the loop is perfectly seamless and the colors appear to wave
    // through the stroke.
    const anim = document.createElementNS(SVG_NS, "animateTransform");
    anim.setAttribute("attributeName", "gradientTransform");
    anim.setAttribute("type", "translate");
    anim.setAttribute("from", "0 0");
    anim.setAttribute("to", `${PERIOD_PX_X} ${PERIOD_PX_Y}`);
    anim.setAttribute("dur", `${HUE_FLOW_MS}ms`);
    anim.setAttribute("repeatCount", "indefinite");
    anim.setAttribute("additive", "replace");
    lg.appendChild(anim);
    defs.appendChild(lg);
    svg.appendChild(defs);

    /* CSSOS_WAVE_2345 20261120 — 孪生光晕描边, 先 append = 画在真描边【底下】。
     * 它替掉了原来 .cssmv-trail 上的 drop-shadow: 那个滤镜的离屏面按元素包围盒算,
     * 而这个 <rect> 铺满整个面板 → 实测 80MB, 页面单块最大, 还随屏幕面积涨。 */
    /* CSSOS_WAVE_2369 — 一条变三条: 最宽最淡的先 append(画在最底), 最窄最亮的最后。
     * 顺序错了就是亮的压住淡的, 看不出衰减。
     * (W2372 作废: 已无描边环。状态类现由 _syncGlowClasses 同步到 .cssmv-glow-edges)
     * 旧文: 三条都保留 .cssmv-trail-glow 这个类 —— 现成的 is-waiting / is-done-static /
     * is-end-burst 三条状态规则因此自动对三层都生效, 不用把它们复制三份
     * (复制出来的那两份迟早有人只改一份)。 */
    /* W2372 — 光晕层: 四条贴边的细条, 各自带 W1983 那三层 box-shadow。
     * 它是 svg 的【兄弟】而不是子节点 —— box-shadow 是 CSS 盒模型的东西,
     * SVG 图形不吃它。位置靠和 .cssmv-border-bar 同一组 inset 规则对齐。 */
    const glowHost = document.createElement("div");
    glowHost.className = "cssmv-glow-edges";
    glowHost.setAttribute("aria-hidden", "true");
    const glowEdges = {};
    ["t", "r", "b", "l"].forEach(function (k) {
      const d = document.createElement("div");
      d.className = "cssmv-glow-edge";
      d.dataset.edge = k;
      glowHost.appendChild(d);
      glowEdges[k] = d;
    });

    const trail = document.createElementNS(SVG_NS, "rect");
    trail.classList.add("cssmv-trail");
    trail.setAttribute("fill", "none");
    trail.setAttribute("stroke", `url(#${gradientId})`);
    trail.setAttribute("stroke-dasharray", "0 99999");
    svg.appendChild(trail);

    /* 闸门装在【setAttribute 本身】, 不去补调用点。
     *
     * 全文件有 11 处写 state.trail 的属性(几何 6 处 + dasharray 3 处 + stroke 2 处),
     * 而且将来还会加。一个一个补必漏 —— 平台在"补调用点"上栽过不止一次。
     * 改成在元素上拦一层: 以后不管谁、在哪儿写属性, 孪生那条自动跟上。
     *
     * 只镜像属性, 不镜像 stroke-width —— 粗细是 CSS 给的, 两条本来就不一样。 */
    /* CSSOS_WAVE_2434c 20261202 — 【永不间断】: 这条属性写给一个【不画出来的】元素。
     * (Jing 2026-12-02 明确同意改进度条这三项的写入频次。宪法锁的数值一个没动。)
     *
     * 宪法第一条就是 `.cssmv-trail { opacity: 0 !important; }` —— 那条 5px 实心描边
     * 【不再画出来】, 屏幕上看得见的只有色带(.cssmv-glow-edge)。而 stroke-dasharray
     * 每秒往它身上写 42 次, 每一次都产出一条 attribute mutation, 再扇出给全场观察器。
     * 换句话说: 这 42 条/秒【没有任何一条影响到一个像素】。
     *
     * 全仓 grep 过: 除了下面这个闸门自己做同值比较之外, 没有任何地方读过 trail 的
     * stroke-dasharray(读 `stroke` 的有三处, 那个照常写)。app.watch-music-ring.js 里
     * 那些 stroke-dasharray 是音环自己的元素, 与这里无关。
     *
     * 所以: 不画出来的时候, 值存在 JS 里, 不落进 DOM 属性。
     *   · 色带照常画 —— paintGlowEdges 拿到的值、调用的次数、画出来的几何一模一样,
     *     所以【画面逐帧一致, 不是"几乎一致"】。这不是拿画质换寿命。
     *   · getAttribute 一并接管 —— 元素对外仍然如实回答, 宪法说的「进度的唯一真源」
     *     与「闸门装在 setAttribute 上」两条都原样成立, 11 个写入点一个都不用改。
     *   · 判据是实测 opacity 而不是写死 —— 将来哪一波把 .cssmv-trail 重新画出来,
     *     这里会自动恢复写属性。不留"以后一定会忘"的坑。
     * 顺带: 宪法锁定的 BAND_PX / BAND_A0 / BAND_A1 / HUE_TWEEN_MS / TWEEN_FPS_MS /
     * STAGE_HUE 一个字都没碰。 */
    var _dashShadow = null, _hiddenFlag = null, _hiddenAt = 0;
    function _trailNotPainted() {
      var now = (globalThis.performance && performance.now) ? performance.now() : Date.now();
      if (_hiddenFlag === null || now - _hiddenAt > 1000) {
        _hiddenAt = now;
        try { _hiddenFlag = Number(getComputedStyle(trail).opacity) === 0; }
        catch (_e) { _hiddenFlag = false; }          // 量不到就按【要画】处理, 宁可多写
      }
      return _hiddenFlag;
    }
    const _trailGetAttr = trail.getAttribute.bind(trail);
    trail.getAttribute = function (name) {
      if (name === "stroke-dasharray" && _dashShadow !== null) return _dashShadow;
      return _trailGetAttr(name);
    };

    const _trailSetAttr = trail.setAttribute.bind(trail);
    trail.setAttribute = function (name, value) {
      /* W2434c — 不画出来 → 只记值 + 照常驱动色带, 不落 DOM 属性(见上方长注释)。 */
      if (name === "stroke-dasharray" && _trailNotPainted()) {
        _dashShadow = String(value);
        try { paintGlowEdges(parseFloat(_dashShadow) || 0); } catch (_e) {}
        return;
      }
      if (name === "stroke-dasharray" && _dashShadow !== null) {
        /* 又要画出来了(有人改回 opacity>0): 把攒着的值先落回属性, 再走正常路径。 */
        _dashShadow = null;
      }
      /* W2432b — setAttribute 写【同样的值】照样产生一条 attribute mutation
       * (这一点和 style.x = 同值不同: 后者我们一判就能跳过)。
       * 实测 stroke-dasharray 仍是 123 条/秒 —— W2432 把数值量化到设备像素之后,
       * 绝大多数帧写进去的是同一个字符串, 但记录照出不误。
       *
       * 所以这里【只跳过真正的 DOM 写入】, 下面驱动色带的那两行照常跑 ——
       * 闸门的行为一个字不变(色带仍然由每一次 setAttribute 驱动, 色相补间照常送达),
       * 省掉的只是那条没有信息量的记录。 */
      if (String(value) === trail.getAttribute(name)) {
        try {
          if (name === "stroke-dasharray") paintGlowEdges(parseFloat(String(value)) || 0);
          else if (name === "stroke") setGlowColor(value);
        } catch (_e) {}
        return;
      }
      _trailSetAttr(name, value);
      /* W2345 的做法保留: 闸门装在 setAttribute 本身, 不去补调用点。
       * 全文件有 11 处写 trail 的属性, 将来还会加 —— 一个一个补必漏。
       * W2372 把"镜像到孪生描边"换成"驱动四条边的光晕", 入口还是这一个。 */
      try {
        if (name === "stroke-dasharray") paintGlowEdges(parseFloat(String(value)) || 0);
        else if (name === "stroke") setGlowColor(value);
      } catch (_e) {}
    };

    // CSSOS_PHASE2_BORDER_WAITING_DOT 20260420 — Jing: the pulsing-dot
    // waiting indicator. Placed at top-center of the ring (x = w/2,
    // y = inset) and only visible when .is-waiting is set on the SVG.
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.classList.add("cssmv-border-dot");
    dot.setAttribute("r", String(TRAIL_STROKE_PX * 1.4));
    svg.appendChild(dot);

    state.panel = panel;
    state.svg = svg;
    state.trail = trail;
    state.glowHost = glowHost;       // W2372 — 光晕层(四条边); 写属性一律经 trail
    state.dot = dot;
    state.gradientId = gradientId;
    state.wired = true;

    // CSSOS_WAVE_372/386 — decide the ring's attach point + viewport mode.
    // App 全屏 OR 桌面浏览器真·全屏 → 沿真·屏幕边走(绕刘海); 桌面普通浮窗 → 沿面板边框.
    attachSvgForMode();

    // Seed the stops with cover's hue so day-zero paint isn't black.
    applyStageHue(STAGE_HUE[STAGES[0]]);

    const ro = new ResizeObserver(() => {
      resize();
      render();
    });
    ro.observe(panel);
    state.resizeObserver = ro;
    // Always re-fit on window resize / rotation (viewport mode needs it; cheap otherwise).
    const onVp = () => { resize(); render(); };
    window.addEventListener("resize", onVp, { passive: true });
    window.addEventListener("orientationchange", onVp, { passive: true });
    state._vpResize = onVp;

    // CSSOS_WAVE_386 20260523 — Jing「桌面端也要真·全屏 + 进度条沿屏幕边框走 + 绕刘海」:
    // 监听浏览器全屏切换, 进/出全屏时重新决定挂载点(全屏时 SVG 必须挂在被全屏的
    // 元素内部才可见)并按视口几何重算, 让进度环贴着真屏幕边(顶边自动下移到刘海下沿)。
    const onFs = () => { attachSvgForMode(); resize(); render(); };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    state._fsHandler = onFs;

    // Desktop-only ⛶ button to enter/exit true browser fullscreen.
    ensureFullscreenButton(panel);

    resize();
    render();
    wireMediaSources();
  }

  // CSSOS_WAVE_386 — fullscreen helpers ------------------------------------
  function fullscreenElementSafe() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  function isViewportMode() {
    if (document.documentElement.classList.contains("cssos-app")) return true;
    const fsEl = fullscreenElementSafe();
    if (!fsEl || !state.panel) return false;
    // Desktop fullscreen counts as viewport mode only when the watch panel is
    // (or contains, or is contained by) the fullscreened element.
    return fsEl === state.panel || fsEl.contains(state.panel) || state.panel.contains(fsEl);
  }
  function attachSvgForMode() {
    if (!state.svg) return;
    const vp = isViewportMode();
    state.viewport = vp;
    /* W2372 — 光晕层必须和 svg 同宿主同模式, 否则两者坐标系不同 = 光跑到别处去。
     * 插在 svg【前面】(= 画在它底下), 不是后面。 */
    const gh = state.glowHost;
    if (gh) {
      gh.classList.toggle("is-viewport", vp);
      setTimeout(function () {
        try { if (gh.parentNode !== state.svg.parentNode || gh.nextSibling !== state.svg) state.svg.parentNode.insertBefore(gh, state.svg); } catch (_e) {}
      }, 0);
    }
    if (vp) {
      state.svg.classList.add("is-viewport");
      // In browser fullscreen ONLY the fullscreened element's subtree renders,
      // so the ring must live inside it. In app mode the whole page shows, so
      // document.body is fine.
      const fsEl = fullscreenElementSafe();
      let host = document.body;
      if (fsEl) host = (state.panel && fsEl.contains(state.panel)) ? state.panel : fsEl;
      if (state.svg.parentNode !== host) host.appendChild(state.svg);
    } else {
      state.svg.classList.remove("is-viewport");
      if (state.panel && state.svg.parentNode !== state.panel) state.panel.appendChild(state.svg);
    }
  }
  function toggleDesktopFullscreen(panel) {
    try {
      if (fullscreenElementSafe()) {
        (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
        return;
      }
      const req = panel.requestFullscreen || panel.webkitRequestFullscreen;
      if (req) {
        const r = req.call(panel, { navigationUI: "hide" });
        if (r && typeof r.catch === "function") r.catch(function () {});
      }
    } catch (_e) { /* non-fatal */ }
  }
  function ensureFullscreenButton(panel) {
    // CSSOS_WAVE_926 20260617 — Jing「右下角全屏按钮删掉」(iPad Safari 审核可见, 同特斯拉)。
    // 影院/沉浸胶囊已提供全屏入口, 这个角标 ⛶ 多余且挤占画面。彻底不再创建。
    try { panel.querySelectorAll && panel.querySelectorAll(".cssmv-fs-btn").forEach(function (b) { b.remove(); }); } catch (_e) {}
    return;
    // eslint-disable-next-line no-unreachable
    // The iOS app is already edge-to-edge true fullscreen; only desktop web
    // needs an explicit toggle (browser chrome otherwise stays visible).
    if (document.documentElement.classList.contains("cssos-app")) return;
    const screen = panel.querySelector(".watch-screen") || panel;
    if (!screen || screen.querySelector(".cssmv-fs-btn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cssmv-fs-btn";
    btn.setAttribute("aria-label", "Toggle fullscreen");
    btn.title = "Fullscreen";
    btn.textContent = "⛶";
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      e.preventDefault();
      toggleDesktopFullscreen(panel);
    });
    screen.appendChild(btn);
  }

  // Rewrite the six gradient stops with a new hue seed. Called on every
  // rotation tick (render mode) and pre-wired for cover on init.
  function applyStageHue(seedHue) {
    if (!state.gradientStops.length) return;
    /* 取一位小数: 补间会传进浮点, 不收敛的话每帧写出 15 位小数的字符串 ——
     * 既白白造垃圾, 又让 _applyGlowShadow 的去重 key 永远不相等。 */
    const seed = Math.round(((Number(seedHue) || 0) % 360 + 360) % 360 * 10) / 10;
    for (let i = 0; i < state.gradientStops.length; i += 1) {
      const hue = (seed + HUE_OFFSETS[i]) % 360;
      state.gradientStops[i].setAttribute(
        "stop-color",
        `hsl(${hue}, ${STOP_SATURATION}%, ${STOP_LIGHT[i]}%)`
      );
    }
    // Update the glow hue via a CSS custom property so the drop-shadow
    // filter also tints per-stage.
    state.liveHue = seed;
    if (state.svg) state.svg.style.setProperty("--cssmv-bar-hue", String(seed));
    /* W2372 — 色标刚被整组重写, 光晕的颜色缓存必须作废。
     * 不作废的话光晕会停在上一个阶段的色相上 —— 只在"换阶段"那一刻才错, 最难查。 */
    try { invalidateGlowColor(); } catch (_e) {}
  }

  /* W2377 — 换阶段不再瞬间跳色, 沿色相环【最短弧】渐变过去。
   *
   * 为什么要改: 阶段每 ROTATION_MS(5s) 换一次, 而各阶段种子隔得很远
   * (320→145→210→290→36→0), applyStageHue 是整组瞬时重写 → 整条带子的基色
   * 每 5 秒硬跳 100~180 度。Jing:「突然变另一种颜色, 有点唐突。」
   *
   * 为什么只改这里: 眼睛看到的色带是 _applyGlowShadow 每个 tick 读 stop 颜色
   * 重画出来的, 所以种子一动, 带子自然跟着走 —— 下游一行都不用改。
   * 宪法锁的五条(一条带无线 / 垂直由实渐虚 / BAND_PX=11 / 左右走+颜色流动 /
   * 零 filter 零离屏面)全部原样不动: 这里只改【种子怎么从 A 走到 B】。
   *
   * 内存: 不新增元素/图层/滤镜/离屏面, 写的还是原来那 6 个 stop-color 和
   * 4 个 backgroundImage, 只是值不同 → 合成面的数量与尺寸一个字节没变。
   * 唯一代价是补间期间每帧多写几个字符串(短命垃圾, 非常驻), 所以节流到
   * TWEEN_FPS_MS —— 慢速渐变人眼分不出, 写入次数降到约三分之一。 */
  const HUE_TWEEN_MS = 900;   // Jing 定: 先按 900ms 看效果
  const TWEEN_FPS_MS = 50;    // ≈20fps 节流

  function cancelHueTween() {
    if (state.hueTweenRaf) {
      try { cancelAnimationFrame(state.hueTweenRaf); } catch (_e) {}
      state.hueTweenRaf = 0;
    }
  }

  function tweenStageHue(targetSeed, ms) {
    const to = ((Number(targetSeed) || 0) % 360 + 360) % 360;
    // 还没画过第一帧 → 没有"从哪来", 直接落位(开场不该有一段渐变)。
    if (state.liveHue == null) { applyStageHue(to); return; }
    cancelHueTween();
    const from = state.liveHue;
    // 最短弧: 落在 (-180, 180]。不这样走, 36→0 会绕 324 度把整条彩虹扫一遍。
    const delta = (((to - from) % 360) + 540) % 360 - 180;
    if (Math.abs(delta) < 0.5) { applyStageHue(to); return; }
    const dur = Math.max(1, Number(ms) || HUE_TWEEN_MS);
    const t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
    let lastPaint = -1e9;
    const step = () => {
      state.hueTweenRaf = 0;
      const now = (typeof performance !== "undefined" ? performance.now() : Date.now());
      const t = Math.min(1, (now - t0) / dur);
      // easeInOutSine — 两头慢中间快, 比线性更像"渐渐地"变过去。
      const e = 0.5 - Math.cos(Math.PI * t) / 2;
      if (t >= 1) { applyStageHue(to); return; }
      if (now - lastPaint >= TWEEN_FPS_MS) {
        lastPaint = now;
        applyStageHue(from + delta * e);
      }
      state.hueTweenRaf = requestAnimationFrame(step);
    };
    state.hueTweenRaf = requestAnimationFrame(step);
  }

  // Compute rounded-rect geometry and perimeter for the stroke path.
  // Perimeter formula for a rounded rect: 2(w+h) − 2·rx·(4−π).
  // CSSOS_WAVE_378 — read env(safe-area-inset-top) in px via a hidden probe.
  // 老款刘海机: 刘海是屏幕边缘的物理挖孔, 进度环顶边走 y≈0 会被刘海咬断中间一段.
  // 把顶边下移到刘海下沿(safe-area-inset-top) → 一条完整不断的横线, 不被咬。
  function safeTopPx() {
    if (!state.viewport) return 0;
    try {
      const p = document.createElement("div");
      p.style.cssText = "position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none;";
      document.body.appendChild(p);
      const v = p.getBoundingClientRect().height || 0;
      p.remove();
      return Math.max(0, Math.round(v));
    } catch (_e) { return 0; }
  }
  /* ── W2372 光晕: 四条贴边的细条 + W1983 的三层 box-shadow ───────────────────
   *
   * 为什么是「四条边」而不是一条描边: box-shadow 是 CSS 盒模型的能力, 只认矩形,
   * 但它给的是**真模糊**(连续衰减, 整圈没有一道边), 而且不开离屏面。
   * 这正是媒体框那圈(.watch-screen::after)的做法 —— Jing 并排给的图2 就是它。
   *
   * 进度怎么映射到四条边: SVG <rect> 的描边从顶边左端起、顺时针走
   * (顶 → 右 → 底(由右向左) → 左(由下向上))。这里照同一个顺序分配 visibleLen。
   * 圆角不单独算: 影院/全屏态 border-radius 为 0 → rx = 0, 本来就是纯矩形, 精确;
   * 桌面浮窗 rx≈14 时两者差 2·rx·(4-π) ≈ 24px / 五千多 px ≈ 0.5%,
   * 在 78px 的模糊下看不出来 —— 不值得为它再写一套圆角走线。 */
  var _glowColorCache = null;
  function _hslaFrom(col, a) {
    // "hsl(155, 92%, 62%)" → "hsla(155,92%,62%,a)"; 认不出来就退回品牌绿。
    var m = /hsl\(\s*([\d.]+)[,\s]+([\d.]+)%[,\s]+([\d.]+)%/i.exec(String(col || ""));
    if (m) return "hsla(" + m[1] + "," + m[2] + "%," + m[3] + "%," + a + ")";
    return "rgba(0,245,160," + a + ")";
  }
  /* 返回三个颜色, 对应三层模糊。
   * 单色不够: 这条进度条有 6 个色标(实测 hsl 36/72/126/216/306), 拿中间一个当光晕
   * 会出现"品红的光晕配橙绿的条子"。三层各取一个色标 → 光晕自己也是彩的,
   * 而且因为三层半径不同(14/38/78), 越往外越淡越混 —— 正是"散发"。
   * 真描边是纯色时(render 模式 applyStageHue 直接给 hsl), 三层同色, 退化成单色柔光。 */
  function _currentGlowColors() {
    if (_glowColorCache) return _glowColorCache;
    var cols = null;
    try {
      var st = state.trail && state.trail.getAttribute("stroke");
      if (st && st.indexOf("url(") !== 0) {
        cols = [st, st, st];
      } else if (state.svg) {
        var stops = [].slice.call(state.svg.querySelectorAll("stop"))
          .map(function (n) { return n.getAttribute("stop-color"); })
          .filter(Boolean);
        if (stops.length) {
          // 沿色标均匀取三个(首/中/尾偏内一点, 避开重复的收尾 stop)
          var n = stops.length;
          cols = [stops[Math.floor(n * 0.15)], stops[Math.floor(n * 0.45)], stops[Math.floor(n * 0.75)]];
        }
      }
    } catch (_e) {}
    _glowColorCache = cols || null;
    return _glowColorCache;
  }
  function setGlowColor(stroke) {
    _glowColorCache = (stroke && String(stroke).indexOf("url(") !== 0)
      ? [String(stroke), String(stroke), String(stroke)] : null;
    _glowShadowApplied = "__force__";
    _applyGlowShadow();
  }
  /* applyStageHue 会重写全部 stop-color(换阶段 = 换色相)。缓存必须跟着作废,
   * 否则光晕会一直停在上一个阶段的颜色上 —— 这种"只在换阶段时才错"的毛病最难查。 */
  function invalidateGlowColor() { _glowColorCache = null; _glowShadowApplied = "__force__"; }
  var _glowShadowApplied = null;
  var DIR  = { t: "to bottom", r: "to left",  b: "to top",   l: "to right" };
  var LONG = { t: "90deg",     r: "180deg",    b: "90deg",    l: "180deg"   };
  function _applyGlowShadow() {
    if (!state.glowHost) return;
    var cols = _currentGlowColors();
    if (!cols) return;
    var all = _allStopColors();
    var key = cols.join("|") + "#" + all.join("|");
    /* 颜色没变就一个字节都不写 —— 这段每帧都会被 timeupdate 走到。 */
    if (key === _glowShadowApplied) return;
    _glowShadowApplied = key;
    [].forEach.call(state.glowHost.children, function (d) {
      var k = d.dataset.edge;
      /* W2374b — 带子【沿长度】走条子自己的彩虹, 【垂直方向】用 mask 渐隐。
       * 之前带子是单色、线是彩虹, 两者打架; 媒体框那条之所以好看, 正因为整条
       * 是一个颜色一个物件。现在线和带同色同源, 合成一件东西。
       *
       * 为什么用 mask 而不是把 alpha 写进背景: 背景只能沿一个方向渐变,
       * 这里要两个方向(长度=颜色, 垂直=透明度), 只有 mask 能把两件事分开。
       * mask 的合成面按元素算, 而这条带子只有 34px 宽 —— 不是 W2345 那个
       * 铺满面板的 80px 离屏面, 两回事。 */
      d.style.backgroundImage =
        "linear-gradient(" + (LONG[k] || "90deg") + "," + all.join(",") + ")";
      var m = "linear-gradient(" + (DIR[k] || "to bottom") +
              ",rgba(0,0,0," + BAND_A0 + ") 0%,rgba(0,0,0," + BAND_A1 + ") 38%,rgba(0,0,0,0) 100%)";
      d.style.webkitMaskImage = m;
      d.style.maskImage = m;
      d.style.boxShadow = "none";
    });
  }
  function _allStopColors() {
    try {
      var st = state.trail && state.trail.getAttribute("stroke");
      if (st && st.indexOf("url(") !== 0) return [st, st];
      var a = [].slice.call(state.svg.querySelectorAll("stop"))
        .map(function (n) { return n.getAttribute("stop-color"); }).filter(Boolean);
      return a.length ? a : ["#00f5a0", "#00f5a0"];
    } catch (_e) { return ["#00f5a0", "#00f5a0"]; }
  }
  /* W2432 20261202 — 只改【写入频次】, 一个数值、一层结构都没动(Jing 明确同意)。
   *
   * 为什么动: 单页寿命已从今晚起点的 14 分钟做到 17.3 小时, 剩下 449 条 mutation/秒 里
   * 本文件占 240 条(53%) —— 不动它就到不了 24 小时。
   * 泄漏 = 每秒变更数 × 308 字节(一条 MutationRecord + 两个 NodeList 的实测形状)。
   *
   * 三件事, 每一件都是"写了也看不见":
   *   ① _syncGlowClasses / render 里的 classList.toggle —— 实测调用 618+360 次/秒,
   *      绝大部分状态根本没变。DOM 规范下 toggle 到同一状态照样重写 class 属性 = 一条真实变更。
   *   ② paintGlowEdges 的 left/top/width/height —— 闸门每次唤醒就重写四条边,
   *      而【已经画满的那几条边盒子是常量】, 写的是同一个字符串。
   *   ③ stroke-dasharray 按设备像素量化(0.5 CSS px = Retina 2x 下 1 个设备像素)。
   *      满屏时周长约 4600px, 一首 307 秒的歌推进 15px/秒 —— 量化后每秒 30 次更新,
   *      比绝大多数视频还密; 而 0.5px 以下的变化屏幕根本画不出来。
   *
   * 【没动的东西, 逐条列出备查】
   *   BAND_PX / BAND_A0 / BAND_A1 / HUE_TWEEN_MS / TWEEN_FPS_MS / STAGE_HUE 六个种子
   *   最短弧走法 · easeInOutSine · 闸只装 advanceRotation() · 开场不渐变
   *   .cssmv-trail{opacity:0}(那条 5px 实心线仍然不画出来)· 色带的三层结构
   *   trail 元素本身(它是进度真源, 也是色带的驱动闸门)· setAttribute 那层拦截
   *   _applyGlowShadow 的去重 key(它本来就有闸, 本波没碰)
   * 改的只是"值没变就不写"和"写到看得见的精度为止"。 */
  function _tog(el, k, on) { if (el && el.classList.contains(k) !== !!on) el.classList.toggle(k, !!on); }
  function _sty(el, k, v) { if (el && el.style[k] !== v) el.style[k] = v; }
  var _DEVPX = 0.5;   // Retina 2x 下 = 1 个设备像素
  function _qpx(v) { return Math.round(v / _DEVPX) * _DEVPX; }

  function _syncGlowClasses() {
    if (!state.glowHost || !state.svg) return;
    ["is-active", "is-fading", "is-waiting", "is-done-static", "is-end-burst"].forEach(function (k) {
      _tog(state.glowHost, k, state.svg.classList.contains(k));
    });
  }
  function paintGlowEdges(visibleLen) {
    var host = state.glowHost, g = state.geo;
    if (!host || !g) return;
    _syncGlowClasses();
    _applyGlowShadow();
    var rem = Math.max(0, Number(visibleLen) || 0);
    var segs = [
      { k: "t", cap: g.rw },
      { k: "r", cap: g.rh },
      { k: "b", cap: g.rw },
      { k: "l", cap: g.rh },
    ];
    segs.forEach(function (sg) {
      var d = host.querySelector('[data-edge="' + sg.k + '"]');
      if (!d) return;
      var len = Math.max(0, Math.min(rem, sg.cap));
      rem -= sg.cap;
      if (len < 1) { _sty(d, "display", "none"); return; }
      _sty(d, "display", "block");
      /* 逐属性设置, **绝不用 cssText +=** —— 那会每帧往同一个字符串后面接一截,
       * 跑几分钟就是几万条重复声明, 正是"内存慢慢涨"的经典做法。
       *
       * W2374 — 色带贴【屏幕边】起算, 不是贴描边中心:
       * 媒体框那条也是从边缘开始往里淡的, 边缘那一头必须是实的, 中间不能有缝。 */
      var box;
      if (sg.k === "t")      box = [g.inset,             0,                 len,     BAND_PX];
      else if (sg.k === "r") box = [g.w - BAND_PX,       g.top,             BAND_PX, len];
      else if (sg.k === "b") box = [g.inset + g.rw - len, g.h - BAND_PX,    len,     BAND_PX];
      else                   box = [0,                   g.top + g.rh - len, BAND_PX, len];
      _sty(d, "left",   box[0].toFixed(1) + "px");
      _sty(d, "top",    box[1].toFixed(1) + "px");
      _sty(d, "width",  box[2].toFixed(1) + "px");
      _sty(d, "height", box[3].toFixed(1) + "px");
    });
  }

  function computeGeometry() {
    // CSSOS_WAVE_372 — viewport mode (App fullscreen): trace the SCREEN edge,
    // not the panel (which may fall short at the bottom). Desktop: panel box.
    const w = state.viewport ? window.innerWidth : state.panel.clientWidth;
    const h = state.viewport ? window.innerHeight : state.panel.clientHeight;
    if (!w || !h) return null;
    const inset = TRAIL_STROKE_PX / 2;
    // CSSOS_WAVE_394 20260524 — Jing: revert the W378 notch-avoidance top-drop.
    // Pushing the WHOLE top edge below the notch (env safe-area-inset-top) left
    // a black gap above the bar — "与留着时间栏/顶部黑块有啥区别". The accurate
    // "绕着刘海拐弯" path (图2) needs the notch WIDTH, which no web API exposes
    // (env() gives height only) — so we can't draw it reliably. Per Jing's call,
    // fall back to TRUE fullscreen: the ring hugs the real screen edge (y≈0),
    // no drop, no black gap. (On a physical notch the very center may clip a hair,
    // which Jing explicitly accepts over the dropped-down look.)
    const topPad = 0;
    const top = inset + topPad;
    const rw = Math.max(0, w - TRAIL_STROKE_PX);
    const rh = Math.max(0, h - TRAIL_STROKE_PX - topPad);
    const rx = Math.max(0, panelRadiusPx() - inset);
    const perimeter = 2 * (rw + rh) - (2 * rx * (4 - Math.PI));
    return { w, h, inset, top, rw, rh, rx, perimeter };
  }

  function resize() {
    if (!state.wired || !state.panel || !state.svg) return;
    const g = computeGeometry();
    if (!g) return;
    state.perimeter = g.perimeter;
    state.geo = g;                       // W2372 — 光晕边条按它算位置
    state.svg.setAttribute("viewBox", `0 0 ${g.w} ${g.h}`);
    state.trail.setAttribute("x", g.inset);
    state.trail.setAttribute("y", g.top);          // W378 — top edge below the notch
    state.trail.setAttribute("width", g.rw);
    state.trail.setAttribute("height", g.rh);
    state.trail.setAttribute("rx", g.rx);
    state.trail.setAttribute("ry", g.rx);
    // Waiting dot sits on the top-center edge of the ring (below the notch).
    if (state.dot) {
      state.dot.setAttribute("cx", String(g.w / 2));
      state.dot.setAttribute("cy", String(g.top));
    }
  }

  // In render mode the bar shows whichever stage is currently "owning"
  // the rotation slot. Completed stages are pinned at 100% so the ring
  // reads as a closed loop when the rotation cycles back to them.
  function computeRenderCurrentPct() {
    const key = STAGES[state.rotationIndex % STAGES.length];
    if (state.done[key]) return 100;
    const raw = Number(state.perStage[key] || 0);
    return Math.max(0, Math.min(100, raw));
  }

  function computeCurrentPct() {
    if (state.mode === "playback" && state.timeSource) {
      const el = state.timeSource;
      const d = Number(el.duration);
      const t = Number(el.currentTime || 0);
      if (!isFinite(d) || d <= 0) return 0;
      return Math.max(0, Math.min(100, (t / d) * 100));
    }
    if (state.mode === "render") return computeRenderCurrentPct();
    return 0;
  }

  function render() {
    if (!state.wired || !state.perimeter) return;
    // CSSOS_PHASE2_BORDER_WAITING_DOT / _DONE_STATIC 20260420 — Jing:
    //   * pre-start (mode===render && !done && pct===0) → hide ring, show
    //     pulsing hue-cycling dot ("让人觉得在等待开始").
    //   * done (mode===render && done)                  → closed-ring at
    //     100%, SOLID stage-seed color (no gradient wave), no flash
    //     ("驻留，但不再闪烁，随机颜色不再流动").
    //   * active / playback                             → normal gradient
    //     wave on the partial ring up to pct.
    const key = STAGES[state.rotationIndex % STAGES.length];
    const isDone = !!state.done[key];
    const pct = computeCurrentPct();
    const isWaiting = state.mode === "render" && !isDone && pct === 0;

    _tog(state.svg, "mode-playback", state.mode === "playback");
    _tog(state.svg, "is-waiting", isWaiting);
    _tog(state.svg, "is-done-static", state.mode === "render" && isDone);

    if (isWaiting) {
      // Dot is rendered via CSS keyframes — nothing else to paint.
      state.trail.setAttribute("stroke-dasharray", "0 99999");
      return;
    }

    // Swap stroke between gradient-url (active/playback) and solid HSL
    // (done). Presentation attribute is authoritative vs. CSS, so we flip
    // the attribute directly instead of relying on !important.
    if (state.mode === "render" && isDone) {
      const hue = ((Number(STAGE_HUE[key]) || 0) % 360 + 360) % 360;
      // STOP_LIGHT[2] = 58 — middle lightness of the palette → reads as
      // the characteristic stage color without the wave's highlight/lowlight.
      state.trail.setAttribute("stroke", `hsl(${hue}, ${STOP_SATURATION}%, 58%)`);
    } else if (state.trail.getAttribute("stroke") !== `url(#${state.gradientId})`) {
      state.trail.setAttribute("stroke", `url(#${state.gradientId})`);
    }

    const visibleLen = (pct / 100) * state.perimeter;
    const rest = Math.max(0, state.perimeter - visibleLen);
    state.trail.setAttribute("stroke-dasharray", `${_qpx(visibleLen)} ${_qpx(rest)}`);
  }

  // ---------- rotation (render mode) --------------------------------------

  function advanceRotation() {
    state.rotationIndex = (state.rotationIndex + 1) % STAGES.length;
    const key = STAGES[state.rotationIndex];
    // W2377 — 这里是唯一的"换阶段"入口, 所以渐变闸只装这一处。
    tweenStageHue(STAGE_HUE[key], HUE_TWEEN_MS);
    render();
  }

  function startRotation() {
    if (state.rotationTimer) return;
    // Paint the current stage immediately so show() → startRotation() has
    // the right hue on frame 0 (before the first interval fires).
    const key = STAGES[state.rotationIndex % STAGES.length];
    applyStageHue(STAGE_HUE[key]);
    render();
    state.rotationTimer = setInterval(advanceRotation, ROTATION_MS);
  }

  function stopRotation() {
    if (state.rotationTimer) {
      clearInterval(state.rotationTimer);
      state.rotationTimer = 0;
    }
    /* W2377 — 补间也要停。铁律「顺畅完毕立即销毁内存」: 留一个自己续命的
     * rAF 在后台跑, 就是下一个内存账单。 */
    cancelHueTween();
  }

  // ---------- playback loop -----------------------------------------------

  function startPlaybackLoop() {
    stopPlaybackLoop();
    const tick = () => {
      if (state.mode !== "playback" || !state.timeSource) {
        state.rafId = 0;
        return;
      }
      // CSSOS_WAVE_1001 — watch 面板不可见时跳过 render()(没人看的逐帧 DOM 写); 保留 rAF 以便
      // 面板再可见即恢复(document.hidden 时浏览器本就把 rAF 节流到≈0)。
      try {
        var _wp = document.getElementById("watch-panel");
        if (!(_wp && _wp.classList.contains("hidden")) && !document.hidden) render();
      } catch (_e) { render(); }
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function stopPlaybackLoop() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
  }

  function wireMediaSources() {
    const video = document.getElementById("watch-video");
    const audio = document.getElementById("watch-audio-preview");
    [video, audio].forEach((el) => {
      if (!el) return;
      const onPlay = () => {
        state.mode = "playback";
        state.timeSource = el;
        // CSSOS_PHASE2_PLAYBACK_FLOWING_HUES 20260420 — Jing:
        //   "播放媒体时，进度条也和输出时一样，随机颜色流动，直到播放完毕，
        //    进度条闪爆一下就消失。"
        // Keep the 5s stage rotation running during playback so the gradient
        // palette keeps cycling through the 6 stage hues — that's the
        // "random colors flowing" the user wants, matching how the bar
        // looks during render/output. The bar's *length* is still driven by
        // currentTime/duration (playback mode), only the hue seed rotates.
        // The SMIL gradient translate (HUE_FLOW_MS) keeps doing the wave
        // inside each palette. The `ended` handler's flash-explode then
        // fade-out is unchanged.
        cancelEndBurst();
        show();
        startRotation();
        render();
        if (!el.paused) startPlaybackLoop();
      };
      const onPause = () => {
        if (state.timeSource !== el) return;
        render();
        stopPlaybackLoop();
      };
      const onEnded = () => {
        if (state.timeSource !== el) return;
        stopPlaybackLoop();
        if (state.perimeter > 0) {
          state.trail.setAttribute(
            "stroke-dasharray",
            `${state.perimeter} 0`
          );
        }
        triggerEndBurst();
      };
      el.addEventListener("play", onPlay);
      el.addEventListener("playing", onPlay);
      el.addEventListener("timeupdate", () => {
        if (state.mode === "playback" && state.timeSource === el) render();
      });
      el.addEventListener("pause", onPause);
      el.addEventListener("ended", onEnded);
      el.addEventListener("seeking", () => {
        if (state.mode === "playback" && state.timeSource === el) render();
      });
      el.addEventListener("seeked", () => {
        if (state.mode === "playback" && state.timeSource === el) render();
      });
    });
  }

  function triggerEndBurst() {
    if (!state.wired || !state.svg) return;
    cancelEndBurst();
    state.svg.classList.remove("is-end-burst");
    // eslint-disable-next-line no-unused-expressions
    state.svg.getBoundingClientRect();
    state.svg.classList.add("is-end-burst");
    state.endBurstTimer = setTimeout(() => {
      state.endBurstTimer = 0;
      if (!state.wired || !state.svg) return;
      state.svg.classList.remove("is-end-burst");
      hide();
      state.mode = "idle";
      state.timeSource = null;
    }, END_BURST_MS + 40);
  }

  function cancelEndBurst() {
    if (state.endBurstTimer) {
      clearTimeout(state.endBurstTimer);
      state.endBurstTimer = 0;
    }
    if (state.svg) state.svg.classList.remove("is-end-burst");
  }

  // ---------- show/hide/reset ---------------------------------------------

  function show() {
    if (!state.wired) return;
    state.svg.classList.remove("is-fading");
    state.svg.classList.add("is-active");
    if (state.mode === "render") startRotation();
  }

  function hide() {
    if (!state.wired) return;
    state.svg.classList.remove("is-active");
    state.svg.classList.add("is-fading");
    stopPlaybackLoop();
    stopRotation();
  }

  function reset() {
    if (!state.wired) return;
    STAGES.forEach((k) => {
      state.perStage[k] = 0;
      state.done[k] = false;
    });
    state.mode = "idle";
    state.timeSource = null;
    state.rotationIndex = 0;
    stopRotation();
    stopPlaybackLoop();
    state.svg.classList.remove("is-fading");
    state.svg.classList.remove("is-waiting");
    state.svg.classList.remove("is-done-static");
    // Restore gradient stroke in case a prior done-state left it solid.
    if (state.trail) state.trail.setAttribute("stroke", `url(#${state.gradientId})`);
    applyStageHue(STAGE_HUE[STAGES[0]]);
    render();
  }

  function setProgress(stageKey, pct) {
    if (!state.wired || !STAGES.includes(stageKey)) return;
    // During playback, ignore stray render events — playback is the
    // source of truth.
    if (state.mode === "playback") return;
    const firstRenderCall = state.mode !== "render";
    state.mode = "render";
    state.perStage[stageKey] = Math.max(0, Math.min(100, Number(pct) || 0));
    show();
    if (firstRenderCall) startRotation();
    render();
  }

  function setDone(stageKey) {
    if (!state.wired || !STAGES.includes(stageKey)) return;
    if (state.mode === "playback") return;
    const firstRenderCall = state.mode !== "render";
    state.mode = "render";
    state.done[stageKey] = true;
    state.perStage[stageKey] = 100;
    show();
    if (firstRenderCall) startRotation();
    render();
  }

  // Public API — same surface as the old cssmvStageBars module so existing
  // call sites in app.mv-pipeline-panel.js etc. keep working.
  globalThis.cssmvStageBarsShow = show;
  globalThis.cssmvStageBarsHide = hide;
  globalThis.cssmvStageBarsReset = reset;
  globalThis.cssmvStageBarsSetProgress = setProgress;
  globalThis.cssmvStageBarsSetDone = setDone;
  globalThis.cssmvStageBarsStageList = () => STAGES.slice();
})();
