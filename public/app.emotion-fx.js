/* CSSOS_WAVE_668 #44 — 情绪字幕特效层(参数化, 三层优先级).
 *
 * 逐字情绪字幕真"有情绪": 每字【蹦】(pop, 幅度∝该字 emotion_intensity), 峰值字【爆】(burst),
 * 并可【全屏闪】(夸张)。全部吃后端逐字 emotion_intensity(subtitle token), 零实时音频、永不掉声
 * (见记忆: 播放元素永不接 Web Audio)。
 *
 * 三层优先级("在哪里用在哪里改" + "管理员设的值=中位"):
 *   硬默认 DEFAULTS  <  平台默认 platform(管理员设, 后端下发, =拉杆中位)  <  用户偏好 user(本人覆盖)
 *   有效值 = {...DEFAULTS, ...platform, ...user}
 *
 * API(右击「多语言/多声线」拉杆小窗用, 也可控制台直调):
 *   cssosSetEmotionFX({bounce:0.5})            // 设【用户偏好】(本人), 即时生效+落盘
 *   cssosSetEmotionPlatformDefaults({...})      // 设【平台默认】(管理员保存后端后同步本地)
 *   CSSOS_EMOTION_FX  / cssosEmotionFXLayers()  // 查有效值 / 查三层
 */
