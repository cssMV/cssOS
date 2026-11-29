/* CSSOS_WAVE_2398 20261128 — Jing「This webpage was reloaded because it was using
 * significant memory」的安全网: 合成面水位闸。
 *
 * ── 为什么要有它 ────────────────────────────────────────────────────────
 * W2392 查明 WebKit 那条重载的真自变量是【合成面】而不是 JS 堆: 每个被提升的层按
 * 宽 × 高 × dpr² × 4 常驻占用, 被挡住、opacity:0 的层照样全额收费。
 * 线上遥测 post_mortem.prev 实测:
 *       合成面      看不见却付费
 *   健康  55.4MB        32.6MB
 *   临死  340 / 420MB   90 / 130MB      (DOM 3100~3200、JS 堆 27MB, 两者都没动)
 *
 * app.memory-probe.js 早就按 >150MB=yellow / >300MB=red 算出了 pressure —— 但
 * 【只上报, 没有任何人消费它做动作】。W2397 砍掉的是一处已知大头(关着的面板设置
 * 弹窗), 那是点对点的修; 这一波补的是通用安全网: 水位过线就自动降级, 不指望把每一处
 * 都提前找干净。
 *
 * ── 动作: 只给【离屏】的合成层加 content-visibility: auto ───────────────
 * 选 auto 而不是 hidden, 是因为 auto 由浏览器自己管「离屏跳过渲染 / 进屏自动渲染」:
 *   · 不需要看门狗记账, 也就不会出现"滚回去一片空白"或"忘了恢复";
 *   · 元素重新进视口的那一帧浏览器自己渲染, 比 20s 一次的 tick 快得多。
 * 配 contain-intrinsic-size: auto <当前尺寸> —— 跳过渲染时用上次的真实尺寸占位,
 * 布局不会塌。平台已有两处在用 content-visibility(style.css:817 / 3452), 不是新轮子。
 *
 * 【不碰 opacity:0 的层】: 那类元素常常正处在 0→1 的淡入里, 运行时给它
 * content-visibility:hidden 会把淡入变成硬跳。已知的大户(.panel-settings)在 W2397
 * 用 CSS 按开关状态精确处理了 —— 那种有明确状态位的地方该写死在 CSS 里, 不该由
 * 一个猜不到语义的看门狗来动。
 *
 * ── 红线 ────────────────────────────────────────────────────────────────
 * 【整个 #watch-panel 子树一律跳过】。媒体框宪法(W1983)管着 .watch-screen 那圈光芒,
 * 明文规定「动 .watch-screen / .watch-frame 的定位尺寸、新增可能覆盖它的规则, 先停下来问」。
 * 看门狗绝不自作主张进那片区域 —— 即便 #watch-screen-backdrop / #watch-video 目前
 * 正是剩下的两笔最大合成面, 那要 Jing 单独点头, 不在本波范围。
 * 任何元素也可以挂 data-no-surface-degrade 显式退出。
 */
