/* CSSOS_WAVE_2435 20261202 — 「永不间断」的那把尺子(前端一侧)。
 *
 * Jing:「我想打造一个永不间断的播放平台。」
 * 在这一波之前, 平台能回答的只有「有没有报错」(error_reports)和「内存多大」
 * (telemetry_memory_samples)—— 唯独答不上来最该答的那一句: **播放到底断没断。**
 * 没有这个数,「一年365天不间断」就只能是感觉; 有了它, 才是一个可以被证伪的说法。
 *
 * ── 口径(服务端 src/index.ts 的 W2435 里写着同一份, 两边不许各算一套) ──────
 *     不间断率 = advancing_s / (visible_s − intent_paused_s)
 *   分子 = 音频【真的在前进】的秒数。时间的唯一真源是音频(平台四轨分离铁律:
 *          真视频播放时 <video> 是静音的, 声音在 <audio>), 所以只问音频。
 *   分母减掉【有意暂停】—— 用户自己按的暂停不是断播, 算进去等于诬告平台。
 *
 * ── unknown_s 是这里最要紧的一个量 ────────────────────────────────────────
 * 它是【我没查到】, 不是【没发生】。标签页被节流/冻结时这个心跳本身就停了,
 * 那段时间既不能算在播、也不能算断。压进任何一边都是撒谎。
 * 平台在这件事上栽过 —— W2392 的 pressure 判据 100% 命中(永远为红), 等于没有判据;
 * 巡检也栽过「把【没到】渲染成【还没出现】」。所以不知道的那部分单独记一列,
 * 读数的人必须同时看见它(admin 接口一并返回 coverage_pct)。
 *
 * ── 为什么判「前进」要用 currentTime 的增量而不是 !paused ────────────────
 * `paused === false` 只说明【它想播】, 不说明【它在播】: 缓冲耗尽、解码卡住、
 * 音频上下文被系统挂起, 三种情况下 paused 都还是 false 而时间一动不动 ——
 * 那正是用户眼里最典型的"断了"。W2424 看门狗也是这么判的, 这里沿用同一条判据。
 *
 * ── 绝不打扰播放 ──────────────────────────────────────────────────────────
 * 只读不写: 不碰 play/pause/muted/currentTime 中的任何一个。
 * 上报用 sendBeacon(失败就算了), 2 秒一跳只做几次属性读取, 不量布局。
 */
