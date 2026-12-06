/* CSSOS_WAVE_2433 20261202 — 不许变黑: 页面活着却不播时, 自己救回来。
 *
 * ── 这是「永不间断」最大的那个单点缺口 ──────────────────────────────────────
 * Jing:「我想打造一个永不间断的播放平台。」
 *
 * 单页寿命今晚已经从 14 分钟做到十几个小时(W2426~W2432), 但那只提高了
 * 【两次中断之间的间隔】。真正致命的是另一件事: 2026-12-02 凌晨实测见过两次 ——
 * Safari 回收页面之后, 标签页变成白屏, 进程平在 130/170 MB 二十分钟,
 * 遥测一条都没有。也就是说【一次中断 = 播放永久停止, 直到人去手动刷新】。
 * 寿命再长, 一次这样就归零。
 *
 * ── 和已有两道兜底的分工, 别重复也别打架 ──────────────────────────────────
 *   app.resume-after-kill.js (W2419) —— 页面【回来了】之后接着播。
 *       前提是页面真的回来并跑起来了。白屏发生在它之前, 它帮不上。
 *   app.watch-playback-watchdog.js (W2424) —— 【在播但卡住】(时间不前进/画面冻住)。
 *       它开头就 `if (!m || !srcOf(m)) return;` —— 压根没有媒体源的情况它直接放过。
 *   本模块 —— 只补上面两个都不管的那段: 【页面活着, 却根本没在播】和【白屏】。
 *
 * ── 三种"黑" ────────────────────────────────────────────────────────────
 *   blank  : 文档里找不到任何有面积的可见元素 → 白屏(启动失败/脚本炸了)
 *   nosrc  : 面板开着, 但音视频一个源都没有, 持续 20 秒
 *   paused : 有源却一直暂停, 且不是用户/系统的意思, 持续 30 秒
 *
 * ── 阶梯式自愈, 每一档都有自己的冷却 ────────────────────────────────────
 *   ① play()            20 秒一次   —— 最轻的一下
 *   ② 重开当前作品      90 秒一次   —— cssosOpenWorkById(仍由平台决定开不开面板)
 *   ③ 刷新整页          10 分钟一次, 且每小时最多 3 次
 *   白屏直接走 ③ —— 一个空文档, 前两档没有东西可作用。
 *
 * ── 五条安全闸(每一条都是防它自己闯祸) ──────────────────────────────────
 *  ① 页面不可见时【只走第①档 play()】—— W2445(2026-12-06)改。
 *     原文是「不可见时什么都不做, 后台本来就该静默, 那不是黑」——
 *     这句话对【用户自己切走】成立, 对【系统把播放掉断】不成立,
 *     而两者在 visibilityState 上完全一样。它曾导致四小时停播。
 *     现在: 隐藏态继续数、继续救, 但只准 play(); 重开作品与刷页仍需可见态。
 *  ② 开机 25 秒内不插手 —— 启动本来就要时间, 早于这个就是误判。
 *  ③ 用户 8 秒内动过(或焦点在输入框里)就不动手 —— 绝不和用户抢, 更不能把他正在填的东西刷掉。
 *  ④ 认平台已有的"有意暂停"契约 `cssosAudioIntentPaused`(与看门狗同一个判据,
 *     不自己造第二套 —— 记忆里的教训: 加这种标记必须四处都堵, 少一处等于没堵)。
 *     也认 `dataset.cssosW2392Paused`(幻灯降级刻意藏起视频)。
 *  ⑤ 刷新那一档有双重上限(10 分钟 + 每小时 3 次, 记在 localStorage)——
 *     启动期崩溃绝不能变成无限重启循环。W2419 的第②条就是这个教训。
 *
 * 每次动手都上报遥测(code: never_dark), 因为【没有这个数就不能宣称永不间断】——
 * "一年不断"是个可测量的说法, 不是感觉。
 *
 * 诊断口: globalThis.cssosNeverDark.state()
 */