(function () {
  "use strict";
  // CSSOS_WAVE_688 — 硬默认拔到「疯牛」档(Jing: 必须像疯牛一样爆)。这是保底地板, 即使后端
  // /api/emotion-fx-defaults 拉不到, 字幕也已经狂暴。burstThreshold 降到 0.5 → 逐字情绪强度
  // 均值 0.65, 大量字越线触发「爆」+ 全屏闪。平台默认(管理员)仍可在此之上微调。
  var DEFAULTS = {
    bounce: 0.7, lift: 20, popDurMs: 360, glow: 1.8,
    burstThreshold: 0.5, burstScale: 2.8, burstDurMs: 600,
    flash: 0.95, fullscreen: true,
    pitchSpread: 26   // ③ 音高旋律线: 字随音高上下浮动的最大幅度(px); 0 = 关
  };
  var EMO_RGB = {
    ignite: "255,150,60", joy: "255,214,96", calm: "120,224,212",
    intimate: "255,170,150", resolve: "150,200,255", grief: "150,150,230"
  };
  var K_PLATFORM = "cssos.emotionfx.platform";
  var K_USER = "cssos.emotionfx.user";

  function readJson(k) { try { var v = JSON.parse(localStorage.getItem(k) || "{}"); return (v && typeof v === "object") ? v : {}; } catch (e) { return {}; } }
  var platform = readJson(K_PLATFORM);   // 管理员设的平台默认(本地缓存, 后端为准)
  var userPref = readJson(K_USER);       // 用户本人覆盖(仅存其改过的键)
  var FX = {};

  function recompute() {
    FX = Object.assign({}, DEFAULTS, platform, userPref);
    globalThis.CSSOS_EMOTION_FX = FX;
    apply();
  }
  function apply() {
    var r = document.documentElement.style;
    r.setProperty("--cssfx-bounce", String(FX.bounce));
    r.setProperty("--cssfx-lift", String(FX.lift));
    r.setProperty("--cssfx-pop-dur", FX.popDurMs + "ms");
    r.setProperty("--cssfx-glow", String(FX.glow));
    r.setProperty("--cssfx-burst-scale", String(FX.burstScale));
    r.setProperty("--cssfx-burst-dur", FX.burstDurMs + "ms");
    r.setProperty("--cssfx-flash", String(FX.flash));
    r.setProperty("--cssfx-pitch-spread", (FX.pitchSpread != null ? FX.pitchSpread : 14) + "px");
    try { document.documentElement.classList.toggle("cssfx-fullscreen-on", !!FX.fullscreen); } catch (e) {}
  }

  // CSSOS_WAVE_705 — 关键修复: 桌面影院用 panel.requestFullscreen() → #watch-panel 成全屏元素,
  // 挂在 body 上的特效层在【全屏元素之外 → 完全不可见】(Jing 一直"看不到爆"的真因)。
  // 解决: 特效层挂到【当前全屏元素】(没有就 #watch-panel, 再没有才 body), 并在全屏切换时重新归位。
  function fxHost() {
    // 原生全屏时【必须】挂到全屏元素(否则不渲染)。
    var fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs) return fs;
    // CSSOS_WAVE_1004b/1018 20260619 — Jing 实测: "MV 真全屏影院"其实是 watch 面板【最大化】
    // (非 OS requestFullscreen, 也无独立 cinema-stage —— 那是早期设计遗留, 现已无任何代码创建,
    // W1018 删除空引用)。watch 面板打开且在前时, 把特效层挂进它的 .watch-screen(情绪字幕
    // #watch-subtitle 本就在这里且可见 → 同处必可见), 爆字就在 MV 上炸开, 不再漏到主页。
    try {
      var wp = document.getElementById("watch-panel");
      if (wp && !wp.classList.contains("hidden") && wp.dataset.minimized !== "true") {
        return wp.querySelector(".watch-screen") || wp;
      }
    } catch (_e) {}
    return document.body || document.documentElement;
  }
  function homeLayer(el) {
    try {
      var host = fxHost();
      if (el && host && el.parentNode !== host) host.appendChild(el);
    } catch (_e) {}
  }
  // 全屏进/出时把三层都搬到新宿主, 保证任何模式下都可见。
  function rehomeAll() {
    [document.getElementById("cssfx-flash-overlay"),
     document.getElementById("cssfx-confetti"),
     document.getElementById("cssfx-center-burst")].forEach(function (el) { if (el) homeLayer(el); });
  }
  try {
    document.addEventListener("fullscreenchange", rehomeAll);
    document.addEventListener("webkitfullscreenchange", rehomeAll);
    // CSSOS_WAVE_1004 — 影院进/出也要 re-home(影院非原生全屏, fullscreenchange 不触发)。
    // 延一拍等 #cssos-cinema-stage 挂好/移除后再归位。
    document.addEventListener("cssos:cinema-toggle", function () { setTimeout(rehomeAll, 60); });
    document.addEventListener("cssos:panelclose", function () { setTimeout(rehomeAll, 60); });
  } catch (e) {}

  var flashEl = null;
  function ensureFlash() {
    if (!flashEl) flashEl = document.getElementById("cssfx-flash-overlay");
    if (!flashEl) {
      flashEl = document.createElement("div");
      flashEl.id = "cssfx-flash-overlay";
      flashEl.setAttribute("aria-hidden", "true");
    }
    homeLayer(flashEl);   // 每次都确认挂在当前全屏宿主下
    return flashEl;
  }
  globalThis.cssosEmotionFlash = function (emotion, intensity) {
    if (globalThis.cssosEmotionSubtitlesOff === true) return;   // W725 — 情绪字幕主开关(关 = 只留普通字幕)
    if (globalThis.cssosReverentMode === true) return;   // W1705 — 庄严档(圣诗): 无全屏闪
    if (!FX.fullscreen || !FX.flash) return;
    try {
      var el = ensureFlash();
      var rgb = EMO_RGB[String(emotion || "").toLowerCase()] || "255,224,140";
      var peak = Math.max(0, Math.min(1, Number(intensity) || 0.8)) * Number(FX.flash);
      el.style.setProperty("--cssfx-flash-rgb", rgb);
      el.style.setProperty("--cssfx-flash-peak", peak.toFixed(3));
      el.style.setProperty("--cssfx-flash-dur", (FX.burstDurMs || 520) + "ms");
      el.classList.remove("is-flash"); void el.offsetWidth; el.classList.add("is-flash");
      // CSSOS_WAVE_726 — 天女散花(从天而降)做成可选: 默认关; 用户在面板开启后, 峰值字时才撒。
      spawnConfetti(emotion, peak);   // 内部 cssosConfettiTopDown !== true 直接 return
    } catch (e) {}
  };

  // ── 天女散花 confetti(峰值庆祝)──────────────────────────────────────────
  var PETALS = ["🌸", "🌺", "🌷", "💮", "✨", "🎉", "💖", "🌟"];
  var EMO_PETALS = {
    joy: ["🌸","🌟","✨","🎉"], ignite: ["🎉","💥","✨","🌟"], resolve: ["🌸","💮","✨","💖"],
    grief: ["🤍","💧","✨"], calm: ["🌸","💮","✨"], intimate: ["💖","🌸","✨"],
  };
  var confettiLayer = null;
  function ensureConfettiLayer() {
    if (!confettiLayer) confettiLayer = document.getElementById("cssfx-confetti");
    if (!confettiLayer) {
      confettiLayer = document.createElement("div");
      confettiLayer.id = "cssfx-confetti";
      confettiLayer.setAttribute("aria-hidden", "true");
    }
    homeLayer(confettiLayer);
    return confettiLayer;
  }
  // CSSOS_WAVE_721 — 内容联动 emoji 池: 优先用本曲 AI 生成的 theme_emoji(西部→🤠🐎🔫, 圣城→🕊️🏛️🌟),
  // 没有才回退情绪默认/花。让 confetti + 器乐 emoji 都"长在歌曲内容里", 不再千篇一律。
  function _themePool(fallback) {
    try {
      var th = globalThis.cssosWorkThemeEmoji;
      if (Array.isArray(th) && th.length >= 3) return th;
    } catch (e) {}
    return fallback;
  }
  var _lastConfetti = 0;
  function spawnConfetti(emotion, peak) {
    if (globalThis.cssosEmotionSubtitlesOff === true) return;
    if (globalThis.cssosReverentMode === true) return;   // W1705 — 庄严档: 无彩纸/花瓣
    if (globalThis.cssosConfettiTopDown !== true) return;   // W726 — 天女散花(从天而降)默认关, 用户可开
    var now = (globalThis.performance && performance.now) ? performance.now() : 0;
    if (now && now - _lastConfetti < 420) return; // 节流: 别每字都撒, 保持"庆祝"的稀有感
    _lastConfetti = now;
    var layer = ensureConfettiLayer();
    var pool = _themePool(EMO_PETALS[String(emotion || "").toLowerCase()] || PETALS);
    // 数量 ∝ 峰值强度(0.8→16, 1.0→26), 越激动撒越多。
    var n = Math.round(14 + 12 * Math.max(0, Math.min(1, Number(peak) || 0.8)));
    var frag = document.createDocumentFragment();
    for (var i = 0; i < n; i++) {
      var p = document.createElement("span");
      p.className = "cssfx-petal";
      p.textContent = pool[(Math.random() * pool.length) | 0];
      var startX = (Math.random() * 100).toFixed(2);        // vw 起点
      var drift = (Math.random() * 36 - 18).toFixed(1);     // 横向飘移 vw
      var rot = ((Math.random() * 720 - 360)).toFixed(0);   // 旋转
      var dur = (1.7 + Math.random() * 1.4).toFixed(2);     // 1.7–3.1s
      var delay = (Math.random() * 0.26).toFixed(2);
      var sz = (0.9 + Math.random() * 1.5).toFixed(2);      // em
      p.style.cssText =
        "left:" + startX + "vw;" +
        "--pf-drift:" + drift + "vw;" +
        "--pf-rot:" + rot + "deg;" +
        "--pf-dur:" + dur + "s;" +
        "--pf-delay:" + delay + "s;" +
        "font-size:" + sz + "em;";
      frag.appendChild(p);
    }
    layer.appendChild(frag);
    // 清理: 最长 ~3.4s 后移除本批
    setTimeout(function () {
      try { while (layer.firstChild && layer.childNodes.length > 140) layer.removeChild(layer.firstChild); } catch (_e) {}
    }, 60);
    setTimeout(function () {
      try {
        var kids = layer.querySelectorAll(".cssfx-petal");
        for (var k = 0; k < Math.min(kids.length, n); k++) { if (kids[k]) layer.removeChild(kids[k]); }
      } catch (_e) {}
    }, 3600);
  }
  globalThis.cssosEmotionConfettiBurst = spawnConfetti; // 供调试/手动触发

  // ── 屏幕中央爆(情绪字幕)──────────────────────────────────────────────────
  // CSSOS_WAVE_692 — Jing: 唱到的字/词在【屏幕中央】爆一下(一闪), 大小/时长按【唱腔时长×强度】。
  // 不一定套圈圈(气泡偶尔)。左下角普通字幕照常安静; 这是【叠加】的情绪层。compositor-safe。
  var centerLayer = null;
  function ensureCenterLayer() {
    if (!centerLayer) centerLayer = document.getElementById("cssfx-center-burst");
    if (!centerLayer) {
      centerLayer = document.createElement("div");
      centerLayer.id = "cssfx-center-burst";
      centerLayer.setAttribute("aria-hidden", "true");
    }
    homeLayer(centerLayer);
    return centerLayer;
  }
  // text=要爆的字/词; emotion=情绪(配色); intensity=0..1(决定大小); durSec=唱腔时长(决定停留);
  // emoji=该情绪 emoji(可选)→ 渲染在大字【背后】做柔光背景(Jing: 字幕在上, 背景是 emoji, 全屏爆)。
  // CSSOS_WAVE_702 — 重做: 一个 burst = 【emoji 背景层(后)+ 发光大字(前)】的组合, emoji 不再占字幕轨。
  globalThis.cssosEmotionCenterBurst = function (text, emotion, intensity, durSec, emoji, scatter) {
    try {
      if (globalThis.cssosEmotionCenter === false) return;
      var t = String(text || "").trim();
      if (!t) return;
      var layer = ensureCenterLayer();
      var rgb = EMO_RGB[String(emotion || "").toLowerCase()] || "255,224,140";
      var inten = Math.max(0, Math.min(1, Number(intensity) || 0.6));
      // 字号: 强度 0.5→3.2rem, 1.0→7.5rem(越激动越大)。中文字少可更大。
      var sz = (2.6 + inten * 5.0).toFixed(2);
      // CSSOS_WAVE_705 — Jing: 爆入瞬间咬中唱点(快), 之后【延时淡出】(不必严格唱腔时长)。
      // 停留拉长: 0.9s 起、上限 2.4s, 让中央那个字"爆完慢慢透明隐去", 截图也抓得住。
      var dwell = Math.max(0.9, Math.min(2.4, (Number(durSec) || 0.5) * 1.0 + 0.6));
      // 组合容器: emoji 背景 + 大字前景, 共用同一缩放/淡出节奏。
      var grp = document.createElement("div");
      grp.className = "cssfx-center-grp";
      grp.style.cssText = "--cb-rgb:" + rgb + ";--cb-dur:" + dwell.toFixed(2) + "s;";
      // CSSOS_WAVE_716 — scatter: 不在中央, 全屏随机一个安全位置爆(避开顶部搜索/底部胶囊区)。
      if (scatter) {
        grp.classList.add("is-scatter");
        grp.style.left = (8 + Math.random() * 74).toFixed(1) + "%";
        grp.style.top = (14 + Math.random() * 58).toFixed(1) + "%";
      }
      var emo = String(emoji || "").trim();
      if (emo) {
        var bg = document.createElement("div");
        bg.className = "cssfx-center-emoji";
        bg.textContent = emo;
        // emoji 背景比大字更大(2.4×), 柔光/半透明, 衬在字后。
        bg.style.cssText = "font-size:" + (parseFloat(sz) * 2.35).toFixed(2) + "rem;";
        grp.appendChild(bg);
      }
      var el = document.createElement("div");
      el.className = "cssfx-center-word";
      el.textContent = t;
      el.style.cssText =
        "font-size:" + sz + "rem;" +
        "--cb-glow:" + (0.4 + inten * 0.6).toFixed(2) + ";";
      grp.appendChild(el);
      // W1612 — center 组并发硬顶: 双方逐字快爆时同时驻留的组也钉死(超 20 个删最旧), 防瞬时尖峰。
      try { while (layer.childElementCount > 20 && layer.firstChild) layer.removeChild(layer.firstChild); } catch (_e) {}
      layer.appendChild(grp);
      setTimeout(function () { try { if (grp && grp.parentNode) grp.parentNode.removeChild(grp); } catch (_e) {} }, Math.round(dwell * 1000) + 280);
    } catch (e) {}
  };

  // ── 整句累积爆(W720)──────────────────────────────────────────────────────────
  // Jing: 不再"单字一爆就消失"。一句字幕从第一个字开始, 逐字在【智能随机位置】爆出并【驻留+轻呼吸】,
  // 直到整句铺完(看起来是完整一句, 不死板但能读), 再【整句一起慢慢淡出】; 然后下一句。
  // "智能随机"= 按阅读顺序铺成松散网格(左→右、上→下)+ 抖动, 不是乱撒。字号 ∝ 情绪强度(每字不同)。
  var _lineStage = { key: null, els: [], spawned: null };

  /* CSSOS_WAVE_2425 20261201 — Jing「继续挖, 找到那个不释放的地方」。找到了, 而且算术对得上。
   *
   * ── 现场 ────────────────────────────────────────────────────────────────
   * 崩溃现场的占面名单(探针实测):
   *     div.cssfx-center-grp.is-line   2.0 MB 一块
   *     div.cssfx-center-emoji         2.0 MB 一块
   * emoji 是 sz×2.2rem(约 140~210px)外加 drop-shadow 0 0 38px —— 光晕【按包围盒算面】,
   * 每边各加 76px, 再乘 Retina 2× → 一块就是 2MB。(同 W2345: 8px 光晕付整屏 80MB。)
   * 而这些元素【是逐字新建的】: 一个字 = 一个 grp(2MB) + 一个 emoji(2MB) + 一个 word。
   *
   * ── 三个量级独立对上 ────────────────────────────────────────────────────
   *   正常唱速 2~3 字/秒 × ~4MB  =  8~12 MB/s   ← 实测【可见时】中位 9.40 MB/s
   *   高潮段字密 + 粒子多         =  40~110 MB/s ← 实测峰值 112 MB/s
   *   7~9 GB ÷ 9.4 MB/s          ≈ 12 分钟连唱  ← 加器乐段与隐藏时段正好是实测的 16~80 分钟
   * 这不是相关性, 是对账。
   *
   * ── 为什么上限挡不住 ────────────────────────────────────────────────────
   * GRP_CAP / SPARK_CAP 管的是【同时在屏几个】, 管不住【每秒新建几个】。一首歌 300 个字
   * 就新建 300 次, 每次 4MB, 上限一个字节都省不下来。W1446q 的注释说「删追不上」——
   * 真正要治的不是删得慢, 是建得多。
   *
   * ── 判据: 为什么确定漏的是合成面而不是 DOM ─────────────────────────────
   * 页面隐藏时字幕 cue 照常走(timeupdate 只被节流不被停), 元素照建照删, 唯一不发生的是
   * 【画】。而隐藏时 0.80 MB/s、可见时 9.40 MB/s(245 个配对窗口)。
   * 元素 churn 两种状态都有, 内存只在可见时涨 → 账在合成层的后备存储上。
   *
   * ── 修法: 复用, 不新建。画面一个像素不变(Jing 2026-12-01 明确同意)──────
   * 预建一池 grp 循环用: emoji / 字 / 发光 / 动画 / 数量 / 上限 全部照旧, 只是元素不再销毁,
   * 于是合成面不再被反复申请。
   *
   * ⚠ 动画是 class 驱动的(cssfxLineIn + cssfxBreathe 在 .is-line 上,
   *   cssfxCenterEmojiPulse 在 .cssfx-center-emoji 上, cssfxLineFade 在 .is-line-fade 上)。
   *   复用时必须【清 class → 强制重排 → 再加回去】, 否则动画不会重跑, 字会直接定格出现 ——
   *   那就是改了观感, 正是这一波承诺不碰的东西。 */
  var _grpPool = [];
  var GRP_POOL_MAX = 64;          // ≥ GRP_CAP(40) + 正在淡出的上一句, 留足余量
  var _useSeq = 0;                // 代次戳 —— 见下面 _releaseIfStill 的理由

  /* 清干净再交出去。
   * 动画为什么会重跑: _releaseGrp 归池前一定先把元素【摘出 DOM】, 而 CSS 动画是跟着
   * 渲染盒走的 —— 脱离时取消, 重新挂回去时从头开始。所以不需要"清 class 再强制重排"
   * 那套把戏(对脱离 DOM 的元素读 offsetWidth 根本不触发重排, 写了也是空转)。
   * 这里清 class / 清内联样式, 是为了不把上一次的 is-line-fade、is-nopunch、随机色、
   * 随机字体、随机倾角带到下一个字身上。 */
  function _resetGrpForReuse(grp) {
    grp.className = "";
    grp.style.cssText = "";
    var kids = grp.children;
    for (var i = 0; i < kids.length; i++) { kids[i].className = ""; kids[i].style.cssText = ""; }
  }
  /* 取一个 grp。池空就新建 —— 新建的也带齐两个子元素, 这样结构永远一致, 复用时不用再 append。 */
  function _acquireGrp() {
    var g = _grpPool.pop();
    if (g) { g.__cssosPooled = 0; _resetGrpForReuse(g); }
    else {
      g = document.createElement("div");
      g.appendChild(document.createElement("div"));   // [0] = 背景 emoji
      g.appendChild(document.createElement("div"));   // [1] = 大字
    }
    g.__cssosUse = ++_useSeq;      // 这一次使用的身份
    return g;
  }
  /* 只在【这个元素还是当初那一次使用】时才归池。
   *
   * 不加这道闸就会出一个很难查的毛病: 一个 grp 可能先被上限摘走并归池、紧接着被下一个字
   * 取出来用; 而上一句的 _fadeLine 在 1600ms 后还攥着它的引用, 到时候会给【一个正在用的
   * 新字】加 is-line-fade 并摘掉它 —— 屏幕上就是"字随机消失"。
   * 在复用之前这条路径无害(元素早已脱离 DOM, 摘了也是摘空气), 复用把它变成了真 bug。
   * 同一个道理也适用于 no-accumulate 的 900ms 延时。 */
  function _releaseIfStill(g, use) { if (g && g.__cssosUse === use) _releaseGrp(g); }
  /* 归池。__cssosPooled 是必须的: 同一个 grp 可能【既被上限摘掉、又在 _lineStage.els 里等淡出】,
   * 两条路都会调到这里。不挡住就会同一个元素进池两次 → 被同时取出用在两个字上 → 画面错乱。 */
  function _releaseGrp(g) {
    if (!g || g.__cssosPooled) return;
    try { if (g.parentNode) g.parentNode.removeChild(g); } catch (_e) {}
    if (_grpPool.length >= GRP_POOL_MAX) return;
    g.__cssosPooled = 1;
    _grpPool.push(g);
  }
  // 返回【中心点】坐标(% of viewport)。CSS 用 translate(-50%,-50%) 以此为中心 → 贴边的字会
  // 超出屏幕约一半(媒体框只显示半个字), 但中心点 clamp 永远不会完全出屏。
  // CSSOS_WAVE_721 — 竖排(vertical): 拉丁语/移动端用竖排(横排会挤爆窄屏); CJK 桌面横排网格。
  function _stagePos(i, n, vertical, side, band, oneCol) {
    if (vertical) {
      // W1591 — 同框(cssosBurstBothSides=true)时: 字沿【四边环绕】爆(左列/右列/上排/下排轮流),
      //   中心留给演员的脸, 周边满屏更接近图2。默认关 → MV 情绪字幕不受影响(仍随机单侧)。
      if (globalThis.cssosBurstBothSides === true) {
        var _edge = i % 4, _wi = Math.floor(i / 4), _per = Math.max(1, Math.ceil(n / 4));
        var _step = _per > 1 ? Math.min(11, 74 / (_per - 1)) : 0, _px, _py;
        if (_edge === 0) { _px = 8 + (Math.random() * 6 - 3); _py = 16 + _wi * _step + (Math.random() * 4 - 2); }         // 左列
        else if (_edge === 1) { _px = 92 + (Math.random() * 6 - 3); _py = 16 + _wi * _step + (Math.random() * 4 - 2); }   // 右列
        else if (_edge === 2) { _py = 12 + (Math.random() * 5 - 2.5); _px = 14 + _wi * _step + (Math.random() * 5 - 2.5); } // 上排
        else { _py = 88 + (Math.random() * 5 - 2.5); _px = 14 + _wi * _step + (Math.random() * 5 - 2.5); }                 // 下排
        return { x: Math.max(3, Math.min(97, _px)), y: Math.max(6, Math.min(94, _py)) };
      }
      // CSSOS_WAVE_731v 20260613 — Jing: 英文(非CJK)无论横竖屏, 中央爆的词【一律单列竖排、
      // 一个单词一行】, 随机靠左/右。oneCol=true 时强制单列(不再长句分两列)。
      var cols = oneCol ? 1 : Math.max(1, Math.min(2, Math.round(n / 9)));
      var perCol = Math.ceil(n / cols);
      var col = Math.floor(i / perCol), within = i % perCol;
      // CSSOS_WAVE_858 — Jing「行距没生效: 只 3 个词却均摊上中下占满全屏」根因: 原 ySpan 固定 64%, 行距=
      // 64/(行数-1) → 词少也撑满。改【固定行距 ~9%/行】: 行少→紧凑(3 词 ≈18% 高, 居中一小块), 行多→
      // 才撑开(封顶 78%)。背景 emoji 可重叠, 字本身行距正常即可。
      // CSSOS_WAVE_858 — Jing「行少紧凑居上(左上角), 不要居中」: 从顶部 ~12% 起向下排, 固定行距 ~9%/行
      // (背景emoji可重叠)。3 词 → 12/21/30%(左上一小列); 长列向下撑(封顶仍在屏内)。不再垂直居中。
      var yStep = perCol > 1 ? Math.min(9, 80 / (perCol - 1)) : 0;
      var y0 = 12;   // 顶部起点(居上)
      // 竖排【靠左 or 靠右】更贴边框(原 29/71 → 16/84 → CSSOS_WAVE_1034 8/92 更靠边, Jing「左右再靠边一点」)。
      var base = (side === "right") ? 92 : 8;
      var xCenter = cols > 1 ? (base + col * 13 - 6.5) : base;
      var x = xCenter + (Math.random() * 10 - 5);   // 横向 ±5 歪斜(原 ±3)
      var y = y0 + within * yStep + (Math.random() * 4 - 2);
      return { x: Math.max(3, Math.min(97, x)), y: Math.max(6, Math.min(94, y)) };
    }
    // 横排: 像横向流动的一整句, 短句单行, 长句折 2-3 行, 允许部分重叠("看得出是一整句")。
    // CSSOS_WAVE_726 — Jing: 桌面横排字间距太疏 → 改【固定紧凑步距 ~9.5%/字, 整句居中】, 字更抱团;
    // 长句才撑宽(封顶 88%), 抖动收小到 ±3, 不再各自飘远。
    var rows = Math.max(1, Math.min(3, Math.round(n / 7)));
    var perRow = Math.ceil(n / rows);
    var row = Math.floor(i / perRow), col2 = i % perRow;
    var STEP = 7.0;                                             // W729 — 更紧(背景大 emoji 允许部分重叠)
    var xSpan = Math.min(86, Math.max(0, (perRow - 1) * STEP));
    // CSSOS_WAVE_851 — 行更紧凑(15→11), 更歪斜。
    var ySpan2 = Math.min(34, Math.max(0, (rows - 1) * 11));
    // W851 — 横排更贴上下边框(原 22/78 → 14/86), 让中央主景更干净。
    var bandY = band === 2 ? 86 : 14;
    var x0 = 50 - xSpan / 2, y02 = bandY - ySpan2 / 2;
    var colStep = perRow > 1 ? xSpan / (perRow - 1) : 0;
    var rowStep = rows > 1 ? ySpan2 / (rows - 1) : 0;
    var x2 = x0 + col2 * colStep + (Math.random() * 6 - 3);
    var y2 = y02 + row * rowStep + (Math.random() * 8 - 4);   // 纵向 ±4 歪斜(原 ±3)
    return { x: Math.max(3, Math.min(97, x2)), y: Math.max(7, Math.min(93, y2)) };
  }
  function _fadeLine(stage) {
    if (!stage || !stage.els || !stage.els.length) return;
    /* W2425 — 带着代次戳一起拿。只给【还是这一次使用】的元素加淡出 / 归池,
     * 被上限提前摘走又被别的字领走的那些, 现在已经不归这一句管了。 */
    var els = stage.els.map(function (el) { return { el: el, use: el.__cssosUse }; });
    els.forEach(function (r) { try { if (r.el.__cssosUse === r.use) r.el.classList.add("is-line-fade"); } catch (e) {} });
    setTimeout(function () { els.forEach(function (r) { _releaseIfStill(r.el, r.use); }); }, 1600);
  }
  globalThis.cssosFadeBurstLine = function () {
    if (_lineStage.key !== null) { _fadeLine(_lineStage); _lineStage = { key: null, els: [], spawned: null }; }
  };
  // CSSOS_WAVE_821 20260616 — Jing「App 连播几首就崩回主界面」根治(DOM 爆炸真凶)。
  // 情绪FX的 spark/edge/center/line-stage 元素喷进【常驻浮层】, 各自靠 3-4s 自清定时器;
  // 切歌/停止时这些定时器对 detach 的浮层空放(silent no-op)→ 元素残留, 连播几首累积上千 SPAN
  // → iOS WKWebView 撞内存顶被杀(表现为"返回主界面")。这里提供一个【硬清空】: 切歌/停止/关面板
  // 时把三个浮层一次性清空 + 复位 line-stage, 让每首轻装上阵(innerHTML="" 比逐 removeChild 省重排)。
  globalThis.cssosClearAllBurstFx = function () {
    try {
      ["cssfx-confetti", "cssfx-center-burst", "cssfx-spark"].forEach(function (id) {
        var el = document.getElementById(id);
        if (el && el.childNodes.length) el.innerHTML = "";
      });
    } catch (_e) {}
    try { _lineStage = { key: null, els: [], spawned: null }; } catch (_e2) {}
  };
  // CSSOS_WAVE_823b 20260616 — Jing 实证「退出影院后左上角 emoji 迟迟不消失」: W821 只在切歌清,
  // 退影院/暂停/结束/关面板时没清 → 最后一个 burst 元素留在固定浮层上(timer 在浮层被盖后空放)。
  // 这里把【退影院 / 全屏变化 / 关面板 / 媒体暂停 / 媒体结束】全挂上硬清空。
  (function wireBurstFxClear() {
    var clr = function () { try { globalThis.cssosClearAllBurstFx(); } catch (_e) {} };
    /* CSSOS_WAVE_2405 20261129 — Jing 的自动连播实测把这条接线的三个错一次抓全。
     *
     * ── 现场(2026-11-29 02:54, Safari 被 "reloaded because it was using
     *    significant memory" 强退, telemetry_memory_samples 逐分钟记录)──
     *   存活 2357s 层数 24  → 2381s 层数 130 → 2441s 143 → 2471s 165
     *   同期合成面只有 35~51MB、DOM 2880~3180、图/视/音全程 22/3/2 不变。
     *   占面名单里新冒出来的正是本模块的产物:
     *     div.cssfx-center-grp.is-line / div.cssfx-center-emoji / span.cssfx-spark-dot
     *   —— 不是层变大, 是【层只增不减】, 连播 40 分钟 175 首后攒到 165 层。
     *
     * ── 为什么 W821/W823b 的硬清空没救下来: 这一行有三个错, 叠在一起 ──
     *   ① 事件名不存在。监听的 "cssos:work-changed" 全仓库【0 处派发】;
     *      真实事件是 "cssos:work-id-changed"(27 个模块在用)。
     *   ② 挂错了对象。真实事件是 window.dispatchEvent 派发的, 而这里挂在 document 上
     *      —— 名字就算对也收不到(window 上派发的事件不会下传到 document)。
     *   ③ 就算前两条都对, 也【还不够】: W1845b 早已实证自动连播常常压根不调
     *      cssosBindToWorkId, 于是连真事件都不发。本次 9 次换歌里 6 次是 srcmiss。
     *   所以「切歌时清空」从上线那天起一次都没执行过; 而 24 小时连播又不会触发
     *   pause / ended / 关面板 / 退影院 —— 四个幸存的触发点全都用不上。
     *
     * ── 改法: 名字补齐 + window 与 document 都挂 + 再加一条不依赖契约的地面真相 ──
     * 第三条照搬 app.track-leak-ledger.js 的判据(音频/视频 src 变了就是换歌),
     * 它不依赖任何模块守约 —— 这正是 W1845b 当初选它当真相的理由。 */
    try {
      ["cssos:cinema-toggle", "cssos:panelclose",
       "cssos:work-changed",        // 旧名: 没人派发, 留着无害, 删它不是本波的事
       "cssos:work-id-changed",     // ① 真实事件名
       "cssos:playlist-advance",    // 连播前进(部分路径只发这个)
       "fullscreenchange", "webkitfullscreenchange"].forEach(function (ev) {
        var h = function () { setTimeout(clr, 60); };
        document.addEventListener(ev, h, false);
        try { window.addEventListener(ev, h, false); } catch (_e2) {}   // ② 两边都挂
      });
    } catch (_e) {}
    /* ③ 地面真相兜底: src 变了 = 换歌了, 不问是谁、也不要求谁来通知。
     * 1.5s 一次只读两个元素的 currentSrc, 开销可忽略; 只有真的变了才清一次。 */
    try {
      var _lastFxSrc = "";
      setInterval(function () {
        try {
          var a = document.getElementById("watch-audio-preview");
          var v = document.getElementById("watch-video");
          var s = String(((a && (a.currentSrc || a.src)) ||
                          (v && (v.currentSrc || v.src)) || "")).split("?")[0];
          if (!s) return;
          if (!_lastFxSrc) { _lastFxSrc = s; return; }
          if (s === _lastFxSrc) return;
          _lastFxSrc = s;
          clr();
        } catch (_e3) {}
      }, 1500);
    } catch (_e4) {}
    // 媒体暂停/结束(pause/ended 不冒泡, 直接挂元素; index.html 静态存在)。带重试以防元素晚到。
    var wireMedia = function () {
      ["watch-audio-preview", "watch-video"].forEach(function (id) {
        var el = document.getElementById(id);
        if (el && !el.__cssosBurstClrWired) {
          el.__cssosBurstClrWired = true;
          el.addEventListener("pause", clr);
          el.addEventListener("ended", clr);
        }
      });
    };
    try { wireMedia(); setTimeout(wireMedia, 1500); setTimeout(wireMedia, 5000); } catch (_e) {}
  })();
  // ── 以某点为中心的【小烟花】: 小 emoji 从该点向四周炸开, 不透明→透明消失(替代从天而降)。───
  var _sparkLayer = null;
  function ensureSparkLayer() {
    if (!_sparkLayer) _sparkLayer = document.getElementById("cssfx-spark");
    if (!_sparkLayer) {
      _sparkLayer = document.createElement("div");
      _sparkLayer.id = "cssfx-spark";
      _sparkLayer.setAttribute("aria-hidden", "true");
    }
    homeLayer(_sparkLayer);
    return _sparkLayer;
  }
  /* CSSOS_WAVE_2434b 20261202 — 【永不间断】: 火花层只改【写入频次】, 粒子一个不少。
   * (Jing 2026-12-02 明确同意: 「只少写、不改数量/颜色/四方飘入的任何参数, 画面逐帧一致」。)
   *
   * 实测这一层 89.5 条变更记录/秒, 其中:
   *     增  4.9 条/秒 携 102.5 个节点   ← 已经用 DocumentFragment, 一条带一批, 写得对
   *     删 84.6 条/秒 携  93.5 个节点   ← 逐个 removeChild, 一个点一条记录
   * 也就是说 94% 的量全出在【删】这一侧, 而删法本身是对的、只是没批量。
   *
   * 批量删只有一条路: DOM 规范里唯一能把多个 removedNodes 塞进一条记录的是
   * "replace all"(replaceChildren / innerHTML)。但那会把幸存粒子【摘下来再插回去】
   * → CSS 动画重启 → 每秒 5 次重启等于火花永远停在起点, 绝对不行。
   * 所以改成【按爆发分组】: 一次爆发的粒子装进一个 display:contents 的壳,
   * 删的时候删壳 = 一条记录带走整团。
   *
   * 为什么 display:contents 是安全的(不是"应该没事"):
   *   · 它【不生成任何盒子】→ 绝对定位的粒子的包含块仍然是 #cssfx-spark 本身
   *     (position:fixed; inset:0; 无 padding —— 已核对 style.watch.css:1426),
   *     left/top 的百分比解析分毫不差;
   *   · font-size 的 em 照常继承穿过它;
   *   · CSS 里没有任何 `#cssfx-spark > .cssfx-spark-dot` 这类子代选择器(已 grep 全仓),
   *     .cssfx-spark-dot / .cssfx-edge-dot 都是单类选择器, 多一层祖先不影响命中。
   *
   * 两种删法的区别, 以及为什么其中一种可以放手改:
   *   · 到点回收(3400/3800ms)—— 粒子的动画最长 3.0s, 到这一刻它【早已 opacity:0】。
   *     所以"删哪几个"在视觉上完全无差, 改成"各自带走自己那一团"是零风险。
   *   · 撞顶驱逐(SPARK_CAP=90, W2411)—— 这一种会在动画【进行中】杀掉粒子, 看得见。
   *     所以 _sparkEvict 一个粒子都不多删不少删: 仍然【从最旧的往后】按个数精确驱逐,
   *     只有当最旧那一团整团都该走时才整团删(省记录), 否则进壳里逐个修剪。
   *     顺序与数量与原来逐个 removeChild(layer.firstChild) 完全一致。 */
  function _sparkDots(layer) {
    var n = 0, c = layer.children;
    for (var i = 0; i < c.length; i += 1) n += (c[i].tagName === "SPAN") ? 1 : c[i].childElementCount;
    return n;
  }
  function _sparkEvict(layer, need) {
    var guard = 0;
    while (need > 0 && layer.firstElementChild && guard < 400) {
      guard += 1;
      var w = layer.firstElementChild;
      var c = (w.tagName === "SPAN") ? 1 : w.childElementCount;
      if (c === 0) { layer.removeChild(w); continue; }                 // 空壳: 顺手收掉, 不抵扣
      if (c <= need) { layer.removeChild(w); need -= c; continue; }    // 整团走 = 一条记录
      for (var i = 0; i < need && w.firstChild; i += 1) w.removeChild(w.firstChild);
      need = 0;
    }
  }

  function _fireworkAt(xPct, yPct, emotion, count) {
    try {
      if (globalThis.cssosEmotionSubtitlesOff === true) return;   // W726 — 字心烟花只受主开关管(不再被"天女散花"开关误关)
      if (globalThis.cssosReverentMode === true) return;   // W1705 — 庄严档(圣诗): 无字心烟花
      /* CSSOS_WAVE_1705 — Jing「圣诗要情绪字幕, 但庄严」: 庄严档【只砍嘉年华】(全屏闪/彩纸/花瓣/
       * 字心烟花), 逐字流入与逐字点亮【全部保留】。逐字点亮更像会众捧着圣诗本跟唱, 是庄严不是花哨;
       * 火花彩纸才是不端庄。开关: globalThis.cssosReverentMode = true。 */
      var layer = ensureSparkLayer();
      var pool = _themePool(EMO_PETALS[String(emotion || "").toLowerCase()] || PETALS);
      var nn = Math.max(3, Math.min(30, count || 6));   // W1118b — Jing 指令: 上限 16→30, 字心爆更多
      var frag = document.createDocumentFragment();
      for (var k = 0; k < nn; k++) {
        var p = document.createElement("span");
        p.className = "cssfx-spark-dot";
        p.textContent = pool[(Math.random() * pool.length) | 0];
        var ang = Math.random() * Math.PI * 2;
        var dist = 7 + Math.random() * 22;        // vmin
        p.style.cssText =
          "left:" + xPct.toFixed(1) + "%;top:" + yPct.toFixed(1) + "%;" +
          "font-size:" + (0.6 + Math.random() * 0.9).toFixed(2) + "em;" +
          "--sk-dx:" + (Math.cos(ang) * dist).toFixed(1) + "vmin;" +
          "--sk-dy:" + (Math.sin(ang) * dist).toFixed(1) + "vmin;" +
          "--sk-dur:" + (1.7 + Math.random() * 1.3).toFixed(2) + "s;";   // W726 — 慢一点淡出(延时, 别太快消失)
        frag.appendChild(p);
      }
      // CSSOS_WAVE_1446q 20260627 — Jing 真机 OOM 根治: 字心烟花 spark-dot 只靠 per-call
      // setTimeout(3400ms) 删, 无硬上限 → 高潮段逐字爆得快(每秒数字×30 dot)时创建盖过删除
      // → span 在 cssfx-spark 层无限累积 → DOM 破 OOM 阈值强退。加【硬顶】: 追加前若层内
      // 已超上限, 立即删最旧的, 把同时驻留的 spark 钉死在可控范围(视觉无差, 你也看不清 >180 个)。
      // W1612 — 峰值减负 600→300(>180 肉眼已难辨)。W1649 — 可被 cssosSparkCapOverride 压更低
      //   (同框在 Safari GPU 合成吃紧 → 设 ~90, 探针看不见 GPU 内存但会硬崩, 故主动砍粒子)。
      /* CSSOS_WAVE_2411 20261129 — 默认 300 改 90。这不是新判断, 是把上面 W1649 自己
       * 写下的那个数从"同框专用的 override"升成"全平台默认"。
       *
       * ── 为什么现在才动它 ──────────────────────────────────────────────────
       * W2410 给探针加了【按个数排】的占面名单, 第一次问出了"那两百多层到底是谁":
       *     层数 252 → span.cssfx-spark-dot      202 个   ← 占 80%
       *                div.cssfx-center-word       8 个
       *                div.cssfx-center-emoji      8 个
       *                div.cssfx-center-grp.is-line 8 个
       *     健康态 25 → 一个 cssfx 都没有
       * 也就是说 W2409 把 GRP_CAP 降到 40 之后, center 那条路径已经被压到个位数,
       * 真正撑爆的一直是【火花点】。此前几波我都盯错了元素 —— 因为旧名单按 MB 排,
       * 而 202 个小火花加起来还不到 3MB, 永远进不了榜。
       *
       * ── 202 不是撞顶, 是稳态 ───────────────────────────────────────────────
       * 每字喷 10~24 个点(下面 _fireworkAt(..., 10 + inten*14)), 逐字爆时每秒几个字
       * → 30~70 点/秒 × 3.4 秒寿命 ≈ 100~240 同时驻留。所以 300 这个顶【从来没生效过】,
       * 真正决定数量的是喷发速率乘以寿命。把顶压到 90 才是真的在限流。
       *
       * ── 代价 ───────────────────────────────────────────────────────────────
       * 上面 W1612 自己的话:「>180 肉眼已难辨」。90 是在高潮段少一些同时驻留的粒子,
       * 单次爆发的 10~24 个一个不少, 观感变化只在最密的那几秒。
       * cssosSparkCapOverride 照旧可改; 若 Jing 觉得淡了, 调它即可, 但每 +30 约多 30 层。 */
      var SPARK_CAP = (typeof globalThis.cssosSparkCapOverride === "number" && globalThis.cssosSparkCapOverride > 0) ? globalThis.cssosSparkCapOverride : 90;
      try { _sparkEvict(layer, _sparkDots(layer) + nn - SPARK_CAP); } catch (_eCap) {}
      var _burst = document.createElement("div");
      _burst.className = "cssfx-spark-burst";
      _burst.style.display = "contents";
      _burst.appendChild(frag);
      layer.appendChild(_burst);
      setTimeout(function () { try { _burst.remove(); } catch (_e) {} }, 3400);
    } catch (e) {}
  }
  globalThis.cssosFireworkAt = _fireworkAt;
  globalThis.cssosLineBurstWord = function (lineKey, i, n, text, emotion, intensity, prev) {
    try {
      if (globalThis.cssosEmotionSubtitlesOff === true) return;   // W725 — 情绪字幕主开关
      if (globalThis.cssosEmotionCenter === false) return;
      var t = String(text || "").trim();
      if (!t) return;
      if (_lineStage.key !== lineKey) {        // 新句: 上一句一起淡出, 起新句; 【按本句首字 + 屏幕方向定方位】
        _fadeLine(_lineStage);
        // CSSOS_WAVE_736 20260613 — Jing 排版规则(整句一致, 非逐字):
        //  · 竖屏 / App端: 所有语言【必须竖排左/右】, 绝不横排(否则撑破屏幕);
        //  · 桌面/横屏 + 拉丁(长单词): 只能竖排左/右(无论横竖屏);
        //  · 桌面/横屏 + CJK/方块字: 5 种 —— 横排(上/中/下) + 竖排(左/右), 随机。
        var _isCJK0 = /[぀-ヿ㐀-鿿가-힯]/.test(t);
        var _isApp = false, _portrait = false;
        try { _isApp = document.documentElement.classList.contains("cssos-app"); } catch (_e) {}
        try { _portrait = (window.innerHeight || 0) >= (window.innerWidth || 1); } catch (_e) {}
        /* CSSOS_WAVE_2370 20261123 — Jing:「情绪字幕还在以竖屏显示。请改进。」
         *
         * 画面按画幅铁律转了 90° 之后, 这一层也被转进了【横幅画布】
         * (app.mv-chrome-landscape.js 给 #cssfx-center-burst 套了 100vh×100vw + rotate(90deg))。
         * 于是上面那两个判据【比错了对象】—— 这正是 W1927 的老毛病:
         *   _portrait 量的是浏览器窗口(仍是竖的), 可字真正落进去的是那块横幅画布;
         *   _isApp 当初要强制竖排, 理由就是「App 永远竖屏」, 而现在画布已经是横的了。
         * 两条的前提都没了, 继续按它们走就会在一块 932×430 的横幅里排竖列, 字必然挤成一团。
         *
         * 判据只读 face-crop 写的那一个标记, 不自己判方向(与 W2368 同一条纪律)。 */
        var _mediaRot = false;
        try {
          var _wp0 = document.getElementById("watch-panel");
          _mediaRot = !!(_wp0 && _wp0.getAttribute("data-media-rotated") === "1");
        } catch (_e) {}
        var _portraitEff = _mediaRot ? false : _portrait;
        var _isAppEff    = _mediaRot ? false : _isApp;
        var _mustVert = _isAppEff || _portraitEff || !_isCJK0;   // 竖屏/App/拉丁 → 必竖排
        var _vert = _mustVert ? true : (Math.random() < 0.4); // CJK横屏: 40%竖 / 60%横(共5种)
        _lineStage = {
          key: lineKey, els: [], spawned: {},
          vertical: _vert,
          side: (Math.random() < 0.5 ? "left" : "right"),  // 竖排用: 左/右(边框)
          band: (Math.random() < 0.5 ? 0 : 2),             // 横排用: 上/下(边框, W736B 去掉中间, 不遮主景)
        };
      }
      if (_lineStage.spawned[i]) return;       // 每句每字只爆一次
      _lineStage.spawned[i] = 1;
      var layer = ensureCenterLayer();
      var rgb = EMO_RGB[String(emotion || "").toLowerCase()] || "255,224,140";
      var inten = Math.max(0, Math.min(1, Number(intensity) || 0.5));
      // CSSOS_WAVE_729 ③ — 字号按情绪(每字不同, 默认开); 关 = 统一字号。
      // W766b — Jing「中央爆字恢复之前的正常」: 撤销 W765 缩小, 还原原尺寸。
      var sz = (globalThis.cssosSubSizeByEmotion === false) ? "3.00" : (1.8 + inten * 2.6).toFixed(2);
      // W2540 — 像电影标题: 关键词大、虚词小(The Lord of the Rings)。情绪/音量照旧决定基准, 这里只拉开主次。
      try {
        if (globalThis.cssosSubSizeByEmotion !== false && globalThis.cssosIsSmallWord && globalThis.cssosIsSmallWord(t, prev)) {
          sz = Math.max(1.2, sz * 0.6).toFixed(2);
        }
      } catch (_e) {}
      // W736 — 方位由本句首字一次定好(_lineStage.vertical), 整句一致, 不再逐字重判。
      var isCJK = /[぀-ヿ㐀-鿿가-힯]/.test(t);
      var vertical = _lineStage.vertical;
      // W731v — 非 CJK(拉丁)竖排强制单列(一词一行); CJK 竖排可双列。
      var pos = _stagePos(i, Math.max(1, n), vertical, _lineStage.side, _lineStage.band, !isCJK);
      var grp = _acquireGrp();   // W2425 — 复用, 不新建。下面的赋值与原来逐字一样, 一处没改。
      // CSSOS_WAVE_729 ② — 爆大→延迟→收回(默认开); 关 = 直接到本身大小(加 is-nopunch)。
      grp.className = "cssfx-center-grp is-line" + (globalThis.cssosBurstScalePunch === false ? " is-nopunch" : "");
      grp.style.cssText = "--cb-rgb:" + rgb + ";left:" + pos.x.toFixed(1) + "%;top:" + pos.y.toFixed(1) + "%;";
      // CSSOS_WAVE_731r/s 20260612 — Jing 定义: 中央爆大字 = 【每字随机色】(不是每句)。每个字滚
      // 一个新随机色, 字用它上色 + 该字的【背景 emoji 用同色发光晕】(emoji 多色字形 color 改不动,
      // 但同色 halo 让字和它的专属背景 emoji 呼应)。参数化: globalThis.cssosBurstCharColor(默认开,
      // 面板「爆字随机色·每字」可关; 关了字保持白、emoji 无彩晕)。
      var _charColor = (globalThis.cssosBurstCharColor !== false)
        ? "hsl(" + ((Math.random() * 360) | 0) + ",92%,72%)"
        : null;
      // CSSOS_WAVE_721 #2 — 每字【大背景 emoji】: 比字大、半透明、随字驻留(不消失), 衬在字后。
      var bpool = _themePool(EMO_PETALS[String(emotion || "").toLowerCase()] || PETALS);
      var bemo = bpool[(Math.random() * bpool.length) | 0];
      /* W2425 — 两个子元素在池里就建好了, 这里只填内容。
       * 没有 bemo 时【不给 class 也不给内容】—— 那样它既不跑动画也不占合成面,
       * 和原来"根本不创建这个元素"在屏幕上完全等价。 */
      var bg = grp.children[0];
      if (bemo) {
        bg.className = "cssfx-center-emoji";
        bg.textContent = bemo;
        bg.style.cssText = "font-size:" + (parseFloat(sz) * 2.2).toFixed(2) + "rem;"
          + (_charColor ? "text-shadow:0 0 18px " + _charColor + ",0 0 38px " + _charColor + ";" : "");
      } else {
        bg.className = ""; bg.textContent = ""; bg.style.cssText = "";
      }
      var el = grp.children[1];
      el.className = "cssfx-center-word";
      el.textContent = t;
      // CSSOS_WAVE_745 — Jing「爆字幕/情绪字幕逐字随机切换字体」: 每字从脚本感知的字体池随机取
      // 一个字体(CJK→中日韩字体, 拉丁→那 92 个 Google fancy)。globalThis.cssosBurstRandomFont
      // 默认开, 面板「爆字随机字体·每字」可关(关 = 统一默认字体)。
      // CSSOS_WAVE_747 — 情绪字幕跟随字体切换总开关 cssosEmotionFontFollow(默认开, 字体设置菜单可关)
      // ∧ 逐字随机字体开关 cssosBurstRandomFont(默认开)。任一关 → 爆字用统一默认字体(冻结)。
      var _burstFont = (globalThis.cssosBurstRandomFont !== false &&
                        globalThis.cssosEmotionFontFollow !== false &&
                        typeof globalThis.cssosPickEmotionFont === "function")
        ? (function () { try { return globalThis.cssosPickEmotionFont(t) || ""; } catch (_e) { return ""; } })()   // W2540 文明联动
        : "";
      // CSSOS_WAVE_851 — Jing「不必那么整齐, 可歪歪斜斜」: 每字随机小旋转(±9°)。加在 word 元素
      // (不碰 grp 的爆字缩放动画), 让整句看着错落有致而不死板。
      var _tilt = (Math.random() * 18 - 9).toFixed(1);
      el.style.cssText = "font-size:" + sz + "rem;--cb-glow:" + (0.4 + inten * 0.6).toFixed(2) + ";"
        + "transform:rotate(" + _tilt + "deg);"
        + (_burstFont ? "font-family:" + _burstFont + ";" : "")
        + (_burstFont && globalThis.cssosEmotionFontIsHeavy && globalThis.cssosEmotionFontIsHeavy(_burstFont) ? "font-weight:400;" : "");
      if (_charColor) el.style.color = _charColor;
      // W2425 — 两个子元素由池保证已在位, 不再 appendChild(重复 append 会把顺序搞反)。
      // CSSOS_WAVE_1446q — 中央爆字 grp(每个含 emoji+word 两个 DIV)同样加硬顶: 高潮段逐字爆快
      // 时 grp 靠 per-line setTimeout 删追不上 → DIV 无限累积(DOM+2345/min)→ OOM。超上限即删最旧。
      /* CSSOS_WAVE_2409 20261129 — 120 这个上限挡住了 DOM, 没挡住【合成层】, 而后者才是
       * Safari 强退的真自变量。
       *
       * ── 实测(2026-11-29 连续四次强退的 post_mortem + 逐分钟采样)──
       *   层数随【歌曲播放秒数】线性爬升, 约 +2~3 层/秒, 与 play 事件次数无关:
       *     歌曲第 0s → 25 层 | 24s → 65 | 54s → 158 | 85s → 220 | 102s → 215 → 强退
       *   同期 DOM 2880~3180(没涨)、合成面 35~59MB(不高)、pressure 一直 green。
       *   占面名单里稳定出现 div.cssfx-center-grp.is-line 与 div.cssfx-center-emoji。
       *
       * ── 为什么 120 是灾难 ──────────────────────────────────────────────────
       * 每个 grp 里有两个【各自会被提升成合成层】的子元素(cssfx-center-emoji +
       * cssfx-center-word, 都带缩放动画和发光)。120 个 grp ≈ 240 个合成层 ——
       * 正是实测到的 215/220/391 这个量级。W1446q 当初按【DOM 条数】定这个上限,
       * 目标达成了(DOM 全程平稳), 但同一个数换算成合成层就是两三百, 而 WebKit
       * 是按层分配后备存储和瓦片的。上限本身成了病灶。
       *
       * ── 为什么是降上限, 而不是修清理 ───────────────────────────────────────
       * W1446q 的注释已经写明「grp 靠 per-line setTimeout 删追不上」: 高潮段逐字快爆时,
       * 这个 cap 就是热路径上【唯一真正起作用】的边界。修 setTimeout 治不了追不上,
       * 降 cap 才是对症的那一刀。
       *
       * ── 取值与代价 ─────────────────────────────────────────────────────────
       * 40: 一句歌词通常 10~20 字/词, 40 足够装下【当前句 + 正在淡出的上一句】;
       * 换算成合成层约 80, 比原来降一半以上, 离 25 的稳态也只差一个量级内。
       * 代价说明白: 若某一句超过 40 个字/词【同时在屏】, 它最早的几个字会被提前移除。
       * 这是一个纯数字, 嫌短就调大 —— 但每 +10 就多约 20 个合成层, 请对着现场数据调。 */
      try {
        var GRP_CAP = 40;
        var _go = (layer.childElementCount || 0) - GRP_CAP;
        // W2425 — 摘下来归池, 不丢掉。上限的行为(超了就摘最旧)一个字没改。
        for (var _g = 0; _g < _go && layer.firstChild; _g++) _releaseGrp(layer.firstChild);
      } catch (_eGc) {}
      layer.appendChild(grp);
      // W1591 — 不累积模式(同框 cssosBurstNoAccumulate=true): 每字爆完 ~900ms 就【自移除】(不进整句
      //   淡出队列)+ 少喷烟花 → "爆完马上释放内存"。默认关 → MV 仍整句累积淡出(招牌不动)。
      if (globalThis.cssosBurstNoAccumulate === true) {
        (function (_g, _u) { setTimeout(function () { _releaseIfStill(_g, _u); }, 900); })(grp, grp.__cssosUse);   // W2425 — 归池, 带代次戳
        _fireworkAt(pos.x, pos.y, emotion, 4 + Math.round(inten * 4));   // 少喷(4–8), 快清
      } else {
        _lineStage.els.push(grp);
        // CSSOS_WAVE_721 #3 — 以【该字为中心】炸开小烟花(小 emoji 向四周扩散, 不透明→透明),
        // 取代"从天而降"。数量 ∝ 情绪强度。
        _fireworkAt(pos.x, pos.y, emotion, 10 + Math.round(inten * 14));   // W1118b — Jing 指令: 字心小 emoji 爆多一点(原 5–12 → 10–24)
      }
    } catch (e) {}
  };

  // ── 器乐段 emoji 脉冲(前奏/间奏/尾声: 有音乐没歌词, 也别浪费高音)──────────────────
  // CSSOS_WAVE_716 — Jing: "前奏那段虽然没歌词, 但有音乐呀, 不是应该爆一些 emoji 吗?"
  //   [Music...] 段播放时, 让 emoji 跟着节奏闪/飘(天女散花 + 偶尔中央爆一个音乐 emoji), 半透明
  //   不遮画面。节流 ~1.4s, 随机大小/停留/emoji → 有"跳动/呼吸"感而不喧宾夺主。
  var _lastMusicPulse = 0;
  var MUSIC_EMOJI = ["🎵", "🎶", "✨", "🌟", "💫", "🎼", "🎷", "🎻", "🪕", "🥁", "🌸", "💖"];
  // CSSOS_WAVE_721 #6 — 器乐段(前奏/间奏/尾声): emoji 从【四边框向内飘进】(取代从天而降),
  // 密度【响应音量】(globalThis.cssosCurrentVolume 0..1: 大→多, 小→少)。无音量数据时用中等随机。
  globalThis.cssosMusicGapPulse = function (emotion) {
    try {
      if (globalThis.cssosEmotionSubtitlesOff === true) return;   // W725 — 情绪字幕主开关
      if (globalThis.cssosMusicGapEmoji === false) return;        // 仅吃自己的开关(不再被"天女散花"开关误关)
      var now = (globalThis.performance && performance.now) ? performance.now() : 0;
      if (now && _lastMusicPulse && now - _lastMusicPulse < 700) return; // 节流
      _lastMusicPulse = now;
      var vol = Number(globalThis.cssosCurrentVolume);
      if (!(vol >= 0 && vol <= 1)) vol = 0.4 + Math.random() * 0.4; // 没音量数据 → 中等随机
      var nn = 1 + Math.round(vol * 6);                              // 音量大 → 飘得多
      var layer = ensureSparkLayer();
      var pool = _themePool(EMO_PETALS[String(emotion || "").toLowerCase()] || MUSIC_EMOJI);
      var frag = document.createDocumentFragment();
      for (var k = 0; k < nn; k++) {
        var edge = (Math.random() * 4) | 0;   // 0上 1右 2下 3左
        var sx, sy, dx, dy;
        var along = 8 + Math.random() * 84;    // 沿边位置 %
        var into = 14 + Math.random() * 26;    // 向内飘进距离 vmin
        if (edge === 0) { sx = along; sy = 2;  dx = 0; dy = into; }
        else if (edge === 1) { sx = 98; sy = along; dx = -into; dy = 0; }
        else if (edge === 2) { sx = along; sy = 98; dx = 0; dy = -into; }
        else { sx = 2; sy = along; dx = into; dy = 0; }
        var p = document.createElement("span");
        p.className = "cssfx-edge-dot";
        p.textContent = pool[(Math.random() * pool.length) | 0];
        p.style.cssText =
          "left:" + sx.toFixed(1) + "%;top:" + sy.toFixed(1) + "%;" +
          "font-size:" + (0.8 + Math.random() * 1.1).toFixed(2) + "em;" +
          "--ed-dx:" + dx.toFixed(1) + "vmin;--ed-dy:" + dy.toFixed(1) + "vmin;" +
          "--ed-dur:" + (2.0 + Math.random() * 1.6).toFixed(2) + "s;";
        frag.appendChild(p);
      }
      /* W2434b — 同 _fireworkAt: 一团一壳(display:contents), 到点删壳 = 一条记录。
       * 这一路的粒子动画最长 3.6s(--ed-dur 2.0~3.6), 3800ms 时同样早已 opacity:0。 */
      var _eBurst = document.createElement("div");
      _eBurst.className = "cssfx-spark-burst";
      _eBurst.style.display = "contents";
      _eBurst.appendChild(frag);
      layer.appendChild(_eBurst);
      setTimeout(function () { try { _eBurst.remove(); } catch (_e) {} }, 3800);
    } catch (e) {}
  };

  // ── 普通字幕级: 每次播放【未唱色/已唱色】各随机一种 ───────────────────────────
  // CSSOS_WAVE_702 — Jing: 普通字幕脱离情绪上色, 改成卡拉OK双色擦除; 每次【从头播放】随机换一对色
  //   (未唱=柔和, 已唱=鲜亮), 续播/暂停恢复不换。色相相距≥90°保证对比, 亮度/饱和保证暗底上可读。
  var _lastRoll = 0;
  function rollSubtitleColors() {
    try {
      // 防抖: 起播瞬间 media 可能连发多次 play(缓冲/试播)→ 别每次都换色(否则刚播就闪色)。
      var now = (globalThis.performance && performance.now) ? performance.now() : 0;
      if (now && _lastRoll && now - _lastRoll < 2500) return;
      _lastRoll = now;
      var h1 = Math.floor(Math.random() * 360);
      var h2 = (h1 + 100 + Math.floor(Math.random() * 160)) % 360;   // 距 h1 100~260°
      // 未唱: 较低饱和 + 半透明(安静); 已唱: 高饱和高亮(点亮)。
      var unsung = "hsla(" + h1 + ",62%,74%,0.60)";
      var sung   = "hsla(" + h2 + ",92%,66%,0.96)";
      var r = document.documentElement.style;
      r.setProperty("--sub-unsung", unsung);
      r.setProperty("--sub-sung", sung);
      // 已唱色的 RGB 三元(给 active 字光晕用, 跟随本次随机色)。
      r.setProperty("--sub-sung-h", String(h2));
    } catch (e) {}
  }
  globalThis.cssosRollSubtitleColors = rollSubtitleColors;
  rollSubtitleColors(); // 初值, 保证总有一对色
  // 从头播放(currentTime<0.6)→ 换一对随机色。play 不冒泡, 用捕获。
  try {
    document.addEventListener("play", function (ev) {
      var el = ev && ev.target;
      if (!el || (el.tagName !== "VIDEO" && el.tagName !== "AUDIO")) return;
      try { if (Number(el.currentTime || 0) < 0.6) rollSubtitleColors(); } catch (_e) {}
    }, true);
  } catch (e) {}

  globalThis.cssosEmotionBurstThreshold = function () { return Number(FX.burstThreshold) || 0.8; };
  // 用户偏好(本人)
  globalThis.cssosSetEmotionFX = function (partial) {
    Object.assign(userPref, partial || {});
    try { localStorage.setItem(K_USER, JSON.stringify(userPref)); } catch (e) {}
    recompute(); return FX;
  };
  globalThis.cssosResetEmotionFX = function () {   // 清掉本人覆盖 → 回到平台默认
    userPref = {}; try { localStorage.removeItem(K_USER); } catch (e) {}
    recompute(); return FX;
  };
  // 平台默认(管理员)
  globalThis.cssosSetEmotionPlatformDefaults = function (obj) {
    platform = Object.assign({}, obj || {});
    try { localStorage.setItem(K_PLATFORM, JSON.stringify(platform)); } catch (e) {}
    recompute(); return platform;
  };
  globalThis.cssosEmotionFXLayers = function () {
    return { DEFAULTS: DEFAULTS, platform: platform, user: userPref, effective: FX };
  };
  globalThis.cssosEmotionFXDefaultsHardcoded = function () { return Object.assign({}, DEFAULTS); };

  recompute();

  // 启动: 拉后端平台默认(公开 GET), 同步本地 platform 层。用户偏好优先, 不被覆盖。
  try {
    fetch("/api/emotion-fx-defaults", { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (j && j.ok && j.defaults && typeof j.defaults === "object") {
          platform = Object.assign({}, j.defaults);
          try { localStorage.setItem(K_PLATFORM, JSON.stringify(platform)); } catch (e) {}
          recompute();
        }
      }).catch(function () {});
  } catch (e) {}
})();
