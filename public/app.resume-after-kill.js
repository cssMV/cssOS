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
 *
 * ── CSSOS_WAVE_2441 20261202 — 它从来没成功过一次, 而且没人知道 ──────────────
 * Jing:「请让崩溃恢复后自动从 post_mortem.now_playing 的 work_id + t 接着播,
 *        原因: 现在音乐停了就永远不动(今天 0/6)。」
 *
 * 【实测 0/6】查库: 2026-12-02 当天 6 次崩溃恢复窗口(重载后 5~60 秒)里,
 * 处于播放态的行数是 0。20:50:16 那次全程有记录: 页面知道自己是崩溃恢复、
 * post_mortem 里 work_id / t(113 秒, 全长 326) 一个不缺 —— 然后静了 75 分钟。
 *
 * 【根子不在判据, 在沉默】上面那五道闸每一道都是静默 `return`。于是
 * "没资格续播"和"续播坏了"在事后看起来完全一样, 三个月查不出来。
 * 这一波改三件事:
 *   (a) 真源优先用探针的 post_mortem(被杀的【正面证据】), 自己那份降为 fallback;
 *       「没盖章」只是推论, 正面证据必须压过推论。
 *   (b) 入口 `cssosOpenWorkById` 不在就【等】(它在 bundle 里, 冷启动时常赶不上),
 *       原来是直接 return = 永久放弃。
 *   (c) 每一条退出路径都写一行 outcome, 并随探针的黑匣子落进
 *       post_mortem.prev.resume —— 下次失败能直接看出是哪一道闸。
 *
 * play_index 【不参与定位】: 真源是 _playCount(切歌【次数】计数器), 不是队列下标。
 * 身份只认 work_id, 位置只认 t。
 */
