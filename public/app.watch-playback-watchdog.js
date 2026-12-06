/* CSSOS_WAVE_1860 20260822 — Jing「我期望, 24 小时播放不间断。」
 *
 * ── 为什么需要这道保险 ──────────────────────────────────────────────────────
 * W1857 修好了一条具体的死锁(音频权威把放完的歌"救活"→ 守卫误判 → 永不切歌),
 * 但 24 小时连播面对的不是某一个已知 bug, 而是【任何一次没被接住的意外】:
 *   · 某首歌的 ended 因为竞态没触发切歌
 *   · 网络抖动让 currentTime 卡住不前进
 *   · 上游资源 404 / 解码失败, 元素停在 readyState 0
 * 只要发生一次, 播放就永远停在那 —— 用户回来看到的是一个死掉的播放器。
 * 逐个修永远修不完; 需要一条【不问原因、只问结果】的兜底: 该动而没动, 就推它一把。
 *
 * ── 判据(刻意保守, 宁可不救也不误伤) ───────────────────────────────────────
 * 只在【本该播放却没有进展】时介入:
 *   ① 有 src 且未暂停, 但 currentTime 连续 STALL_S 秒没变 → 卡死
 *   ② ended 已经 true 且持续 ENDED_S 秒仍没换歌 → 切歌没被接住
 * 以下一律不管(它们是用户的意图或正常状态):
 *   · 用户主动暂停(paused 但没 ended, 且 cssosAudioIntentPaused 为真)
 *   · 面板关着 / 没有 src
 *
 * ⚠ 原来这里还有一条「页面不可见 → 不管」(理由写的是"浏览器本来就会挂起后台媒体,
 *   这时不前进是正常的")。**W2446 已删掉, 不要照着旧正文加回来** —— 它正是
 *   2026-12-06 那次四小时停播的那道闸, 详见下面 setInterval 开头那段。
 *
 * ── 为什么先 play() 再 advance ─────────────────────────────────────────────
 * 卡住不一定要换歌 —— 先尝试续播(便宜、无损)。同一首上最多试 RESUME_MAX 次,
 * 还不动才换下一首。这样"网络抖一下"不会导致跳歌, 而"真的死了"最终一定会前进。 */