(function () {
  "use strict";
  if (globalThis.cssosNeverDark) return;

  var CHECK_MS        = 5000;
  var BOOT_GRACE_MS   = 25000;
  var DARK_NOSRC_S    = 20;
  var DARK_PAUSED_S   = 30;
  var SOFT_COOL_MS    = 20000;
  var REOPEN_COOL_MS  = 90000;
  var RELOAD_COOL_MS  = 600000;
  var RELOAD_MAX_HOUR = 3;
  var USER_QUIET_MS   = 8000;
  var RELOAD_KEY      = "cssos.neverdark.reloads";

  var bootAt   = Date.now();
  var lastUser = 0;
  var softAt = 0, reopenAt = 0;
  var darkFor = 0;          // 连续"黑"了多少秒
  var TRACE = [];

  function trace(s) {
    TRACE.push(new Date().toISOString().slice(11, 19) + " " + s);
    if (TRACE.length > 30) TRACE.shift();
    try {
      var O = globalThis.__cssosConsoleOrig;
      (O && O.warn ? O.warn : console.warn)("[never-dark] " + s);
    } catch (_e) {}
  }

  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (ev) {
    try { addEventListener(ev, function () { lastUser = Date.now(); }, { passive: true, capture: true }); } catch (_e) {}
  });

  function intentPaused() {
    try { return !!globalThis.cssosAudioIntentPaused; } catch (_e) { return false; }
  }

  /* 面板开没开 —— 判据与 W2419 的 panelOpen 一致, 不另造一套。 */
  function panelOpen() {
    try {
      var wp = document.getElementById("watch-panel");
      if (!wp || wp.classList.contains("hidden")) return false;
      if (wp.dataset && wp.dataset.minimized === "true") return false;
      var cs = getComputedStyle(wp);
      return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.01;
    } catch (_e) { return false; }
  }

  function mediaWithSrc() {
    try {
      var ids = ["watch-audio-preview", "watch-video"];
      for (var i = 0; i < ids.length; i++) {
        var el = document.getElementById(ids[i]);
        if (!el) continue;
        /* 「有没有源」只能这么问 —— el.src 读回来会是首页地址, currentSrc 卸载后永不清空
         * (平台铁律, W2415/W2416 踩过)。networkState 1/2 才算真的有。 */
        var has = (el.networkState === 1 || el.networkState === 2) ||
                  !!(el.getAttribute("src") || el.querySelector("source"));
        if (has) return el;
      }
    } catch (_e) {}
    return null;
  }

  /* 白屏: 文档里找不到任何有面积的可见元素。
   * 只看 body 的前两层 —— 深扫一棵大树太贵, 而真白屏时前两层本来就是空的。 */
  function looksBlank() {
    try {
      if (!document.body) return true;
      var pool = [].slice.call(document.body.children);
      for (var d = 0; d < 2 && pool.length; d++) {
        for (var i = 0; i < pool.length; i++) {
          var r = pool[i].getBoundingClientRect();
          if (r.width * r.height >= 20000) {
            var cs = getComputedStyle(pool[i]);
            if (cs.visibility !== "hidden" && Number(cs.opacity) > 0.01) return false;
          }
        }
        var next = [];
        for (var j = 0; j < pool.length; j++) next = next.concat([].slice.call(pool[j].children));
        pool = next.slice(0, 200);
      }
      return true;
    } catch (_e) { return false; }   // 判不了就当没事 —— 宁可不动手
  }

  function report(what, extra) {
    /* W2435 — 除了往 error_reports 发一条事件, 再在 window 上记个【次数】。
     * 两边都留着是为了互相印证: 事件表回答"什么时候、为什么", 这个计数器喂给
     * app.uptime-heartbeat.js 的 5 分钟汇总, 回答"这一段里兜了几次底"。
     * 只有把【自愈次数】和【断口长度】放在一起看才有意义 ——
     * 自愈多而断口短 = 系统在兜底; 自愈多而断口也长 = 兜底没兜住。 */
    try {
      var H = globalThis.__cssosNeverDarkHeals;
      if (!H || typeof H !== "object") H = globalThis.__cssosNeverDarkHeals = { play: 0, reopen: 0, reload: 0 };
      if (Object.prototype.hasOwnProperty.call(H, what)) H[what] += 1;
    } catch (_e) {}
    try {
      fetch("/api/telemetry/error", {
        method: "POST", credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: "never_dark", panel: "cinema",
          message: ("never_dark " + what + " · 已黑 " + Math.round(darkFor) + "s · " + (extra || "")).slice(0, 380)
        })
      }).catch(function () {});
    } catch (_e) {}
  }

  function reloadBudget() {
    var now = Date.now(), list = [];
    try { list = JSON.parse(localStorage.getItem(RELOAD_KEY) || "[]"); } catch (_e) {}
    if (!Array.isArray(list)) list = [];
    list = list.filter(function (t) { return now - Number(t) < 3600000; });
    return { list: list, last: list.length ? Math.max.apply(null, list) : 0 };
  }

  function doReload(why) {
    var b = reloadBudget(), now = Date.now();
    if (b.list.length >= RELOAD_MAX_HOUR) { trace("想刷新但这一小时已刷过 " + b.list.length + " 次 —— 不刷, 避免重启循环(" + why + ")"); return; }
    if (b.last && now - b.last < RELOAD_COOL_MS) { trace("想刷新但还在 10 分钟冷却里 —— 不刷(" + why + ")"); return; }
    b.list.push(now);
    try { localStorage.setItem(RELOAD_KEY, JSON.stringify(b.list)); } catch (_e) {}
    trace("刷新整页 —— " + why);
    report("reload", why);
    setTimeout(function () { try { location.reload(); } catch (_e) {} }, 400);   // 让遥测先走
  }

  /* softOnly = 只准第①档 play(), 不准升级到重开/刷新。
   * W2445(Jing 2026-12-06 同意)—— 隐藏态走这个模式。为什么只放第①档:
   *   第②档 cssosOpenWorkById 会在后台悄悄改面板状态, 用户回来看到的不是他离开时那一屏;
   *   第③档 location.reload() 在后台直接把他正在看的东西刷掉。
   * play() 不同: 它只是把一个【已经暂停的、本来就该在播的】元素恢复, 没有副作用。 */
  function heal(kind, softOnly) {
    var now = Date.now();

    if (kind === "blank") { if (!softOnly) doReload("白屏"); return; }

    /* ① 最轻的一下: 直接 play()。不碰静音 —— 浏览器策略本就不许, 突然出声也吓人。 */
    var m = mediaWithSrc();
    if (m && m.paused && now - softAt > SOFT_COOL_MS) {
      if (m.dataset && m.dataset.cssosW2392Paused === "1") {
        trace("是幻灯降级刻意暂停的, 不碰");
      } else {
        softAt = now;
        trace("第①档: play() —— " + kind);
        report("play", kind);
        try { var p = m.play(); if (p && p.catch) p.catch(function () {}); } catch (_e) {}
        return;
      }
    }

    /* 隐藏态到此为止 —— 下面两档都会改用户看不到的东西, 等他回来再说。 */
    if (softOnly) { trace("隐藏态: 第①档没能动手, 不升级(" + kind + ")"); return; }

    /* ② 重开当前作品。开不开面板仍归平台(autoplay-feed)决定, 我不越位。 */
    if (now - reopenAt > REOPEN_COOL_MS &&
        typeof globalThis.cssosOpenWorkById === "function" &&
        typeof globalThis.cssosCurrentWorkId === "function") {
      var wid = "";
      try { wid = String(globalThis.cssosCurrentWorkId() || "").trim(); } catch (_e) {}
      if (wid) {
        reopenAt = now;
        trace("第②档: 重开作品 " + wid.slice(0, 8) + " —— " + kind);
        report("reopen", kind + " wid=" + wid.slice(0, 8));
        try { globalThis.cssosOpenWorkById(wid); } catch (_e) {}
        return;
      }
    }

    /* ③ 还是不行 → 刷新。 */
    doReload(kind);
  }

  setInterval(function () {
    try {
      /* ① W2445(Jing 2026-12-06 同意)—— 原来这里是
       *      if (visibilityState !== "visible") { darkFor = 0; return; }
       *    这一行是 2026-12-06 那次【四小时停播】的直接原因。
       *
       *    实测现场: 11:03:46 音频在隐藏标签页里冻在 t=209 / dur=229(离结尾还差 20 秒),
       *    osc 探针零 pause 事件, 一直死到 15:18 用户解锁 —— 全天 heals 都是
       *    {play:0, reopen:0, reload:0}。本模块是平台唯一带三级自愈的救活器,
       *    而它第一行就把【卡死发生在隐藏时】这一整类放掉了, 恰恰是 Safari 最会制造的那一类。
       *    归零 darkFor 更糟: 就算回到可见, 也从 0 开始数, 认不出一个已经卡了四小时的停顿。
       *
       *    现在: 隐藏态【继续数、继续救】, 但只准第①档 play()(见 heal 的 softOnly)。
       *    「后台本来就该静默」对【用户自己切走】成立, 对【系统把播放掐断】不成立 ——
       *    而这两件事在 visibilityState 上长得一模一样, 所以不能靠它来区分。 */
      var vis = (document.visibilityState === "visible");
      if (Date.now() - bootAt < BOOT_GRACE_MS) { darkFor = 0; return; }                 // ②
      if (Date.now() - lastUser < USER_QUIET_MS) return;                                 // ③
      var ae = document.activeElement;
      if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;                    // ③
      if (intentPaused()) { darkFor = 0; return; }                                       // ④

      /* 白屏只在可见态判。隐藏标签页里 getBoundingClientRect() 可能全是 0,
       * looksBlank() 会误判为真 —— 而白屏是【直接走第③档刷新】的,
       * 等于在后台把用户正在看的东西刷掉。宁可不判。 */
      if (vis && looksBlank()) { darkFor += CHECK_MS / 1000; heal("blank"); return; }

      if (!panelOpen()) { darkFor = 0; return; }   // 面板没开 = 用户不在看, 不是"黑"

      var m = mediaWithSrc();
      if (!m) {
        darkFor += CHECK_MS / 1000;
        /* 隐藏态不处理 nosrc: 压根没有媒体元素时第①档无处下手, heal() 只会往
         * 第②/③档掉 —— 那正是隐藏态不许做的事。继续数着, 等回到可见态再救。 */
        if (darkFor >= DARK_NOSRC_S && vis) heal("nosrc");
        return;
      }
      if (m.paused) {
        darkFor += CHECK_MS / 1000;
        if (darkFor >= DARK_PAUSED_S) heal("paused", !vis);
        return;
      }
      darkFor = 0;   // 在播 —— 一切正常
    } catch (_e) { /* 自愈模块自己绝不能把页面搞挂 */ }
  }, CHECK_MS);

  globalThis.cssosNeverDark = {
    state: function () {
      var b = reloadBudget();
      return {
        已黑秒数: darkFor,
        面板开着: panelOpen(),
        有媒体源: !!mediaWithSrc(),
        像白屏: looksBlank(),
        有意暂停: intentPaused(),
        本小时已刷新: b.list.length,
        轨迹: TRACE.slice()
      };
    },
    /** 诊断: 立刻判一次(不动手) */
    check: function () { return globalThis.cssosNeverDark.state(); }
  };
})();