(function () {
  "use strict";
  if (globalThis.cssosSurfaceWatchdog) return;

  /* 阈值必须与 app.memory-probe.js 里算 pressure 的那两个数一致(>150 yellow / >300 red)。
   * 那边是"报警线", 这边是"动手线", 两条线分家就会出现"报了警没人动"或"没报警却在动"。 */
  var YELLOW_MB = 150;
  var RED_MB = 300;
  var TICK_MS = 20000;          // 20s 一次; 不跟探针 2s 的 tick 走, 别让闸自己变成病灶
  /* W2398b — 预算从 20ms 提到 40ms。实测首页整轮扫描(2676 个元素)只要 7.3ms,
   * 20ms 本该绰绰有余 —— 之所以每次都 truncated, 是我把 protectedEl() 里的
   * el.closest("#watch-panel") 放在了【每个元素】上跑, 逐元素向上走树把预算吃光,
   * 结果一个都没处理到(sweepNow(0.1) 实测 parked:0 / truncated:true)。
   * 真修法是下面把昂贵判据挪到便宜判据【之后】; 预算提一倍只是护栏。 */
  var BUDGET_MS = 40;
  var MAX_EL = 4000;
  var MIN_MB_YELLOW = 2.0;      // yellow 只收拾大块
  var MIN_MB_RED = 0.5;         // red 连小块一起收
  var PARK_ATTR = "data-cssos-surface-parked";
  var IDENT = /^matrix\(1,\s*0,\s*0,\s*1,\s*0,\s*0\)$/;

  var state = { level: "green", parked: 0, savedMB: 0, lastSurfaceMB: 0, runs: 0, truncated: false };

  /* 返回 { mb, truncated }。truncated 必须一路带上来, 不能只取数字 —— 见 tick()。 */
  function surfaceRead() {
    try {
      var p = globalThis.cssmemProbe;
      if (p && typeof p.surface === "function") {
        var s = p.surface();
        if (s && typeof s.surface_mb === "number") {
          return { mb: s.surface_mb, truncated: !!s.truncated };
        }
      }
    } catch (_) {}
    return null;                // 探针没装/后台不可见 → 不猜, 不动手
  }

  /* 便宜的排除(属性读取, O(1)) —— 可以对每个元素跑。 */
  function cheapSkip(el) {
    try {
      var t = el.tagName;
      if (t === "HTML" || t === "BODY" || t === "HEAD") return true;
      if (el.hasAttribute(PARK_ATTR)) return true;                  // 已处理
      if (el.hasAttribute("data-no-surface-degrade")) return true;
    } catch (_) { return true; }
    return false;
  }

  /* 昂贵的排除(closest 要逐级向上走树) —— 只能对【已经通过全部便宜判据的少数候选】跑。
   * W2398b: 原来把这一条放在每个元素上, 2676 次走树直接吃光时间预算 → 每次 truncated、
   * 一个都没处理到。实测提升为合成层的只有 55 个, 真正离屏的 2 个 —— 挪到后面之后
   * closest 的调用次数从 2676 降到个位数。 */
  function protectedEl(el) {
    try {
      if (el.closest && el.closest("#watch-panel")) return true;    // 媒体框宪法红线
    } catch (_) { return true; }
    return false;
  }

  function sweep(minMB) {
    var t0 = (performance && performance.now) ? performance.now() : 0;
    var dpr = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
    var vw = Math.max(1, globalThis.innerWidth || 1);
    var vh = Math.max(1, globalThis.innerHeight || 1);
    var all = document.getElementsByTagName("*");
    var n = Math.min(all.length, MAX_EL);
    var parked = 0, savedMB = 0, truncated = false;
    for (var i = 0; i < n; i++) {
      if ((i % 200) === 0 && performance && performance.now &&
          (performance.now() - t0) > BUDGET_MS) { truncated = true; break; }
      var el = all[i];
      if (cheapSkip(el)) continue;
      var cs; try { cs = getComputedStyle(el); } catch (_) { continue; }
      if (!cs || cs.display === "none") continue;
      if (cs.contentVisibility && cs.contentVisibility !== "visible") continue;  // 已经不渲染了
      var promoted =
        (cs.filter && cs.filter !== "none") ||
        (cs.backdropFilter && cs.backdropFilter !== "none") ||
        (cs.willChange && cs.willChange !== "auto") ||
        (cs.transform && cs.transform !== "none" && !IDENT.test(cs.transform)) ||
        /^(VIDEO|CANVAS|IFRAME)$/.test(el.tagName);
      if (!promoted) continue;
      var r; try { r = el.getBoundingClientRect(); } catch (_) { continue; }
      if (r.width < 1 || r.height < 1) continue;
      /* 只收【完全离屏】的。部分露出的不碰 —— content-visibility:auto 对它没用,
       * 而且那是用户正看得见的东西。 */
      var offscreen = r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw;
      if (!offscreen) continue;
      var mb = (r.width * r.height * dpr * dpr * 4) / 1048576;
      if (mb < minMB) continue;
      if (protectedEl(el)) continue;   // 昂贵判据放最后, 只对少数候选跑
      try {
        el.setAttribute(PARK_ATTR, "1");
        /* auto 尺寸记忆: 跳过渲染时用上次真实尺寸占位, 布局不塌。 */
        el.style.setProperty("contain-intrinsic-size",
          "auto " + Math.round(r.width) + "px auto " + Math.round(r.height) + "px");
        el.style.setProperty("content-visibility", "auto");
        parked++; savedMB += mb;
      } catch (_) {}
    }
    return { parked: parked, savedMB: savedMB, truncated: truncated };
  }

  /* W2398b — 过线时【点名谁在占】, 哪怕一个都降级不了。
   *
   * 为什么必须有这一条: 实测首页 2676 个元素里, 提升为合成层的 55 个, 而【完全离屏】的
   * 只有 2 个、合计 0.11MB —— 本闸的动作(只收离屏层)在真实页面上几乎无事可做。
   * 真正的面全在屏幕上(实测三个 .bg-blob 各 11.4MB = 34.2MB, 占当时 52MB 的三分之二),
   * 那些是看得见的东西, 看门狗不该擅自动, 得由人决定。
   * 所以这道闸的实际价值一半在"降级"、一半在"报告": 过线时把前 8 名打进 console。
   * 报告不要钱, 猜要命。
   *
   * ⚠ W2400 更正: 我在 W2398b 的提交信息里写过"随 beacon 上报"—— 那句是错的。
   * 这里调的 cssmemProbe.beacon() 发的是【探针自己的快照】, 根本不包含本函数的结果。
   * 真正把名单送进遥测的是 W2400: 探针的 compositingSurface() 自己在原有循环里累加
   * 并输出 out.top, 随每份快照进 telemetry_memory_samples.surface, 也就随
   * post_mortem.prev 留在临死现场。本函数现在只管【当场打印给人看】。 */
  function topLayers(limit) {
    var dpr = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
    var by = {};
    var all = document.getElementsByTagName("*");
    var n = Math.min(all.length, MAX_EL);
    for (var i = 0; i < n; i++) {
      var el = all[i], cs;
      try { cs = getComputedStyle(el); } catch (_) { continue; }
      if (!cs || cs.display === "none" || cs.visibility === "hidden") continue;
      if (cs.contentVisibility && cs.contentVisibility !== "visible") continue;
      var promoted =
        (cs.filter && cs.filter !== "none") ||
        (cs.backdropFilter && cs.backdropFilter !== "none") ||
        (cs.willChange && cs.willChange !== "auto") ||
        (cs.transform && cs.transform !== "none" && !IDENT.test(cs.transform)) ||
        /^(VIDEO|CANVAS|IFRAME)$/.test(el.tagName);
      if (!promoted) continue;
      var r; try { r = el.getBoundingClientRect(); } catch (_) { continue; }
      if (r.width < 1 || r.height < 1) continue;
      var w = r.width, h = r.height, blur = 0;
      var fm = (cs.filter || "").match(/(?:blur|drop-shadow)\([^)]*/g) || [];
      for (var k = 0; k < fm.length; k++) {
        var px = parseFloat((fm[k].match(/([\d.]+)px/) || [])[1] || 0);
        if (px > blur) blur = px;
      }
      if (blur) { w += blur * 6; h += blur * 6; }   // 模糊按包围盒外扩算面
      var key = el.tagName.toLowerCase() + (el.id ? "#" + el.id : "");
      var cls = String(el.className || "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
      if (cls.length) key += "." + cls.join(".");
      by[key] = (by[key] || 0) + (w * h * dpr * dpr * 4) / 1048576;
    }
    return Object.keys(by)
      .map(function (k) { return { sel: k, mb: Math.round(by[k] * 10) / 10 }; })
      .sort(function (a, b) { return b.mb - a.mb; })
      .slice(0, limit || 8);
  }

  function unparkAll() {
    var list = document.querySelectorAll("[" + PARK_ATTR + "]");
    for (var i = 0; i < list.length; i++) {
      try {
        list[i].style.removeProperty("content-visibility");
        list[i].style.removeProperty("contain-intrinsic-size");
        list[i].removeAttribute(PARK_ATTR);
      } catch (_) {}
    }
    return list.length;
  }

  var belowCount = 0;
  function tick() {
    try {
      if (document.visibilityState === "hidden") return;   // 后台不量不动
      var read = surfaceRead();
      if (read == null) return;
      var mb = read.mb;
      state.lastSurfaceMB = mb;
      state.lastTruncated = read.truncated;
      var level = mb > RED_MB ? "red" : (mb > YELLOW_MB ? "yellow" : "green");
      state.level = level;
      /* CSSOS_WAVE_2400b — 截断的读数【只是下界, 不是实测值】。
       *
       * 探针扫描超预算就半途收手, 已扫到的那部分照常累加 —— 所以 surface_mb 会
       * 【少报】(线上实测截断时 21~23MB vs 完整 27MB, 少 22%)。
       * 两种读数的可信度因此是不对称的:
       *   · 截断了还【超线】 → 真值只会更大, 结论成立, 照常动手;
       *   · 截断了却【没超线】 → 可能只是没扫完, 不能据此断定安全。
       * 后一种直接跳过本次 tick: 既不动手, 也【不把已降级的放回去】——
       * 拿一把会缩水的尺子去撤销降级, 正是最坏的一种误判。 */
      if (read.truncated && level === "green") { state.skippedTruncated = (state.skippedTruncated || 0) + 1; return; }
      if (level === "green") {
        /* 回落到水位线下【连续两次】才全部放开 —— 一次就放会在阈值边缘来回抖。
         * 放开本身是安全的: content-visibility:auto 本来就只在离屏时省钱。 */
        if (++belowCount >= 2) { if (unparkAll()) { state.parked = 0; state.savedMB = 0; } belowCount = 0; }
        return;
      }
      belowCount = 0;
      var res = sweep(level === "red" ? MIN_MB_RED : MIN_MB_YELLOW);
      state.parked += res.parked;
      state.savedMB = Math.round((state.savedMB + res.savedMB) * 10) / 10;
      state.truncated = res.truncated;
      state.runs++;
      /* 过线就报, 不管降级成不成功 —— 降不了更要报(见 topLayers 的注释)。 */
      state.top = topLayers(8);
      try {
        console.info("[surface-watchdog] " + level + " @" + Math.round(mb) + "MB → 降级 " +
          res.parked + " 层/约省 " + Math.round(res.savedMB) + "MB" +
          (res.truncated ? " (扫描超预算, 只处理了一部分)" : "") +
          " | 占面前列: " + state.top.map(function (t) { return t.sel + " " + t.mb + "MB"; }).join(", "));
      } catch (_) {}
      try {
        var p = globalThis.cssmemProbe;
        if (p && typeof p.beacon === "function") p.beacon("surface_watchdog");
      } catch (_) {}
    } catch (_) { /* 看门狗绝不能因为自己抛错把页面拖下水 */ }
  }

  try {
    setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") setTimeout(tick, 1500);
    });
    setTimeout(tick, 8000);   // 首测延后, 别和首屏抢
  } catch (_) {}

  globalThis.cssosSurfaceWatchdog = {
    state: function () { return JSON.parse(JSON.stringify(state)); },
    runNow: tick,
    sweepNow: sweep,
    unparkAll: unparkAll,
    thresholds: { yellow: YELLOW_MB, red: RED_MB },
    topLayers: topLayers,   // W2398b — 随时问"现在是谁在占面"
  };
})();
