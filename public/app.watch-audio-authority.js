/* CSSOS_WAVE_653 20260606 — 单一音频权威(Single Audio Authority).
 * ----------------------------------------------------------------
 * 断根: 历史上 watchAudioPreview 有【多个独立设源者】(语言胶囊 / 生成管线 final-audio /
 * watch-ui 自身多处), 互不协调 → 切歌时音频源【串台】(残留上一作品的 aud-)、新源卡在
 * readyState=0【从不加载】(= 用户"每首要点一下"才响)、还可能边播边被别处掐(断断续续)。
 *
 * 本模块是 watchAudioPreview 的【唯一协调者】: 按【当前 workId】解析"这首该放哪条音频", 强制
 * 清旧→设新→load()→(有手势/原生)play()+重试, 并保证视频静音(分离作品声音走 audio)。挂在
 * cssos:work-id-changed + 一个低频安全 tick(感知 DOM 当前作品 + 救活卡死源)。
 *
 * 零手势铁律: 原生 App(html.cssos-app)允许无手势出声(MainViewController killswitch, W370),
 * 故原生下不静音; Web 首次手势前静音占位(浏览器策略), 任一手势(本模块全局捕获)→ 标记
 * cssos:audioEngaged 并解静音, 之后【每首自动出声、零点击】。 */
