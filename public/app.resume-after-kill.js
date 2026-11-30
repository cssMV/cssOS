/* CSSOS_WAVE_2419 20261130 — 被系统回收之后, 自己接着播。
 *
 * ── 为什么要有它 ────────────────────────────────────────────────────────────
 * Jing:「我想让系统 24 小时不间断播放。」
 *
 * 现实是 Safari 会以 "This webpage was reloaded because it was using
 * significant memory" 把页面回收掉。W2415/W2416 把那台每秒两次的永动机治好,
 * 存活从 12 分钟推到 71.5 分钟 —— 但 11-30 16:38 那次被杀时, 面才 35MB、
 * 层 25、主线程迟到窗峰 7ms(几乎是健康基线), 四样读数全都不极端。
 * 也就是说: 消耗在原生侧, 【不保证能靠 JS 侧的修复彻底根除】。
 *
 * 所以这个模块不治病, 只保证【病发时用户几乎看不出来】: 记住正在播什么、
 * 播到第几秒, 页面被杀重载后自动接上。它是兜底, 不是根治 ——
 * W2417/W2418 那两条线还在往下挖, 别因为这里不闪了就以为问题没了。
 *
 * ── 五条安全闸(每一条都是防它自己闯祸) ────────────────────────────────────
 *  ① pagehide 盖章: 正常导航 / 刷新 / 关标签都会盖, 盖过就不续播。
 *     只有【没盖章】才说明上一页是被外力终止的 —— 与 W2406 同一个判据,
 *     那一条的教训是别拿 navigation.type 当闸(各浏览器口径不一, 在 Safari
 *     上从来没响过)。
 *  ② 只试一次: 续播动作本身若引发崩溃, 决不能变成无限重启循环。记下尝试
 *     时刻, 60 秒内不再试第二次; 活过 60 秒才认为"这次续成功了", 闸自动复位。
 *  ③ 过期即弃: 记录超过 10 分钟不用 —— 用户可能早就离开了, 替他自动放歌
 *     是打扰, 不是服务。
 *  ④ 不替用户解除静音: 浏览器策略本就不允许, 而且突然出声会吓人。
 *     画面先接上, 声音交给平台已有的 Tap-for-sound(W1890)。
 *  ⑤ 不碰用户的暂停: 记录时只在真的在播时写, 暂停态不记 ——
 *     否则等于把"用户按了暂停"这个意图也续播回去。
 */
