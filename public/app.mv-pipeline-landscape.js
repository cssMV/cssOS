/* CSSOS_WAVE_2493 20261213 — 生成面板(#mv-pipeline-panel)整块转横屏。
 *
 * Jing:「生成界面也应该如此。」→ 问走 A 还是 B, 他选【A, 整块转】。
 *
 * ## 它和那些贴边 chrome 不是一类东西
 *
 * app.mv-chrome-landscape.js 转的都是【只读的悬浮件】—— 转完就完事。
 * 生成面板是 `<section class="panel flow">`: 可拖拽、八向可缩放, 受面板宪法
 * 第 1/2 条管(标题栏是拖拽手柄 · 永不越出视口)。所以光写一个 transform 不够,
 * 还要让拖拽和缩放在转过之后仍然算得对。
 *
 * ## 三道必须迈过去的坎
 *
 * 1. **平台会把我们的 transform 抹掉。**
 *    `setPanelPosition()` 和 `clampPanelInViewport()`(app.js)最后一句都是
 *    `panel.style.transform = "none"` —— 拖一次就把旋转抹一次。
 *    改法不是去改它们(那两个函数在 bundle 里、且所有面板共用), 而是
 *    **监听 style 属性、在同一帧同步写回去**(MutationObserver 回调是微任务,
 *    跑在这一帧渲染之前 —— 与 W2492「出生即摆正」同一个手法)。
 *    于是平台照常写它的 transform:none, 用户一帧都看不到。
 *
 * 2. **拖拽的起手偏移算在【视觉盒】上, 而写回去的是【布局盒】。**
 *    rotate(90deg) 绕自身中心: 布局盒 (L,T,w,h) → 视觉盒 (L+(w-h)/2, T+(h-w)/2, h, w)。
 *    原来的 `offsetX = clientX - rect.left` 拿的是视觉左, 回头却赋给 style.left(布局左)
 *    → 按下去的瞬间整块跳 (w-h)/2 像素。两者差一个常数, 把常数减掉即可
 *    (**平移不受旋转影响, 所以不需要给拖拽向量做逆旋转** —— 只有缩放需要)。
 *
 * 3. **缩放的方向要逆旋转。** rotate(90°) 把局部 (x,y) 画到屏幕 (-y,x),
 *    所以屏幕位移 (dx,dy) 还原成局部是 (dy, -dx)。不换这一下, 用户往右拉右边框
 *    会变成往下拉下边框。
 *
 * ## 还原
 * index.html 删掉这一行 <script> → 面板回到今天之前(竖着), 拖拽缩放原样。
 * app.panel-drag.js / app.panel-shell-actions.js 里那两处判据会因为
 * data-mv-pipe-rot 永远不出现而自动走原路。
 */
