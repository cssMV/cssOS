/* CSSOS_WAVE_121 20260513 — Jing
 * "必须依据作品的ID这个唯一的真源去读取作品的全部信息".
 *
 * 张冠李戴 hardening. The Watch panel kept ~6 module-scoped globals
 * holding "last-known good" assets (currentPreviewFrameDataUrl,
 * currentPreviewFrameSequence, cachedWatchFrame, foryouThumbFallback...).
 * On work-switch, only SOME of them get reset, leaving the rest to
 * leak into the next render — the user sees song B with song A's
 * cover / video / subtitle.
 *
 * This module enforces a hard contract:
 *
 *   1. Every work-switch MUST call `cssosBindToWorkId(workId)`.
 *   2. That call:
 *      - Stamps #watch-panel with data-active-work-id="<workId>".
 *      - Flushes ALL known asset-cache globals.
 *      - Dispatches a `cssos:work-id-changed` event so panel renderers
 *        can rebind their own DOM fields.
 *   3. Any asset loader (cover, audio, video, subtitle) MUST check
 *      `cssosCurrentWorkId() === ownerWorkId` before applying — if
 *      not, the asset belongs to a stale work and is dropped.
 *
 * Public API:
 *   cssosCurrentWorkId()            → string (current bound work_id)
 *   cssosBindToWorkId(id, work?)    → idempotent setter + flusher
 *   cssosAssertOwnership(id)        → throws if id !== current
 *   cssosFlushAllAssetCaches()      → manual purge (used internally)
 */