(function () {
  "use strict";
  if (globalThis.cssosUptimeHeartbeat) return;

  var TICK_MS      = 2000;
  var FLUSH_MS     = 300000;   // 5 分钟寄一次
  var FROZEN_MS    = 10000;    // 两跳间隔超过这个 = 页面被冻过, 那段算 unknown
  var ADVANCE_EPS  = 0.25;     // 秒: 小于这个当作没动(浮点与采样抖动)
  var STALL_MIN_S  = 3;        // 连续不动超过这么久才算一次"断", 低于此是正常抖动

  var acc = null;
  function reset() {
    acc = {
      window_s: 0, visible_s: 0, advancing_s: 0, intent_paused_s: 0, unknown_s: 0,
      stalls: 0, longest_stall_s: 0, curStall_s: 0, inStall: false
    };
  }
  reset();

  var bootAt  = Date.now();
  var lastAt  = Date.now();
  var lastT   = null;          // 上一跳读到的 currentTime
  var lastSrc = "";            // 换源/换歌时 currentTime 会跳回去, 不能当倒退
  var flushAt = Date.now();

  /* 声音权威: 与平台其它模块同一条认法 —— 元素存在与否是稳定判据,
   * currentSrc 在换源瞬间会抖(见 src-empty-string-resolves-to-document-url)。 */
  function authority() {
    try {
      return document.getElementById("watch-audio-preview")
          || document.getElementById("watch-video")
          || null;
    } catch (_e) { return null; }
  }

  /* 有没有源 —— 只能这么问: el.src 读回来是首页地址, currentSrc 卸载后永不清空。 */
  function hasSource(el) {
    try {
      return (el.networkState === 1 || el.networkState === 2)
          || !!(el.getAttribute("src") || el.querySelector("source"));
    } catch (_e) { return false; }
  }

  function intentPaused() {
    try { return !!globalThis.cssosAudioIntentPaused; } catch (_e) { return false; }
  }

  function workId() {
    try {
      if (typeof globalThis.cssosCurrentWorkId === "function") return String(globalThis.cssosCurrentWorkId() || "").slice(0, 64);
      var w = (typeof globalThis.cssosCurrentWork === "function") ? globalThis.cssosCurrentWork() : null;
      return w ? String(w.id || w.work_id || "").slice(0, 64) : "";
    } catch (_e) { return ""; }
  }

  function platform() {
    try { return document.documentElement.classList.contains("cssos-app") ? "capacitor" : "web"; } catch (_e) { return "web"; }
  }

  /* W2433 的自愈次数。它自己只往 error_reports 发了一条一条的事件,
   * 这里要的是【次数】, 所以让它在 window 上记个账, 两边都留着, 互相印证。 */
  function heals() {
    try {
      var h = globalThis.__cssosNeverDarkHeals;
      return (h && typeof h === "object") ? { play: h.play | 0, reopen: h.reopen | 0, reload: h.reload | 0 } : {};
    } catch (_e) { return {}; }
  }
  var healsAtFlush = { play: 0, reopen: 0, reload: 0 };
  function healsDelta() {
    var h = heals(), d = {
      play:   Math.max(0, (h.play   | 0) - healsAtFlush.play),
      reopen: Math.max(0, (h.reopen | 0) - healsAtFlush.reopen),
      reload: Math.max(0, (h.reload | 0) - healsAtFlush.reload)
    };
    healsAtFlush = { play: h.play | 0, reopen: h.reopen | 0, reload: h.reload | 0 };
    return d;
  }

  function flush(viaBeacon) {
    if (!acc || acc.window_s < 10) return;              // 太短的片段没有统计意义
    var body = {
      platform: platform(),
      window_s: Math.round(acc.window_s),
      visible_s: Math.round(acc.visible_s),
      advancing_s: Math.round(acc.advancing_s),
      intent_paused_s: Math.round(acc.intent_paused_s),
      unknown_s: Math.round(acc.unknown_s),
      stalls: acc.stalls,
      longest_stall_s: Math.round(acc.longest_stall_s),
      page_uptime_s: Math.round((Date.now() - bootAt) / 1000),
      heals: healsDelta(),
      work_id: workId()
    };
    reset();
    flushAt = Date.now();
    var json = JSON.stringify(body);
    try {
      if (viaBeacon && navigator.sendBeacon) {
        navigator.sendBeacon("/api/telemetry/uptime", new Blob([json], { type: "application/json" }));
        return;
      }
    } catch (_e) {}
    try {
      fetch("/api/telemetry/uptime", {
        method: "POST", credentials: "include", keepalive: true,
        headers: { "content-type": "application/json" }, body: json
      }).catch(function () {});
    } catch (_e) {}
  }

  setInterval(function () {
    try {
      var now = Date.now();
      var dt  = (now - lastAt) / 1000;
      lastAt  = now;
      if (dt <= 0) return;

      /* CSSOS_WAVE_2435b 20261202 —— 定时寄件必须在【所有 return 之前】。
       *
       * 第一版把它写在这个 tick 的最后一行, 而上面有五条 return(冻结 / 不可见 /
       * 有意暂停 / 没有源 / 刚换源没基准)。于是只要页面处在那五种状态之一,
       * 五分钟的闸就永远走不到 —— 唯一寄出去过的那一条, 是 W2433 重载时
       * pagehide 的那一发。
       *
       * 偏偏那五种状态正是【最该被记下来的】: 背景播、有意暂停、没有源(断播本身)。
       * 换句话说第一版这把尺子在"一切正常"时能读数, 在出事时读不出来。
       * 这和 W2392 的 pressure 判据(100% 命中 = 等于没有判据)是同一类错误,
       * 只是方向反过来。
       *
       * 放在 window_s 累加【之前】: 这样这一跳的 dt 整个落进新的一段,
       * 不会被劈成两半记在两段里。 */
      if (now - flushAt >= FLUSH_MS) flush(false);

      acc.window_s += dt;

      /* 被冻过 —— 这段时间我【没有查】, 既不算在播也不算断。 */
      if (dt * 1000 > FROZEN_MS) {
        acc.unknown_s += dt;
        lastT = null;                 // 冻结期间的时间跨度不能当"前进"
        if (acc.inStall) { acc.inStall = false; acc.curStall_s = 0; }   // 断口判不了, 不计
        return;
      }

      if (document.visibilityState !== "visible") {
        /* 后台静默是正常的, 不是断。不计进 visible_s, 自然也不进分母。 */
        lastT = null;
        if (acc.inStall) { acc.inStall = false; acc.curStall_s = 0; }
        return;
      }
      acc.visible_s += dt;

      if (intentPaused()) {
        acc.intent_paused_s += dt;
        lastT = null;
        if (acc.inStall) { acc.inStall = false; acc.curStall_s = 0; }
        return;
      }

      var el = authority();
      if (!el || !hasSource(el)) {
        /* 没有源 = 没东西可播。这算断(W2433 的 nosrc 就是它), 因为平台的承诺是
         * 【永远有东西在播】—— 自动续播本来就该把下一首接上。 */
        lastT = null;
        acc.curStall_s += dt;
        if (!acc.inStall && acc.curStall_s >= STALL_MIN_S) { acc.inStall = true; acc.stalls += 1; }
        if (acc.curStall_s > acc.longest_stall_s) acc.longest_stall_s = acc.curStall_s;
        return;
      }

      var t = Number(el.currentTime) || 0;
      var src = String(el.currentSrc || "");
      if (lastT === null || src !== lastSrc) {
        /* 刚换源 / 刚恢复观察 —— 这一跳没有可比的基准, 不裁决, 只记基准。 */
        lastT = t; lastSrc = src;
        return;
      }
      lastSrc = src;

      if (t - lastT >= ADVANCE_EPS) {
        /* 真的在前进。推进量可能略小于 dt(倍速<1 / 刚起播), 取两者较小的那个,
         * 宁可少算也不虚报。 */
        acc.advancing_s += Math.min(dt, Math.max(0, t - lastT));
        if (acc.inStall) acc.inStall = false;
        acc.curStall_s = 0;
      } else {
        /* paused=false 却一动不动 —— 这才是用户眼里的"断了"。 */
        acc.curStall_s += dt;
        if (!acc.inStall && acc.curStall_s >= STALL_MIN_S) { acc.inStall = true; acc.stalls += 1; }
        if (acc.curStall_s > acc.longest_stall_s) acc.longest_stall_s = acc.curStall_s;
      }
      lastT = t;
    } catch (_e) { /* 记账绝不能把页面搞挂 */ }
  }, TICK_MS);

  /* 页面要走了 —— 把攒着的那一段寄出去, 否则每一页最后 5 分钟永远丢。 */
  try { addEventListener("pagehide", function () { try { flush(true); } catch (_e) {} }, { capture: true }); } catch (_e) {}

  globalThis.cssosUptimeHeartbeat = {
    /** 诊断: 当前这一段攒到哪了(还没寄出) */
    state: function () {
      var denom = Math.max(0, acc.visible_s - acc.intent_paused_s);
      return {
        本段秒数: Math.round(acc.window_s),
        可见秒数: Math.round(acc.visible_s),
        在播秒数: Math.round(acc.advancing_s),
        有意暂停: Math.round(acc.intent_paused_s),
        没查到: Math.round(acc.unknown_s),
        断了几次: acc.stalls,
        最长断口: Math.round(acc.longest_stall_s),
        不间断率: denom > 0 ? Number(((acc.advancing_s / denom) * 100).toFixed(2)) + "%" : "(分母为0)",
        本页已活: Math.round((Date.now() - bootAt) / 1000) + "s",
        自愈: heals()
      };
    },
    /** 诊断: 立刻寄一份(不等 5 分钟) */
    flush: function () { flush(false); return "sent"; }
  };
})();
