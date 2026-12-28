/* CSSOS_WAVE_1147 20260623 — Jing 指令: 统一影院内浮层挂载, 收口"全屏层外看不见"反复踩的坑。
 *   影院进入浏览器全屏时, 全屏元素会创建独立层叠上下文; 挂到 document.body 的浮层在该层【外面】→
 *   不论 z-index 多高都看不见(Next up 右击/评论抽屉/嵌入弹窗/分享菜单都栽过)。
 *   以后所有影院内弹窗一律: cssosMountInCinema(el) —— 有全屏元素挂全屏元素, 否则挂 body。 */
(function () {
  "use strict";
  if (globalThis.cssosMountInCinema) return;
  globalThis.cssosMountInCinema = function (el) {
    if (!el) return el;
    var host = document.fullscreenElement || document.webkitFullscreenElement || document.body;
    try { host.appendChild(el); } catch (_e) { try { document.body.appendChild(el); } catch (_e2) {} }
    return el;
  };

  // CSSOS_WAVE_1158 — Jing 指令: 不允许同时多个弹窗, 只能一个。打开任一弹窗前调用此函数关掉其它。
  //   注: 嵌入选作品弹窗(#cssos-embed-pick)是评论的子流程, 不在此列(允许叠在评论上)。
  //   AI 助理(#cssos-agent-panel)是独立面板/可全屏, 不在此列。
  var POPUP_SELS = [
    "#cssos-work-comments", ".css-pay-picker-backdrop", ".cssos-author-menu",
    "#cssos-card-ctx", "#cssos-share-dialog", ".cssos-gift-modal", ".cssos-workgift-modal",
  ];
  globalThis.cssosCloseOtherPopups = function (keepSel) {
    POPUP_SELS.forEach(function (s) {
      if (s === keepSel) return;
      try {
        document.querySelectorAll(s).forEach(function (el) { try { el.remove(); } catch (_e) {} });
      } catch (_e) {}
    });
    // 也关掉嵌入选作品子弹窗(若它残留且不是要保留的)。
    if (keepSel !== "#cssos-embed-pick") { var ep = document.getElementById("cssos-embed-pick"); if (ep) try { ep.remove(); } catch (_e) {} }
  };
  // CSSOS_WAVE_1173 — Jing 指令: 主面板关闭时, 里面的小窗口(评论/支付/菜单等)必须同时关闭。
  //   监听面板关闭/影院退出/全屏退出 → 关掉所有影院弹窗(含嵌入子弹窗)。
  function _closeAllCinemaPopups() { try { globalThis.cssosCloseOtherPopups(""); var ep = document.getElementById("cssos-embed-pick"); if (ep) ep.remove(); } catch (_e) {} }
  // 用【捕获阶段】监听: cssos:panelclose 是在面板元素上派发且 bubbles:false, 捕获阶段(document→target)才能收到。
  ["cssos:panelclose", "cssos:cinema-exit", "cssos:watch-close"].forEach(function (ev) {
    document.addEventListener(ev, _closeAllCinemaPopups, true);
    window.addEventListener(ev, _closeAllCinemaPopups);
  });

  // CSSOS_WAVE_1193/1194 — Jing 指令: 右轨的所有小窗口(分享/评论/嵌入/支付…)统一定位, 不再一高一低、
  //   不再一个个改。所有右轨弹窗的【内容卡】调一次此函数即可:
  //     · 顶对齐右轨顶;
  //     · 底【一直高到左下角标题之上】(W1194 改, 不再"和右轨等高"); 探测不到标题则距底约 124px 兜底;
  //     · 右侧停在右轨左侧 gap → 不遮右轨;
  //     · 内容比框矮 → overflow:auto 顶对齐可滚。
  //   背景层(调用方)用评论框那套透明风格(透明 backdrop + 深色卡)。无右轨(非影院)回退底部安全 sheet。
  //   自动随 resize/旋转重排(卡片移除即解绑)。
  /* CSSOS_WAVE_2547 20261228 — Jing:「点击分享按钮…竟然点不动」。
   * 竖屏里画面转横屏后(画幅铁律), 右侧栏在屏幕上是【躺在底边】的一条: 它的 left≈0,
   * 下面按「停在右轨左侧」算出来的宽度只剩 40 多像素 —— 窗口其实开了, 只是一小条, 看着像没反应。
   * 这时改在【横幅画布】里算(宽=屏高, 高=屏宽, 顺时针 90°), 规矩不变: 停在右侧栏左边、底在标题之上。
   * 画布坐标: x = 屏幕 y, y = vw − 屏幕 x。返回 false = 没转, 走原来的算法。 */
  /* W2547 — 弹窗顶别压住顶栏那一行(⋯ 会和弹窗的 × 叠在一起); 屏幕太矮、让开就装不下时才不让。 */
  function _clearTopRow(top, bot) { return (top < 54 && bot - 54 >= 230) ? 54 : top; }
  /* CSSOS_WAVE_2548 20261228 — Jing:「把分享框缩短一些, 和搜索框一样长, 就不跟灵动岛打架了」。
   * 传 opts.alignTo(元素 id)= 左右两边跟它对齐; 右边仍不许越过右侧栏。
   * 搜索框空闲时是 display:none, 量不到 → 临时显示、量完当场原样放回(同一拍内, 屏幕上看不见)。 */
  function _alignSpan(el, id, rotated, from, to) {
    /* W2549 — 搜索框外层比看得见的输入条两边各多 52px(给 ‹ 和 ⋯ 让位), 要量里面那条。 */
    var t = id && document.getElementById(id), vis = t && (t.querySelector("#watch-search-inputwrap") || t);
    var rc = vis && vis.getBoundingClientRect();
    if (t && !rc.width) {
      var pv = t.style.getPropertyValue("display"), pp = t.style.getPropertyPriority("display");
      t.style.setProperty("display", "flex", "important");
      rc = vis.getBoundingClientRect();
      if (pv) t.style.setProperty("display", pv, pp); else t.style.removeProperty("display");
    }
    var a = rc ? (rotated ? rc.top : rc.left) : 0, b = rc ? (rotated ? rc.bottom : rc.right) : 0;
    var key = window.innerWidth + "x" + window.innerHeight;
    if (b - a > 200) el.__cssosSpan = { key: key, a: a, b: b };
    var m = el.__cssosSpan;
    if (!m || m.key !== key) return [from, to];
    var f = Math.max(from, Math.round(m.a)), e = Math.min(to, Math.round(m.b));
    return e - f >= 200 ? [f, e] : [from, to];
  }
  function _placeRotated(el, rail, vw, vh, gap, alignTo) {
    var wp = document.getElementById("watch-panel");
    if (!wp || wp.getAttribute("data-media-rotated") !== "1" || vh <= vw) return false;
    var r = rail.getBoundingClientRect();
    if (r.height >= r.width) return false;                 // 栏还竖着 = 没跟着转
    var top = 8, bot = vw - 124;
    try {
      document.querySelectorAll("#cssos-up-next-strip, .cssmv-mv-title").forEach(function (t) {
        var rc = t.getBoundingClientRect(), y = vw - rc.right;
        if (rc.width > 0 && y > vw * 0.4 && y - 10 < bot) bot = y - 10;
      });
    } catch (_e) {}
    top = _clearTopRow(top, bot);
    var span = _alignSpan(el, alignTo, true, 8, Math.round(r.top - gap));
    var w = Math.max(200, span[1] - span[0]);
    var h = Math.max(200, Math.round(bot - top));
    el.style.width = w + "px"; el.style.maxWidth = "none";
    el.style.height = h + "px"; el.style.maxHeight = h + "px";
    el.style.right = "auto"; el.style.bottom = "auto";
    el.style.left = Math.round(vw - (top + h / 2) - w / 2) + "px";
    el.style.top = Math.round(span[0] + w / 2 - h / 2) + "px";
    el.style.transformOrigin = "center center";
    el.style.transform = "rotate(90deg)";
    return true;
  }
  function _railBottomLimit(vh) {
    // CSSOS_WAVE_1195 — Jing: 弹窗底要高到【Next up 之上】(Next up 比左下标题更靠上)。
    //   探测一组底部元素(Next up 优先, 再左下标题), 取最靠上的可见者顶, 让弹窗停在它之上。
    var best = Math.round(vh - 124);   // 兜底: 距底 124px(留出底部栈 + 安全区)
    try {
      var els = document.querySelectorAll("#cssos-up-next-strip, .cssmv-mv-title, #cssos-mv-now-playing-title, .watch-now-playing, .cssmv-nowplaying, .watch-title-bottom");
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (!el || el.offsetParent === null && getComputedStyle(el).position !== "fixed") { /* 可能隐藏, 继续用 rect 判 */ }
        var rc = el.getBoundingClientRect();
        if (rc.height > 0 && rc.top > vh * 0.4 && rc.top < best) best = Math.round(rc.top - 10);
      }
    } catch (_e) {}
    return best;
  }
  globalThis.cssosAnchorPopupToRail = function (el, opts) {
    if (!el) return el;
    opts = opts || {};
    function place() {
      if (!document.body.contains(el)) { window.removeEventListener("resize", place); return; }
      var vw = window.innerWidth || 360, vh = window.innerHeight || 640;
      var rail = document.getElementById("cssos-watch-social-rail");
      el.style.position = "fixed";
      el.style.margin = "0";
      el.style.transform = "none";
      if (rail && rail.style.display !== "none" && rail.getBoundingClientRect().height > 0) {
        var r = rail.getBoundingClientRect();
        var gap = opts.gap != null ? opts.gap : 12;
        if (_placeRotated(el, rail, vw, vh, gap, opts.alignTo)) return;
        var topPx = Math.max(8, Math.round(r.top));
        var botLimit = _railBottomLimit(vh);                 // W1194 — 高到左下标题之上
        topPx = _clearTopRow(topPx, botLimit);
        var hPx = Math.max(160, botLimit - topPx);
        el.style.top = topPx + "px";
        el.style.bottom = "auto";
        el.style.height = hPx + "px";
        el.style.maxHeight = hPx + "px";
        var sp = _alignSpan(el, opts.alignTo, false, opts.left != null ? opts.left : 8,
          Math.min(vw - 8, Math.round(r.left - gap)));
        el.style.right = (vw - sp[1]) + "px";   // 右边停在右轨左侧 → 不遮右轨
        el.style.left = sp[0] + "px";
        el.style.width = "auto";
        el.style.maxWidth = "none";
      } else {
        // 回退: 底部安全 sheet(无右轨时)。
        el.style.left = "8px"; el.style.right = "8px"; el.style.bottom = "16px"; el.style.top = "auto";
        el.style.height = "auto"; el.style.maxHeight = "70vh"; el.style.width = "auto"; el.style.maxWidth = "none";
      }
    }
    place();
    // CSSOS_WAVE_1203 — 去重: 同一元素(尤其常驻面板如 AI 助理)重复调用时先解绑旧监听, 防泄漏。
    try { if (el.__cssosRailResizeFn) window.removeEventListener("resize", el.__cssosRailResizeFn); } catch (_e) {}
    window.addEventListener("resize", place);
    el.__cssosRailResizeFn = place;
    el.__cssosRailReplace = place;   // 调用方内容变化后可手动重排
    return el;
  };
})();