(function () {
  "use strict";

  var _enforcedWork = "";
  var _enforcedUrl = "";
  var _enforcedOrigUrl = "";   // 全混(原唱)
  var _enforcedInstrUrl = "";  // 伴奏(卡拉 OK)
  var _busy = false;
  var _seq = 0;
  var _pendingWork = "";   // W2138 洞①: _busy 期间来的最新一首, 本次收尾后补跑

  /* W2138 — 当前作品【确实】没有可播音频时, 把音频元素清干净。
   * 为什么必须清而不是"不接管": 不接管 = 上一首继续响 = 串台。
   * 宁可静音, 也绝不拿别人的歌顶上(与字幕那条「宁可空白, 绝不错配」同一原则)。 */
  function clearAudioTo(workId, why) {
    try {
      var a = aEl();
      if (a && (a.currentSrc || a.src)) {
        try { a.pause(); } catch (e) {}
        try { a.removeAttribute("src"); a.load(); } catch (e) {}
      }
      try { console.warn("[audio-authority] 清空音频(" + why + "):", String(workId).slice(0, 8)); } catch (e) {}
    } catch (e) {}
    _enforcedWork = workId; _enforcedUrl = ""; _enforcedOrigUrl = ""; _enforcedInstrUrl = "";
  }

  // CSSOS_WAVE_672 ① — 卡拉 OK: 读用户 stem 偏好(与 overlays 同一 key)。
  function stemPref() { try { return localStorage.getItem("cssmv.stemPreference") === "instrumental" ? "instrumental" : "vocals"; } catch (e) { return "vocals"; } }
  function matchUrl(cur, u) { return !!u && (cur === u || cur.endsWith(u)); }
  // 当前音频是否还在【本作品的某个 stem 上】(原唱 OR 伴奏)→ 用户切人声/伴奏不算"跑偏", 看门狗不夺回。
  function onTrack(cur) { return matchUrl(cur, _enforcedOrigUrl) || matchUrl(cur, _enforcedInstrUrl); }

  /* W2580 — the recording the player has already chosen for this work (queue moved on to ♪2, or the user tapped
   * a voice / a ♪). It beats pickTrack(), which can only guess "♪1 of the preferred voice". */
  function chosenFor(workId) {
    try {
      var c = globalThis.__cssosChosenAudio;
      return c && c.url && rootId(String(c.workId || "")) === workId ? c : null;
    } catch (e) { return null; }
  }

  function aEl() { return document.getElementById("watch-audio-preview"); }
  function vEl() { return document.getElementById("watch-video"); }
  function isNativeApp() { try { return document.documentElement.classList.contains("cssos-app"); } catch (e) { return false; } }
  function engaged() { try { return localStorage.getItem("cssos:audioEngaged") === "1"; } catch (e) { return false; } }
  function soundAllowed() { return engaged() || isNativeApp(); }
  function rootId(id) { try { return (typeof globalThis.cssosRootWorkId === "function") ? globalThis.cssosRootWorkId(id) : id; } catch (e) { return id; } }
  function isUuid(s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || "")); }
  function domWorkId() { try { var wp = document.getElementById("watch-panel"); return wp ? String(wp.dataset.activeWorkId || "").trim() : ""; } catch (e) { return ""; } }

  // 与语言胶囊一致的选轨: 用户语言偏好 > is_default > 首个 ready 且有音频。
  function pickTrack(tracks, workId) {
    var ready = (tracks || []).filter(function (t) { return t && t.status === "ready" && (t.audio_url || t.alt_audio_url); });
    if (!ready.length) return null;
    var pref = null;
    try { pref = JSON.parse(localStorage.getItem("cssos:vpref:" + workId) || "null"); } catch (e) { pref = null; }
    if (pref && pref.lang) {
      /* W2579 — same rule as trackForPref() in app.mv-language-pill.js: a stored "auto" only fixes the language. */
      var same = ready.filter(function (t) { return t.lang === pref.lang; }), voice = String(pref.voice || "auto");
      var hit = (voice === "auto" && same.find(function (t) { return t.is_default; }))
        || same.find(function (t) { return String(t.voice || "auto") === voice; }) || same[0];
      if (hit) return { track: hit, take: (pref.take === 2 && hit.alt_audio_url) ? 2 : 1 };
    }
    var def = null;
    for (var j = 0; j < ready.length; j++) { if (ready[j].is_default) { def = ready[j]; break; } }
    return { track: def || ready[0], take: 1 };
  }

  // CSSOS_WAVE_667 — 硬解静音锁: 一旦允许出声(原生 / 已交互), 把音频元素的 muted 属性【锁死为 false】,
  // 任何散落代码(watch-ui / 语言胶囊 / up-next / market 等)再写 a.muted=true 都被强制翻回 false。
  // 这是"把所有的静音都删除掉"的单一收口 —— 断绝多方抢改 .muted 导致的"放不出声/断断续续"(任务 #40)。
  function installUnmuteLock(a) {
    if (!a || a.__cssosUnmuteLocked) return;
    try {
      var d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "muted");
      if (!d || !d.set) return;
      a.__cssosUnmuteLocked = true;
      try { d.set.call(a, false); } catch (e) {}
      Object.defineProperty(a, "muted", {
        configurable: true,
        get: function () { return false; },
        set: function () { try { d.set.call(a, false); } catch (e) {} }
      });
    } catch (e) {}
  }

  /* CSSOS_WAVE_1865 (Jing:「播放回音, 又发作了」) —— 起播竞态, 不是兜底路径。
   * 探针现场(2026-08-22 19:00-19:02, 三条独立记录):
   *   #watch-video:mv_1782075707434.mp4@0.08 + #watch-audio-preview:aud-9d7c…@0
   *   #watch-video:epic-f034f7be….mp4@0      + #watch-audio-preview:twinwar-music.mp3@0.04
   * 两个源都在【时间 0 附近】同时出声 —— 这排除了 W1841 修的那条"mp3 卡死才解静音"的兜底
   * (那条要连续重踢 6 次才触发, 不可能发生在 0.04 秒)。
   *
   * 真因: 本模块确实会把视频静音(enforce 里两处 v.muted=true), 但那是【enforce 跑起来之后】。
   * 切歌时视频元素一被设上 src 就开播, 而 muted 默认是 false —— 从"开播"到"enforce 静音"
   * 之间有一个窗口, 视频在这段时间用自己烧录的音轨出声, 和独立音频叠在一起 = 回音。
   * W1841 让兜底路径互斥, 治的是另一条; 这条是起播竞态, 必须在【元素开始播的那一刻】就闭合。
   *
   * 判据严格: 只有【存在独立音频源】时才静音视频。纯视频作品(film- 开头 / 没有 audio src)必须保留
   * 自己的声音 —— 实测确有这类作品(见 W1857 验证记录), 一刀切静音会把它们变成哑片。 */
  function enforceVideoMuteInvariant() {
    var v = vEl();
    if (!v || v.__cssosMuteInvariantWired) return;
    v.__cssosMuteInvariantWired = true;
    var apply = function () {
      try {
        var a = aEl();
        var hasSeparateAudio = !!(a && (a.currentSrc || a.src));
        if (hasSeparateAudio && !v.muted) v.muted = true;
      } catch (e) {}
    };
    ["loadstart", "loadedmetadata", "canplay", "play", "playing", "volumechange"].forEach(function (ev) {
      try { v.addEventListener(ev, apply, { passive: true }); } catch (e) {}
    });
    apply();
  }
  try { enforceVideoMuteInvariant(); } catch (e) {}
  /* 视频元素可能被整体替换(切歌时重建), 所以要持续认领新的那个 */
  try {
    setInterval(function () { try { enforceVideoMuteInvariant(); } catch (e) {} }, 2000);
  } catch (e) {}

  // CSSOS_WAVE_1676 — 让位契约: 当某个 UI(波形逐字精修等)明确表达「用户要停」时置
  //   globalThis.cssosAudioIntentPaused=true, 本模块的救活逻辑必须闭嘴。否则 1.5s 安全 tick
  //   + 这里的 320ms 重试会把用户的暂停一次次 play() 回来 —— 正是 Jing「现在无法暂停」。
  function intentPaused() { try { return !!globalThis.cssosAudioIntentPaused; } catch (e) { return false; } }

  /* CSSOS_WAVE_1857 (Jing:「播放完毕, 卡住, 不自动播放下去, 重复播放同一首」) ——
   * 本模块【从来不检查 ended】(改这行之前, 全文件 grep "ended" 一处都没有)。
   * 于是一首歌正常放完后:
   *   歌 ended → 元素变成 paused → 本模块的看门狗判定"卡死了, 救活它" → play()
   *   → 从头重播 → watch-ui 的 onMediaEnded 守卫(W1083a)看到"音频正在播、还剩 >2s"
   *   → 判定"这次 ended 来自 5 秒短视频, 不是歌结束" → 拒绝切歌
   *   → 重播完再 ended → 无限循环。
   * 两个子系统各自的逻辑都对, 合起来把整个连播锁死。线上实测: 一首 265 秒的歌
   * 在 727 秒里被完整播了两遍, 换歌数始终是 1; 而手动调 watchQueueAdvanceModule(+1)
   * 立刻就能换 —— 证明切歌功能是好的, 只是永远轮不到它。
   *
   * 边界: 只拦【已 ended 的】。真正卡死的源(readyState=0 / 中途 paused)ended 为 false,
   * 照常救活 —— W653 治的那个"每首要点一下才响"不会复发。 */
  /* CSSOS_WAVE_2420 20261130 — 试听墙停下的东西, 这里也不准救。
   *
   * 上面 1500ms 那个定时器只看 a.paused 就把音频播回去, 闸只有 intentPaused() /
   * soundAllowed() / ended 三道 —— 都问的是【用户意图和播放状态】, 没有一道问
   * 【是不是系统刻意停的】。于是:
   *   enforceWatchPreviewLimit 超 30 秒 → pause 并把 currentTime 归零
   *     → 1.5 秒后这里把它播回去 → 从头再播 30 秒 → 再停 …… 永不停歇。
   * 线上实测抓到的就是这条: tryPlay(app.watch-audio-authority.js:150) < :276。
   *
   * 讽刺的是 index.html 里 W2204 的注释写着"app.watch-audio-authority.js
   * 早就问过这个契约所以不参与" —— 它问的只是 cssosAudioIntentPaused 那一条,
   * 试听墙这道从来没问过。【问过一条契约不等于问全了。】
   *
   * 按本文件 W1857 自己的教训: 320ms 那条二次重试是独立路径, 不在那里同样拦,
   * 这道闸就等于漏了一半 —— 所以两处都加。 */
  function limitPaused(el) {
    try { return !!(el && el.dataset && el.dataset.cssosLimitPaused === "1"); } catch (e) { return false; }
  }

  function tryPlay(a, mySeq) {
    if (!a || mySeq !== _seq) return;
    if (intentPaused()) return;
    if (limitPaused(a)) return;   // W2420 — 试听墙刻意停的, 别救
    if (a.ended) return;   // 放完了就该让位给切歌逻辑, 不是把它拉回来重播
    try {
      var p = a.play();
      if (p && p.catch) {
        p.catch(function () {
          if (soundAllowed() && mySeq === _seq && !intentPaused()) {
            // W1857 — 这条 320ms 的二次重试是【独立路径】, 不经过 tryPlay 的入口检查,
            //   不在这里同样拦 ended, 上面那道闸就等于漏了一半。
            setTimeout(function () { try { if (mySeq === _seq && a.paused && !a.ended && !intentPaused() && !limitPaused(a)) a.play().catch(function () {}); } catch (e) {} }, 320);
          }
        });
      }
    } catch (e) {}
  }

  async function enforce(rawId) {
    var workId = rootId(String(rawId || "").trim());
    if (!isUuid(workId)) return;
    /* CSSOS_WAVE_2138 20260922 — 洞①: 原来是 `if (_busy) return;` —— 上一首还在 fetch 时,
     * 新切过去的这一首【被直接丢弃, 而且不重试】。切得越快越容易丢(实测串台事件里
     * gen=5/8/11 的都是连切多首)。1.5s 安全 tick 虽然能补一刀, 但那 1.5 秒里用户听到的
     * 是上一首 —— 而且若这次 bail 又设了 _enforcedWork(见洞②), tick 就再也不会来。
     * 改成【记下待办, 本次收尾时接着跑】, 最新的那一首一定会被执行。 */
    if (_busy) { _pendingWork = workId; return; }
    _busy = true;
    var mySeq = ++_seq;
    try {
      var a = aEl(), v = vEl();
      if (!a) return;
      if (soundAllowed()) installUnmuteLock(a);   // 允许出声 → 锁死不被任何代码再静音
      /* CSSOS_WAVE_2138 20260922 — 洞②(硬串台的真凶, 1366 次里最久的一类):
       * 原来 fetch 失败和"这首真的没音频"【走同一条 bail】, 而那条 bail 会先把
       * _enforcedWork 设成新作品再 return。后果是:
       *   ① 音频元素还挂着【上一首】的 src, 继续响;
       *   ② 1.5s 安全 tick 的判据是 `dom !== _enforcedWork` —— 已经相等了, 于是【永不重试】;
       *   ③ 第二个判据 `!_enforcedUrl` 也直接 return。
       * 一次网络抖动 = 永久串台。实测 Jing 那次 auth=3afae38d 而 audio=5f58b62e,
       * 两个作品【都有可用音轨】, 所以命中的正是 fetch 失败这一支。
       * 现在分开处理: 拿不到答案就【不落锁】, 让 tick 再来; 真没音频就【清空元素】——
       * 静音是对的, 放着别人的歌不对。 */
      var tracks = null, fetchOk = false;
      try {
        var resp = await fetch("/api/works/" + encodeURIComponent(workId) + "/language-tracks");
        if (resp && resp.ok) { tracks = (await resp.json()).tracks; fetchOk = true; }
      } catch (e) { fetchOk = false; }
      if (mySeq !== _seq) return; // 期间又切歌 → 放弃本次, 让最新的赢
      var sel = pickTrack(tracks, workId);
      if (!fetchOk) {
        // 没问到答案 → 绝不落锁(_enforcedWork 保持原样), 1.5s tick 会再来一次。
        try { console.warn("[audio-authority] 轨列表没取到, 本次不落锁, 等 tick 重试:", workId.slice(0, 8)); } catch (_e) {}
        return;
      }
      if (!sel) {
        // 这首【确实】没有可播音频 → 必须把元素清掉。留着上一首 = 串台。
        clearAudioTo(workId, "本作品无可播音频");
        return;
      }
      var chosen = chosenFor(workId);   // W2580 — read after the fetch, so it is the latest choice
      var orig = chosen ? chosen.url : sel.take === 2 ? sel.track.alt_audio_url : sel.track.audio_url;
      if (!orig) { clearAudioTo(workId, "轨上没有 audio_url"); return; }
      var instr = String((chosen ? chosen.instrumental : sel.track.instrumental_url) || "");
      // CSSOS_WAVE_672 ① — 给前端「Vocals/Instrumental」胶囊喂源(resolveStemUrls 读这俩全局)。
      try { globalThis.currentPreviewAudioOriginalUrl = orig; globalThis.currentPreviewAudioInstrumentalUrl = instr; } catch (e) {}
      // 卡拉 OK 偏好: 用户选了伴奏 → 本作品(及后续每首)都放伴奏。无伴奏则回退原唱。
      // W2580 — the backing track belongs to ♪1; never load it in place of a chosen ♪2/♪3.
      var url = (stemPref() === "instrumental" && instr && !(chosen && chosen.take > 1)) ? instr : orig;
      _enforcedOrigUrl = orig; _enforcedInstrUrl = instr;
      if (v) { try { v.muted = true; } catch (e) {} } // 分离作品: 视频永远静音, 声音只走 audio
      var cur = String(a.currentSrc || a.src || "").trim();
      // 已在本作品任一 stem(原唱/伴奏)上 → 视为同源, 不重置(别打断用户的卡拉 OK 切换)。
      var same = !!cur && (matchUrl(cur, url) || onTrack(cur));
      if (!same) {
        try { a.pause(); } catch (e) {}
        a.src = url;
        a.loop = false; a.playsInline = true; a.volume = 1;
        a.muted = !soundAllowed();
        a.style.display = "block";
        try { a.load(); } catch (e) {}
      } else {
        if (soundAllowed() && a.muted) { try { a.muted = false; } catch (e) {} }
        if (a.readyState === 0) { try { a.load(); } catch (e) {} }
      }
      if (a.paused) tryPlay(a, mySeq);
      _enforcedWork = workId;
      _enforcedUrl = url;
      // CSSOS_WAVE_667b — 起播看门狗: "爆一个音就没声"= 别处在起播后立刻换源/暂停掐掉。
      // 起播后短窗内多次复核: 源被换走→夺回(重设+load); 被暂停→续播。断"多设源者"互掐。
      [150, 400, 800, 1300, 2000].forEach(function (ms) {
        setTimeout(function () {
          try {
            if (mySeq !== _seq) return;            // 期间真的切歌了 → 不抢
            var aa = aEl(); if (!aa) return;
            var cur = String(aa.currentSrc || aa.src || "").trim();
            // 仍在本作品某 stem(原唱/伴奏)上 = 没跑偏(用户切卡拉 OK 不算)。只有真换走才夺回。
            /* W2580 — the player may choose another ♪ or voice after we loaded ours. Follow it, don't fight it. */
            var now = chosenFor(workId);
            if (now && now.url !== _enforcedOrigUrl) {
              _enforcedOrigUrl = now.url; _enforcedInstrUrl = String(now.instrumental || "");
              url = _enforcedUrl = now.url;
              try { globalThis.currentPreviewAudioOriginalUrl = now.url; globalThis.currentPreviewAudioInstrumentalUrl = _enforcedInstrUrl; } catch (e) {}
            }
            var drifted = !(cur && (matchUrl(cur, url) || onTrack(cur)));
            if (drifted) { try { aa.pause(); } catch (e) {} aa.src = url; aa.volume = 1; if (soundAllowed()) installUnmuteLock(aa); try { aa.load(); } catch (e) {} tryPlay(aa, mySeq); return; }
            if (soundAllowed() && aa.paused) tryPlay(aa, mySeq);
          } catch (e) {}
        }, ms);
      });
    } finally {
      _busy = false;
      // W2138 洞①: 把 _busy 期间挤进来的最新一首补跑掉, 否则它就永远丢了。
      if (_pendingWork && _pendingWork !== _enforcedWork) {
        var nxt = _pendingWork; _pendingWork = "";
        setTimeout(function () { try { enforce(nxt); } catch (e) {} }, 0);
      } else { _pendingWork = ""; }
    }
  }

  // 切歌事件 → 强制(略延时, 等视频/面板就位)。
  window.addEventListener("cssos:work-id-changed", function (ev) {
    var id = ev && ev.detail && ev.detail.workId;
    if (id) setTimeout(function () { enforce(id); }, 250);
  });

  // 安全 tick(1.5s): ① DOM 当前作品变了却没收到事件 → 补一刀; ② 正确源卡死(rs=0/paused 且
  // 允许出声)→ 救活(补上缺失的 load/play, 这正是"用户一点才响"那一脚)。低频, 不抢源。
  setInterval(function () {
    try {
      var dom = rootId(domWorkId());
      if (isUuid(dom) && dom !== _enforcedWork && !_busy) { enforce(dom); return; }
      var a = aEl();
      if (!a || !_enforcedUrl) return;
      var cur = String(a.currentSrc || a.src || "").trim();
      if (cur && onTrack(cur)) {   // 本作品原唱或伴奏都算"正确源"(卡拉 OK 不被救活逻辑打断)
        if (soundAllowed() && a.muted) { try { a.muted = false; } catch (e) {} }
        // W1676 — 用户明确要停时, 整个"救活"分支跳过(连 load() 也别做, 免得又抖一下)。
        if (!intentPaused() && soundAllowed() && (a.readyState === 0 || a.paused)) {
          if (a.readyState === 0) { try { a.load(); } catch (e) {} }
          tryPlay(a, _seq);
        }
      }
    } catch (e) {}
  }, 1500);

  // 手势捕获: 任一交互 → 记 audioEngaged + 立即解静音当前音频。之后每首自动出声、零点击。
  function markEngaged() {
    try { localStorage.setItem("cssos:audioEngaged", "1"); } catch (e) {}
    var a = aEl();
    if (a) {
      installUnmuteLock(a);   // 手势即解锁: 之后永不被静音
      if (a.muted) { try { a.muted = false; } catch (e) {} }
      if (a.paused) tryPlay(a, _seq);
    }
    var v = vEl();
    if (v) { try { v.muted = true; } catch (e) {} }
  }
  ["pointerdown", "touchstart", "keydown"].forEach(function (evt) {
    try { window.addEventListener(evt, markEngaged, { capture: true, passive: true }); } catch (e) {}
  });

  // W1740 — Jing「加空格键: 暂停/续播, 方便微调字幕」。全局 Space = 切当前作品音频播放/暂停。
  //   尊重让位契约: 用户停 → cssosAudioIntentPaused=true(权威不再救活), 续 → false。
  //   让行: 输入框/可编辑元素(别吞打字)、按钮/链接(让它们自己响应 Space)、波形编辑器(它自管 Space)。
  //   只在确有作品音频(有源)时接管, 免得在纯落地页吞掉空格。冒泡阶段, 不与聚焦控件抢。
  document.addEventListener("keydown", function (e) {
    if (e.key !== " " && e.key !== "Spacebar") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable ||
              t.tagName === "BUTTON" || t.tagName === "A" ||
              (t.getAttribute && t.getAttribute("role") === "button"))) return;
    if (document.getElementById("cssos-wave-editor")) return;   // 波形编辑器自管 Space
    var a = aEl();
    if (!a || !(a.currentSrc || a.getAttribute("src"))) return;
    e.preventDefault();
    try {
      if (a.paused) {
        try { globalThis.cssosAudioIntentPaused = false; } catch (_e1) {}
        var p = a.play(); if (p && p.catch) p.catch(function () {});
      } else {
        try { globalThis.cssosAudioIntentPaused = true; } catch (_e2) {}
        a.pause();
      }
    } catch (_e) {}
  }, false);

  // 暴露给外部/诊断。
  globalThis.cssosWatchAudioAuthority = enforce;
  globalThis.cssosAudioAuthorityState = function () {
    var a = aEl();
    return {
      enforcedWork: _enforcedWork,
      enforcedUrl: _enforcedUrl,
      engaged: engaged(),
      native: isNativeApp(),
      audio: a ? { src: (a.currentSrc || a.src || "").split("/").pop(), muted: a.muted, paused: a.paused, rs: a.readyState, t: +(a.currentTime || 0).toFixed(2) } : null,
    };
  };
})();
