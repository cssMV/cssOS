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
  var BUDGET_MS = 20;           // 单次扫描时间预算
  var MAX_EL = 4000;
  var MIN_MB_YELLOW = 2.0;      // yellow 只收拾大块
  var MIN_MB_RED = 0.5;         // red 连小块一起收
  var PARK_ATTR = "data-cssos-surface-parked";
  var IDENT = /^matrix\(1,\s*0,\s*0,\s*1,\s*0,\s*0\)$/;

  var state = { level: "green", parked: 0, savedMB: 0, lastSurfaceMB: 0, runs: 0, truncated: false };

  function surfaceMB() {
    try {
      var p = globalThis.cssmemProbe;
      if (p && typeof p.surface === "function") {
        var s = p.surface();
        if (s && typeof s.surface_mb === "number") return s.surface_mb;
      }
    } catch (_) {}
    return null;                // 探针没装/后台不可见 → 不猜, 不动手
  }

  function protectedEl(el) {
    try {
      if (el.hasAttribute(PARK_ATTR)) return true;            // 已处理
      if (el.hasAttribute("data-no-surface-degrade")) return true;
      if (el.closest && el.closest("#watch-panel")) return true;   // 媒体框宪法红线
      var t = el.tagName;
      if (t === "HTML" || t === "BODY" || t === "HEAD") return true;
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
      if (protectedEl(el)) continue;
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
      var mb = surfaceMB();
      if (mb == null) return;
      state.lastSurfaceMB = mb;
      var level = mb > RED_MB ? "red" : (mb > YELLOW_MB ? "yellow" : "green");
      state.level = level;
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
      if (res.parked) {
        try {
          console.info("[surface-watchdog] " + level + " @" + Math.round(mb) +
            "MB → 降级 " + res.parked + " 层, 约省 " + Math.round(res.savedMB) + "MB" +
            (res.truncated ? " (扫描超预算, 只处理了一部分)" : ""));
        } catch (_) {}
        /* 让这次动作进遥测, 否则无从判断闸有没有真的救过场。 */
        try {
          var p = globalThis.cssmemProbe;
          if (p && typeof p.beacon === "function") p.beacon("surface_watchdog");
        } catch (_) {}
      }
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
  };
})();
