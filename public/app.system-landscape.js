/* CSSOS_WAVE_2539 20261227 — App: 整体锁竖屏, 只有播放器/MV 与生成界面由【系统】真横屏。
 *
 * Jing 2026-12-27:「搜索框显示为横屏了，但是手机键盘还是竖屏显示」
 *   「App整体锁定竖屏显示，但是播放器/MV界面和生成界面单独横屏显示，可以做到吗？」
 *
 * CSS 只能转网页, 转不了系统键盘。所以由原生外壳切系统方向, 本模块只决定【什么时候要】:
 *   播放器开着且是横片源, 或生成面板开着 → "landscape"; 其余 → "portrait"。
 * 真横屏之后画面不再用 CSS 转(app.watch-face-crop.js), 功能键仍用同一块横幅画布的坐标
 * (app.mv-chrome-landscape.js, 角度 0 而不是 90) —— 位置与原来逐一相同。
 *
 * 手机浏览器(W2540, Jing「iPhone Safari 在播放器里，请允许用户自己横过手机」): 网页转不了系统方向,
 * 但用户自己把手机横过来时, 播放器里直接按真横屏排版, 不再弹「请转回竖屏」; 播放器以外照旧。 */
(function () {
  "use strict";
  var ATTR = "data-cssos-sys-landscape";
  var root = document.documentElement;
  // 供各层判断: 系统已经真的横过来了(不只是请求过)。
  globalThis.cssosSysLandscape = function () {
    return root.getAttribute(ATTR) === "1" && window.innerWidth > window.innerHeight;
  };
  var port = null;
  try { port = window.webkit.messageHandlers.cssosOrientation || null; } catch (_e) {}
  if (Math.min(screen.width, screen.height) > 540) return;   // 仅手机

  function shown(el) {
    return !!el && !el.hidden && !el.classList.contains("hidden") && getComputedStyle(el).display !== "none";
  }
  // 生成界面有两块: 面板本身, 和生成中的全屏层 —— 后者开着时前者是藏起来的(W2545)。
  function generating() {
    return shown(document.getElementById("mv-pipeline-panel")) || shown(document.getElementById("cssos-cinema-stage"));
  }
  function want() {
    if (generating()) return true;
    var p = document.getElementById("watch-panel");
    if (!shown(p)) return false;
    var v = document.getElementById("watch-video");
    return !!(v && v.getAttribute("data-cssos-landscape") === "1");   // 片源方向的唯一真源: face-crop
  }
  function relayout() {
    ["cssosMarkMediaOrientation", "cssosSyncMvChromeLandscape", "cssosSyncMvPipelineLandscape"].forEach(function (k) {
      try { if (typeof globalThis[k] === "function") globalThis[k](); } catch (_e) {}
    });
  }
  if (!port) {
    // 看手机本身的方向, 不看视口宽高: 键盘弹出会把视口压扁, 那不是用户转了手机。
    var held = function () {
      var o = screen.orientation && screen.orientation.type;
      if (o) return o.indexOf("landscape") === 0;
      return Math.abs(Number(window.orientation) || 0) === 90;
    };
    var follow = function () {
      var on = held() && (shown(document.getElementById("watch-panel")) || shown(document.getElementById("cssos-cinema-stage")));
      if (on === (root.getAttribute(ATTR) === "1")) return;
      if (on) root.setAttribute(ATTR, "1"); else root.removeAttribute(ATTR);
      relayout();
      try { globalThis.cssosSyncRotateGate(); } catch (_e) {}
    };
    follow();
    setInterval(follow, 250);
    window.addEventListener("resize", function () { follow(); if (root.getAttribute(ATTR)) relayout(); }, { passive: true });
    return;
  }
  // 横屏时灵动岛在左右两侧, 生成界面的文字要让开。
  var st = document.createElement("style");
  st.textContent = "html[" + ATTR + '="1"] #mv-pipeline-panel .panel-body{' +
    "padding-left:max(16px,env(safe-area-inset-left,0px)) !important;" +
    "padding-right:max(16px,env(safe-area-inset-right,0px)) !important;}";
  document.head.appendChild(st);

  var sent = null, leaveAt = 0;
  function tick() {
    var w = want() ? "landscape" : "portrait";
    if (w !== sent) {
      sent = w;
      try { port.postMessage(w); } catch (_e) {}
      if (w === "landscape") { leaveAt = 0; root.setAttribute(ATTR, "1"); }
      else leaveAt = Date.now() + 1500;
    }
    // 转回竖屏真的完成了才撤标记, 否则「请转回竖屏」那道门会闪一下。
    if (leaveAt && (window.innerWidth <= window.innerHeight || Date.now() > leaveAt)) {
      leaveAt = 0;
      root.removeAttribute(ATTR);
      try { globalThis.cssosSyncRotateGate(); } catch (_e) {}
    }
  }
  tick();
  setInterval(tick, 250);
  window.addEventListener("resize", function () { tick(); relayout(); }, { passive: true });
})();