(function () {
  "use strict";
  if (globalThis.__cssosPlaybackWatchdogInstalled) return;
  globalThis.__cssosPlaybackWatchdogInstalled = true;

  var TICK_MS    = 5000;
  var STALL_S    = 30;   // 播放中卡住多久算死
  var ENDED_S    = 6;    // 放完后多久没换歌算漏接
  var RESUME_MAX = 2;    // 同一首最多续播几次, 之后强制前进
  var COOLDOWN_S = 20;   // 两次介入的最小间隔, 防抖防连跳

  var lastSrc = "", lastT = -1, sameFor = 0, endedFor = 0, resumes = 0, lastActAt = 0;
  var acted = { resume: 0, advance: 0, video: 0, realign: 0 };

  /* CSSOS_WAVE_2446 20261206 — 记账走【真实流逝】, 不再按 TICK_MS 想当然。
   * 隐藏标签页里 Safari 把 setInterval 节流到几十秒一次, 按 5 秒记账会把
   * STALL_S=30 的判据拖成几分钟才到 —— 而放开隐藏态恰恰是本波的目的,
   * 记错账等于白放。可见态下两者等价(定时器按时, dt≈5), 行为不变。 */
  var lastTickAt = 0;
  var tickDt = TICK_MS / 1000;

  /* CSSOS_WAVE_2424 20261201 — Jing「画面被冻结了, 没有平时的崩溃状态, 播了 30+ 分钟」。
   *
   * ── 这道看门狗有两只眼, 以前只睁了一只 ──────────────────────────────────
   * 下面 el() 的写法是【挑一个元素来盯】:
   *     if (as && (!a.paused || !vs)) return a;   // 音频有源且在播 → 盯音频, 直接返回
   *     if (vs) return v;                          // ← 音频在播时永远走不到
   * 可按平台的四轨铁律, 放真视频时【视频是静音的, 声音在 <audio> 里】—— 两个元素
   * 同时在跑。于是只要音频健康, 这道看门狗就报"一切正常", 而那个卡死的 <video>
   * 它从头到尾没看过一眼。
   *
   * 现场实测(W2424 当天): 音频时钟一路前进 47→76→106→139→169→199→217, 连切歌都正常
   * (217→14→42), 屏幕上却是一张冻住的画。看门狗全程零介入 —— 因为它盯的是会动的那个。
   *
   * ── 判据: 必须拿【音频在动】当参照, 不能单看视频 ────────────────────────
   * 单看"视频 currentTime 不动"会误伤一大片: 缓冲、暂停、视频比音频短而已经 ended、
   * 后台挂起。只有在【同一时刻音频确实在前进】时, 视频不动才是真的半死。
   * 所以这段只在主逻辑判定音频健康(sameFor 归零)之后才跑。
   *
   * ── 为什么要比主判据急 ──────────────────────────────────────────────────
   * 主判据 STALL_S=30s 是给"整个播放停了"用的, 保守是对的。但画面冻住时声音还在响,
   * 用户是【看着】一张死图听完半首歌 —— 那 30 秒每一秒都在损失体验。而且这里的证据
   * 比主判据硬得多(有音频这把参照尺), 误判空间小, 所以用 8 秒。 */
  var VIDEO_STALL_S = 8;    // 音频在走而画面不走, 多少秒算冻住
  var VIDEO_MAX     = 2;    // play() 试几次, 之后改用对齐音频时钟再播
  var VIDEO_COOL_S  = 10;   // 自己的冷却, 不和主判据共用(共用会互相把对方挡住)
  var vLastT = -1, vSameFor = 0, vTries = 0, vLastActAt = 0;

  function videoShowing(v) {
    if (!v) return false;
    try {
      if (v.style && v.style.display === "none") return false;
      var cs = getComputedStyle(v);
      return cs.display !== "none" && cs.visibility !== "hidden";
    } catch (e) { return false; }
  }

  /* 画面这只眼。audioAdvanced = 本 tick 音频确实前进了(唯一可信的参照)。 */
  function checkVideoCompanion(a, audioAdvanced) {
    var v = document.getElementById("watch-video");
    if (!v) { vSameFor = 0; return; }
    var vs = "";
    try { vs = String(v.currentSrc || v.getAttribute("src") || ""); } catch (e) {}
    /* 没有源 / 不在显示(幻灯模式) / 已放完(视频比音频短是正常的) → 不是它的事 */
    if (!vs || !videoShowing(v) || v.ended) { vSameFor = 0; vTries = 0; return; }
    /* 和主判据同样让开两种"有人故意停的" */
    if (intentPaused()) { vSameFor = 0; return; }
    try { if (v.dataset && v.dataset.cssosLimitPaused === "1") { vSameFor = 0; return; } } catch (e) {}

    var vt = Math.round((v.currentTime || 0) * 2) / 2;   // 半秒粒度: 比整秒灵敏, 又不会被浮点抖动骗
    if (!audioAdvanced) { vLastT = vt; return; }          // 音频没动就没有参照, 本 tick 不判
    if (vt !== vLastT) { vLastT = vt; vSameFor = 0; vTries = 0; return; }

    vSameFor += tickDt;
    if (vSameFor < VIDEO_STALL_S) return;
    if ((Date.now() - vLastActAt) / 1000 < VIDEO_COOL_S) return;
    vLastActAt = Date.now();
    vSameFor = 0;
    vTries++;

    if (vTries <= VIDEO_MAX) {
      acted.video++;
      try { console.warn("[watchdog] 画面冻住(音频仍在走), 尝试续播画面 第 " + vTries + " 次"); } catch (e) {}
      try { var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
      return;
    }
    /* 试了还不动 → 多半是解码器真的停了。把画面对齐到【音频时钟】再播。
     * 对齐方向只能是「画面追音频」—— 反过来动音频就是在用户耳朵里制造跳音,
     * 而且会和 cssosSeekBy / 音频权威打架(见 W2139: 只 seek 一个会音画分家)。 */
    acted.realign++;
    try { console.warn("[watchdog] 画面续播无效, 对齐到音频时钟 " + Math.round(a.currentTime || 0) + "s"); } catch (e) {}
    try { v.currentTime = a.currentTime || 0; } catch (e) {}
    try { var p2 = v.play(); if (p2 && p2.catch) p2.catch(function () {}); } catch (e) {}
    vTries = 0;
  }

  function el() {
    var a = document.getElementById("watch-audio-preview");
    var v = document.getElementById("watch-video");
    var as = a && (a.currentSrc || a.src);
    var vs = v && (v.currentSrc || v.src);
    if (as && (!a.paused || !vs)) return a;
    if (vs) return v;
    return as ? a : null;
  }
  function srcOf(m) { try { return String((m && (m.currentSrc || m.src)) || "").split("?")[0]; } catch (e) { return ""; } }
  function panelOpen() {
    var wp = document.getElementById("watch-panel");
    if (!wp) return false;
    try { return !wp.classList.contains("hidden") && getComputedStyle(wp).display !== "none"; } catch (e) { return false; }
  }
  function intentPaused() { try { return !!globalThis.cssosAudioIntentPaused; } catch (e) { return false; } }
  function cool() { return (Date.now() - lastActAt) / 1000 < COOLDOWN_S; }

  function advance(why) {
    if (cool()) return;
    lastActAt = Date.now();
    acted.advance++;
    try { console.warn("[watchdog] 强制前进 —— " + why); } catch (e) {}
    try { globalThis.watchQueueAdvanceModule && globalThis.watchQueueAdvanceModule(+1); } catch (e) {}
    resumes = 0; sameFor = 0; endedFor = 0; lastT = -1;
  }

  setInterval(function () {
    try {
      /* 真实流逝记账(见文件开头 W2446 那段)。放在最前面, 任何 early-return 都已经记过。 */
      var now0 = Date.now();
      tickDt = lastTickAt ? (now0 - lastTickAt) / 1000 : TICK_MS / 1000;
      lastTickAt = now0;
      if (!(tickDt > 0)) tickDt = TICK_MS / 1000;
      if (tickDt > 60) tickDt = 60;   // 主线程卡顿迟到一次, 不该把判据一次性撑爆

      /* ── CSSOS_WAVE_2446 20261206 —— 这里原来是一道可见性闸 ───────────────────
       * 原文:  if (document.visibilityState !== "visible") { sameFor = 0; …; return; }
       * 理由写的是「后台挂起是正常的」。**Jing 2026-12-06 明确同意放开, 不要加回来。**
       *
       * 实测现场: 11:03:46 音频在隐藏标签页里冻在 t=209 / dur=229 —— 离结尾还差 20 秒,
       * 一直死到 15:18 他解锁, 整整四小时。osc 探针零 pause 事件, 所以 index.html /
       * 音频权威 / resume-after-kill 那三条【事件驱动】的救活路径从头到尾没被叫起来;
       * 而唯一按时钟轮询、判据恰好对症(有 src、未暂停、currentTime 不前进)的就是这里,
       * 被这一行放走了。同一天 app.never-dark.js 的同一道闸已按 W2445 放开。
       *
       * 「后台挂起是正常的」对【用户自己切走】成立, 对【系统把播放掐断】不成立,
       * 而两者在 visibilityState 上长得一模一样 —— 不能靠它来区分。
       * 归零 sameFor 更糟: 回到可见也从 0 数, 认不出已经卡了四小时的停顿。
       *
       * ── 为什么这个模块【三档全开】, 和 never-dark 的改法不一样 ───────────────
       * never-dark 第②档会在后台悄悄重开作品、第③档会 location.reload() 把用户正在看的
       * 页面刷掉, 所以那两档我留了可见性要求。**这里一个都没有** —— 三档分别是
       * play() 续播、放完换歌、续播无效时强制前进, 全是「让播放继续」, 隐藏时做它们
       * 和可见时一模一样。尤其第②档(ENDED_S): 不放开的话, 隐藏标签页里一首放完
       * 就彻底停在那儿, 「一年不间断」第一关就过不去。
       *
       * 唯一仍然只在可见态跑的是【画面那只眼】(下面 checkVideoCompanion):
       * W2424 的理由仍然成立 —— 回前台第一个 tick 会拿后台攒下的 vSameFor 立刻误判一次,
       * 而且隐藏态 Safari 本就把 <video> 节流了, 去对齐它的时钟没有意义。
       * 所以这里仍然把它那两个计数归零。 */
      var vis = (document.visibilityState === "visible");
      if (!vis) { vSameFor = 0; vLastT = -1; }
      if (!panelOpen()) { sameFor = 0; endedFor = 0; vSameFor = 0; vLastT = -1; return; }
      var m = el();
      if (!m || !srcOf(m)) return;

      var s = srcOf(m);
      if (s !== lastSrc) { lastSrc = s; lastT = -1; sameFor = 0; endedFor = 0; resumes = 0; return; }

      if (m.ended) {                                   // ② 放完了却没人换歌
        endedFor += tickDt;
        if (endedFor >= ENDED_S) advance("放完 " + Math.round(endedFor) + "s 仍未换歌");
        return;
      }
      endedFor = 0;

      if (m.paused) {                                  // 用户主动暂停 → 不管
        if (intentPaused()) { sameFor = 0; return; }
        /* CSSOS_WAVE_2420 20261130 — 试听墙(enforceWatchPreviewLimit)刻意停的, 同样不管。
         * 上面那道闸问的是【用户意图】, 这道问的是【系统意图】—— 两者都算"有人故意停的",
         * 救活逻辑都该让开。不加这一条, 这里会在 STALL_S 秒后把它当"卡死"救回去,
         * 于是从头再播 30 秒再被墙停下, 循环不止, 而那道墙等于关不住人。
         * 同族的 app.watch-audio-authority.js 有一模一样的缺口, 同批补上。 */
        try { if (m.dataset && m.dataset.cssosLimitPaused === "1") { sameFor = 0; return; } } catch (e) {}
        sameFor += tickDt;
      } else {
        var t = Math.round(m.currentTime || 0);
        var advanced = (t !== lastT);
        if (!advanced) sameFor += tickDt;
        else { lastT = t; sameFor = 0; resumes = 0; }
        /* W2424 — 第二只眼: 被盯的是音频时, 顺带看一眼画面是不是冻住了。
         * 放在这里而不是循环开头, 是因为它必须拿【本 tick 音频有没有前进】当参照。
         * W2446 — 只在可见态睁这只眼, 理由见上面那段(隐藏时 <video> 本就被节流)。 */
        if (vis && m.id === "watch-audio-preview") checkVideoCompanion(m, advanced);
      }

      if (sameFor >= STALL_S) {                        // ① 卡死
        if (resumes < RESUME_MAX) {
          if (cool()) return;
          lastActAt = Date.now(); resumes++; acted.resume++;
          try { console.warn("[watchdog] 卡住 " + Math.round(sameFor) + "s, 尝试续播(第 " + resumes + " 次)"); } catch (e) {}
          try { var p = m.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
          sameFor = 0;
        } else {
          advance("卡住且续播 " + RESUME_MAX + " 次无效");
        }
      }
    } catch (e) { /* 看门狗自己绝不能抛错影响播放 */ }
  }, TICK_MS);

  globalThis.cssosPlaybackWatchdogState = function () {
    var m = el();
    var v = document.getElementById("watch-video");
    return { 源: srcOf(m).split("/").pop(), 卡住秒: sameFor, 放完秒: endedFor,
             已续播: acted.resume, 已强制前进: acted.advance, 可见: document.visibilityState,
             /* W2424 — 画面那只眼。画面冻住秒 > 0 就是正在发生, 不用等它救。 */
             画面冻住秒: vSameFor, 已救画面: acted.video, 已对齐时钟: acted.realign,
             画面在显示: videoShowing(v), 画面位置: v ? Math.round(v.currentTime || 0) : null,
             音频位置: m ? Math.round(m.currentTime || 0) : null };
  };
})();