(function () {
  "use strict";
  if (globalThis.__cssosPipeLandscapeWired) return;
  globalThis.__cssosPipeLandscapeWired = true;

  var PID  = "mv-pipeline-panel";
  var ROT  = "data-mv-pipe-rot";
  /* 快照/还原的属性清单。与 app.mv-chrome-landscape.js 的 ROT_PROPS 同一个思路,
   * 但多了 max-width/max-height —— 最大化态要把它们顶开才铺得满横幅画布。 */
  var PROPS = ["position", "left", "top", "right", "bottom",
               "width", "height", "max-width", "max-height",
               "transform", "transform-origin"];

  var writing = false;        // 自己写的那一拍, 观察器要跳过, 否则无限自激

  function watchPanel() { return document.getElementById("watch-panel"); }
  function rotFlag() {
    var p = watchPanel();
    return p ? p.getAttribute("data-media-rotated") : null;
  }
  function pipePanel() { return document.getElementById(PID); }
  function isMaximized(el) {
    return el.dataset.maximized === "true" || el.classList.contains("maximized");
  }
  function visible(el) {
    if (!el || el.hidden || el.classList.contains("hidden")) return false;
    try { return getComputedStyle(el).display !== "none"; } catch (_e) { return true; }
  }

  /* W2490 的 keepInline 同款: 动手之前把原内联拍下来, 收工原样放回。
   * 面板的 left/top/width/height 是用户拖出来的【他自己的东西】, 删掉就回不去了。 */
  function snapshot(el) {
    if (el.__cssosPipeSnap) return;
    var s = {};
    PROPS.forEach(function (k) {
      try { s[k] = { v: el.style.getPropertyValue(k), p: el.style.getPropertyPriority(k) }; } catch (_e) {}
    });
    el.__cssosPipeSnap = s;
  }
  function restore(el) {
    var s = el.__cssosPipeSnap;
    writing = true;
    try {
      PROPS.forEach(function (k) {
        try {
          if (s && s[k] && s[k].v) el.style.setProperty(k, s[k].v, s[k].p || "");
          else el.style.removeProperty(k);
        } catch (_e) {}
      });
      try { el.removeAttribute(ROT); } catch (_e) {}
      try { delete el.__cssosPipeSnap; } catch (_e2) { el.__cssosPipeSnap = null; }
    } finally { writing = false; }
  }

  /* 布局盒 ← 视觉盒。rotate(90deg) 绕中心时两者只差一个常数。 */
  function layoutBox(el) {
    var r = el.getBoundingClientRect();
    var w = el.offsetWidth || 0, h = el.offsetHeight || 0;
    if (el.getAttribute(ROT) !== "1") {
      return { left: r.left, top: r.top, width: r.width, height: r.height,
               right: r.right, bottom: r.bottom };
    }
    var L = r.left - (w - h) / 2;
    var T = r.top  - (h - w) / 2;
    return { left: L, top: T, width: w, height: h, right: L + w, bottom: T + h };
  }
  globalThis.cssosPipeLayoutBox = layoutBox;

  /* 面板宪法第 2 条: 永不越出视口。转过之后要夹的是【视觉盒】, 不是布局盒 ——
   * 视觉盒宽 = 元素高, 视觉盒高 = 元素宽。夹完再换算回布局 left/top。 */
  function clampRotated(el, wantL, wantT) {
    var w = el.offsetWidth || 0, h = el.offsetHeight || 0;
    var vw = window.innerWidth || 0, vh = window.innerHeight || 0;
    var vL = wantL + (w - h) / 2, vT = wantT + (h - w) / 2;
    vL = Math.min(Math.max(0, vL), Math.max(0, vw - h));
    vT = Math.min(Math.max(0, vT), Math.max(0, vh - w));
    return { left: vL - (w - h) / 2, top: vT - (h - w) / 2 };
  }
  /* 给 app.panel-drag.js 用: 和 setPanelPosition 同样的签名, 但夹视觉盒、且不碰 transform。 */
  globalThis.cssosSetRotatedPanelPosition = function (el, left, top) {
    if (!el) return;
    var c = clampRotated(el, left, top);
    writing = true;
    try {
      el.style.setProperty("left", Math.round(c.left) + "px", "important");
      el.style.setProperty("top",  Math.round(c.top)  + "px", "important");
      el.dataset.positioned = "true";
    } finally { writing = false; }
  };

  function apply() {
    var el = pipePanel();
    if (!el) return;
    /* W2539 — App 系统已经真横屏 → 面板本来就是横的, 不再转。 */
    if (rotFlag() !== "1" || !visible(el)
        || (typeof globalThis.cssosSysLandscape === "function" && globalThis.cssosSysLandscape())) {
      if (el.getAttribute(ROT) === "1") restore(el);
      return;
    }
    var Lw = window.innerHeight || 0;   // 横幅画布的宽 = 视口的高
    var Lh = window.innerWidth  || 0;
    if (!(Lw > 0 && Lh > 0)) return;

    snapshot(el);
    writing = true;
    try {
      el.style.setProperty("transform-origin", "center center", "important");
      if (isMaximized(el)) {
        /* 最大化 = 铺满横幅画布。与画面层逐字同几何(face-crop 161-162 行),
         * 所以用和贴边件 fill 一样的 translate(-50%,-50%) 写法。
         * 这一支不经过拖拽/缩放 —— 平台在拖拽起手时会先 restorePanel()。 */
        el.style.setProperty("position", "fixed", "important");
        el.style.setProperty("left", "50%", "important");
        el.style.setProperty("top",  "50%", "important");
        el.style.setProperty("right",  "auto", "important");
        el.style.setProperty("bottom", "auto", "important");
        el.style.setProperty("width",  Lw + "px", "important");
        el.style.setProperty("height", Lh + "px", "important");
        el.style.setProperty("max-width",  "none", "important");
        el.style.setProperty("max-height", "none", "important");
        el.style.setProperty("transform", "translate(-50%,-50%) rotate(90deg)", "important");
      } else {
        /* 浮动态 = 绕自身中心转 90°, 位置仍然是用户拖到哪就是哪。
         *
         * CSSOS_WAVE_2529 20261215 — 但【光夹位置夹不住第 2 条】。
         *
         * 转 90° 之后视觉宽 = 元素高。面板宽是 min(70vw,720px) 而高由内容撑
         * (6 个阶段条 + 输入 + 日志, 轻松 500~700px), 所以在 375 宽的手机上
         * 元素高 > 视口宽是常态。那时 clampRotated 里的 `vw - h` 是负数,
         * Math.max(0, 负) 把它贴到 0, 右边照样露在视口外面。
         *
         * 致命的是【露在外面的正好是拖拽把手】: rotate(90deg) 把元素的上边
         * (标题栏)转到了视觉盒的右边。而拖拽走的是同一个 clampRotated,
         * 所以用户再也拖不回来 —— 面板卡死在那里。
         *
         * 所以先封尺寸、再夹位置。封的是 max-*(不是 width/height), 两个都已经在
         * PROPS 里 → snapshot/restore 自动还原, 转回竖屏时面板原样恢复。
         * `.panel-body` 本来就是 overflow-y:auto, 封高只会让它滚, 不丢内容。 */
        el.style.setProperty("max-height", Lh + "px", "important");   // 视觉宽 = 元素高 ≤ 视口宽
        el.style.setProperty("max-width",  Lw + "px", "important");   // 视觉高 = 元素宽 ≤ 视口高
        var c = clampRotated(el, layoutBox(el).left, layoutBox(el).top);
        el.style.setProperty("left", Math.round(c.left) + "px", "important");
        el.style.setProperty("top",  Math.round(c.top)  + "px", "important");
        el.style.setProperty("right",  "auto", "important");
        el.style.setProperty("bottom", "auto", "important");
        el.style.setProperty("transform", "rotate(90deg)", "important");
      }
      el.setAttribute(ROT, "1");
    } finally { writing = false; }
  }
  globalThis.cssosSyncMvPipelineLandscape = apply;

  /* ── 同一帧写回去 ────────────────────────────────────────────────────────
   * 平台每次拖拽/夹持都会写 style.transform = "none"。观察器回调是微任务,
   * 跑在这一帧渲染之前 → 同步 apply() 把旋转写回去, 用户一帧都看不到竖的。
   * **刻意不做 rAF 合并**(与 W2385 相反): 合并会推到下一帧, 等于让它闪一下。
   * 代价: 只盯这一个元素的三个属性, 不是整篇文档; 自己写的那一拍用 writing 跳过。 */
  var bound = false;
  function bind() {
    var el = pipePanel();
    if (!el || bound) return;
    bound = true;
    try {
      new MutationObserver(function () {
        if (writing) return;
        apply();
      }).observe(el, { attributes: true, attributeFilter: ["style", "class", "data-maximized"] });
    } catch (_e) {}
    apply();
  }

  try {
    var wp = watchPanel();
    if (wp) {
      new MutationObserver(function () { apply(); })
        .observe(wp, { attributes: true, attributeFilter: ["data-media-rotated"] });
    }
  } catch (_e) {}

  /* 面板是【第一次用户交互时才 createElement】的(app.mv-pipeline-panel.js ensurePanel),
   * 所以本模块加载时它多半还不存在。1 秒一探, 挂上就停 —— 不另开长跑计时器。 */
  var hunt = setInterval(function () {
    if (pipePanel()) { bind(); clearInterval(hunt); }
  }, 1000);
  bind();

  ["resize", "orientationchange"].forEach(function (ev) {
    try { window.addEventListener(ev, apply, { passive: true }); } catch (_e) {}
  });
})();