(function () {
  "use strict";
  if (globalThis.cssosResumeAfterKill) return;

  var POS = "cssos.resume.pos";       // 播到哪了(sessionStorage: 跟标签页同生死, 正合用)
  var MARK = "cssos.resume.clean";    // pagehide 盖的章
  var TRIED = "cssos.resume.tried";   // 上次尝试续播的时刻 —— 防无限重启
  var SNAP_MS = 2000;                 // 记录间隔
  var STALE_MS = 10 * 60 * 1000;      // ③ 超过 10 分钟的记录不用
  var RETRY_LOCK_MS = 60 * 1000;      // ② 60 秒内只试一次
  var REWIND_S = 2;                   // 退 2 秒再接 —— 记录有 2 秒粒度, 宁可重听一句

  function ss(fn, dflt) { try { return fn(); } catch (_e) { return dflt; } }

  /* 正在播的那个媒体 —— 视频优先, 没有就音频。与探针 nowPlaying() 同一套判据。 */
  function liveMedia() {
    try {
      var vids = document.querySelectorAll("video");
      for (var i = 0; i < vids.length; i++) {
        var v = vids[i];
        if (!v.paused && v.readyState > 0 && (v.videoWidth || 0) > 0) return v;
      }
      var auds = document.querySelectorAll("audio");
      for (var j = 0; j < auds.length; j++) {
        var a = auds[j];
        if (!a.paused && a.readyState > 0 && String(a.currentSrc || a.src || "").trim()) return a;
      }
    } catch (_e) {}
    return null;
  }

  function currentWorkId() {
    try {
      var wp = document.getElementById("watch-panel");
      var wid = (wp && wp.getAttribute("data-active-work-id")) || "";
      if (!wid && typeof globalThis.cssosCurrentWorkId === "function") wid = globalThis.cssosCurrentWorkId();
      return String(wid || "").trim();
    } catch (_e) { return ""; }
  }

  /* ── 记录 ──────────────────────────────────────────────────────────────── */
  function snap() {
    try {
      var el = liveMedia();
      if (!el) return;                                  // ⑤ 没在播就不记(含用户按的暂停)
      var wid = currentWorkId();
      if (!wid) return;
      var t = Math.round(el.currentTime || 0);
      if (!(t > 0)) return;
      sessionStorage.setItem(POS, JSON.stringify({ w: wid, t: t, at: Date.now() }));
    } catch (_e) { /* 记录失败绝不能影响播放 */ }
  }

  /* ── 盖章: 正常离开 ──────────────────────────────────────────────────────
   * pagehide 在导航 / 刷新 / 关标签时都会触发。被外力终止时【不会】。
   * 这正是 W2406 用过的判据 —— 那一条的代价是:拿 navigation.type 当闸,
   * 在唯一出问题的浏览器上一次都没响过。 */
  function stamp() { try { sessionStorage.setItem(MARK, String(Date.now())); } catch (_e) {} }

  /* ── 恢复 ──────────────────────────────────────────────────────────────── */
  /* W2419b — 【绝不自己开面板】, 等 app.autoplay-feed.js 开。
   *
   * 我第一版真的自己开了(照搬 share-link-router 的序列), 线上实测: 我 remove 掉
   * hidden、1.2 秒后又补一次, 两次都被加了回去 —— 面板 hidden:true、minimized:"true"。
   * 查下去才发现那【不是 bug, 是正确行为】: app.autoplay-feed.js 的偏好
   * cssos.autoEnterMv 还是 "ask", 询问门按住面板等用户回答, 本就该按住。
   *
   * 更要紧的是 W1891 那条教训, 原话:
   *   「同一次进站开了两首歌, 互相抢音频……我加的是一条多余的第二入口。」
   * 偏好为 "always" 时 autoplay-feed 会自己开面板连播【最新作品】, 我若同时开面板
   * 播【崩溃前那首】, 就是一模一样的第二入口。差一点原样再踩一次。
   *
   * 所以分工改成: 开不开面板永远归 autoplay-feed(它认得 "always"/"never"/
   * userClosedWatch 这些用户意图, 我不认); 我只在它开好之后, 把作品换成崩溃前
   * 那一首并 seek 回原位置。它不开(ask 没人答 / never / 用户自己关过影院),
   * 我就【什么都不做】—— 用户不想看, 替他开才是打扰。 */
  function panelOpen() {
    try {
      var wp = document.getElementById("watch-panel");
      if (!wp || wp.classList.contains("hidden")) return false;
      if (wp.dataset && wp.dataset.minimized === "true") return false;
      var cs = getComputedStyle(wp);
      return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.01;
    } catch (_e) { return false; }
  }

  /* 等 autoplay-feed 把面板开起来, 再换曲 + seek。
   * 它一直不开 = 用户不想看(ask 没人答 / never / 自己关过影院)→ 到点放弃, 什么都不做。 */
  function waitPanelThenResume(wid, targetS, deadline) {
    try {
      if (!panelOpen()) {
        if (Date.now() > deadline) {
          try { console.info("[W2419] 面板一直没开(用户偏好如此)→ 不续播, 不打扰"); } catch (_e) {}
          return;
        }
        setTimeout(function () { waitPanelThenResume(wid, targetS, deadline); }, 500);
        return;
      }
      try { console.info("[W2419] 面板已开 → 换回 " + wid + " @ " + targetS + "s"); } catch (_e) {}
      globalThis.cssosOpenWorkById(wid);
      seekWhenReady(targetS, Date.now() + 30000);
    } catch (_e) {}
  }

  function seekWhenReady(targetS, deadline) {
    try {
      if (Date.now() > deadline) return;
      var el = liveMedia();
      /* 还没开始播就再等 —— cssosOpenWorkById 要拉真源, 几秒是正常的 */
      if (!el || !(el.duration > 0)) { setTimeout(function () { seekWhenReady(targetS, deadline); }, 400); return; }
      if (targetS >= el.duration - 3) return;           // 本来就快放完了, 不折腾
      try { el.currentTime = targetS; } catch (_e) {}
      /* 画面也要动起来。但【不跟降级逻辑抢】—— cssosW2392Paused 是
       * app.video-slideshow-fallback.js 刻意藏起视频时打的标记, W2417 刚把这条
       * 契约补全(看门狗不再无视它), 我自己更不能带头破例。 */
      try {
        var v = document.getElementById("watch-video");
        if (v && v.paused && String(v.currentSrc || v.src || "").trim() &&
            !(v.dataset && v.dataset.cssosW2392Paused === "1")) {
          var p = v.play(); if (p && p.catch) p.catch(function () {});
        }
      } catch (_e) {}
      try { console.info("[W2419] 被回收后续播 → " + targetS + "s"); } catch (_e) {}
    } catch (_e) {}
  }

  function tryResume() {
    var rec = null;
    try {
      var stamped = sessionStorage.getItem(MARK);
      sessionStorage.removeItem(MARK);                  // 章只认一次
      var raw = sessionStorage.getItem(POS);
      if (!raw) return;
      rec = JSON.parse(raw);
      if (stamped) return;                              // ① 盖过章 = 正常离开, 不续播
      if (!rec || !rec.w || !(rec.t > 0)) return;
      if (Date.now() - Number(rec.at || 0) > STALE_MS) return;   // ③ 记录过期

      /* ② 60 秒内只试一次。活过 60 秒 = 上次续播没把页面弄崩, 闸自动复位。 */
      var last = Number(sessionStorage.getItem(TRIED) || 0);
      if (last && Date.now() - last < RETRY_LOCK_MS) {
        try { console.warn("[W2419] 刚试过续播又被杀 —— 这次不试, 避免重启循环"); } catch (_e) {}
        return;
      }
      sessionStorage.setItem(TRIED, String(Date.now()));

      if (typeof globalThis.cssosOpenWorkById !== "function") return;
      var target = Math.max(0, rec.t - REWIND_S);       // 退 2 秒再接
      try { console.info("[W2419] 上一页是被外力终止的 → 接着播 " + rec.w + " @ " + target + "s"); } catch (_e) {}
      /* ④ 一个字都不碰静音状态 —— 声音交给平台已有的 Tap-for-sound。
       * 开面板归 autoplay-feed, 我只等它开好再接手(见 panelOpen 上面那段)。 */
      waitPanelThenResume(rec.w, target, Date.now() + 40000);
    } catch (_e) {}
  }

  try { addEventListener("pagehide", stamp, { capture: true }); } catch (_e) {}
  try { setInterval(snap, SNAP_MS); } catch (_e) {}
  /* 等平台的入口与面板就绪再试 —— cssosOpenWorkById 挂在 bundle 里, 不是第一帧就有。 */
  try { setTimeout(tryResume, 2500); } catch (_e) {}

  globalThis.cssosResumeAfterKill = {
    /** 诊断: 此刻记到哪了 / 闸的状态 */
    state: function () {
      return {
        记录: ss(function () { return JSON.parse(sessionStorage.getItem(POS) || "null"); }, null),
        已盖章: ss(function () { return !!sessionStorage.getItem(MARK); }, null),
        上次尝试: ss(function () { return Number(sessionStorage.getItem(TRIED) || 0) || null; }, null),
        入口在不在: typeof globalThis.cssosOpenWorkById === "function",
      };
    },
    /** 诊断: 立刻记一次 */
    snapNow: snap,
  };
})();