(function () {
  "use strict";
  if (globalThis.cssosResumeAfterKill) return;

  var POS = "cssos.resume.pos";       // 播到哪了(sessionStorage: 跟标签页同生死, 正合用)
  var MARK = "cssos.resume.clean";    // pagehide 盖的章
  var TRIED = "cssos.resume.tried";   // 上次尝试续播的时刻 —— 防无限重启
  var OUTCOME = "cssos.resume.outcome";  // W2441 — 上一次续播走到哪一步(localStorage: 活过一切)
  var SNAP_MS = 2000;                 // 记录间隔
  /* ③ 记录多旧就不用了。
   *
   * CSSOS_WAVE_2441c 20261203 — 10 分钟 → 24 小时 (Jing:「只要有助于实现不间断播放,
   * 请按你的建议做」)。
   *
   * 10 分钟是我按「别把昨天的位置续回来」定的, 可那恰恰是 Jing 要的:
   * 目标是【365 天不间断】, 晚上关机、早上开机, 他要的就是接着昨晚那首继续。
   * 10 分钟把【机器重启 / 过夜 / 出门一趟】这三类断口全判成「记录过期」,
   * 而这三类加起来比 OOM 崩溃还常见。
   *
   * 为什么这是唯一要改的那道闸: 另外那道「正常离开不续播」靠 sessionStorage 的
   * MARK, 而 sessionStorage 【随 Safari 退出一起消失】—— 过夜重开时 stamped 本来
   * 就是 null, 它根本挡不到这件事。挡住的从头到尾只有本行。
   *
   * 为什么是 24 小时而不是无限: 比一天更旧的位置, 用户自己也不记得听到哪了,
   * 接回去反而突兀。过期那一支仍然留话(note「不续播·记录过期」), 所以这个数
   * 将来对不对, 看黑匣子就知道, 不用猜。 */
  var STALE_MS = 24 * 60 * 60 * 1000;
  var RETRY_LOCK_MS = 60 * 1000;      // ② 60 秒内只试一次
  var REWIND_S = 2;                   // 退 2 秒再接 —— 记录有 2 秒粒度, 宁可重听一句

  function ss(fn, dflt) { try { return fn(); } catch (_e) { return dflt; } }

  /* ── W2441 · 每条退出路径都必须留话 ──────────────────────────────────────────
   * 实测 0/6: 2026-12-02 那 6 次崩溃恢复窗口里, 续播【一次都没发生】, 而 W2419 的
   * 每一个失败分支都是静默 `return` —— 事后完全查不出是哪一道闸关的, 只能猜。
   * 平台铁律「校验器必须报自己的漏」在这里此前整个缺席。
   *
   * 写两处: localStorage(活过崩溃/重启, 供人和诊断 API 读) + 一个全局
   * (探针的 fdrWrite 每 tick 顺手带走 → 下一次崩溃的 post_mortem.prev.resume
   * 里就有它, 零成本, 不动数据库列)。 */
  function note(stage, detail) {
    var rec = { at: Date.now(), stage: stage, detail: detail || null };
    globalThis.__cssosResumeOutcome = rec;
    try { localStorage.setItem(OUTCOME, JSON.stringify(rec)); } catch (_e) {}
    try { console.info("[W2441] 续播 → " + stage + (detail ? " · " + JSON.stringify(detail) : "")); } catch (_e) {}
    return rec;
  }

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

  /* ── W2441b · 位置的真源是【出声的那一轨】, 不是视频 ────────────────────────
   * 平台四轨分离: 视频永远静音, 声音在 <audio#watch-audio-preview>(W653 单一音频权威)。
   * 上面的 liveMedia() 是【视频优先】—— 拿它的 currentTime 当位置, 再 seek 它,
   * 结果是视频跳到 263 秒而歌从头开始。实测就是这样: 我第一版报了"成功·已接上",
   * 而用户听到的音频在第 11 秒。
   *
   * 判据照搬 app.mv-keys.js 的 seekBy(平台唯一的 seek 权威)与 app.watch-ui.js:6907
   * 那句兜底注释——「音频优先, 它才是出声的那个」。不另造一套。
   * liveMedia() 保留原样, 它管的是"有没有东西在播"这个更宽的问题。 */
  function usableMedia(el) {
    return !!(el && (el.currentSrc || el.src) && isFinite(el.duration) && el.duration > 0);
  }
  function primaryMedia() {
    var a = document.getElementById("watch-audio-preview");
    var v = document.getElementById("watch-video");
    if (usableMedia(a)) return a;
    if (usableMedia(v)) return v;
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
      if (!liveMedia()) return;                         // ⑤ 没在播就不记(含用户按的暂停)
      var wid = currentWorkId();
      if (!wid) return;
      /* W2441b — 位置取【出声的那一轨】。拿视频的时间记下来, 续播时就会把歌对到
       * 错的地方(幻灯/真视频与音频长度不一致时尤其明显)。 */
      var el = primaryMedia() || liveMedia();
      var t = Math.round((el && el.currentTime) || 0);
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
          /* W2441 — 这一支【不是 bug】: 用户偏好 ask 没人答 / never / 自己关过影院时,
           * 面板本就该按住(见上面那段)。但必须留话 —— 否则"没续播"和"没资格续播"
           * 在事后看起来一模一样。「『失败』与『没有』分开」。 */
          note("不续播·面板一直没开(用户偏好如此)",
               { waited_ms: 40000, autoEnterMv: ss(function () { return localStorage.getItem("cssos.autoEnterMv"); }, null) });
          return;
        }
        setTimeout(function () { waitPanelThenResume(wid, targetS, deadline); }, 500);
        return;
      }
      note("面板已开·换曲", { w: wid, target: targetS });
      globalThis.cssosOpenWorkById(wid);
      seekWhenReady(targetS, Date.now() + 30000);
    } catch (_e) {}
  }

  /* ── W2441c · 设完必须回读纠正 —— 一次性 seek 在这里是赌帧 ──────────────────
   * 实测(2026-12-02): target 136 → 落在 146, 整整差 10 秒, 而两轨自己是同步的。
   * 根因是 delta 与绝对值错配: `cssosSeekBy(delta)` 内部【自己挑音频当主时钟】,
   * 而我算 delta 那一刻音频的 duration 可能还没就绪, primaryMedia() 退回了视频
   * → delta = 136 - video_t(0) = 136, 却被加到已经播到 10 秒的音频上 = 146。
   *
   * 把 delta 算得更准治不了根: 平台有多个控制器会回抢位置
   * (audio-authority 的 320ms 二次重试 / playback-watchdog), 任何"设一次就走"
   * 都是赌帧。改成【设 → 回读 → 不对再设】, 最多 3 次, 有界不成环。
   *
   * 同样不许自己写 `el.currentTime = t` 了事: 四轨分离, 视频静音、声音在
   * <audio#watch-audio-preview>, 只动一个就是音画分家(W2139 治过一次, 我又犯一次)。 */
  var SETTLE_TOL_S = 2.5;
  function settleTo(targetS, triesLeft) {
    try {
      var a = document.getElementById("watch-audio-preview");
      var v = document.getElementById("watch-video");
      var primary = usableMedia(a) ? a : (usableMedia(v) ? v : null);
      if (!primary) { note("失败·没有可用的轨可以 seek", { target: targetS }); return; }

      /* ── W2441d · 绝不自己猜主轨 —— 问权威它现在在哪 ────────────────────────
       * 上一版(W2441c)的 bug: 我用 primaryMedia() 读出 delta, 而 cssosSeekBy
       * 【内部自己再挑一次主轨】。音频 duration 还没就绪那一刻我读到的是 video(0s),
       * delta = 244 - 0 = 244, 却被加到已经播到 10 秒的音频上 → 254。
       * 实测偏移稳定 +10.3 秒, 三次纠正都拉不回来 —— 因为每次都重犯同一个错。
       *
       * 两次挑轨、挑的不是同一个 = 把 delta 算得再准也没用。
       * seekBy(delta) 返回的是【它落在哪的绝对秒数】, 所以先 seekBy(0) 问它此刻在哪
       * (delta 0 不移动), 再按那个绝对值算一次。全程只有权威一个人在挑轨。 */
      var via = "fallback";
      try {
        if (typeof globalThis.cssosSeekBy === "function") {
          var cur = globalThis.cssosSeekBy(0);          // 问: 你现在在哪(绝对值)
          if (cur != null && globalThis.cssosSeekBy(targetS - cur) != null) via = "cssosSeekBy";
        }
      } catch (_e) {}
      if (via === "fallback") {                         // 权威没挂上: 两轨都亲手对齐
        try { primary.currentTime = Math.max(0, Math.min(primary.duration - 0.1, targetS)); } catch (_e) {}
        try {
          var other = (primary === a) ? v : a;
          if (usableMedia(other)) other.currentTime = Math.max(0, Math.min(other.duration - 0.1, targetS));
        } catch (_e) {}
      }

      setTimeout(function () {
        try {
          var at = usableMedia(a) ? a.currentTime : null;
          var vt = usableMedia(v) ? v.currentTime : null;
          var sound = (at != null) ? at : vt;           // 判成功只看【出声的那一轨】
          var off = (sound == null) ? Infinity : Math.abs(sound - targetS);
          if (off > SETTLE_TOL_S && triesLeft > 1) { settleTo(targetS, triesLeft - 1); return; }
          /* 报告里的数字一律来自【测量】, 不是意图 —— 第一版正是报了意图(263)
           * 而用户听到的是第 11 秒。「不信屏幕的成功提示, 去查真值」。 */
          var split = (at != null && vt != null && Math.abs(at - vt) > 6);

          /* ── CSSOS_WAVE_2441b 20261203 — 位置对了不等于出声了 ──────────────────
           * 上面这些判语全都只看 currentTime, 而 usableMedia() 压根不看 paused
           * (它只要 src + 有限 duration)。于是一个【停着】的 <audio> 停在正确的
           * 位置上, 会被判成「成功·已接上」。
           *
           * 而「停在正确位置但没在放」恰恰就是【自动播放被拦】时的样子 ——
           * 四轨分离的副产品: 平台画面不含音轨, 浏览器只拦有声自动播放, 所以崩溃
           * 重载后画面自己就回来了, 被拦住的只有那条独立音轨
           * (app.watch-ui.js promptManualWatchPlaybackModule / W1890 的「Tap for sound」)。
           * 不读 paused, 续播第一次真触发时我们会拿到一份假报告: 屏幕上「成功」,
           * 用户耳朵里一片安静。这正是本波自己要治的那个病 ——
           * 「不信屏幕的成功提示, 去查真值」。
           *
           * muted 只在【出声那一轨真是 <audio>】时才算静音: 平台视频按四轨分离铁律
           * 永远是 muted, 若把它也算进来, 没有音轨的作品会每次误报。
           * 全程【只读不写】—— 安全闸④「一个字都不碰静音状态」原样有效。 */
          var sndEl     = (at != null) ? a : ((vt != null) ? v : null);
          var sndPaused = sndEl ? !!sndEl.paused : null;
          var sndMuted  = sndEl ? !!sndEl.muted  : null;
          var silent    = !!sndPaused || (sndEl === a && !!sndMuted);

          var verdict;
          if (off > SETTLE_TOL_S + 1.5)      verdict = "失败·没对上原位置";
          /* 静音排在音画分家【之前】: 完全听不到比音画差 6 秒更严重。 */
          else if (silent)                   verdict = "成功·但没出声(自动播放被拦)";
          else if (split)                    verdict = "成功·但音画分家";
          else                               verdict = "成功·已接上";

          note(verdict,
               { target: targetS,
                 audio_t: at == null ? null : Math.round(at),
                 video_t: vt == null ? null : Math.round(vt),
                 off_s: isFinite(off) ? Math.round(off * 10) / 10 : null,
                 paused: sndPaused, muted: sndMuted,
                 snd: sndEl ? (sndEl === a ? "audio" : "video") : null,
                 via: via, tries_used: 4 - triesLeft });

          /* ── CSSOS_WAVE_2451 20261206 · 这一行判语不能只写进黑匣子 ──────────────
           * 上面这个 silent 判定(W2441b 加的)是全平台【唯一】能确证「续播跑完了,
           * 位置也对了, 但用户一个音都听不到」的地方 —— 而这正是 Jing 那句
           * 「半首歌都播放不完」的后半截。它此前只落进 note(), 用户什么都看不到:
           * 画面回来了、声音没回来, 他不在电脑前, 后面几小时全是静音。
           *
           * 2026-12-06 实测: Safari 的 per-site 自动播放开关一开, 同一次重载就能
           * 续播【连进度都保住】。所以这不是没救, 是【用户不知道有个开关】。
           * 交给 W2451 去决定要不要指路(它自己管 iOS 豁免 / 次数 / 冷却), 这里
           * 只负责把「我撞墙了」这件事喊出去 —— 判定归判定, 呈现归呈现。 */
          if (silent) {
            try {
              if (globalThis.cssosAutoplayGuide &&
                  typeof globalThis.cssosAutoplayGuide.report === "function") {
                globalThis.cssosAutoplayGuide.report("resume_after_kill_silent");
              }
            } catch (_e) {}
          }
        } catch (_e) {}
      }, 700);
    } catch (e) {
      note("异常·settleTo", { err: String(e && e.message || e).slice(0, 120) });
    }
  }

  function seekWhenReady(targetS, deadline) {
    try {
      if (Date.now() > deadline) { note("换曲了但媒体一直没就绪", { target: targetS }); return; }
      /* W2441b — 等【出声的那一轨】就绪, 并以它为主时钟 */
      var el = primaryMedia();
      /* 还没开始播就再等 —— cssosOpenWorkById 要拉真源, 几秒是正常的 */
      if (!el) { setTimeout(function () { seekWhenReady(targetS, deadline); }, 400); return; }
      if (targetS >= el.duration - 3) { note("成功·但原位置已近尾声, 不 seek", { target: targetS, dur: Math.round(el.duration) }); return; }
      settleTo(targetS, 3);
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
      /* 报告归 settleTo —— 它是唯一知道"最后一次纠正之后到底落在哪"的人。
       * 这里再写一份就会覆盖掉它的测量结果(而且必然更早、更不准)。 */
    } catch (_e) {}
  }

  /* ── W2441 · 入口不在就【等】, 不是放弃 ──────────────────────────────────────
   * `cssosOpenWorkById` 挂在 bundle 里, 不是第一帧就有。原来是
   * `if (typeof ... !== "function") return;` —— 一次没赶上就【永久放弃】,
   * 而且不留一个字。崩溃重载那一刻页面正在冷启动, 恰恰是最可能赶不上的时候。 */
  function waitEntryThen(fn, deadline) {
    try {
      if (typeof globalThis.cssosOpenWorkById === "function") { fn(); return; }
      if (Date.now() > deadline) { note("放弃·入口一直没挂上", { waited_ms: 15000 }); return; }
      setTimeout(function () { waitEntryThen(fn, deadline); }, 300);
    } catch (_e) {}
  }

  /* ── W2441 · 真源改成【被杀的正面证据】优先 ──────────────────────────────────
   * Jing 2026-12-02:「请让崩溃恢复后自动从 post_mortem.now_playing 的
   * work_id + t 接着播。」—— 这正是下面 (a) 这条路。
   *
   * (a) 探针的 post_mortem 是【被杀的正面证据】: verdict 为 unclean_kill /
   *     background_kill 时, 上一页确实死于非命, 这件事已经被判定过了。
   *     而 W2419 原来的判据「没盖章」只是一个【推论】。正面证据必须压过推论 ——
   *     否则一旦 pagehide 在某个路径上意外触发(iOS 切后台就会), 续播就被永久否决。
   * (b) 自己那份 sessionStorage 记录降为 fallback: 粒度 2 秒, 比探针的 tick 密,
   *     位置更准; 但它不带"是否被杀"的判定, 所以只在 (a) 缺席时单独使用。
   *
   * play_index 【不参与定位】。它的真源是 `_playCount` —— 一个"切歌次数"计数器,
   * 不是队列下标(见 app.memory-probe.js 的 nowPlaying() 注释: 「plays:12(切歌【次数】)」)。
   * 拿它当位置会定位到错的地方。身份只认 work_id, 位置只认 t;
   * 它只随 outcome 记下来供事后对账。 */
  function pickSource() {
    var pm = null;
    try {
      if (globalThis.cssmemProbe && typeof globalThis.cssmemProbe.postMortem === "function") {
        pm = globalThis.cssmemProbe.postMortem();
      }
    } catch (_e) {}
    var np = pm && pm.prev && pm.prev.now_playing;
    if (np && np.work_id && np.t > 0) {
      return { w: String(np.work_id), t: Number(np.t), at: Number(pm.prev.at || Date.now()),
               src: "post_mortem", verdict: String(pm.verdict || ""),
               play_index: (np.play_index == null ? null : Number(np.play_index)),
               title: String(np.title || "").slice(0, 40) };
    }
    var rec = ss(function () { return JSON.parse(sessionStorage.getItem(POS) || "null"); }, null);
    if (rec && rec.w && rec.t > 0) {
      return { w: String(rec.w), t: Number(rec.t), at: Number(rec.at || 0),
               src: "own_snapshot", verdict: "", play_index: null, title: "" };
    }
    return null;
  }

  function tryResume() {
    try {
      var stamped = sessionStorage.getItem(MARK);
      sessionStorage.removeItem(MARK);                  // 章只认一次

      var cand = pickSource();
      if (!cand) { note("不续播·没有记录", { stamped: !!stamped }); return; }

      /* ① 正常离开不续播 —— 但【有被杀的正面证据时, 推论让位】。 */
      if (stamped && !cand.verdict) {
        note("不续播·上一页是正常离开(盖了章且无崩溃判定)", { src: cand.src });
        return;
      }

      if (Date.now() - cand.at > STALE_MS) {            // ③ 记录过期
        note("不续播·记录过期", { age_s: Math.round((Date.now() - cand.at) / 1000), src: cand.src });
        return;
      }

      /* ② 60 秒内只试一次。活过 60 秒 = 上次续播没把页面弄崩, 闸自动复位。 */
      var last = Number(sessionStorage.getItem(TRIED) || 0);
      if (last && Date.now() - last < RETRY_LOCK_MS) {
        note("不续播·刚试过又被杀, 避免重启循环", { since_ms: Date.now() - last });
        return;
      }
      sessionStorage.setItem(TRIED, String(Date.now()));

      var target = Math.max(0, cand.t - REWIND_S);      // 退 2 秒再接
      note("开始", { src: cand.src, verdict: cand.verdict || null, w: cand.w,
                     t: cand.t, target: target, play_index: cand.play_index, title: cand.title });
      /* ④ 一个字都不碰静音状态 —— 声音交给平台已有的 Tap-for-sound。
       * 开面板归 autoplay-feed, 我只等它开好再接手(见 panelOpen 上面那段)。 */
      waitEntryThen(function () {
        waitPanelThenResume(cand.w, target, Date.now() + 40000);
      }, Date.now() + 15000);
    } catch (e) {
      note("异常", { err: String(e && e.message || e).slice(0, 120) });
    }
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
        /* W2441 — 上一次续播到底走到哪一步。0/6 那次之所以查不出原因,
         * 就是因为这一项当时不存在。 */
        上次结果: globalThis.__cssosResumeOutcome ||
                  ss(function () { return JSON.parse(localStorage.getItem(OUTCOME) || "null"); }, null),
        此刻会选的真源: pickSource(),
      };
    },
    /** 诊断: 立刻记一次 */
    snapNow: snap,
  };
})();