(function () {
  "use strict";
  if (globalThis.cssosBindToWorkId) return;

  let __currentWorkId = "";
  let __currentPartId = "";   // W1839 — 带 __part_N 的完整身份 id(root 只用于取资产)
  let __currentWork = null;

  /* ══════════════════════════════════════════════════════════════════
   * CSSOS_WAVE_1785 20260726 — Jing「串台根治: 标题/歌词/音乐/画面必须唯一」
   * ══════════════════════════════════════════════════════════════════
   *
   * 病史(为什么这是第 8 次治它, 也应该是最后一次):
   *   W121 这个模块当年就立了合约 —— "任何资源加载器(封面/音频/视频/字幕)在应用前
   *   必须校验 cssosCurrentWorkId() === ownerWorkId"。审计发现:
   *   **cssosAssertOwnership 全库调用次数 = 0**。合约从未被执行过。
   *
   *   于是每次复发就给那一条道单独打补丁: W362 重放 / W617 幻灯池 / W630 合成部件 /
   *   W653 音频权威 / W734 __cssosPlayGen(只覆盖一个函数内的 7 个 await) /
   *   W895 切歌锁 / W1108 字幕 ownerWorkId。七套机制各管一条道、互不知情;
   *   而真正的写入点有 11 个、分散在 8 个文件, 一个都没校验所有权。
   *   → 换歌后上一首的异步请求落地时, 没补丁的那条道直接把旧数据写进屏幕
   *     = 标题唐伯虎 / 歌声李白 / 画面日本。
   *
   * 治法: 不再加第 8 套私有补丁, 而是让 W121 的合约【真正可执行】——
   *   ① 权威从"一个 id"升级成 (workId, gen) 一对。gen 单调递增, 换歌即 ++。
   *      光比 id 不够: A→B→A 快速切换时, 第一次 A 的在途请求 id 仍然匹配,
   *      但它属于上一代, 数据可能已经和第二次 A 的不同步。
   *   ② 一道统一的闸 cssosApplyIfCurrent(token, fn): 令牌不匹配就丢弃 + 打点。
   *      四条道(将来多视频是第五条)全部走它, 不用各自发明守卫。
   *   ③ 探测器 cssosCrossTalkProbe(): 比对各道实际挂的 owner, 不一致就上报。
   *      让下一次复发在用户看见之前被抓到, 而不是等 Jing 截图。
   */
  let __gen = 0;
  const __dropped = [];          // 被闸拦下的写入(诊断用, 只留最近 50 条)

  function currentToken() { return { workId: __currentWorkId, gen: __gen }; }

  /* 资源加载器在【发起请求前】取一枚令牌, 在【落地写入前】用它过闸。 */
  globalThis.cssosWorkToken = currentToken;
  globalThis.cssosCurrentGen = function () { return __gen; };

  /* 统一的写入闸。用法:
   *     const tok = cssosWorkToken();          // 发请求前
   *     const data = await fetchSomething();   // 异步
   *     cssosApplyIfCurrent(tok, () => { …真正写 DOM/state… });
   *
   * 令牌不匹配 = 这份数据属于已经被切走的作品 → 静默丢弃(不是错误, 是正常竞态),
   * 但记一笔, 让探测器和诊断面板能看见"刚才拦下了什么"。 */
  globalThis.cssosApplyIfCurrent = function (token, fn, label) {
    try {
      const t = token || {};
      const okId = !t.workId || t.workId === __currentWorkId;
      const okGen = (typeof t.gen !== "number") || t.gen === __gen;
      if (!okId || !okGen) {
        __dropped.push({
          at: Date.now(),
          label: String(label || "(unlabeled)"),
          wanted: t.workId || "", wantedGen: t.gen,
          current: __currentWorkId, currentGen: __gen,
        });
        if (__dropped.length > 50) __dropped.shift();
        return false;
      }
      if (typeof fn === "function") fn();
      return true;
    } catch (_e) { return false; }
  };
  globalThis.cssosDroppedWrites = function () { return __dropped.slice(); };

  /* ── 资源登记表 (W1785 第二层) ──────────────────────────────────
   *
   * 为什么光有 workId 不够(这是补了七次还复发的结构性原因):
   *   审计发现四条道的【唯一定位键根本不是同一个】——
   *     标题 / 封面   → workId
   *     音频 / 字幕   → workId + lang + voice + take   ← 多三个维度
   *   一部作品下音频不是一条: 实测 27 部有 2 条轨、14 部 3 条、还有 5 条和 8 条的。
   *   而【换语言时 workId 不变】, 所以任何"只比 workId"的守卫全都放行 ——
   *   这就是切语言最容易串台、也是历次补丁都堵不住的那道缝。
   *
   * 另一个硬伤: 音频 URL 自己不带身份。
   *   音频是 artifacts/audio/aud-<hash>.mp3          → 看不出属于谁
   *   所以运行时必须有一张表, 记住"这个 url 是在哪个坐标下被挂上去的"。
   *
   * ⚠ CSSOS_WAVE_2141 20260922 订正: 这里原本还写着
   *   「视频是 artifacts/mv/canon-<workId前缀>-….mp4 → 看 URL 就能自证」。
   *   【那句已经不成立】—— 实测 ready/published 作品里 0/673 个视频 URL 含 work uuid,
   *   现在长这样: artifacts/mv/maya-p1-xkik.mp4 · mv_1788268948228.mp4。
   *   正是这句假前提让"视频不用登记"显得合理, 结果串台探测器的 video 这条道
   *   【两层身份来源全失效、长期静默跳过】—— 所谓"video 只串台 7 次"不是很少, 是看不见。
   *   视频现在也必须登记(写入点: app.watch-ui.js setWatchVideoFromArtifact)。
   *
   * 用法(写入点):
   *     cssosRegisterAsset('audio', url, { lang:'zh', voice:'auto', take:1 });
   *   workId/gen 不用传, 登记时自动取当前权威 —— 少一个传错的机会。
   *
   * 用法(探测器):
   *     cssosAssetCoord('audio', url)  → 该 url 登记时的完整坐标, 或 null
   *
   * 多视频将来只是坐标里多一个字段(videoTrack), 守卫逻辑一行都不用改。 */
  var __assets = Object.create(null);      // "channel|url" → coord
  var __assetOrder = [];                   // FIFO, 控制表大小
  var ASSET_MAX = 300;

  function assetKey(channel, url) { return String(channel) + "|" + String(url || ""); }

  globalThis.cssosRegisterAsset = function (channel, url, coord) {
    try {
      if (!url) return;
      var k = assetKey(channel, url);
      if (!(k in __assets)) {
        __assetOrder.push(k);
        if (__assetOrder.length > ASSET_MAX) {
          var old = __assetOrder.shift();
          delete __assets[old];
        }
      }
      __assets[k] = {
        channel: String(channel),
        url: String(url),
        workId: __currentWorkId,          // 登记时的权威, 不由调用方传
        gen: __gen,
        lang: (coord && coord.lang) || "",
        voice: (coord && coord.voice) || "",
        take: (coord && coord.take) || "",
        videoTrack: (coord && coord.videoTrack) || "",   // 预留给多视频
        at: Date.now(),
      };
    } catch (_e) {}
  };
  globalThis.cssosAssetCoord = function (channel, url) {
    try { return __assets[assetKey(channel, url)] || null; } catch (_e) { return null; }
  };
  globalThis.cssosAssetTable = function () {
    return __assetOrder.map(function (k) { return __assets[k]; }).filter(Boolean);
  };

  function flushAllAssetCaches() {
    /* CSSOS_WAVE_204 20260516 — Jing: "关闭MV面板之后，从'为你创作'面板
     * 想再打开，标题/歌词/音频全乱套了，三个不同作品的数据混在一起，
     * 只有封面正确". Root cause: flushing DOM caches alone isn't enough
     * — the cssosMvPipelinePanelState singleton retains title/lyrics/
     * audioUrl/etc from the LAST pipeline run. When the watch path
     * re-opens a different work, half the surfaces read from the
     * freshly-set cssmvPipelineLastResult (correct) and the other half
     * still read from the stale pipelineState (the previous work's
     * data). Result: mixed-source split-brain UI.
     *
     * Fix: every work-switch also wipes the 25+ pipeline state output
     * fields, so downstream readers re-hydrate purely from the new
     * work's payload. */
    try {
      const ps = (typeof globalThis.cssosMvPipelinePanelState === "function")
        ? globalThis.cssosMvPipelinePanelState()
        : null;
      if (ps) {
        ps.title = "";
        ps.lyrics = "";
        ps.sections = null;
        ps.shotScripts = null;
        ps.derivedSettings = null;
        ps.derived_settings = null;
        ps.workType = null;
        ps.voiceGender = null;
        ps.tempoBpm = null;
        ps.musicKey = null;
        ps.genre = null;
        ps.mood = null;
        ps.instrument = null;
        ps.ambience = null;
        ps.vocalStyle = null;
        ps.ensembleStyle = null;
        ps.instrumentation = null;
        ps.sectionForm = null;
        ps.articulationBias = null;
        ps.voicingRegister = null;
        ps.expressionCcBias = null;
        ps.inspirationNotes = null;
        ps.referenceArtists = null;
        ps.audioUrl = "";
        ps.audioUrlBackendOnly = null;
        ps.altAudioUrl = "";
        ps.duration = 0;
        ps.altDuration = 0;
        ps.alignedLyrics = null;
        ps.karaJson = null;
        ps.targetDurationSecs = 0;
        ps.videoUrl = null;
        ps.videoSegments = null;
        ps.videoDurSecs = 0;
        ps.subtitlesSrt = null;
        ps.subtitlesAss = null;
        ps.engines = {};
        ps._lastPipelineLyrics = "";
        ps._lastPipelineTitle = "";
      }
    } catch (_e) {}
    /* CSSOS_WAVE_204 — also clear the global "last result" cache that
     * universal-entry freshness checks read from. cssmvPipelineLastResult
     * carries title/lyrics/audioUrl etc — same split-brain risk if it
     * stays populated with a previous work's data past a work-switch. */
    try { globalThis.cssmvPipelineLastResult = null; } catch (_e) {}
    /* CSSOS_WAVE_207 20260516 — Jing: "Du Fu × Yueyang Tower" 妖怪.
     * The in-frame art title overlay (cssmv-mv-title) is rehydrated
     * from a module-scoped mvTitleCachedText when the watch frame
     * remounts. If a previous work's title is still in that cache and
     * the new work hasn't had a chance to call cssmvRenderMvArtTitle
     * yet, the stale text shows up — and our 10s auto-hide didn't apply
     * to the rehydrate path. Hard-clear the overlay on every bind
     * (passing "" explicitly nukes the cache via the W207 fix above). */
    try {
      if (typeof globalThis.cssmvRenderMvArtTitle === "function") {
        globalThis.cssmvRenderMvArtTitle("");
      } else if (typeof globalThis.cssmvHideMvArtTitle === "function") {
        globalThis.cssmvHideMvArtTitle();
      }
    } catch (_e) {}
    // Frame caches
    try { globalThis.currentPreviewFrameDataUrl = ""; } catch (_) {}
    try { globalThis.currentPreviewFrameSequence = []; } catch (_) {}
    try { globalThis.currentForyouThumbFallbackDataUrl = ""; } catch (_) {}
    // CSSOS_WAVE_550 20260531 — Jing「按 ID 读取却张冠李戴」根治: 此前 flush 漏清了
    // 【封面/画作变体池】两个全局 → 上一首的封面/幻灯池残留到下一首(尤其新作品无 slideshow
    // 时, 旧池继续显示)= 张冠李戴。这里一并清掉 + 清常驻背景层 + 释放 motion clip + 重置视频帧标志。
    try { globalThis.currentResolvedWatchArtworkDataUrl = ""; } catch (_) {}
    try { globalThis.currentWatchArtworkVariantPool = []; } catch (_) {}
    // CSSOS_WAVE_617 — Jing「幻灯帧池串台」根治: 同时清掉 cover-slideshow 内部的 state.slides,
    // 否则切到无帧作品时上一首/最新封面的帧会残留 → 张冠李戴。每首只用自己的帧(严格按 ID)。
    try { if (typeof globalThis.cssmvClearCoverSlides === "function") globalThis.cssmvClearCoverSlides(); } catch (_) {}
    try { globalThis.currentPreviewVideoSourceKind = "none"; } catch (_) {}
    try { globalThis.currentPreviewVideoHasUsableFrame = false; } catch (_) {}
    try {
      if (globalThis.currentPreviewMotionClipUrl) {
        URL.revokeObjectURL(globalThis.currentPreviewMotionClipUrl);
        globalThis.currentPreviewMotionClipUrl = "";
      }
    } catch (_) {}
    // 常驻背景层(W333 稳定封面 backdrop)— 清掉旧封面, 由 bind 后用新作品封面立即重绘(见 cssosBindToWorkId)。
    try {
      const bd = document.getElementById("watch-screen-backdrop");
      if (bd) bd.style.backgroundImage = "";
    } catch (_) {}
    // Video element
    try {
      const v = document.querySelector("#watch-panel video, .watch-screen video");
      if (v instanceof HTMLVideoElement) {
        v.pause();
        v.removeAttribute("src");
        v.load();
      }
    } catch (_) {}
    // Cover img
    try {
      const img = document.querySelector("#watch-panel .watch-svg, #watch-svg, #watch-panel img.watch-cover");
      if (img instanceof HTMLImageElement) img.removeAttribute("src");
    } catch (_) {}
    // Subtitle
    try {
      const sub = document.querySelector("#watch-panel .watch-subtitle, #watch-subtitle");
      if (sub instanceof HTMLElement) sub.textContent = "";
    } catch (_) {}
    // CSSOS_WAVE_821 — 切歌硬清情绪FX浮层(spark/edge/center/line-stage 残留 = iOS DOM 爆炸真凶)。
    try { if (typeof globalThis.cssosClearAllBurstFx === "function") globalThis.cssosClearAllBurstFx(); } catch (_) {}
    // Karaoke / lyrics overlay
    try {
      const k = document.getElementById("watch-karaoke-line");
      if (k instanceof HTMLElement) k.textContent = "";
    } catch (_) {}
    // Audio element
    try {
      const a = document.querySelector("#watch-panel audio, #watch-audio");
      if (a instanceof HTMLAudioElement) {
        a.pause();
        a.removeAttribute("src");
        a.load();
      }
    } catch (_) {}
    // localStorage frame cache (Wave 113A "last good frame")
    try {
      ["cssos.lastGoodWatchFrame", "cssos.lastGoodWatchFrameSeq"]
        .forEach((k) => localStorage.removeItem(k));
    } catch (_) {}
    /* CSSOS_WAVE_819 20260616 — Jing「播完/切走必须轻装上阵, 别越积越爆」根治剩余泄漏缝
     * (代理泄漏地图: 连播 ~12 首 OOM 的残留资源)。把统一释放补全到位: */
    // ① For-You 缩略视频/图 —— 旧 flush 选择器只圈 #watch-panel video, 漏了它, 解码缓冲一直驻留累积。
    try {
      const ft = document.getElementById("foryou-thumb-video");
      if (ft instanceof HTMLVideoElement) { ft.pause(); ft.removeAttribute("src"); ft.load(); }
      const fi = document.getElementById("foryou-thumb-image");
      if (fi instanceof HTMLImageElement) fi.removeAttribute("src");
    } catch (_) {}
    // ② 帧循环定时器 + 已解码位图(W547: 不清位图 → WKWebView 解码缓存累积 → OOM)。
    try {
      if (typeof globalThis.clearWatchFrameLoopModule === "function") {
        globalThis.clearWatchFrameLoopModule();
      } else {
        if (globalThis.watchFrameLoopTimer) { clearInterval(globalThis.watchFrameLoopTimer); globalThis.watchFrameLoopTimer = null; }
        if (Array.isArray(globalThis.__cssosFramePreloadImgs)) {
          // W2416 — 跟上面第 318 行一致用 removeAttribute: `im.src = ""` 会让 .src 读回
          // location.href, 这个 <img> 转头去加载首页 HTML —— 位图没释放, 还多一次请求。见 W2415。
          globalThis.__cssosFramePreloadImgs.forEach((im) => { try { if (im) im.removeAttribute("src"); } catch (_e) {} });
          globalThis.__cssosFramePreloadImgs = [];
        }
      }
    } catch (_) {}
    // ③ advance backstop 定时器 —— 关面板后仍可能 fire watchQueueAdvance 把媒体又拉起来。
    try { if (globalThis.__cssosAdvanceBackstopId) { clearTimeout(globalThis.__cssosAdvanceBackstopId); globalThis.__cssosAdvanceBackstopId = null; } } catch (_) {}
    // ④ playedTakes Map: 单 take 作品每首漏一条 → 给个硬上限, 超了就清空(下次重建, 无害)。
    try {
      const pt = globalThis.__cssosPlayedTakes;
      if (pt && typeof pt.size === "number" && pt.size > 60 && typeof pt.clear === "function") pt.clear();
    } catch (_) {}
    // ⑤ playlist 活动列表无上限 → 给个滑窗硬顶(只留最近 80 条; 连播不爆)。
    try {
      const pls = globalThis.cssosPlaylists;
      const act = pls && typeof pls.activeItems === "function" ? pls.activeItems() : null;
      if (Array.isArray(act) && act.length > 120 && typeof pls.trimActive === "function") pls.trimActive(80);
    } catch (_) {}
  }

  globalThis.cssosFlushAllAssetCaches = flushAllAssetCaches;

  globalThis.cssosCurrentWorkId = function () { return __currentWorkId; };
  globalThis.cssosCurrentWork = function () { return __currentWork; };

  // CSSOS_WAVE_630 20260604 — Jing「孔子杏坛说教 无声 + 封面串台」根因: 多部作品的【合成部件】
  // id 形如 `<rootuuid>__part_3`(buildFallbackHierarchyChildren), 拿去请求 /api/works/:id/
  // {language-tracks,slideshow} 时, 非 36 位 uuid → 后端 400 → 没音轨(无声) + 没帧(串用上一首封面)。
  // 这些合成部件本就是【同一首歌的歌词分段视图】, 应当复用 root 的音轨+帧。统一把 id 归一到 root。
  globalThis.cssosRootWorkId = function (id) {
    var s = String(id || "").trim();
    if (!s) return s;
    // 去掉合成后缀 __part_N / __act_N / 任意 __xxx; 取第一段。
    var root = s.split("__")[0].trim();
    return root || s;
  };

  /* CSSOS_WAVE_2540 — currentWatchPreviewWork 有【两份】: work-sync.js 的顶层 let, 和分享链接
   * 入口写的 globalThis.currentWatchPreviewWork。切歌只更新前者, 于是从分享链接进来再切歌,
   * 左下角标题/时长、右侧栏价格、购买按钮读到的仍是上一首。
   * 只在副本已存在且不是当前作品时换掉它; 本来没有副本的路径行为不变。 */
  function refreshPreviewWorkCopy(id, work) {
    try {
      const copy = globalThis.currentWatchPreviewWork;
      if (!copy || String(copy.id || copy.work_id || "").trim() === id) return;
      globalThis.currentWatchPreviewWork = work || null;
    } catch (_) {}
  }

  globalThis.cssosBindToWorkId = function (idOrWork, maybeWork) {
    // Accept either (id, work) or (work).
    let id, work;
    if (typeof idOrWork === "string") {
      id = idOrWork.trim();
      work = maybeWork || null;
    } else if (idOrWork && typeof idOrWork === "object") {
      work = idOrWork;
      id = String(work.id || work.work_id || work.local_id || "").trim();
    } else {
      return false;
    }
    if (!id) return false;
    /* CSSOS_WAVE_1839 (Jing:「标题从头到尾一直显示《春风得意》」「请去掉这些 __part_N,
     * 要显示小标题」) —— 【资产 ID】和【身份 ID】必须分开。
     *
     * 原来这里一句 id = cssosRootWorkId(id) 就把两者合成了一个: 合成部件
     * <root>__part_1 / __part_2 / __part_3 被剥成【同一个 root id】, 于是下一行
     * `if (id === __currentWorkId) return true` 判定"没换歌" → 不冲缓存、不派发
     * cssos:work-id-changed → 标题/字幕/弹幕全部停在第一部, 而音视频照常前进。
     * 这就是"标题、字幕、画面、音乐不是同一首歌"的根, 也是弹幕轨永不清空
     * (它按 work id 变化才清)导致 DOM 只涨不掉的根。
     *
     * 但归一【不能删】: W630 的理由仍然成立 —— 合成 id 不是 36 位 UUID, 拿去请求
     * /api/works/:id/{language-tracks,slideshow} 会 400 → 无声 + 封面串台。
     * 所以: root 继续用于取资产, 完整 id 用于判身份和取标题。 */
    const __fullId = id;
    id = globalThis.cssosRootWorkId(id);
    if (id === __currentWorkId && __fullId !== __currentPartId) {
      // 同一首歌的【不同部件】: 资产共用(不 flush, 避免无谓黑屏), 但身份变了 —— 必须广播出去,
      // 让标题/字幕/弹幕按新部件重绘。这一条正是以前被整个吞掉的分支。
      __currentPartId = __fullId;
      if (work) __currentWork = work;
      /* CSSOS_WAVE_1918 20260824 — 广播时同步写全局 workId。
       * 实测(浏览器三次快照): 广播明明发到 078cb56e, 而 __cssosCurrentWorkId
       * 从头到尾停在上一首 7aad7642 —— 因为【只有深链路径写它, 广播路径不写】。
       * 任何读这个全局的模块(画面胶囊、人脸裁切、弹幕…)都因此拿到上一首。
       * 广播是唯一收口(W1886 已保证所有切歌路径都发它), 全局就该跟着它走。 */
      try { globalThis.__cssosCurrentWorkId = __fullId || id; } catch (_) {}
      refreshPreviewWorkCopy(__fullId || id, __currentWork);
      try {
        window.dispatchEvent(new CustomEvent("cssos:work-id-changed", {
          detail: { workId: id, partId: __fullId, work: __currentWork, partOnly: true },
        }));
      } catch (_) {}
      return true;
    }
    __currentPartId = __fullId;
    if (id === __currentWorkId) {
      // Same work — just update the work object if a fresher one arrived
      if (work) __currentWork = work;
      return true;
    }
    // Real switch — flush before rebind so any in-flight async asset load
    // that completes after this point will fail the ownership check.
    flushAllAssetCaches();
    // W1785 — 代次 ++。必须在 flush 之后、赋新 id 之前/同时做:
    // 这一刻起, 所有【换歌前取的令牌】立即失效, 在途请求落地时会被闸拦下。
    __gen += 1;
    __currentWorkId = id;
    __currentWork = work || null;
    // CSSOS_WAVE_550 — flush 清空了 backdrop; 立刻用【新作品】封面重绘, 避免黑屏闪 + 杜绝旧封面残留。
    try {
      const cov = String((work && (work.cover_image || work.cover_url || work.preview_image_url)) || "").trim();
      const bd = document.getElementById("watch-screen-backdrop");
      if (bd && cov && !/^data:image\/svg/i.test(cov)) {
        const stable = (typeof globalThis.cssosThumb === "function") ? (globalThis.cssosThumb(cov, 800) || cov) : cov;
        bd.style.backgroundImage = 'url("' + String(stable).replace(/"/g, '\\"') + '")';
        bd.style.backgroundSize = "cover";
        bd.style.backgroundPosition = "center";
        globalThis.currentResolvedWatchArtworkDataUrl = cov;
        globalThis.currentWatchArtworkVariantPool = [cov];
      }
    } catch (_) {}
    try {
      const wp = document.getElementById("watch-panel");
      if (wp) wp.dataset.activeWorkId = id;
    } catch (_) {}
    // CSSOS_WAVE_733 — Jing: 播放时低调显示当前 work 🆔(角标, 跟 chrome 一起显隐, 见 style.watch.css)。
    // CSSOS_WAVE_737 — 左上角:【标题 - 作者】+【🆔】两行(原只显 id)。作者优先 owner_name。
    try {
      const idEl = document.getElementById("watch-work-id");
      if (idEl) {
        // CSSOS_WAVE_766 — Jing: 第一行【标题 - 作者】, 分隔符用 " - ", 作者补 owner_email(如 jingdudc@gmail.com)。
        const _t = String((work && work.title) || "").trim();
        const _au = String((work && (work.owner_name || work.owner_handle || work.owner_email)) || "").trim();
        const _titleLine = _t ? (_au ? _t + " - " + _au : _t) : "";
        // CSSOS_WAVE_843 — Jing: ID 只留【一串数字】(去 "ID" 文字 + emoji + 标题行), 更小更淡,
        // 默认隐藏, 每 2 分钟(跟字体切换 cssmv:font-shuffle 同步)随机位置浮现 10 秒(reveal 控制器在文件尾)。
        idEl.innerHTML = '<span class="wid-id">' + id + "</span>";
        idEl.style.opacity = "0";   // 默认隐藏
        void _titleLine;            // 标题不再进 ID 块(中央大标题已有)
        // CSSOS_WAVE_742 — Jing「标题-作者没回家」: 某些播放路径传给 bind 的 work 没带 title(只有 id)。
        // bind 在 openMarketWorkPreview 最前面跑(此时 pipelineState 还是上一首, 不能直接回退=会串台)。
        // 安全兜底: 稍后读【中央大标题】(openMarketWorkPreview 随后会填), 归属校验同一 id 才镜像。
        if (!_titleLine) {
          const _fillFromCenter = function () {
            try {
              if (__currentWorkId !== id) return;            // 已切走 → 丢弃
              const tn = idEl.querySelector(".wid-title");
              if (!tn || tn.textContent.trim()) return;       // 已有标题 → 不覆盖
              const ce = document.querySelector("#watch-title-text, .watch-title-text, .cssmv-mv-title");
              const ct = ce ? String(ce.textContent || "").trim() : "";
              const _bad = /^(watch|untitled|css mv|untitled mv)$/i.test(ct);
              // W766 — 兜底也补作者(owner_email 优先, 配合主路径"标题 - 作者")。
              const _w2 = work || globalThis.currentWatchPreviewWork || null;
              const _au2 = String((_w2 && (_w2.owner_name || _w2.owner_handle || _w2.owner_email)) || "").trim();
              if (ct && !_bad) tn.textContent = _au2 ? (ct + " - " + _au2) : ct;
            } catch (_e) {}
          };
          setTimeout(_fillFromCenter, 700);
          setTimeout(_fillFromCenter, 1800);
        }
      }
    } catch (_) {}
    /* CSSOS_WAVE_1918 20260824 — 广播时同步写全局 workId。
     * 实测(浏览器三次快照): 广播明明发到 078cb56e, 而 __cssosCurrentWorkId
     * 从头到尾停在上一首 7aad7642 —— 因为【只有深链路径写它, 广播路径不写】。
     * 任何读这个全局的模块(画面胶囊、人脸裁切、弹幕…)都因此拿到上一首。
     * 广播是唯一收口(W1886 已保证所有切歌路径都发它), 全局就该跟着它走。 */
    try { globalThis.__cssosCurrentWorkId = __fullId || id; } catch (_) {}
    refreshPreviewWorkCopy(__fullId || id, __currentWork);
    try {
      window.dispatchEvent(new CustomEvent("cssos:work-id-changed", {
        detail: { workId: id, work: __currentWork },
      }));
    } catch (_) {}
    console.info(
      `%c[work-id] bound to ${id}${work && work.title ? " · " + work.title : ""}`,
      "color:#0a0;font-weight:bold",
    );
    // CSSOS_WAVE_122 20260513 · slideshow pool draw.
    // After binding, ask the server for a freshly-shuffled 15-of-30
    // slideshow draw and feed it into the watch frame loop. If the
    // server returns 0 frames (pool not yet generated), we silently
    // fall back to whatever the existing single-cover logic produces.
    // The draw is per-bind, so every replay sees a new visual mix.
    // CSSOS_WAVE_587 — Jing「纯幻灯作品要循环几遍才出画面」根因:
    // 帧池服务端是异步生成的, 首次 bind 时常返回 0 帧 → 旧代码直接 return 放弃,
    // 什么都不显示, 只能等下一次循环重新 bind 才碰巧拿到 → "循环几遍才出"。
    // 修复: 返回 0 帧 = 池子还没就绪 → 有界重试(带退避), 拿到就立即挂载。
    (function loadSlideshowWithRetry(attempt) {
      fetchSlideshow(id).then((urls) => {
        if (__currentWorkId !== id) return; // 归属校验: 用户已切到别的作品 → 丢弃
        if (!urls || urls.length === 0) {
          if (attempt < 6) setTimeout(function () { loadSlideshowWithRetry(attempt + 1); }, 1400 + attempt * 800);
          return; // 重试用尽 → 回落 legacy 单封面
        }
        try {
          globalThis.currentPreviewFrameSequence = urls;
          if (urls[0]) globalThis.currentPreviewFrameDataUrl = urls[0];
          if (typeof globalThis.startWatchFrameLoopModule === "function") {
            globalThis.startWatchFrameLoopModule(urls);
          }
          // WAVE_444d — feed full pool into the cover slideshow so it always runs (music + MV tabs).
          if (typeof globalThis.cssmvSetCoverSlides === "function") globalThis.cssmvSetCoverSlides(urls);
          if (typeof globalThis.cssmvStartCoverSlideshow === "function") globalThis.cssmvStartCoverSlideshow({ mv: true, music: true });
          window.dispatchEvent(new CustomEvent("cssos:slideshow-loaded", { detail: { workId: id, count: urls.length } }));
        } catch (_) {}
      }).catch(function () {
        if (__currentWorkId === id && attempt < 6) setTimeout(function () { loadSlideshowWithRetry(attempt + 1); }, 1400 + attempt * 800);
      });
    })(0);
    return true;
  };

  async function fetchSlideshow(workId) {
    try {
      workId = globalThis.cssosRootWorkId(workId); // W630 — 合成部件归一到 root, 否则 400 取不到帧
      // CSSOS_WAVE_127 — request the device-correct orientation. Desktop
      // / landscape viewport → cinema 16:9 frames; phone / portrait
      // viewport → 9:16 frames composed for mobile fullscreen. The
      // server tops up with the other orientation if the pool is short.
      var portrait = false;
      try {
        portrait = window.matchMedia &&
          window.matchMedia("(orientation: portrait)").matches &&
          window.innerWidth <= 900;
      } catch (_) {}
      const orient = portrait ? "portrait" : "landscape";
      const r = await fetch(
        `/api/works/${encodeURIComponent(workId)}/slideshow?orientation=${orient}`,
        { credentials: "include" },
      );
      if (!r.ok) return [];
      const j = await r.json();
      return Array.isArray(j?.urls) ? j.urls.filter(Boolean) : [];
    } catch (_) { return []; }
  }

  /* Loaders call this with the work_id they were asked to load FOR.
   * If the current binding has since changed (user clicked another
   * song while async load was pending), the loader knows to drop its
   * result instead of writing it into the now-different work's DOM. */
  globalThis.cssosAssertOwnership = function (workId) {
    const cur = __currentWorkId;
    const incoming = String(workId || "").trim();
    if (!cur || !incoming) return false;
    return cur === incoming;
  };

  /* Hook into the canonical `currentWatchPreviewWork` setter so every
   * existing assignment auto-routes through cssosBindToWorkId. We use
   * a getter/setter on globalThis since currentWatchPreviewWork is a
   * module-scoped let in app.work-sync.js; defineProperty on globalThis
   * gives us a notification channel without touching that file. */
  let __syncedWork = null;
  try {
    Object.defineProperty(globalThis, "__cssosLastBoundWork", {
      get() { return __syncedWork; },
      set(v) {
        __syncedWork = v;
        if (v && (v.id || v.work_id || v.local_id)) {
          globalThis.cssosBindToWorkId(v);
        }
      },
      configurable: true,
    });
  } catch (_) {}

  /* Convenience: watch for #watch-panel becoming visible without a
   * work-id binding (means someone opened it via legacy path), and
   * warn so we can fix that call site. */
  setInterval(() => {
    const wp = document.getElementById("watch-panel");
    if (!wp || wp.hidden || wp.offsetParent === null) return;
    const visibleVideo = wp.querySelector("video");
    const playing = visibleVideo && !visibleVideo.paused;
    if (playing && !wp.dataset.activeWorkId) {
      console.warn("[work-id] watch panel playing without active-work-id binding — switch site missed");
    }
  }, 8000);

  // CSSOS_WAVE_733b — Jing「凡有音乐作品卡片处都显示时长」: 全平台共用时长格式化 helper。
  // 输入秒(接受多种字段名), 输出 m:ss; 无效返回 ""(调用方据此决定是否显示)。
  if (typeof globalThis.cssosFmtDur !== "function") {
    globalThis.cssosFmtDur = function (secsOrWork) {
      try {
        var s = secsOrWork;
        if (s && typeof s === "object") {
          s = s.duration_secs || s.audio_duration_secs || s.final_duration_secs
            || s.duration || s.alt_duration_secs || 0;
        }
        s = Number(s) || 0;
        if (!(s > 0)) return "";
        var m = Math.floor(s / 60), ss = Math.floor(s % 60);
        return m + ":" + String(ss).padStart(2, "0");
      } catch (_e) { return ""; }
    };
  }

  // CSSOS_WAVE_733 — Jing: work 🆔 角标兜底覆盖所有入口(分享链接 W731i 派发本事件但不走
  // cssosBindToWorkId)。监听 cssos:work-id-changed → 设角标文本。
  try {
    window.addEventListener("cssos:work-id-changed", function (ev) {
      try {
        var wid = ev && ev.detail && ev.detail.workId;
        var idEl = document.getElementById("watch-work-id");
        if (idEl && wid) { idEl.innerHTML = '<span class="wid-id">' + String(wid) + "</span>"; idEl.style.opacity = "0"; } // W843 纯数字 + 默认隐藏
      } catch (_) {}
    });
  } catch (_) {}

  // CSSOS_WAVE_536 — 静音启动 install 日志(保持控制台干净)。
})();

/* CSSOS_WAVE_843 20260616 — Jing: ID = 一串数字, 默认隐藏, 每 2 分钟(跟字体切换 cssmv:font-shuffle
 * 同步)在画面【随机位置】浮现 10 秒, 极小极淡。让 ID 可验真伪又绝不抢戏。 */
(function cssosWorkIdRevealController() {
  if (globalThis.__cssosWorkIdRevealWired) return;
  globalThis.__cssosWorkIdRevealWired = true;
  var REVEAL_MS = 10000;        // 显示 10 秒
  var FALLBACK_MS = 120000;     // 2 分钟兜底(字体轮换关闭时仍每 2 分钟闪一次)
  var flashing = false;
  function flash() {
    try {
      var el = document.getElementById("watch-work-id");
      if (!el || !el.querySelector || !el.querySelector(".wid-id")) return;
      var screen = document.querySelector("#watch-panel .watch-screen");
      if (!screen) return;
      // 仅在 MV/watch 面板可见时才闪
      var wp = document.getElementById("watch-panel");
      if (!wp || wp.classList.contains("hidden") || wp.style.display === "none") return;
      if (flashing) return;
      flashing = true;
      // 随机位置(留边距, 避开正中大标题区与底部信息行)
      // W2538 — 按【自己所在的那块画布】量(offset* 不受旋转影响): 转横屏时画布是 812×375, 不是竖视口。
      var box = el.offsetParent || screen;
      var w = box.offsetWidth || 360, h = box.offsetHeight || 640;
      var left = Math.round(8 + Math.random() * Math.max(8, w - 170));
      // 纵向偏上/偏下两段随机, 避开中间 35%~62% 的主标题/人物区
      var topFrac = Math.random() < 0.5 ? (0.04 + Math.random() * 0.26) : (0.66 + Math.random() * 0.24);
      var top = Math.round(topFrac * h);
      el.style.position = "absolute";
      el.style.left = left + "px";
      el.style.top = top + "px";
      el.style.right = "auto";
      el.style.bottom = "auto";
      el.style.maxWidth = "60vw";
      el.style.transition = "opacity 0.8s ease";
      el.style.opacity = "0.5";   // 浮现(wid-id 自身已极淡, 叠加后若隐若现)
      setTimeout(function () {
        try { el.style.opacity = "0"; } catch (_e) {}
        flashing = false;
      }, REVEAL_MS);
    } catch (_e) { flashing = false; }
  }
  // 主同步: 跟随字体切换
  try { window.addEventListener("cssmv:font-shuffle", flash, { passive: true }); } catch (_e) {}
  // 兜底: 每 2 分钟独立闪一次(去重: flashing 守卫避免与 font-shuffle 撞车叠加)
  try { setInterval(flash, FALLBACK_MS); } catch (_e) {}
  // CSSOS_WAVE_844 — Jing「和标题一样, 刚开始也显示 10 秒, 不然用户不知道有这个」: 每次新作品
  // 载入(cssos:work-id-changed)稍后闪一次 → 开场即露 10s, 之后回到 2 分钟节奏。
  try {
    window.addEventListener("cssos:work-id-changed", function () { setTimeout(flash, 700); }, { passive: true });
  } catch (_e) {}
})();
