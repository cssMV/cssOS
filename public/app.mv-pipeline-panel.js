/* CSSOS_PHASE2_MV_PIPELINE_PANEL 20260418 —
 * Frontend for the browser-orchestrated MV pipeline. Calls:
 *   /api/mv/lyrics, /api/mv/plate, /api/mv/music, /api/mv/video,
 *   /api/mv/subtitles, /api/mv/commit
 * in sequence and renders progress + final cost breakdown.
 *
 * W2137 20260922 — 用户看见的是【4 步】: 歌词 / 音乐 / 视频 / 字幕。
 *   · cover 不再出专辑封面, 改出【定妆照】(/api/mv/plate), 成为 video 的内部第一步
 *   · compose 已删(「永不烧录·四轨分离」), 画面 = 一组定妆照 + 播放端实时放幻灯
 *
 * Design philosophy (from Jing, 2026-04-18):
 *   一切参数化 (everything parameterized)
 *   一切i18n全球化 (i18n everywhere)
 *   一切可扩展 (no hardcoded engine names — read from /api/mv/engines)
 *
 * Per-stage engine + version is resolved at run time via
 * `globalThis.cssmvEngines` (see app.mv-engines-catalog.js), which reads the
 * Rust-side catalog and persists the user's selection in localStorage.
 * The stage metadata table below stays in the file because it only contains
 * non-billing UI knobs (progress ETA, verb, localized fallback label).
 */

(function () {
  "use strict";

  const PANEL_ID = "mv-pipeline-panel";
  const DOCK_ACTION = "mv-pipeline";

  // CSSOS_PHASE2_MV_GUEST_GATE 20260419 ─────────────────────────────────
  // Per product requirement (Jing, 2026-04-19): MV Pipeline · 3rd-party
  // engines 面板 — guests (not logged in) must neither be able to see nor
  // operate it. We gate at three layers:
  //   1. ensureDockItem — the dock entry is created hidden for guests.
  //   2. openMvPipelinePanel — refuses to mount the panel for guests and
  //      routes them to the login panel instead.
  //   3. auth-state change — when the user signs out, any currently-open
  //      panel is hidden and the dock entry is re-hidden.
  function isMvPipelineAllowedForCurrentUser() {
    try {
      return !!(globalThis.authState && globalThis.authState.user);
    } catch (_) {
      return false;
    }
  }
  function routeGuestToLogin() {
    try {
      if (typeof globalThis.showToast === "function") {
        globalThis.showToast(
          (typeof globalThis.loginCopy === "function"
            ? globalThis.loginCopy("Please sign in first.", "请先登录。")
            : "Please sign in first.")
        );
      }
      if (typeof globalThis.openPanel === "function" && globalThis.loginPanel) {
        globalThis.openPanel(globalThis.loginPanel);
      }
    } catch (_) {}
  }
  function refreshMvPipelineGuestGate() {
    const allowed = isMvPipelineAllowedForCurrentUser();
    // Dock item
    const dockItem = document.querySelector('.dock-item[data-action="' + DOCK_ACTION + '"]');
    if (dockItem) {
      if (allowed) {
        dockItem.classList.remove("is-hidden");
      } else {
        dockItem.classList.add("is-hidden");
      }
    }
    // Existing panel — if guest, force-hide (do not destroy — state may be
    // restored after the user signs back in).
    if (!allowed) {
      const existing = document.getElementById(PANEL_ID);
      if (existing && !existing.classList.contains("hidden")) {
        existing.classList.add("hidden");
      }
    }
  }
  // Re-evaluate on auth-state change. Other panels in the app do their own
  // gating via updateDockVisibility + canOpenPanelById, but this panel is
  // dynamically created and not in the `dockByPanel` map, so we ride on the
  // same login/logout hooks that app.login-panel.js already fires.
  try {
    globalThis.addEventListener("cssos:auth-changed", refreshMvPipelineGuestGate);
  } catch (_) {}
  globalThis.refreshMvPipelineGuestGate = refreshMvPipelineGuestGate;

  // CSSOS_PHASE2_ZERO_INPUT 20260418 ────────────────────────────────
  // Zero-input creative seed bank. When a universal entry point (logo tap,
  // dock mic tap, dock play tap, Watch MV play, right-click 一键MV) triggers
  // the pipeline with no prompt/style, we synthesise a random seed locally so
  // nothing ever blocks on user input. Banks are parameterised (length +
  // contents), so a future `/api/creative/seed` endpoint or env-driven
  // override can swap the pool without touching this file.
  //
  // Principle (from Jing, 2026-04-18):
  //   缺啥补啥 + 零输入必须随机 + 一切参数化
  const ZERO_INPUT_PROMPT_BANK_EN = [
    "neon city skyline at dusk, lonely traveler",
    "cherry blossom storm over a glass tower",
    "astronaut dancing in a zero-gravity disco",
    "lantern festival on a forgotten river",
    "rainy alley, vinyl store, steam rising",
    "teen garage band, last song before dawn",
    "desert highway convertible, golden hour",
    "moonlit rooftop confession, city lights below",
    "cyber samurai meditating in rain",
    "hologram lovers in a drifting bullet train"
  ];
  const ZERO_INPUT_PROMPT_BANK_ZH = [
    "黄昏的霓虹都市，一个孤独的旅人",
    "玻璃塔上的樱花风暴",
    "零重力迪斯科里跳舞的宇航员",
    "被遗忘的河上的元宵灯会",
    "雨巷黑胶店，水汽升腾",
    "车库乐队天亮前的最后一首歌",
    "沙漠公路敞篷车，金色黄昏",
    "月光天台的告白，城市灯火在下方",
    "雨中冥想的赛博武士",
    "悬浮列车里的全息情侣"
  ];
  const ZERO_INPUT_STYLE_BANK = [
    "cinematic synthwave",
    "lo-fi dream pop",
    "epic orchestral hybrid",
    "ambient shoegaze",
    "retro city pop",
    "indie folk + strings",
    "atmospheric trap",
    "dream trance"
  ];
  /* CSSOS_WAVE_110E4 20260510 — Jing
   * Cover prompt suffix — strengthened to match the default
   * cinematic music style and to actively suppress AI-image
   * distortion artefacts (warped faces, extra limbs, melted
   * hands). Per Jing: "默认输出是电影风格，封面图也要电影风格，
   * 不要变形".
   *
   * Cinematic directives: anamorphic widescreen aspect, dramatic
   * key + rim lighting, shallow depth of field, film grain,
   * 35mm photographic look, color-graded.
   *
   * Anti-distortion: anatomically accurate, balanced composition,
   * no deformities, no extra fingers/limbs, photorealistic,
   * sharp focus.
   *
   * Style-aware override: when state.style explicitly mentions
   * a non-cinematic genre (rock, jpop, lofi, etc.) the visual
   * idiom flexes — see deriveCoverStyleSuffix() below. */
  const COVER_PROMPT_SUFFIX_CINEMATIC_EN =
    " — cinematic still, anamorphic widescreen, dramatic key + rim lighting, " +
    "shallow depth of field, film grain, 35mm photographic, color-graded; " +
    "anatomically accurate, balanced composition, no deformities, no extra limbs, " +
    "no warped faces, photorealistic, sharp focus, high detail";
  const COVER_PROMPT_SUFFIX_CINEMATIC_ZH =
    " ——电影感剧照，宽银幕变形镜头，主光+轮廓光戏剧化，浅景深，胶片颗粒，35mm 摄影感，调色精致；" +
    "解剖准确，构图平衡，无畸形，无多余四肢，无变形面孔，高度写实，焦点锐利，细节丰富";
  /* Backwards-compat aliases — older code paths still reference
   * COVER_PROMPT_SUFFIX_EN/ZH; point them at the new cinematic
   * suffix so every cover request gets the upgrade. */
  const COVER_PROMPT_SUFFIX_EN = COVER_PROMPT_SUFFIX_CINEMATIC_EN;
  const COVER_PROMPT_SUFFIX_ZH = COVER_PROMPT_SUFFIX_CINEMATIC_ZH;

  /* Translate music-style hints into matching visual language for
   * the cover. Returns an additional suffix appended after the
   * cinematic base (which always runs to suppress distortion). */
  function deriveCoverStyleSuffix(style, isZh) {
    const s = String(style || "").toLowerCase();
    if (!s) return "";
    if (/cyber|赛博|synthwave|neon/i.test(s)) {
      return isZh ? "，赛博朋克霓虹，未来主义" : ", cyberpunk neon, futurism, neo-tokyo palette";
    }
    if (/rock|punk|摇滚/i.test(s)) {
      return isZh ? "，摇滚现场氛围，强对比" : ", rock-concert atmosphere, high contrast";
    }
    if (/lofi|lo-fi|chill/i.test(s)) {
      return isZh ? "，慵懒柔光，复古胶片" : ", soft lo-fi mood, retro film stock";
    }
    if (/jpop|j-pop|anime/i.test(s)) {
      return isZh ? "，日系动漫光影，闪亮配色" : ", anime-style lighting, sparkling palette";
    }
    if (/tang|唐|guzheng|pipa/i.test(s)) {
      return isZh ? "，唐风工笔重彩，丹青气韵" : ", Tang-dynasty painterly, ink-wash atmosphere";
    }
    if (/古风|guofeng|chinese-classical/i.test(s)) {
      return isZh ? "，中国古典水墨意境" : ", Chinese classical ink-wash mood";
    }
    if (/baroque|巴洛克|classical/i.test(s)) {
      return isZh ? "，巴洛克明暗对比，油画质感" : ", baroque chiaroscuro, oil-painting texture";
    }
    return "";  // unknown style → cinematic baseline only
  }
  // Default video duration when music stage hasn't resolved yet. Video
  // providers typically charge by seconds so we keep the default conservative.
  const VIDEO_DEFAULT_DURATION_SECS = 8;
  // Default subtitle window when we have no audio duration yet (lyrics-only).
  const SUBTITLES_DEFAULT_DURATION_SECS = 60;
  // P2-24 Jing 2026-04-18: hard frontend ceiling on the /api/mv/video call.
  // The Runway backend has a 600s (10-min) overall_timeout default which is
  // far too long for a UI that the user is watching live. If the backend
  // hangs, we break out after 180s and fall back to music-only playback so
  // the user never sees the Watch panel stalled at "正在渲染视频 90%" forever.
  const VIDEO_TIMEOUT_MS = 180000;
  // CSSOS_PHASE2_LONGFORM_COMPOSE_TIMEOUT 20260429 #177 — Jing
  // "Composing MV…99% 红了" — 226s slideshow (23 slides × ~10s each)
  // exceeds the old 120s ffmpeg budget. Bumped to 600s (10 min) so a
  // full-length MV with 5-10 min audio + 20-30 slides + xfade chain has
  // headroom to finish even on slower runners.
  const COMPOSE_TIMEOUT_MS = 600000;

  function pickOne(list) {
    if (!Array.isArray(list) || list.length === 0) return "";
    if (typeof globalThis.pickRandom === "function") {
      const picked = globalThis.pickRandom(list, 1);
      return picked && picked[0] ? picked[0] : list[0];
    }
    return list[Math.floor(Math.random() * list.length)] || list[0];
  }

  // Synthesize a full zero-input seed (prompt + style) in the current locale.
  // Extracted so any caller can materialise a seed before hitting the pipeline.
  function synthesizeZeroInputSeed() {
    const zh = globalThis.currentLocale === "zh";
    return {
      prompt: pickOne(zh ? ZERO_INPUT_PROMPT_BANK_ZH : ZERO_INPUT_PROMPT_BANK_EN),
      style: pickOne(ZERO_INPUT_STYLE_BANK)
    };
  }
  globalThis.cssmvSynthesizeZeroInputSeed = synthesizeZeroInputSeed;

  // Stage UI metadata. `engine` / `version` are intentionally absent — they
  // are fetched from `cssmvEngines.getSelection(stage.id)` at runtime so the
  // user can reconfigure them in the advanced panel without code changes.
  // `etaSecs` is a UI-only hint for the asymptotic progress animation; actual
  // runtime depends on the selected engine.
  // CSSOS_WAVE_146 20260514 — Jing's directive: pipeline order is
  // lyrics → cover → music → video → subtitles → compose. Lyrics first
  // so the 京典 10-section text seeds the cover prompt, music mood, and
  // subtitle timing.
  const STAGES = [
    /* CSSOS_WAVE_2463 20261208 — etaSecs 8 → 80。Jing:「哪怕是歌词, 都好久无法生成?」
     * 真因不是"没有进度", 进度一直在跑 —— 是 ETA 差了一个数量级, 于是进度条用 8 秒
     * 冲到 58%、瞬间跳到 92%, 余下七十多秒在 92→96% 之间爬 = 肉眼看就是卡住。
     * (W2164 的原话: 「假进度比多一格更糟」。一个差 10 倍的 ETA 就是假进度。)
     *
     * 80 是【量出来的】, 不是猜的。api-vm 直打 KIE Claude 通道三个量级(2026-12-09):
     *     18 tok → 10.9s    338 tok → 11.3s    1054 tok → 30.2s
     *   线性回归 → 固定开销 ≈ 8.1s + 约 50 tok/s
     *   单首完整十节 ≈ 3600 tok(W1910 的 __lyricsMaxTokensFor 用的就是这个实测值)
     *   → 8.1 + 3600/50 ≈ 80s
     * 固定开销那么大是因为 KIE 聚合器把整份内容攒到最后一口才吐(实测 deltas 恒为 1,
     * 即【假流式】), 所以用户等的是全量 wall-clock, 不是首字时间。
     *
     * 【不要在这里按部数放大】—— 多部作品到不了这条曲线。runAll 只服务单首;
     * 多部走 runMultiPart() → 后端 create_work + enqueueMultipartPartsGeneration 逐部生成,
     * 前端自 W1449 起只轮询 generation-progress。详见下面 setStage("lyrics","running")
     * 之后那段 W2463b 说明(我上一版真加了动态放大, 是死代码, 已拆)。 */
    { id: "lyrics",    etaSecs: 80, progressVerbKey: "mv.stage.lyrics.verb",    labelEn: "Lyrics",     labelZh: "歌词",      verbEn: "Writing lyrics",     verbZh: "正在生成歌词" },
    { id: "cover",     etaSecs: 18, progressVerbKey: "mv.stage.cover.verb",     labelEn: "Cover art",  labelZh: "封面图",    verbEn: "Drawing cover",      verbZh: "正在绘制封面" },
    { id: "music",     etaSecs: 120, progressVerbKey: "mv.stage.music.verb",     labelEn: "Music",      labelZh: "音乐",      verbEn: "Composing music",    verbZh: "正在生成音乐" },
    { id: "video",     etaSecs: 45, progressVerbKey: "mv.stage.video.verb",     labelEn: "Video",      labelZh: "视频",      verbEn: "Rendering video",    verbZh: "正在渲染视频" },
    { id: "subtitles", etaSecs: 2,  progressVerbKey: "mv.stage.subtitles.verb", labelEn: "Subtitles",  labelZh: "字幕",      verbEn: "Timing subtitles",   verbZh: "正在对轴字幕" },
    // CSSOS_PHASE2_COMPOSE_ETA 20260429 #183 — Jing
    // "Composing MV 总是卡在 99%" — root cause: etaSecs was 6 s but real
    // ffmpeg xfade chain for 20+ segments takes 3-4 min. The asymptotic
    // 99.5% cap then looked like a permanent stall. 180 s tracks the real
    // xfade-chain timing (observed 213 s for 23 segments, 19:34→19:37 logs).
    // The runner overrides this dynamically when segment count is known.
    { id: "compose",   etaSecs: 180, progressVerbKey: "mv.stage.compose.verb", labelEn: "MV compose", labelZh: "MV 合成",   verbEn: "Composing MV",       verbZh: "正在合成 MV" }
  ];

  // P2-62 — resumable pipeline. Each stage-row click resolves to an index in
  // this ordered list; `runAll({ resumeAt })` uses it to skip earlier stages
  // while preserving their prior outputs in `state`.
  const STAGE_ORDER = STAGES.map(function (s) { return s.id; });

  /* CSSOS_WAVE_2137 20260922 — Jing:「删掉 cover 和 compose 这两个步骤, 只需要 4 个步骤就够了。」
   *
   * 【为什么不是把它们从 STAGES 里删掉】—— 这是这一波最容易踩死的地方:
   * 每个阶段开头都有一句 `if (STAGE_ORDER.indexOf("cover") < resumeStartIdx) return null;`。
   * STAGE_ORDER 由 STAGES 派生, 一旦 "cover" 不在里面, indexOf 返回 -1,
   * 而 -1 < 0 恒真 → 全新一次运行里【定妆照会被整个跳过】, 画面直接没了。
   * 同理 4523 行那句 `resumeStartIdx <= STAGE_ORDER.indexOf("cover")` 也会失灵。
   *
   * 所以把【UI 胶囊】与【执行顺序】拆开:
   *   · STAGES / STAGE_ORDER —— 执行与断点续跑用, 一个字不动(索引全部保持原样)
   *   · UI_STAGES           —— 只管画胶囊, 4 颗
   * cover 变成 video 的【内部第一步】(出定妆照), compose 的 DAG 节点已删除(永不烧录),
   * 两者都不再是用户看得见的步骤。setStage() 对不在 DOM 里的 id 是安全的
   * (querySelector 返回 null 后有 if 守卫), 所以执行侧照常 setStage("cover",…) 不会炸。 */
  const HIDDEN_STAGES = { cover: 1, compose: 1 };
  const UI_STAGES = STAGES.filter(function (s) { return !HIDDEN_STAGES[s.id]; });

  // CSSOS_WAVE_342 20260522 — Jing: 成功生成完毕后, 把创作输入清空(prompt/style/歌词
  // + 歌词采集来源 + creationState.lyrics), 等同手动按"清空". 防止下次创作沿用上一首
  // 的歌词(串歌词). 只在成功完成时调; 刷屏/中断不调 → 用户草稿仍保留. 不动运行态 state.*
  // (收尾自动播放还要用 state.mvUrl/audioUrl).
  // CSSOS_WAVE_834 — single authoritative reset of ALL creation inputs +
  // per-run state + per-run globals. Called on EVERY terminal run path
  // (success AND failure) so no stale prompt/style/lyrics/title/person ever
  // survives into the next creation — the root cause of "严格按 ID 读取却仍
  // 标题/歌词/封面/视频串味入库". The work id is the only source of truth;
  // never carry text across creations. (Replaces the success-only partial
  // clear, which left failed runs dirty.)
  function cssmvResetCreationInputs() {
    try {
      // 1) DOM input fields (prompt / style / lyrics + all lyric mirrors + title)
      ["#mvp-prompt", "#mvp-style", "#mvp-lyrics", "#mvp-title", "#custom-lyrics",
       "#creation-lyrics-input", "#watch-lyrics-editor", "#song-seed-lyrics"
      ].forEach(function (sel) {
        var el = document.querySelector(sel);
        if (el && "value" in el) {
          el.value = "";
          try { el.dispatchEvent(new Event("input", { bubbles: true })); } catch (_d) {}
        }
      });
      document.querySelectorAll("textarea[data-creation-field='lyrics']").forEach(function (el) {
        if ("value" in el) el.value = "";
      });
    } catch (_e1) { /* non-fatal */ }
    // NOTE: we deliberately do NOT clear state.prompt/lyrics/title here —
    // runAll re-reads the DOM inputs at its next start (so stale state.* is
    // harmless), and a fire-and-forget saveAsWork may still be reading state.*
    // on the success path; clearing it would race and corrupt the saved row.
    // 2) Per-run globals that the cover/lyrics stages read for identity.
    try {
      globalThis.cssmvActivePerson = null;
      if (globalThis.creationState) globalThis.creationState.lyrics = "";
    } catch (_e3) { /* non-fatal */ }
  }
  globalThis.cssmvResetCreationInputs = cssmvResetCreationInputs;
  // Back-compat alias — existing success-path callers now get the fuller reset.
  function clearCreationInputsAfterSuccessModule() { cssmvResetCreationInputs(); }

  // Billing key mapping for the /api/mv/commit payload. Adding a new stage is
  // a one-line change in STAGES + this map; no other code path hardcodes
  // stage names.
  const COMMIT_COST_KEYS = {
    cover: "cover_cents",
    lyrics: "lyrics_cents",
    music: "music_cents",
    video: "video_cents",
    subtitles: "subtitles_cents",
    compose: "compose_cents"
  };

  const state = {
    prompt: "",
    style: "",
    lyrics: "",
    title: "",               // P2-31: resolved track title (known after music stage)
    coverUrl: null,
    // W2137 — 这一跑出的全部定妆照。compose 删掉之后, 画面的交付物就是这组图 +
    // 播放端实时放幻灯, 所以它们必须随 pipeline-assets 落进 work_assets.slideshow_frame;
    // 只留在内存里, 用户下次打开作品就是黑框。
    plateUrls: [],
    audioUrl: null,
    audioUrlBackendOnly: null, // #144 — file:// audio URL split-state
    videoUrl: null,
    videoDurSecs: 0, // #132 — used by Hybrid segment planner
    subtitlesSrt: null,
    // CSSOS_PHASE2_ALIGNED_LYRICS 20260426 #148-D — Jing
    // Per-line timing from music engine. null = engine didn't emit alignment;
    // subtitles falls back to even-divide (no regression).
    alignedLyrics: null,
    // CSSOS_PHASE2_PHASE2 20260426 #148-A2/B/E
    // Structured lyric sections + per-section shot scripts + per-section
    // video segments. All null when LLM doesn't emit them; pipeline falls
    // back to single-clip behavior with no regression.
    lyricSections: null,
    shotScripts: null,
    videoSegments: null,
    mvUrl: null,
    duration: 0,
    costs: {},
    engines: {}, // per-stage { engine, version, provider_model?, cost_cents, input_tokens?, output_tokens? }
    running: false,
    stageState: {},
    progress: {},
    // CSSOS_PHASE2_AUTOSAVE 20260426 #147 — Jing
    // "Save as work不应该有这个按钮，我点了3次，作品中心/为你创作都有3个重复
    //  的作品。系统必须自动做这一步，不能让用户手动添加，而是自动添加。"
    // Track which mv_id we've already POST'd to /api/mv/commit so the auto-save
    // wired to compose-done only fires once per finished MV. Both `runAll`
    // re-entries on the same mvId AND any residual manual triggers are no-ops.
    committedMvId: "",
    // CSSOS_WAVE_990 20260618 — Jing「MV 管线多部模式」: 创作树形作品的状态。
    // structure = 'single' | 'triptych' | 'opera' | 'shortplay' | 'series' | 'film'
    // parts = [{ title, lyrics }] 用户自带词或留空让 AI 写, 每部一条。
    // structureContext = 单部运行时的树挂接 {workType, rootId, parentId, role, sequenceIndex}
    //   —— runAll 的 commit 步骤读它落库; 单曲时为 null。
    structure: "single",
    parts: [],
    structureContext: null
  };

  // CSSOS_PHASE2_DUAL_TRACK 20260430 #229 — Jing
  // "媒体框右上角的♪1 ♪2不显示了。请修复。用户切换到哪首（对）歌,
  //  就播放哪首（对）歌."
  //
  // Set up a TOP-LEVEL switchToTake + cycleLoopMode that operate on
  // whatever pipeline state is currently hydrated. The previous closures
  // were only created inside the music response handler, so a fresh
  // page load + saved-work click had no `__cssosWatchTakeSwitcher`
  // bound, the toggle pill's click handlers silently no-op'd, and the
  // user perceived "♪ 1/♪ 2 disappeared / nothing happens".
  //
  // The music handler will overwrite these bridges with closure-captured
  // versions (line ~3350) once a fresh generation completes — that's
  // fine, the contract is identical: read state.altAudioUrl + state.audioUrl,
  // swap audio source, mute video, sync currentTime, recover from
  // autoplay rejection.
  try {
    // Toggle pill injector — same shape as the closure-bound version
    // hoisted near the music handler. Bound at module init so it's
    // available the first time a saved work is opened (no pipeline run
    // required). Reads through globalThis.__cssosWatchTakeSwitcher so
    // the click handlers stay correct even after the music handler
    // swaps in its closure-bound switcher.
    /* CSSOS_WAVE_2453 20261208 — Jing「右上角的两个 take 切换，早就删掉了，为什么还回来?
     * 我们已经整合到多 Take 胶囊和多语言胶囊里了不是吗?而且这些多胶囊是真的多，
     * 而不是两个而已。」
     *
     * 【为什么它一直回来 —— 前两轮的修复都是对的, 只是被同一个文件盖掉了】
     *
     *   W437 (app.mv-language-pill.js:88) suppressLegacyTakeToggle() 的注释写着
     *        "Also prevent the injector from re-creating it", 做法是调
     *        __cssosInjectTakeToggle({altAudioUrl:null})。那句注释是假的 ——
     *        注入器收到 null 只是【删一次】, 不留任何标记。另外三个调用方
     *        (app.watch-ui.js:5308 · app.market-commerce.js:1168 · 本文件 :539)
     *        下次带真 URL 再调, 它就原样长回来。
     *
     *   W439 (本文件 :408) 做对了 —— 把注入器整个换成纯移除器, 注释是
     *        Jing「删掉右上角的胶囊切换歌」。但本文件 :6473 【又把同一个全局
     *        重新定义成会创建的版本】, 后赋值的赢 → W439 变成死代码。
     *
     *   还有本文件 :6241 一处【绕开注入器直接 createElement】, 连注入器都不经过。
     *
     * 所以真相不是"没删干净", 是删完之后有四条路把它种回去。这次把两个创建点
     * 都改成只移除、不创建 —— 它们是全平台仅有的两处。
     *
     * 【为什么是删而不是修】两颗按钮装不下这个平台。多语言胶囊 2+ 语言、多声线
     * 胶囊 2+ 声线、多画面胶囊 2+ 画面(幻灯片/混合视频/真视频)、多 Take 胶囊
     * 2+ take —— ♪N 本来就无上限(W2116)。一个写死 ♪1/♪2 的切换器从定义上就
     * 表达不了它, 而且它钉在 top:12px right:12px, 正压着影院态的退出键(W437 原话)。
     *
     * switchToTake / cycleLoopMode / __cssosWatchTakeSwitcher 一律保留 —— 键盘
     * (Shift+←/→)和胶囊条还在用它们。删的只是这颗右上角的按钮。 */
    // CSSOS_WAVE_439 20260525 — Jing: 「删掉右上角的胶囊切换歌」
    // The ♪1/♪2 take toggle is retired. Takes are now surfaced through the
    // unified language pill ([母语1][母语2][EN1][EN2]…) in the bottom-right.
    // Replace the injector with a pure remover so every call-site that
    // tries to show it silently cleans it up instead.
    globalThis.__cssosInjectTakeToggle = function() {
      var el = document.getElementById("watch-take-toggle");
      if (el && el.parentNode) el.parentNode.removeChild(el);
    };
    if (!globalThis.__cssosWatchTakeSwitcher) {
      globalThis.__cssosWatchTakeSwitcher = function(take) {
        const url = take === 2 ? state.altAudioUrl : state.audioUrl;
        if (!url) {
          if (typeof globalThis.showToast === "function") {
            const msg = (typeof globalThis.loginCopy === "function")
              ? globalThis.loginCopy(`♪ ${take} unavailable for this work.`,
                                     `♪ ${take} 暂不可用。`)
              : `♪ ${take} unavailable for this work.`;
            globalThis.showToast(msg);
          }
          return;
        }
        state.currentTake = take;
        const audioEl = document.getElementById("watch-audio-preview");
        const videoEl = document.getElementById("watch-video");
        // CSSOS_WAVE_220B_B3 20260520 — Jing: Take 2 is a full sibling MV.
        // Switch the ENTIRE MV — title, video source, duration, slideshow
        // pool — not just the audio. Reads per-take metadata published by
        // app.market-commerce.js. Defensive: only swaps a field when the
        // metadata carries it (older single-video works fall through to
        // the shared-video behaviour below).
        var _tm = null;
        try { _tm = globalThis.__cssosTakeMeta && globalThis.__cssosTakeMeta[take]; } catch (_e) {}
        if (_tm) {
          try {
            if (_tm.title) {
              var _tEl = document.getElementById("watch-title");
              if (_tEl) _tEl.textContent = _tm.title;
              if (globalThis.safeSetWatchSubtitleModule) {
                globalThis.safeSetWatchSubtitleModule(_tm.title);
              }
            }
            if (_tm.video && videoEl) {
              var _curV = String(videoEl.src || "");
              if (!_curV.endsWith(_tm.video) && _curV !== _tm.video) {
                videoEl.src = _tm.video;
                try { videoEl.load && videoEl.load(); } catch (_e) {}
              }
            }
            if (_tm.slides && _tm.slides.length && globalThis.cssosApplySlideshowPool) {
              try { globalThis.cssosApplySlideshowPool(_tm.slides); } catch (_e) {}
            }
            if (_tm.duration && globalThis.cssosSetWatchDurationCeiling) {
              try { globalThis.cssosSetWatchDurationCeiling(Number(_tm.duration)); } catch (_e) {}
            }
          } catch (_applyErr) { /* swap best-effort */ }
        }
        // CSSOS_PHASE2_TAKE_SHARE_VIDEO 20260501 #258 — Jing
        // "歌1，歌2成双成对的时候，播放的画面视频可以不用切换，
        //  只需切换音乐即可。歌1，歌2复用同一个画面同一个视频."
        // Don't swap videoEl.src — Take 1 and Take 2 share the same MP4
        // (only the audio differs). Restart from the start so the user
        // sees the visuals fresh during Take 2 instead of a frozen
        // final frame.
        // CSSOS_PHASE2_TAKE2_AUDIO_FIRST 20260504 — Jing
        // "歌2总是画面/视频播放，声音被静音". Root cause: when an
        // auto-advance fires from videoEl.ended → switchToTake(2),
        // the video.play() at the bottom of this block was firing
        // BEFORE audio.play(). Browser autoplay policy then often
        // rejects audio.play() (the user-activation chain has gone
        // stale post-ended), but since the video already started
        // muted, the user sees motion and assumes "playing" — except
        // the song is silent. Fix: prepare audio FIRST, attempt
        // audio.play() FIRST, and only start video AFTER audio is
        // confirmed playing (or has cleanly attached its play promise).
        // If audio.play() rejects, ALSO pause the video so the visual
        // state matches reality and a single user click resumes both.
        if (audioEl) {
          const sameSrc = audioEl.src && audioEl.src.endsWith(url);
          if (!sameSrc) {
            audioEl.src = url;
            audioEl.load && audioEl.load();
          }
          audioEl.muted = false;
          audioEl.volume = 1;
          try { audioEl.currentTime = 0; } catch (_e) {}
        }
        if (videoEl) {
          try { videoEl.currentTime = 0; } catch (_e) {}
          videoEl.muted = take === 2; // only Take 2 needs video silenced
        }
        const startVideo = () => {
          if (!videoEl || !videoEl.play) return;
          videoEl.play().catch(() => {});
        };
        if (audioEl && audioEl.play) {
          const playPromise = audioEl.play();
          if (playPromise && typeof playPromise.then === "function") {
            playPromise.then(() => {
              // Audio confirmed playing — now release the video so it
              // animates in lockstep.
              startVideo();
            }).catch((err) => {
              console.warn("[take-switch] audio.play() rejected:", err?.name || err);
              // Don't roll the video silently — pause it so the user
              // sees a frozen frame and immediately understands a tap
              // is needed. One click recovers BOTH streams.
              if (videoEl) { try { videoEl.pause(); } catch (_e) {} }
              if (typeof globalThis.showToast === "function") {
                globalThis.showToast(`♪ ${take} ready — tap the panel to start.`);
              }
              const recover = () => {
                document.removeEventListener("click", recover, true);
                document.removeEventListener("keydown", recover, true);
                document.removeEventListener("touchstart", recover, true);
                if (audioEl && audioEl.play) {
                  audioEl.play().then(startVideo).catch(() => startVideo());
                } else {
                  startVideo();
                }
              };
              document.addEventListener("click", recover, true);
              document.addEventListener("keydown", recover, true);
              document.addEventListener("touchstart", recover, true);
            });
          } else {
            // Older API: assume sync — start video immediately.
            startVideo();
          }
        } else {
          // No audio element — just start the video.
          startVideo();
        }
        // Refresh toggle pill highlight if injector has rendered it.
        try {
          if (typeof globalThis.__cssosInjectTakeToggle === "function") {
            globalThis.__cssosInjectTakeToggle({
              altAudioUrl: state.altAudioUrl || null,
              currentTake: take,
            });
          }
        } catch (_e) {}
      };
    }
    if (!globalThis.__cssosWatchLoopCycler) {
      globalThis.__cssosWatchLoopCycler = function(_take) {
        // Fallback no-op until music handler binds the closure version.
        // Loop mode mutation requires audio.ended swap logic that lives
        // there; safe to ignore on saved-work playback.
      };
    }
    if (!globalThis.cssosMvPipelinePanelState) {
      globalThis.cssosMvPipelinePanelState = () => state;
    }
  } catch (_e) { /* bridge bootstrap best-effort */ }

  // ─────────────────────────────────────────────────────────────────────────
  // CSSOS_PHASE2_TITLE_BAR_LIVE_PCT 20260426 #128 — Jing
  //
  // "请把…百分比为实时，正确的百分比数据（请复用My pipeline面板的代码）"
  //
  // Single-source-of-truth accessor. Watch panel's title-bar formatter
  // (app.watch-ui.js) calls this every update and gets the active stage +
  // its real-time progress directly from the IIFE-private `state` object.
  // No event bus, no global mutation — just a function the title writer
  // pulls when it needs to know "where is the pipeline RIGHT NOW".
  //
  // Returns:
  //   null                                — no run in progress, no done stages
  //   {stageId, label, pct, finished, hasError} — active or last-touched stage
  function pipelineActiveStage() {
    if (!state || !state.stageState) return null;
    // Priority 1: any stage currently running. Use the latest in STAGE_ORDER
    // so user sees "Compose 60%" instead of "Cover 100%" when both are alive.
    for (let i = STAGE_ORDER.length - 1; i >= 0; i--) {
      const id = STAGE_ORDER[i];
      if (state.stageState[id] === "running") {
        const p = state.progress[id] || {};
        const rawPct = typeof p.pct === "number" ? p.pct : 0;
        return {
          stageId: id,
          label: stageLabel(id),
          pct: Math.max(0, Math.min(100, Math.round(rawPct))),
          finished: false,
          hasError: false
        };
      }
    }
    // CSSOS_PHASE2_TITLE_NOT_FAILED 20260430 #226 — Jing
    // "标题显示 FAILED 但流程实际成功了 (compose=100%, autosave $0.18)."
    // Root cause: an earlier transient stage error (e.g. cover retry,
    // Stability video API hiccup mid-run) left state.stageState[id]="error"
    // but the pipeline kept going and compose ultimately succeeded. The
    // old logic surfaced ANY error regardless of whether the run later
    // recovered. Now: if compose finished successfully, the run is DONE
    // — past errors are intermediate hiccups, not the final state.
    if (state.stageState && state.stageState.compose === "done") {
      return {
        stageId: "compose",
        label: stageLabel("compose"),
        pct: 100,
        finished: true,
        hasError: false
      };
    }
    // Priority 2: any stage in error — surface that, not a stale "done" tail.
    for (let i = STAGE_ORDER.length - 1; i >= 0; i--) {
      const id = STAGE_ORDER[i];
      if (state.stageState[id] === "error") {
        return {
          stageId: id,
          label: stageLabel(id),
          pct: 0,
          finished: false,
          hasError: true
        };
      }
    }
    // Priority 3: the last completed stage.
    let lastDone = null;
    for (let i = 0; i < STAGE_ORDER.length; i++) {
      const id = STAGE_ORDER[i];
      if (state.stageState[id] === "done") lastDone = id;
    }
    if (lastDone) {
      return {
        stageId: lastDone,
        label: stageLabel(lastDone),
        pct: 100,
        finished: true,
        hasError: false
      };
    }
    return null;
  }
  if (globalThis) globalThis.cssmvPipelineActiveStage = pipelineActiveStage;

  // ───────────────── i18n fallback ─────────────────
  // All UI strings in this panel must go through `copy(en, zh)` so the
  // language switcher picks them up. If a host-app `loginCopy` helper is
  // available we defer to it so both stay in sync.
  function copy(en, zh) {
    if (typeof globalThis.loginCopy === "function") {
      return globalThis.loginCopy(en, zh);
    }
    return (globalThis.currentLocale === "zh") ? zh : en;
  }

  function stageLabel(stage) {
    // Prefer the engines catalog's i18n key so a single source of truth wins.
    if (globalThis.cssmvEngines?.getStage) {
      const catStage = globalThis.cssmvEngines.getStage(stage.id);
      if (catStage && typeof globalThis.cssmvEngines.resolveStageI18nLabel === "function") {
        const lbl = globalThis.cssmvEngines.resolveStageI18nLabel(catStage);
        if (lbl) return lbl;
      }
    }
    return copy(stage.labelEn, stage.labelZh);
  }

  function stageVerb(stage) {
    return copy(stage.verbEn, stage.verbZh);
  }

  function selectedEngine(stageId) {
    if (globalThis.cssmvEngines?.getSelection) {
      try {
        return globalThis.cssmvEngines.getSelection(stageId) || { engine: null, version: null };
      } catch (_err) {
        /* ignore */
      }
    }
    return { engine: null, version: null };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // CSSOS_PHASE2_LITE_SEGMENT_PLANNER 20260426 #47 — Jing
  //
  // Tier-aware segment planner. Given the cover URL + audio duration, builds
  // a `segments[]` array for /api/mv/compose so the backend's xfade chain
  // (mv_compose.rs::compose_xfade_chain, #126) renders a smooth Ken-Burns
  // slideshow instead of a single-clip mux.
  //
  // Lite tier:
  //   - Pure slideshow over the cover image (zero AI-video cost).
  //   - We aim for ~7s per slide. Slide count N is clamped [4, 12] so we
  //     don't spawn 30 ffmpeg subprocesses for very long songs and don't
  //     leave a 30s song with only 2 slides.
  //   - Each slide cycles through a different zoompan effect (zoom_in,
  //     pan_right, zoom_out, pan_left, pan_up, pan_down) so the visual
  //     never feels static even on a single source image.
  //   - Slide duration is solved so total runtime after xfade overlap
  //     equals the audio duration:
  //         total = N * each - (N-1) * t   →   each = (total + (N-1)*t) / N
  //
  // Hybrid / Cinematic tiers (#132):
  //   - When an AI video clip is available, splice it into the timeline as
  //     a HOOK segment (~40 % into the song, the typical chorus position).
  //     Ken Burns slides over the cover image fill the remainder. Total
  //     runtime after xfade overlap matches the audio duration so the
  //     Runway clip is no longer wasted.
  //   - When the AI video is missing (stage failed or cinematic ratio asks
  //     for none), fall through to the Lite-style all-Ken-Burns slideshow.
  //
  // Returns: { segments: [...] } | null  (null = caller should use video_url)
  function planComposeSegments(opts) {
    const tierId = String(opts.tierId || "").toLowerCase();
    const coverUrl = opts.coverUrl;
    /* CSSOS_WAVE_110C 20260510 — Jing
     * coverPool: array of additional cover URLs (from this person's
     * past MVs across all users) that the lite slideshow can rotate
     * through. When pool is non-empty, each kenburns segment uses a
     * different image — the slideshow becomes a visual gallery
     * accumulating over time. When empty, fall back to single
     * coverUrl per segment (original behaviour). */
    const coverPool = Array.isArray(opts.coverPool) ? opts.coverPool.filter(Boolean) : [];
    /* Pool may not include the current run's coverUrl yet (that gets
     * added after the run lands). Prepend it so this run shows the
     * fresh cover too. Dedupe. */
    const segmentCovers = (function () {
      const all = [];
      if (coverUrl) all.push(coverUrl);
      coverPool.forEach((u) => { if (u && all.indexOf(u) === -1) all.push(u); });
      return all;
    })();
    function pickCover(i) {
      if (segmentCovers.length === 0) return coverUrl;
      return segmentCovers[i % segmentCovers.length];
    }
    // CSSOS_PHASE2_LITE_FALLBACK 20260429 #176 — Jing
    // Was 60s default → cut every long song to a 1-min slideshow. Bump
    // to 200s so even when caller can't supply a duration estimate the
    // slideshow has room to play a real song.
    const totalSecs = Number(opts.durationSecs) > 1
      ? Number(opts.durationSecs)
      : 200;
    // Also raise maxSegments so a 226s song actually gets ~20-25 slides
    // (each ~10s) instead of 12 slides × ~19s of awkward Ken Burns.
    const _MAX_SEGMENTS_LITE = 30;
    const aiVideoUrl = String(opts.aiVideoUrl || "").trim();
    const aiVideoDurRaw = Number(opts.aiVideoDurSecs);
    if (!coverUrl) {
      return null;
    }
    const t = 1.2; // xfade duration; matches DEFAULT_XFADE_DURATION_SECS in mv_compose.rs.
    const effects = [
      "zoom_in", "pan_right", "zoom_out",
      "pan_left", "pan_up",    "pan_down"
    ];
    // CSSOS_PHASE2_FACE_DETECT 20260430 #224b — Jing
    // Read the face-detection result from runAll's cover stage if it's
    // ready. None means "use server's (0.5, 0.4) rule-of-thirds default"
    // — caller-side opts.coverFocus override wins for explicit recompose.
    const focus = (opts && opts.coverFocus) || (typeof state !== "undefined" && state ? state.coverFocus : null);
    const focusX = focus && typeof focus.x === "number" ? focus.x : null;
    const focusY = focus && typeof focus.y === "number" ? focus.y : null;

    // ── Hybrid / Cinematic path: mix AI video + Ken Burns ─────────────────
    if ((tierId === "hybrid" || tierId === "cinematic") && aiVideoUrl) {
      // Clamp AI video duration. Runway gen4_turbo gives 5 or 10s; if the
      // upstream fib'd, clamp to a sane band so the math doesn't blow up.
      const aiDur = Math.max(3, Math.min(15, aiVideoDurRaw > 0 ? aiVideoDurRaw : 10));
      // Reserve aiDur for the AI clip; the rest is Ken Burns. Aim for
      // ~12s per slide so the song breathes; minimum 4 slides so the
      // hook actually feels like a hook (not "1 KB → AI → 1 KB").
      const remainingForKB = Math.max(0, totalSecs - aiDur);
      let kbCount = Math.round(remainingForKB / 12);
      if (kbCount < 4) kbCount = 4;
      if (kbCount > 10) kbCount = 10;
      const N = kbCount + 1; // +1 for the AI clip
      // total = sum(d) - (N-1)*t  →  sum = total + (N-1)*t
      // sum = aiDur + kbCount * kbEach  →  kbEach = (sum - aiDur) / kbCount
      const sum = totalSecs + (N - 1) * t;
      const kbEach = (sum - aiDur) / kbCount;
      const safeT = Math.min(t, Math.max(0.4, Math.min(kbEach, aiDur) * 0.4));
      // Place the AI clip at the hook: ~40% through the slide stack.
      // For kbCount=6 that's index 2 (3rd slide → AI → 4 more slides).
      const aiInsertIdx = Math.max(1, Math.min(kbCount - 1, Math.round(kbCount * 0.4)));
      const segments = [];
      for (let i = 0; i < kbCount; i++) {
        if (i === aiInsertIdx) {
          segments.push({
            kind: "ai_video",
            source_url: aiVideoUrl,
            duration_secs: Number(aiDur.toFixed(3)),
            transition: "fade",
            transition_duration_secs: Number(safeT.toFixed(3))
          });
        }
        segments.push({
          kind: "kenburns_image",
          source_url: coverUrl,
          duration_secs: Number(kbEach.toFixed(3)),
          effect: effects[i % effects.length],
          transition: "fade",
          transition_duration_secs: Number(safeT.toFixed(3)),
          // CSSOS_PHASE2_FACE_DETECT 20260430 #224b — only emit when we
          // actually detected a face; otherwise let the backend use its
          // (0.5, 0.4) rule-of-thirds default. Sending null/undefined
          // would force the server to clamp to those defaults anyway,
          // but skipping the field keeps the JSON cleaner in logs.
          ...(focusX != null ? { focus_x: focusX } : {}),
          ...(focusY != null ? { focus_y: focusY } : {})
        });
      }
      // Edge case: if kbCount === aiInsertIdx the loop above never reached
      // the insertion index (impossible with the clamps above, but be safe).
      if (segments.length === kbCount) {
        segments.push({
          kind: "ai_video",
          source_url: aiVideoUrl,
          duration_secs: Number(aiDur.toFixed(3)),
          transition: "fade",
          transition_duration_secs: Number(safeT.toFixed(3))
        });
      }
      return {
        segments: segments,
        segmentCount: segments.length,
        kbCount: kbCount,
        aiClipSecs: aiDur,
        kbEachSecs: kbEach,
        transitionSecs: safeT,
        plan: "hybrid_mixer"
      };
    }

    // ── Lite path: pure Ken Burns slideshow ──────────────────────────────
    if (tierId !== "lite" && tierId !== "hybrid" && tierId !== "cinematic") {
      return null;
    }
    // Hybrid / Cinematic with no AI video URL falls through here too —
    // graceful degradation when the video stage failed or wasn't run.
    const targetEachSecs = 10;
    const minSegments = 4;
    const maxSegments = _MAX_SEGMENTS_LITE;
    let N = Math.round(totalSecs / targetEachSecs);
    if (N < minSegments) N = minSegments;
    if (N > maxSegments) N = maxSegments;
    // Solve so concatenated runtime (after xfade overlaps) equals totalSecs.
    const each = (totalSecs + (N - 1) * t) / N;
    const safeT = Math.min(t, Math.max(0.4, each * 0.4));
    const segments = [];
    for (let i = 0; i < N; i++) {
      const segCover = pickCover(i);
      segments.push({
        kind: "kenburns_image",
        source_url: segCover,
        duration_secs: Number(each.toFixed(3)),
        effect: effects[i % effects.length],
        transition: "fade",
        transition_duration_secs: Number(safeT.toFixed(3)),
        /* CSSOS_PHASE2_FACE_DETECT 20260430 #224b — focus only valid
         * when the segment uses the freshly-detected cover. When the
         * pool rotates through other covers (Wave 110C), drop focus
         * so the backend uses its rule-of-thirds default per-image. */
        ...(focusX != null && segCover === coverUrl ? { focus_x: focusX } : {}),
        ...(focusY != null && segCover === coverUrl ? { focus_y: focusY } : {})
      });
    }
    return {
      segments: segments,
      segmentCount: N,
      eachSecs: each,
      transitionSecs: safeT,
      plan: "lite_slideshow"
    };
  }
  // expose for debugging/tests
  if (globalThis) globalThis.cssmvPlanComposeSegments = planComposeSegments;

  // CSSOS_PHASE2_FACE_DETECT 20260430 #224b — Jing
  // "前端面部检测，做完真正人脸感知 — 浏览器 FaceDetector API 检测 cover
  //  上的 face bbox，centroid 当 focus_x/focus_y 传给 compose. Chrome/Edge
  //  原生支持，Safari 没有 → 用 (0.5, 0.4) rule-of-thirds 兜底."
  //
  // Deduped per-cover-url cache so a re-run on the same cover doesn't
  // re-detect. Result shape: {x: 0..=1, y: 0..=1} or null.
  const __cssosFaceFocusCache = new Map();
  async function detectCoverFaceFocusOnce(coverUrl) {
    const url = String(coverUrl || "").trim();
    if (!url) return null;
    if (__cssosFaceFocusCache.has(url)) {
      const cached = __cssosFaceFocusCache.get(url);
      if (cached) {
        state.coverFocus = cached;
        console.info(
          "%c[mv-pipeline][face-detect] cached focus → (%s, %s)",
          "color:#08f",
          cached.x.toFixed(3),
          cached.y.toFixed(3)
        );
      }
      return cached;
    }
    // Detect feature availability. window.FaceDetector is the native
    // Shape Detection API (Chrome/Edge stable, behind flag in some
    // versions of Chromium-based browsers).
    if (typeof window.FaceDetector !== "function") {
      console.info(
        "%c[mv-pipeline][face-detect] FaceDetector unavailable in this " +
        "browser — falling back to server's rule-of-thirds (0.5, 0.4). " +
        "Safari/Firefox WASM detector is a follow-up.",
        "color:#888"
      );
      __cssosFaceFocusCache.set(url, null);
      return null;
    }
    try {
      // Load the cover image into an <img> for the detector. Cross-origin
      // covers go through `crossOrigin = "anonymous"` so the detector can
      // read pixel data without CORS errors.
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("image_load_failed"));
        el.src = url;
        // Sanity timeout: 8s.
        setTimeout(() => reject(new Error("image_load_timeout")), 8000);
      });
      const W = img.naturalWidth || img.width;
      const H = img.naturalHeight || img.height;
      if (!W || !H) {
        __cssosFaceFocusCache.set(url, null);
        return null;
      }
      const detector = new window.FaceDetector({
        fastMode: true,
        maxDetectedFaces: 5
      });
      const faces = await detector.detect(img);
      if (!faces || faces.length === 0) {
        console.info(
          "%c[mv-pipeline][face-detect] no faces in cover — using rule-of-thirds default",
          "color:#888"
        );
        __cssosFaceFocusCache.set(url, null);
        return null;
      }
      // Pick the LARGEST face (most likely the main subject). Album
      // covers may have crowd shadows but the foreground person dominates.
      faces.sort((a, b) => {
        const ba = a.boundingBox;
        const bb = b.boundingBox;
        return (bb.width * bb.height) - (ba.width * ba.height);
      });
      const bb = faces[0].boundingBox;
      const cx = (bb.x + bb.width / 2) / W;
      const cy = (bb.y + bb.height / 2) / H;
      // Clamp slightly inward so the viewport never tries to center on
      // the very edge of the cover (zoom_in there would crop into black).
      const focus = {
        x: Math.max(0.18, Math.min(0.82, cx)),
        y: Math.max(0.18, Math.min(0.82, cy))
      };
      __cssosFaceFocusCache.set(url, focus);
      state.coverFocus = focus;
      console.info(
        "%c[mv-pipeline][face-detect] detected %d face(s); largest centroid → (%s, %s) of %dx%d",
        "color:#0a0;font-weight:bold",
        faces.length,
        focus.x.toFixed(3),
        focus.y.toFixed(3),
        W, H
      );
      return focus;
    } catch (err) {
      console.warn("[mv-pipeline][face-detect] detection failed:", err && err.message ? err.message : err);
      __cssosFaceFocusCache.set(url, null);
      return null;
    }
  }
  if (globalThis) {
    globalThis.cssmvDetectCoverFaceFocus = detectCoverFaceFocusOnce;
  }

  function ensurePanel() {
    let panel = document.getElementById(PANEL_ID);
    if (panel) return panel;
    panel = document.createElement("section");
    panel.className = "panel flow hidden";
    panel.id = PANEL_ID;
    panel.setAttribute("data-variant", "mv-pipeline");
    panel.innerHTML = markup();
    const anchor = document.getElementById("cssmv-panel") || document.body;
    anchor.insertAdjacentElement("afterend", panel);
    wire(panel);
    // CSSOS_WAVE_834b — "decline the remedy = clear" rule. When the user closes
    // this panel while a run is NOT in progress (e.g. after a compose failure
    // they chose not to Retry), clear the creation inputs so the leftover
    // prompt/lyrics/title never leak into the next song. We DON'T clear while a
    // run is in flight (the inputs + Retry still need them).
    try {
      const _closeBtn = panel.querySelector('[aria-label="close"]');
      if (_closeBtn) {
        _closeBtn.addEventListener("click", function () {
          try { if (!state.running) cssmvResetCreationInputs(); } catch (_e) {}
        }, true); // capture: run before the external chrome handler hides it
      }
    } catch (_clrWire) { /* non-fatal */ }
    /* CSSOS_MV_PIPELINE_DRAG_BIND 20260506 — Jing
     * "这个面板无法拖拽…别的面板都可以拖拽，就这个不可以."
     * Root cause: the panel is created HERE at first user interaction —
     * but boot.js had already iterated all .panel elements at startup
     * (when this one didn't exist yet). All bridge attach functions
     * (drag, 8-way resize, panel-bar buttons, focus) idempotently re-bind
     * with a per-element data flag, so calling them again is safe and
     * fixes only the new MV Pipeline panel. */
    try { globalThis.attachPanelDragBridge?.(); } catch (_e) {}
    try { globalThis.attachResizeBridge?.(); } catch (_e) {}
    try { globalThis.attachPanelBarActionsBridge?.(); } catch (_e) {}
    try { globalThis.attachPanelFocusBridge?.(); } catch (_e) {}
    // Warm the engines catalog so badge labels populate quickly.
    if (globalThis.cssmvEngines?.fetchCatalog) {
      void globalThis.cssmvEngines.fetchCatalog(false).then(() => {
        refreshStageBadges();
      });
    }
    return panel;
  }

  function markup() {
    // W2137 — 胶囊只画 4 颗(见 UI_STAGES 处的注释: 执行顺序不能跟着删)。
    const stagesHtml = UI_STAGES.map(function (s) {
      return (
        '<div class="mvp-stage" data-stage="' + s.id + '">' +
          '<div class="mvp-stage-head">' +
            '<span class="mvp-stage-dot" data-state="idle"></span>' +
            '<span class="mvp-stage-label">' + escapeHtml(stageLabel(s)) + '</span>' +
            '<span class="mvp-stage-engine" data-engine-for="' + s.id + '"></span>' +
            /* CSSOS_PHASE3_INLINE_PICKER 20260507 — Jing
             * "每个 stage 行直接 hover ⚙ 选 model → admin 写系统级 / 普通用户写自己". */
            '<span class="mvp-stage-gear" data-stage-gear="' + s.id + '" title="' +
              escapeHtml(copy("Pick engine model", "选择引擎模型")) + '">⚙</span>' +
            '<span class="mvp-stage-cost" data-cost-for="' + s.id + '">—</span>' +
          '</div>' +
          '<div class="mvp-stage-progress" data-progress-for="' + s.id + '" aria-hidden="true">' +
            '<div class="mvp-stage-progress-track">' +
              '<div class="mvp-stage-progress-fill" data-progress-fill-for="' + s.id + '"></div>' +
            '</div>' +
            '<div class="mvp-stage-progress-label" data-progress-label-for="' + s.id + '"></div>' +
          '</div>' +
          '<div class="mvp-stage-detail" data-detail-for="' + s.id + '"></div>' +
        '</div>'
      );
    }).join("");
    const runLabel = copy("Start pipeline", "开始生成");
    // CSSOS_PHASE2_CLEAR_INPUTS 20260504 — Jing: a "Clear" companion next
    // to Start Pipeline so users can wipe the prompt/style/lyrics inputs
    // and start a fresh run without refreshing the whole page.
    const clearLabel = copy("Clear", "清除");
    // CSSOS_PHASE2_SURPRISE_ME 20260504 — Jing's "Layer 2 真无限层":
    // the user can ask for an LLM-generated seed (truly unbounded) instead
    // of typing anything. Falls back to the combinatorial seed-bank module
    // (Layer 1, hundreds of millions of unique combos with civilisation
    // bias) if /api/mv/seed is unavailable.
    const surpriseLabel = copy("Surprise me ✨", "随机灵感 ✨");
    // CSSOS_PHASE2_AUTOSAVE 20260426 #147 — Jing
    // Removed the manual "Save as work" button. The auto-save in the
    // compose-done block now POSTs /api/mv/commit exactly once per mv_id, so
    // the user can never click 3× and get 3 duplicates in 作品中心 / 为你创作.
    const promptLabel = copy("Prompt / theme", "Prompt / 主题");
    const styleLabel = copy("Style", "风格");
    const lyricsLabel = copy("Lyrics (optional)", "歌词（可选）");
    const promptPlaceholder = copy(
      "e.g. A dreamy synth-pop ballad about flying to the moon",
      "例如：一首关于飞向月球的梦幻合成流行乐"
    );
    const lyricsPlaceholder = copy(
      "Leave blank to let the selected LLM write lyrics",
      "留空会用你在高级设置里选的 LLM 自动生成歌词"
    );
    const stylePlaceholder = copy("synth-pop, cinematic, warm", "合成流行、电影感、温暖");
    const paneTitle = copy("MV Pipeline", "MV 工作室");
    return (
      '<div class="panel-bar">' +
        '<div class="panel-icon">🎞️</div>' +
        '<div class="panel-title">' + escapeHtml(paneTitle) + '</div>' +
        '<div class="panel-actions">' +
          '<button class="icon-btn" aria-label="minimize">—</button>' +
          '<button class="icon-btn" aria-label="lock">⛶</button>' +
          '<button class="icon-btn" aria-label="close">×</button>' +
        '</div>' +
      '</div>' +
      '<div class="panel-body">' +
        '<div class="mvp-inputs">' +
          '<label>' + escapeHtml(promptLabel) + '</label>' +
          '<textarea id="mvp-prompt" rows="2" placeholder="' + escapeHtml(promptPlaceholder) + '"></textarea>' +
          '<label>' + escapeHtml(styleLabel) + '</label>' +
          // CSSOS_PHASE2_STYLE_MULTILINE 20260504 — Jing: style was a
          // single-line input which clipped longer style descriptions
          // (e.g. "synth-pop, cinematic, warm, late-night drive,
          // analog-warm, vinyl crackle"). Move to a 2-row textarea so
          // the user can comfortably edit and read multi-tag styles.
          '<textarea id="mvp-style" rows="2" placeholder="' + escapeHtml(stylePlaceholder) + '"></textarea>' +
          '<label>' + escapeHtml(lyricsLabel) + '</label>' +
          '<textarea id="mvp-lyrics" rows="3" placeholder="' + escapeHtml(lyricsPlaceholder) + '"></textarea>' +
          /* CSSOS_TIER_C_MULTILINGUAL C3 20260520 — multilingual voice
           * track picker mount point. Populated after render by
           * cssosMountLanguagePicker(). freeFirst=true (new work). */
          '<div id="mvp-language-picker"></div>' +
          renderStructureControls() +
          renderAspectRatioControls() +
          /* CSSOS_PHASE3_PARAMS_INLINE 20260507 — extra params moved
           * INTO stage gear dropdowns per Jing. cover gear hosts the
           * count input; video gear hosts hybrid-mix + cinematic-res.
           * Standalone rows removed. */
        '</div>' +
        /* CSSOS_WAVE_218 20260517 — Jing: real-dollar pre-flight line.
         * Shows the per-run worst-case ceiling in USD + the user's
         * current balance, so the user knows what this run can cost
         * BEFORE clicking Generate. Populated by refreshBillingPreflight()
         * on panel mount and after each successful run. */
        '<div class="mvp-billing-preflight" id="mvp-billing-preflight" hidden></div>' +
        /* CSSOS_WAVE_1783 20260726 — Jing「把胶囊找回来」。
         *
         * 背景: 后端一直有完整的三档(rust billing_matrix.rs 的 mv_tiers):
         *   lite 幻灯(0% AI 视频, 纯 Ken Burns) / hybrid 混合视频(~20%) / cinematic 真视频(100%)。
         * 但前端只把它做成了 cycleTier() —— "点一下费用文字循环切换"。原注释自己写着
         * "This is a v0 tier picker"。用户根本看不出这里能切档, 更不知道有真视频这一档,
         * "丰俭由人"的设计等于没露出。
         *
         * 现在按 Jing 指令排成【两排胶囊】:
         *   第一排 = 幻灯 / 混合视频 / 真视频 (画面档位, 每档直接标价)
         *   第二排 = START PIPELINE / 惊喜 (等宽)
         * 档位数据【从 /api/mv/tiers 读】, 不硬编码 —— 后端改价 UI 自动跟。 */
        '<div class="mvp-tier-pills" id="mvp-tier-pills" data-pill-bar role="radiogroup" aria-label="' +
          escapeHtml(copy("Video mode", "画面档位")) + '"></div>' +
        '<div class="mvp-actions">' +
          '<button id="mvp-run" class="cta">' + escapeHtml(runLabel) + '</button>' +
          '<button id="mvp-surprise" class="cta ghost" type="button" title="LLM-generated, truly random">' + escapeHtml(surpriseLabel) + '</button>' +
        '</div>' +
        // 清空移出主行(它是低频的破坏性动作, 不该和 START 抢同一条视线)。
        '<div class="mvp-actions-aux">' +
          '<button id="mvp-clear" class="cta ghost" type="button">' + escapeHtml(clearLabel) + '</button>' +
          // 旧的 v0 cost label 保留但隐藏 —— refreshTierCostLabel() 仍会写它,
          // 别的代码也读它的 data-tier-id; 直接删会连带打断那些通路。
          '<span id="mvp-tier-label" class="mvp-tier-label" role="button" tabindex="0" data-tier-id="" hidden></span>' +
        '</div>' +
        // CSSOS_MV_DAG_WAVE_2_7B 20260507 — ordinary-MV overall progress
        // block (same 5 chips + rainbow bar as cinema hero). Mounted via
        // mountMvOverallProgress() on first run; hidden when not running.
        '<div class="mvp-overall-progress" id="mvp-overall-progress" hidden></div>' +
        '<div class="mvp-stages">' + stagesHtml + '</div>' +
        '<div class="mvp-summary" id="mvp-summary"></div>' +
      '</div>'
    );
  }

  function escapeHtml(s) {
    if (typeof globalThis.escapeHtml === "function" && globalThis.escapeHtml !== escapeHtml) {
      return globalThis.escapeHtml(s);
    }
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // P2-51: output aspect-ratio selector rendered inside the mv-inputs block.
  // Reads from / writes to the shared creationState + fires applyAspectRatioCssVar
  // so the Watch preview frame stays in sync with the current spec even before
  // the user hits Run.
  // CSSOS_WAVE_990 20260618 — Jing「MV 管线多部模式」: 让 MV 管线能自由创作
  // 单曲 / 三部曲 / 歌剧 / 短剧 / 电视剧 / 电影, 并支持用户自带歌词/剧本(每部
  // 一段, 留空才让 AI 写)。这是 Suno 们没有的差异化能力。
  // role = 每部落库的 structure_role(树渲染器已认这些角色);
  // defaultCount = 切到该类型时预置几部; min = 至少几部。
  const STRUCTURE_TYPES = [
    { key: "single",    zh: "单曲",    en: "Single",  role: "single",  defaultCount: 0, min: 0 },
    { key: "triptych",  zh: "三部曲",  en: "Triptych", role: "part",    defaultCount: 3, min: 2 },
    { key: "opera",     zh: "歌剧",    en: "Opera",   role: "scene",   defaultCount: 4, min: 2 },
    { key: "shortplay", zh: "短剧",    en: "Shortplay", role: "episode", defaultCount: 3, min: 2 },
    { key: "series",    zh: "电视剧",  en: "Series",  role: "episode", defaultCount: 4, min: 2 },
    { key: "film",      zh: "电影",    en: "Film",    role: "chapter", defaultCount: 3, min: 2 },
  ];
  function structureDef(key) {
    return STRUCTURE_TYPES.find(function (t) { return t.key === key; }) || STRUCTURE_TYPES[0];
  }

  function renderStructureControls() {
    const lang = (globalThis.currentLocale === "zh") ? "zh" : "en";
    const headline = copy("Work type", "作品类型");
    const hint = copy(
      "Multi-part works generate one song per part. Paste your own lyrics per part, or leave blank for AI.",
      "多部作品每部生成一首。每部可粘贴你的手写词/剧本,留空则由 AI 创作。"
    );
    let chips = "";
    STRUCTURE_TYPES.forEach(function (t) {
      const pressed = (t.key === "single") ? "true" : "false";
      chips += '<button type="button" class="mvp-structure-chip" data-structure="' +
        escapeHtml(t.key) + '" aria-pressed="' + pressed + '">' +
        escapeHtml(lang === "zh" ? t.zh : t.en) + '</button>';
    });
    const addLabel = copy("＋ Add a part", "＋ 添加一部");
    const pasteLabel = copy(
      "Paste a whole multi-part script. IRON RULE: every non-lyric marker MUST be in [ ] — e.g. [Part I — 《Title》], [Verse 1], [Chorus] — or the music engine will SING it.",
      "整段粘贴。铁律:所有非歌词标记必须放方括号 [ ] —— 例如 [Part I — 《标题》]、[Verse 1]、[Chorus],否则音乐引擎会把它当歌词唱出来。"
    );
    const pastePh = copy(
      "[Part I — 《Title》]\n[Verse 1]\n…lyrics…\n[Chorus]\n…lyrics…\n\n[Part II — 《Title》]\n…\n\n(Header like Title:/Genre:/Tempo: is auto-stripped. Each part is used VERBATIM. Splits on [Part]/[Act]/[Scene]/[Episode]/[Chapter] or 第N部/幕/场/集/章.)",
      "[Part I — 《标题》]\n[Verse 1]\n…歌词…\n[Chorus]\n…歌词…\n\n[Part II — 《标题》]\n…\n\n(头部 Title:/Genre:/Tempo: 会自动剥离。每部逐字使用、绝不改动。按 [Part]/[Act]/[Scene]/[Episode]/[Chapter] 或 第N部/幕/场/集/章 切分。)"
    );
    return (
      '<div class="mvp-structure">' +
        '<label>' + escapeHtml(headline) + '</label>' +
        '<div class="mvp-structure-chips">' + chips + '</div>' +
        '<div class="mvp-structure-hint" hidden>' + escapeHtml(hint) + '</div>' +
        '<div class="mvp-multipart-paste-wrap" hidden>' +
          '<label class="mvp-multipart-paste-label">' + escapeHtml(pasteLabel) + '</label>' +
          '<textarea id="mvp-multipart-paste" rows="5" placeholder="' + escapeHtml(pastePh) + '"></textarea>' +
          '<div class="mvp-paste-or">' + escapeHtml(copy("— or fill parts manually —", "— 或在下方逐部手动填 —")) + '</div>' +
        '</div>' +
        '<div id="mvp-parts" class="mvp-parts" hidden></div>' +
        '<button type="button" id="mvp-add-part" class="cta ghost" hidden>' +
          escapeHtml(addLabel) + '</button>' +
      '</div>'
    );
  }

  // Render the per-part editor rows from state.parts into #mvp-parts.
  function renderPartsEditor(panel) {
    const wrap = panel.querySelector("#mvp-parts");
    if (!wrap) return;
    const lang = (globalThis.currentLocale === "zh") ? "zh" : "en";
    const def = structureDef(state.structure);
    const unitZh = { part: "部", scene: "场", episode: "集", chapter: "章" }[def.role] || "部";
    const lyricsPh = copy(
      "Paste your own lyrics / script for this part — leave blank to let AI write",
      "粘贴你为这一部手写的歌词/剧本 — 留空则让 AI 创作"
    );
    let html = "";
    state.parts.forEach(function (p, i) {
      const ordLabel = (lang === "zh")
        ? ("第 " + (i + 1) + " " + unitZh)
        : ((def.en || "Part") + " " + (i + 1));
      const titlePh = (lang === "zh") ? (ordLabel + " 标题") : (ordLabel + " title");
      html +=
        '<div class="mvp-part" data-idx="' + i + '">' +
          '<div class="mvp-part-head">' +
            '<span class="mvp-part-ord">' + escapeHtml(ordLabel) + '</span>' +
            '<button type="button" class="mvp-part-del" data-idx="' + i + '" ' +
              'aria-label="remove">✕</button>' +
          '</div>' +
          '<input type="text" class="mvp-part-title" data-idx="' + i + '" ' +
            'placeholder="' + escapeHtml(titlePh) + '" value="' + escapeHtml(p.title || "") + '">' +
          '<textarea class="mvp-part-lyrics" data-idx="' + i + '" rows="3" ' +
            'placeholder="' + escapeHtml(lyricsPh) + '">' + escapeHtml(p.lyrics || "") + '</textarea>' +
        '</div>';
    });
    wrap.innerHTML = html;
  }

  // Sync the DOM inputs back into state.parts (called before a run).
  function readPartsFromDom(panel) {
    const rows = panel.querySelectorAll("#mvp-parts .mvp-part");
    const out = [];
    rows.forEach(function (row) {
      const t = row.querySelector(".mvp-part-title");
      const l = row.querySelector(".mvp-part-lyrics");
      out.push({
        title: String((t && t.value) || "").trim(),
        lyrics: String((l && l.value) || ""),
      });
    });
    state.parts = out;
    return out;
  }

  function wireStructureControls(panel) {
    const partsWrap = panel.querySelector("#mvp-parts");
    const addBtn = panel.querySelector("#mvp-add-part");
    const hintEl = panel.querySelector(".mvp-structure-hint");
    const lyricsLabel = panel.querySelector('label[for], #mvp-lyrics');
    function applyStructureVisibility() {
      const multi = state.structure !== "single";
      if (partsWrap) partsWrap.hidden = !multi;
      if (addBtn) addBtn.hidden = !multi;
      if (hintEl) hintEl.hidden = !multi;
      const pasteWrap = panel.querySelector(".mvp-multipart-paste-wrap");
      if (pasteWrap) pasteWrap.hidden = !multi;
      // Hide the single-song lyrics box in multi-mode (per-part lyrics take over).
      const singleLyrics = panel.querySelector("#mvp-lyrics");
      if (singleLyrics) {
        singleLyrics.style.display = multi ? "none" : "";
        const lbl = singleLyrics.previousElementSibling;
        if (lbl && lbl.tagName === "LABEL") lbl.style.display = multi ? "none" : "";
      }
    }
    // Structure chip selection.
    panel.querySelectorAll(".mvp-structure-chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        const key = chip.getAttribute("data-structure");
        state.structure = key;
        panel.querySelectorAll(".mvp-structure-chip").forEach(function (c) {
          c.setAttribute("aria-pressed", c === chip ? "true" : "false");
        });
        const def = structureDef(key);
        if (key !== "single") {
          // Seed default empty parts if switching into a multi type fresh.
          if (!state.parts.length || state.parts.length < def.min) {
            state.parts = [];
            for (let i = 0; i < def.defaultCount; i++) state.parts.push({ title: "", lyrics: "" });
          }
          renderPartsEditor(panel);
        }
        applyStructureVisibility();
      });
    });
    // Add a part.
    if (addBtn) {
      addBtn.addEventListener("click", function () {
        readPartsFromDom(panel);
        state.parts.push({ title: "", lyrics: "" });
        renderPartsEditor(panel);
      });
    }
    // Delete a part (event delegation).
    if (partsWrap) {
      partsWrap.addEventListener("click", function (ev) {
        const del = ev.target.closest && ev.target.closest(".mvp-part-del");
        if (!del) return;
        readPartsFromDom(panel);
        const idx = parseInt(del.getAttribute("data-idx"), 10);
        if (Number.isFinite(idx)) state.parts.splice(idx, 1);
        renderPartsEditor(panel);
      });
    }
    applyStructureVisibility();
  }

  // Orchestrate a multi-part work: create the media-less root, then run the
  // pipeline once per part (each committed as a leaf under the root). For
  // big works (>3 parts) only the first 3 are auto-generated; the rest are
  // created as tree placeholders the user generates on demand later.
  // CSSOS_WAVE_990.
  async function runMultiPart() {
    if (state.running) return;
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const def = structureDef(state.structure);
    const rootTitle =
      String(panel.querySelector("#mvp-title")?.value || "").trim() ||
      String(panel.querySelector("#mvp-prompt")?.value || "").trim().split(/\r?\n/)[0] ||
      (copy("Untitled", "未命名作品"));
    const sharedStyle = String(panel.querySelector("#mvp-style")?.value || "").trim();

    // CSSOS_WAVE_991/992 — feed the PROVEN create_work batch engine (tree-build
    // + auto-batch lyrics + lazy backfill + tree-card UI) with the user's own
    // lyrics, VERBATIM. No per-part runAll loop (that reinvented the engine);
    // no LLM touches hand-written lyrics. Two input modes:
    //   (a) paste one whole multi-part blob → backend auto-splits by markers;
    //   (b) fill the per-part cards manually.
    const pasteEl = panel.querySelector("#mvp-multipart-paste");
    const pasteBlob = String((pasteEl && pasteEl.value) || "").trim();
    const payload = {
      title: rootTitle,
      style: sharedStyle || null,
      work_type: state.structure,
    };
    if (pasteBlob) {
      // Paste mode — backend strips the header + splits into ordered parts.
      payload.lyrics_blob = pasteBlob;
    } else {
      readPartsFromDom(panel);
      const parts = state.parts.filter(function (p) { return p; });
      if (parts.length < def.min) {
        if (typeof globalThis.cssosGuidedToast === "function") {
          globalThis.cssosGuidedToast(copy(
            "Paste a multi-part script above, or add at least " + def.min + " parts.",
            "请在上方粘贴整段多部歌词,或至少添加 " + def.min + " 部。"
          ));
        }
        return;
      }
      payload.parts_lyrics = parts.map(function (p) {
        return { title: p.title || "", lyrics: p.lyrics || "" };
      });
    }
    if (state.language) payload.language = state.language;
    if (state.civilization) payload.civilization = state.civilization;
    // CSSOS_WAVE_998 — pass the creator's viewport-aware aspect so server-side
    // create_work generates covers in the right orientation (desktop→ultrawide,
    // phone→full-frame portrait), not always landscape.
    try {
      var _asp = (globalThis.creationState && globalThis.creationState.aspectRatio) || "";
      if (!_asp) {
        var _portrait = (window.matchMedia && window.matchMedia("(orientation: portrait)").matches) ||
          (window.innerHeight > window.innerWidth);
        _asp = _portrait ? "9:19.5" : "2.39:1";
      }
      payload.aspect = _asp;
    } catch (_e) {}

    let runBtn = panel.querySelector("#mvp-run");
    const _origLabel = runBtn ? runBtn.textContent : "";
    state.running = true;
    if (runBtn) { runBtn.disabled = true; runBtn.textContent = copy("Creating…", "正在创建…"); }
    try {
      const resp = await postJson("/api/works/create-multipart", payload);
      const cards = resp && (resp.work_cards || resp.cards);
      const rootId = resp && (resp.root_work_id || resp.rootId);
      if (typeof globalThis.cssosGuidedToast === "function") {
        const n = (resp && resp.count) || (Array.isArray(cards) ? cards.length : parts.length);
        globalThis.cssosGuidedToast(
          copy("Multi-part work created — " + n + " part(s).", "多部作品已创建 —— 共 " + n + " 部。"),
          { actions: [{
            label: copy("Open in Works", "去作品中心查看"),
            onClick: function () {
              try {
                if (typeof globalThis.openPanelByName === "function") globalThis.openPanelByName("works");
                else location.hash = "#works";
              } catch (_e) {}
            }
          }] }
        );
      }
      // Let the works/feed panels know a new tree landed so they refresh.
      try { globalThis.dispatchEvent(new CustomEvent("cssos:work-created", { detail: { rootId: rootId, multipart: true } })); } catch (_e) {}
    } catch (createErr) {
      console.warn("[multi-part] create_work failed", createErr);
      if (typeof globalThis.cssosGuidedToast === "function") {
        globalThis.cssosGuidedToast(copy("Could not create the work — try again.", "创建作品失败,请重试。"));
      }
    } finally {
      state.running = false;
      state._startedAt = 0; // W2169 — 本次结束, 闸门放开
      if (runBtn) { runBtn.disabled = false; runBtn.textContent = _origLabel; }
    }
  }

  // Dispatcher for the Start button: single → runAll, multi → runMultiPart.
  function runCreateDispatch() {
    if (state.structure && state.structure !== "single") return runMultiPart();
    return runAll();
  }

  function renderAspectRatioControls() {
    const presets = globalThis.ASPECT_PRESETS || {};
    const order = globalThis.ASPECT_PRESET_ORDER || Object.keys(presets);
    const currentKey = (globalThis.creationState && globalThis.creationState.aspectRatio) || "16:9";
    const lang = (globalThis.currentLocale === "zh") ? "zh" : "en";
    const headline = copy("Output format", "输出格式");
    const customW = (globalThis.creationState && globalThis.creationState.customWidth) || "";
    const customH = (globalThis.creationState && globalThis.creationState.customHeight) || "";
    const widthPh = copy("Width px", "宽 px");
    const heightPh = copy("Height px", "高 px");
    let chips = "";
    order.forEach(function (key) {
      const p = presets[key];
      if (!p) return;
      const label = (p.label && (p.label[lang] || p.label.en)) || key;
      const pressed = (key === currentKey) ? "true" : "false";
      chips += '<button type="button" class="mvp-aspect-chip" '
        + 'data-ar="' + escapeHtml(key) + '" '
        + 'aria-pressed="' + pressed + '">'
        + escapeHtml(label) + '</button>';
    });
    const customHidden = (currentKey === "custom") ? "" : " hidden";
    return (
      '<label>' + escapeHtml(headline) + '</label>' +
      '<div class="mvp-aspect-row" id="mvp-aspect-row" role="group" aria-label="' + escapeHtml(headline) + '">' +
        chips +
      '</div>' +
      '<div class="mvp-aspect-custom" id="mvp-aspect-custom"' + customHidden + '>' +
        '<input id="mvp-aspect-w" type="number" min="64" max="8192" step="1" '
          + 'placeholder="' + escapeHtml(widthPh) + '" value="' + escapeHtml(String(customW)) + '" />' +
        '<span class="mvp-aspect-x" aria-hidden="true">×</span>' +
        '<input id="mvp-aspect-h" type="number" min="64" max="8192" step="1" '
          + 'placeholder="' + escapeHtml(heightPh) + '" value="' + escapeHtml(String(customH)) + '" />' +
      '</div>' +
      '<div class="mvp-aspect-caption" id="mvp-aspect-caption"></div>'
    );
  }

  function wireAspectRatioControls(panel) {
    const row = panel.querySelector("#mvp-aspect-row");
    const custom = panel.querySelector("#mvp-aspect-custom");
    const caption = panel.querySelector("#mvp-aspect-caption");
    const wIn = panel.querySelector("#mvp-aspect-w");
    const hIn = panel.querySelector("#mvp-aspect-h");
    if (!row || !custom || !caption || !wIn || !hIn) return;

    // CSSOS_PHASE2_MV_PANEL_TIDY 20260505 — Jing
    // "16:9那些按钮全部隐藏，只显示当前选择的规格，再点一下，显示
    //  所有规格". Tap the visible (active) chip to expand the row;
    // picking a different chip auto-collapses. Tapping outside also
    // collapses. CSS hides non-active chips when .is-expanded is
    // absent, so the toggle is purely class-driven.
    if (!row.dataset.cssosCollapseBound) {
      row.dataset.cssosCollapseBound = "1";
      row.addEventListener("click", function (ev) {
        const chip = ev.target.closest(".mvp-aspect-chip");
        if (!chip) {
          // Click on row gutter → toggle expanded state.
          row.classList.toggle("is-expanded");
          return;
        }
        // Was the row collapsed and the user tapped the visible
        // (active) chip? Expand instead of acting on the chip.
        const wasCollapsed = !row.classList.contains("is-expanded");
        if (wasCollapsed && chip.getAttribute("aria-pressed") === "true") {
          row.classList.add("is-expanded");
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }
        // Picking a chip — collapse afterwards.
        setTimeout(function () { row.classList.remove("is-expanded"); }, 0);
      });
      document.addEventListener("pointerdown", function (ev) {
        if (!row.classList.contains("is-expanded")) return;
        if (row.contains(ev.target)) return;
        row.classList.remove("is-expanded");
      }, true);
    }

    function refreshCaption() {
      const spec = (typeof globalThis.resolveCreationAspectRatio === "function")
        ? globalThis.resolveCreationAspectRatio()
        : null;
      if (!spec) { caption.textContent = ""; caption.removeAttribute("data-warn"); return; }
      const dims = spec.width + " × " + spec.height;
      const orientTxt = (globalThis.currentLocale === "zh")
        ? ({ landscape: "横向", portrait: "竖向", square: "方形" }[spec.orientation] || "")
        : spec.orientation;
      const base = dims + " · " + spec.label + (orientTxt ? " · " + orientTxt : "");
      caption.textContent = spec.warning ? base + " ⚠ " + spec.warning : base;
      if (spec.warning) caption.setAttribute("data-warn", "true");
      else caption.removeAttribute("data-warn");
    }

    function applyChange() {
      if (typeof globalThis.applyAspectRatioCssVar === "function") {
        try { globalThis.applyAspectRatioCssVar(); } catch (_e) { /* non-fatal */ }
      }
      refreshCaption();
    }

    row.addEventListener("click", function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest(".mvp-aspect-chip") : null;
      if (!btn || !row.contains(btn)) return;
      const key = btn.getAttribute("data-ar") || "16:9";
      if (globalThis.creationState) globalThis.creationState.aspectRatio = key;
      if (typeof globalThis.markCreationFieldTouched === "function") {
        globalThis.markCreationFieldTouched("aspectRatio");
      }
      // Flip aria-pressed across siblings
      Array.prototype.forEach.call(row.querySelectorAll(".mvp-aspect-chip"), function (el) {
        el.setAttribute("aria-pressed", el === btn ? "true" : "false");
      });
      if (key === "custom") custom.hidden = false;
      else custom.hidden = true;
      applyChange();
    });

    function onCustomInput() {
      const wVal = Number(wIn.value);
      const hVal = Number(hIn.value);
      if (globalThis.creationState) {
        globalThis.creationState.customWidth = Number.isFinite(wVal) && wVal > 0 ? wVal : null;
        globalThis.creationState.customHeight = Number.isFinite(hVal) && hVal > 0 ? hVal : null;
        // CSSOS_WAVE_187 20260516 — Jing: 自定义宽高之前无效.
        // Root cause: resolveCreationAspectRatio only honors
        // customWidth/customHeight when aspectRatio === "custom", but
        // typing into the W/H inputs never flipped the preset key. So
        // values were stored but ignored. Auto-promote to "custom" the
        // moment either input has a usable number, and reflect it in
        // the chip row's aria-pressed state.
        if ((Number.isFinite(wVal) && wVal > 0) || (Number.isFinite(hVal) && hVal > 0)) {
          globalThis.creationState.aspectRatio = "custom";
          try {
            Array.prototype.forEach.call(row.querySelectorAll(".mvp-aspect-chip"), function (el) {
              el.setAttribute("aria-pressed", el.getAttribute("data-ar") === "custom" ? "true" : "false");
            });
          } catch (_) {}
          if (typeof globalThis.markCreationFieldTouched === "function") {
            globalThis.markCreationFieldTouched("aspectRatio");
          }
        }
      }
      if (typeof globalThis.markCreationFieldTouched === "function") {
        globalThis.markCreationFieldTouched("customWidth");
        globalThis.markCreationFieldTouched("customHeight");
      }
      applyChange();
    }
    wIn.addEventListener("input", onCustomInput);
    hIn.addEventListener("input", onCustomInput);
    // Same trigger when the user PASTES a value or leaves the field
    // after stepping it; "input" catches both, but be paranoid.
    wIn.addEventListener("change", onCustomInput);
    hIn.addEventListener("change", onCustomInput);

    // CSSOS_WAVE_190 20260516 — Jing: 用户切换横竖屏，规格必须实时切换.
    // The "9:19.5" device-fit preset reads screen dimensions live, but
    // the panel caption is only refreshed when the user interacts with
    // the chips / inputs. Rotating the phone fires `orientationchange`
    // and `resize` on window — listen for both so the caption (and
    // the --cssos-output-ar CSS var that scales the watch preview)
    // re-resolve immediately. Bail when the user is on a non-device-
    // fit preset to avoid pointless re-renders.
    if (!row.dataset.cssosOrientationBound) {
      row.dataset.cssosOrientationBound = "1";
      const onOrientationChange = function () {
        const key = (globalThis.creationState && globalThis.creationState.aspectRatio) || "";
        const preset = (globalThis.ASPECT_PRESETS || {})[key];
        if (!preset || !preset.isDeviceFit) return;
        applyChange();
      };
      try { window.addEventListener("resize", onOrientationChange, { passive: true }); } catch (_) {}
      try { window.addEventListener("orientationchange", onOrientationChange, { passive: true }); } catch (_) {}
      try {
        // matchMedia('(orientation: landscape)') change is the most
        // reliable signal on iOS Safari, where 'orientationchange'
        // sometimes fires before screen.* updates.
        if (typeof window.matchMedia === "function") {
          const mq = window.matchMedia("(orientation: landscape)");
          if (mq && typeof mq.addEventListener === "function") {
            mq.addEventListener("change", onOrientationChange);
          } else if (mq && typeof mq.addListener === "function") {
            mq.addListener(onOrientationChange);
          }
        }
      } catch (_) {}
    }

    // Initial caption + CSS var push.
    applyChange();
  }

  // CSSOS_WAVE_218 20260517 — Jing: real-dollar pre-flight. Fetches
  // /api/credits/balance and /api/mv/stage-rates and paints a one-line
  // "Up to $X.XX • Balance $Y.YY" banner above the Generate button so
  // a regular user sees the cost BEFORE clicking. Also called after a
  // run finishes so the balance ticks down live.
  async function refreshBillingPreflight(panel) {
    try {
      const el = panel.querySelector("#mvp-billing-preflight");
      if (!el) return;
      const [balR, rateR] = await Promise.all([
        fetch("/api/credits/balance", { credentials: "include" }).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch("/api/mv/stage-rates",  { credentials: "include" }).then(r => r.ok ? r.json() : null).catch(() => null),
      ]);
      if (!balR || !balR.ok) { el.hidden = true; return; }
      const balUsd = balR.balance_usd || ("$" + ((balR.balance_cents || balR.balance || 0) / 100).toFixed(2));
      /* CSSOS_WAVE_1967 20260826 — Jing:「这行提示, 换到真视频, 提示还是 2.43」
       *
       * 两个 bug 叠在一起:
       *  ① upTo 取的是 /api/mv/stage-rates 的 total_ceiling_usd = 各阶段【单次调用】上限之和
       *     (cover 8¢ + lyrics 5¢ + music 80¢ + video 150¢ = $2.43)。
       *     其中 video 的 150¢ 是【一个片段】的上限 —— 而 cinematic 档一部 5 分钟 MV 要调
       *     54 次视频, 真实上限约 $81。把单次上限当整部报价, 差 30 倍。
       *  ② 这个数是【静态常量之和】, 跟用户选了 lite / hybrid / cinematic 毫无关系, 永远不变。
       *
       * 而紧挨着下面那排档位条已经把每档的总价算好了(cssmvTiers.currentTier())。
       * 这里改成优先读【选中档】的真实总价; 档位目录还没到位时才退回阶段上限,
       * 并且明确标注那是"每阶段单次上限", 不再冒充整部报价。 */
      let upTo = null, upToNote = "";
      try {
        const _t = (globalThis.cssmvTiers && globalThis.cssmvTiers.currentTier)
          ? globalThis.cssmvTiers.currentTier() : null;
        const _usd = _t && _t.cost_breakdown && Number(_t.cost_breakdown.total_usd);
        if (_t && isFinite(_usd) && _usd > 0) {
          upTo = "$" + _usd.toFixed(2);
          upToNote = " (" + String(_t.default_label || _t.id || "") + " 档)";
        }
      } catch (_e) {}
      if (!upTo && rateR && rateR.ok) {
        upTo = rateR.total_ceiling_usd;
        upToNote = " (每阶段单次上限; 真视频档会调用多次)";
      }
      el.hidden = false;
      el.style.cssText = "margin:6px 0 2px;font:12px/1.4 system-ui;color:var(--muted,#666);display:flex;gap:10px;align-items:center;flex-wrap:wrap;";
      el.innerHTML =
        // W1967 — 算不出来就【不报价】, 绝不拿写死的 $2.43 冒充真实报价。
        (upTo
          ? '<span>This run will cost up to <strong style="color:var(--text,#222)">' + upTo + '</strong>' + upToNote + ' (you pay only the engines’ actual cost).</span>'
          : '<span>Cost estimate unavailable — pick a tier below to see the price.</span>') +
        '<span>Balance: <strong style="color:var(--text,#222)">' + balUsd + '</strong></span>' +
        '<a href="#" data-mvp-topup="1" style="color:var(--accent,#2a7);text-decoration:underline;">Top up</a>';
      const topup = el.querySelector('[data-mvp-topup="1"]');
      if (topup) topup.addEventListener("click", function (e) {
        e.preventDefault();
        try {
          if (typeof globalThis.openSubscriptionPanel === "function") globalThis.openSubscriptionPanel();
          else if (typeof globalThis.openSettingsPanel === "function") globalThis.openSettingsPanel("subscription");
          else if (typeof globalThis.showToast === "function") globalThis.showToast("Top up in Settings → Subscription.");
        } catch (_) {}
      });
    } catch (_) {}
  }
  globalThis.cssmvRefreshBillingPreflight = refreshBillingPreflight;

  // CSSOS_WAVE_218 — central 402 handler used by stage fetches.
  // Returns true if we showed an insufficient-balance toast and the
  // caller should abort the pipeline cleanly.
  function handleInsufficientBalance(json) {
    if (!json || json.error !== "insufficient_balance") return false;
    const need = json.need_usd || ("$" + ((json.need_cents || 0) / 100).toFixed(2));
    const have = json.balance_usd || ("$" + ((json.balance_cents || 0) / 100).toFixed(2));
    const stage = json.stage || "this stage";
    // CSSOS_WAVE_220A 20260517 — Jing: instead of a red toast that says
    // "go top up manually", show the unified Guided Action Dialog which
    // auto-navigates the user to the Subscription panel after a 10s
    // countdown. The toast is kept as a fallback if the dialog module
    // hasn't loaded yet (early-boot race).
    if (typeof globalThis.cssmvShowGuidedAction === "function") {
      globalThis.cssmvShowGuidedAction({
        icon: "💰",
        title: "Out of balance",
        message:
          "The " + stage + " stage may cost up to " + need +
          ". Your balance is " + have +
          ". Top up to keep generating — opening Subscription in 10 seconds…",
        primaryLabel: "Top up now",
        primaryFn: function () {
          try { globalThis.openSubscriptionPanelModule?.(); } catch (_) {}
        },
        secondaryLabel: "Not now",
        countdownSec: 10,
      });
    } else {
      const msg = "Insufficient balance for " + stage +
        ". Up to " + need + " needed; you have " + have + ". Top up in Settings → Subscription.";
      try { if (typeof globalThis.showToast === "function") globalThis.showToast(msg); } catch (_) {}
    }
    return true;
  }
  globalThis.cssmvHandleInsufficientBalance = handleInsufficientBalance;

  function wire(panel) {
    // CSSOS_WAVE_990 — Start button dispatches single→runAll / multi→runMultiPart.
    panel.querySelector("#mvp-run").addEventListener("click", runCreateDispatch);
    try { wireStructureControls(panel); } catch (_swErr) { /* additive — never block panel */ }
    // CSSOS_TIER_C_MULTILINGUAL C3 20260520 — mount the language-track
    // picker. freeFirst=true: the first checked language is the work's
    // default (free); extras are paid. The selected list (in order) is
    // stashed on state so runAll can forward it to the pipeline. The
    // FIRST selected language overrides the work's default/output lang.
    try {
      var lpEl = panel.querySelector("#mvp-language-picker");
      if (lpEl && typeof globalThis.cssosMountLanguagePicker === "function") {
        state.languagePicker = globalThis.cssosMountLanguagePicker(lpEl, {
          freeFirst: true,
          onChange: function (st) {
            state.selectedLanguages = (st && st.languages) || [];
            // First selected = the original/default language for this work.
            if (state.selectedLanguages.length) {
              state.language = state.selectedLanguages[0];
            }
          },
        });
      }
    } catch (_lpErr) { /* picker is additive — never block the panel */ }
    // CSSOS_WAVE_218 — paint billing preflight on mount.
    try { refreshBillingPreflight(panel); } catch (_) {}
    // CSSOS_PHASE2_CLEAR_INPUTS_AND_STAGES 20260504 — Jing
    // "只清除了上面的输入框，下面的进度条数据也应该都清除吧？为的是让
    //  用户不必刷新整个主界面就可以继续输入新的信息".
    // Wipe the three text inputs AND the six stage cards (cover/lyrics/
    // music/video/subtitles/compose) so the panel returns to a fresh
    // pre-run state. Refuse if a run is in flight — clearing mid-run
    // would orphan the stage state from the still-running pipeline.
    const clearBtn = panel.querySelector("#mvp-clear");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        if (state.running) {
          if (typeof globalThis.showToast === "function") {
            globalThis.showToast(
              "Pipeline is running — please wait for it to finish before clearing."
            );
          }
          return;
        }
        // 1. Wipe inputs
        ["#mvp-prompt", "#mvp-style", "#mvp-lyrics"].forEach(function (sel) {
          const el = panel.querySelector(sel);
          if (el) el.value = "";
        });
        // 2. Reset run-state in memory
        state.title = "";
        state.prompt = "";
        state.style = "";
        state.duration = 0;
        state.altDuration = 0;
        state.coverUrl = "";
        state.audioUrl = "";
        state.altAudioUrl = "";
        state.videoUrl = "";
        state.subtitlesUrl = "";
        state.mvUrl = "";
        state.lyrics = "";
        state.alignedLyrics = null;
        state.shotScripts = null;
        state.sections = null;
        // 3. Reset every stage badge to "idle"
        STAGES.forEach(function (s) { setStage(s.id, "idle", "", 0); });
        // 4. Re-render summary so the cost line clears too
        try { renderSummary(); } catch (_e) {}
        // 5. Reset the watch-panel stage bars (top progress strip)
        try {
          if (typeof globalThis.cssmvStageBarsReset === "function") {
            globalThis.cssmvStageBarsReset();
          }
          if (typeof globalThis.cssmvHideMvArtTitle === "function") {
            globalThis.cssmvHideMvArtTitle();
          }
        } catch (_e) {}
        const promptEl = panel.querySelector("#mvp-prompt");
        if (promptEl) promptEl.focus();
      });
    }
    // CSSOS_PHASE2_SURPRISE_ME 20260504 — fill prompt+style with an
    // LLM-generated (or combinatorial-fallback) seed. Two-layer:
    //   Layer 2: pickLlmSeed() hits POST /api/mv/seed (real LLM call,
    //            truly unbounded). 404 / network → falls through.
    //   Layer 1: pickRandomSeed() composes from civilisation-aware
    //            combinatorial parts (hundreds of millions of unique
    //            combos, festival/season biased).
    const surpriseBtn = panel.querySelector("#mvp-surprise");
    if (surpriseBtn) {
      surpriseBtn.addEventListener("click", async function () {
        const orig = surpriseBtn.textContent;
        surpriseBtn.disabled = true;
        try {
          surpriseBtn.textContent = "…";
          const bank = globalThis.cssmvLocalSeedBank;
          let seed = null;
          if (bank && typeof bank.pickLlmSeed === "function") {
            seed = await bank.pickLlmSeed();
          } else if (bank && typeof bank.pickRandomSeed === "function") {
            seed = bank.pickRandomSeed();
          }
          if (seed && seed.prompt) {
            const promptEl = panel.querySelector("#mvp-prompt");
            const styleEl = panel.querySelector("#mvp-style");
            if (promptEl) promptEl.value = seed.prompt;
            if (styleEl && seed.style) styleEl.value = seed.style;
            // Pulse so the user sees what changed.
            promptEl?.classList.add("mvp-flash");
            styleEl?.classList.add("mvp-flash");
            setTimeout(() => {
              promptEl?.classList.remove("mvp-flash");
              styleEl?.classList.remove("mvp-flash");
            }, 600);
          }
        } finally {
          surpriseBtn.disabled = false;
          surpriseBtn.textContent = orig;
        }
        /* CSSOS_PHASE3_SURPRISE_AUTOSTART 20260507 — Jing
         * "惊喜按钮，点击之后，就不要再让用户点击开始流程按钮，而是直接
         *  触发开始流程按钮". Surprise → seed → immediately fire Start
         * (the same handler #mvp-run uses). */
        try {
          const runBtn = panel.querySelector("#mvp-run");
          if (runBtn && !runBtn.disabled) {
            runBtn.click();
          }
        } catch (_e) { /* best-effort */ }
      });
    }
    // #147: #mvp-save button removed — auto-save runs from compose-done.
    wireAspectRatioControls(panel);
    // CSSOS_PHASE3_INLINE_PICKER 20260507 — gear click opens model
    // dropdown for that stage. Admin → POST /api/admin/engine/default
    // (system-wide); regular user → cookie cssos_<kind>_<provider>_model
    // (personal). The cssosEnginePicker module already handles both
    // — we just delegate to its dropdown opener.
    panel.addEventListener("click", async function (ev) {
      const gear = ev.target?.closest?.("[data-stage-gear]");
      if (!gear) return;
      ev.preventDefault();
      ev.stopPropagation();
      const stageId = gear.getAttribute("data-stage-gear");
      // Resolve current provider/model for this stage from /api/mv/engines
      // catalog cache. cssmvEngines.getSelections() returns the current
      // {engine, version} per stage (default merged with user override).
      const cat = (globalThis.cssmvEngines && typeof globalThis.cssmvEngines.getCatalog === "function")
        ? globalThis.cssmvEngines.getCatalog() : null;
      const stageEntry = cat?.stages?.find?.((x) => x.stage === stageId);
      if (!stageEntry || !Array.isArray(stageEntry.engines) || !stageEntry.engines.length) {
        if (typeof globalThis.showToast === "function") {
          globalThis.showToast(copy("No alternate engines available for this stage", "该 stage 暂无备选引擎"));
        }
        return;
      }
      // Build a tiny inline dropdown anchored to the gear.
      const existing = panel.querySelector(".cssos-stage-pickdown");
      if (existing) existing.remove();
      const dd = document.createElement("div");
      dd.className = "cssos-stage-pickdown";
      const rect = gear.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      dd.style.cssText =
        "position:absolute;z-index:50;" +
        "top:" + (rect.bottom - panelRect.top + 4) + "px;" +
        "left:" + Math.max(8, rect.left - panelRect.left - 80) + "px;" +
        "min-width:220px;padding:6px;border-radius:10px;" +
        "background:rgba(8,18,16,0.96);" +
        "border:1px solid rgba(0,245,160,0.35);" +
        "box-shadow:0 14px 32px rgba(0,0,0,0.55);" +
        "display:flex;flex-direction:column;gap:2px;";
      /* CSSOS_PHASE3_PARAMS_INLINE 20260507 — Jing
       * Move tier params INTO the stage gear dropdown:
       *   cover gear  → cover-count input on top
       *   video gear  → hybrid-mix slider + cinematic-res select on top
       * Then the engine pick list below (separator between). */
      function makeStageParam(html) {
        const wrap = document.createElement("div");
        wrap.style.cssText = "padding:8px 10px;display:flex;flex-direction:column;gap:6px;border-bottom:1px solid rgba(0,245,160,0.18);margin-bottom:4px;";
        wrap.innerHTML = html;
        return wrap;
      }
      if (stageId === "cover") {
        const wrap = makeStageParam(
          '<label style="font:500 10px/1 ui-monospace,monospace;color:rgba(218,255,238,0.65);letter-spacing:.04em;">' +
          escapeHtml(copy("Cover images", "封面图数量")) + '</label>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<input type="number" min="1" max="8" step="1" value="' +
              ((globalThis.localStorage && localStorage.getItem("cssos_mvp_param_cover_count")) || "3") +
              '" id="mvp-stage-cover-count-inline" style="background:rgba(8,18,16,0.55);border:1px solid rgba(0,245,160,0.18);border-radius:6px;padding:4px 8px;color:#daffee;font:600 12px/1 ui-monospace,monospace;width:72px;" />' +
            '<span id="mvp-stage-cover-count-hint" style="font:500 10px/1 ui-monospace,monospace;color:rgba(0,245,160,0.7);">' +
              escapeHtml(copy("max 8 · stays cheaper than Hybrid", "最多 8 张 · 总价低于 Hybrid")) +
            '</span>' +
          '</div>'
        );
        dd.appendChild(wrap);
        const inp = wrap.querySelector("#mvp-stage-cover-count-inline");
        inp.addEventListener("change", function () {
          const v = Math.max(1, Math.min(Number(inp.max || 8), Number(inp.value) || 1));
          inp.value = String(v);
          try { localStorage.setItem("cssos_mvp_param_cover_count", String(v)); } catch (_e) {}
          state.coverCount = v;
        });
      }
      if (stageId === "video") {
        const wrap = makeStageParam(
          '<label style="font:500 10px/1 ui-monospace,monospace;color:rgba(218,255,238,0.65);letter-spacing:.04em;">' +
          escapeHtml(copy("Hybrid mix · real video %", "Hybrid 真视频比例")) + '</label>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<input type="range" min="20" max="80" step="5" value="' +
              ((globalThis.localStorage && localStorage.getItem("cssos_mvp_param_hybrid_mix_pct")) || "30") +
              '" id="mvp-stage-hybrid-mix-inline" style="flex:1 1 auto;accent-color:#00f5a0;" />' +
            '<span id="mvp-stage-hybrid-mix-hint" style="font:600 11px/1 ui-monospace,monospace;color:rgba(0,245,160,0.85);min-width:34px;text-align:right;">30%</span>' +
          '</div>' +
          '<label style="font:500 10px/1 ui-monospace,monospace;color:rgba(218,255,238,0.65);letter-spacing:.04em;margin-top:4px;">' +
          escapeHtml(copy("Cinematic resolution", "影院级分辨率")) + '</label>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<select id="mvp-stage-cinematic-res-inline" style="background:rgba(8,18,16,0.55);border:1px solid rgba(0,245,160,0.18);border-radius:6px;padding:4px 8px;color:#daffee;font:600 12px/1 ui-monospace,monospace;flex:0 0 auto;">' +
              '<option value="720p">720p</option>' +
              '<option value="1080p">1080p</option>' +
              '<option value="4k">4K</option>' +
              '<option value="8k">8K · ' + escapeHtml(copy("preview", "预览")) + '</option>' +
            '</select>' +
            '<span style="font:500 10px/1 ui-monospace,monospace;color:rgba(0,245,160,0.7);">' +
              escapeHtml(copy("Higher = more credits", "越高消耗越多")) +
            '</span>' +
          '</div>'
        );
        dd.appendChild(wrap);
        const slider = wrap.querySelector("#mvp-stage-hybrid-mix-inline");
        const sliderHint = wrap.querySelector("#mvp-stage-hybrid-mix-hint");
        sliderHint.textContent = slider.value + "%";
        slider.addEventListener("input", function () {
          const v = Math.max(20, Math.min(80, Number(slider.value) || 30));
          sliderHint.textContent = v + "%";
          try { localStorage.setItem("cssos_mvp_param_hybrid_mix_pct", String(v)); } catch (_e) {}
          state.hybridMixPct = v;
        });
        const sel = wrap.querySelector("#mvp-stage-cinematic-res-inline");
        try { sel.value = localStorage.getItem("cssos_mvp_param_cinematic_res") || "1080p"; } catch (_e) {}
        sel.addEventListener("change", function () {
          try { localStorage.setItem("cssos_mvp_param_cinematic_res", sel.value); } catch (_e) {}
          state.cinematicRes = sel.value;
        });
      }
      /* CSSOS_PHASE3_DROPDOWN_SORT 20260507 — Jing
       * Default order: time-limited > free > cheap > expensive,
       * with anything OpenAI-branded forced to the bottom regardless
       * of cost. User can toggle to "by usage count" for engines
       * they've picked the most. Usage = local-counter incremented
       * on each click pick (sticks in localStorage). */
      const TIME_LIMITED_ENGINES = new Set([
        "mubert", "kling", "luma", // 30-day / 1-year tokens — burn first
      ]);
      function readUseCount(stage, eng, ver) {
        try { return Number(localStorage.getItem("cssos_engine_count_" + stage + "_" + eng + "_" + ver)) || 0; }
        catch (_e) { return 0; }
      }
      function bumpUseCount(stage, eng, ver) {
        try {
          const k = "cssos_engine_count_" + stage + "_" + eng + "_" + ver;
          localStorage.setItem(k, String(readUseCount(stage, eng, ver) + 1));
        } catch (_e) {}
      }
      function readSortMode() {
        try { return localStorage.getItem("cssos_engine_sort_mode") || "tier"; }
        catch (_e) { return "tier"; }
      }
      function writeSortMode(m) {
        try { localStorage.setItem("cssos_engine_sort_mode", m); } catch (_e) {}
      }
      function priceOf(eng) {
        return Number(eng?.price?.base_price_usd ?? eng?.cost_cents ? Number(eng.cost_cents) / 100 : 0.99);
      }
      function tierRank(eng) {
        const id = String(eng.engine || "").toLowerCase();
        if (id.startsWith("openai")) return 99; // always bottom
        if (TIME_LIMITED_ENGINES.has(id)) return 0; // burn first
        const p = priceOf(eng);
        if (p === 0) return 1;        // free tier
        if (p < 0.05) return 2;       // cheap
        if (p < 0.20) return 3;       // mid
        return 4;                     // expensive
      }
      function sortEngines(list, mode) {
        const arr = [...list];
        if (mode === "usage") {
          arr.sort(function (a, b) {
            const ua = readUseCount(stageId, a.engine || a.id || "", a.version || "");
            const ub = readUseCount(stageId, b.engine || b.id || "", b.version || "");
            if (ub !== ua) return ub - ua;
            return tierRank(a) - tierRank(b);
          });
        } else {
          arr.sort(function (a, b) {
            const ta = tierRank(a), tb = tierRank(b);
            if (ta !== tb) return ta - tb;
            return priceOf(a) - priceOf(b);
          });
        }
        return arr;
      }
      const sortToggle = document.createElement("div");
      sortToggle.style.cssText = "display:flex;justify-content:flex-end;padding:4px 8px 0;gap:8px;";
      const sortLabel = document.createElement("button");
      sortLabel.type = "button";
      sortLabel.style.cssText = "all:unset;cursor:pointer;font:500 9px/1 ui-monospace,monospace;color:rgba(0,245,160,0.7);letter-spacing:.04em;";
      function refreshSortLabel() {
        sortLabel.textContent = readSortMode() === "usage"
          ? copy("sort: ↑ usage", "排序：使用次数")
          : copy("sort: free → paid", "排序：免费→付费");
      }
      refreshSortLabel();
      sortLabel.addEventListener("click", function () {
        writeSortMode(readSortMode() === "usage" ? "tier" : "usage");
        refreshSortLabel();
        // Reorder existing children — strip everything below the sortToggle
        // and re-append in the new order.
        const items = Array.from(dd.querySelectorAll("[data-engine-item]"));
        items.forEach(function (n) { n.remove(); });
        renderEngineItems();
      });
      sortToggle.appendChild(sortLabel);
      dd.appendChild(sortToggle);
      function renderEngineItems() {
        const sorted = sortEngines(stageEntry.engines, readSortMode());
        sorted.forEach(function (eng) { renderOne(eng); });
      }
      function renderOne(eng) {
        const engineId = String(eng.engine || eng.id || eng.name || "?");
        const versionId = String(eng.version || eng.default_version || "default");
        const useCount = readUseCount(stageId, engineId, versionId);
        const item = document.createElement("button");
        item.type = "button";
        item.dataset.engineItem = "1";
        item.style.cssText =
          "all:unset;cursor:pointer;padding:7px 10px;border-radius:6px;" +
          "font:600 12px/1.1 ui-monospace,monospace;color:#daffee;" +
          "display:flex;align-items:center;justify-content:space-between;gap:10px;";
        const left = document.createElement("span");
        left.textContent = engineId + " · " + versionId;
        const right = document.createElement("span");
        right.style.cssText = "font:500 10px/1 ui-monospace,monospace;color:rgba(0,245,160,0.55);min-width:32px;text-align:right;";
        right.textContent = useCount > 0 ? ("× " + useCount) : "";
        item.appendChild(left);
        item.appendChild(right);
        item.addEventListener("mouseenter", function () { item.style.background = "rgba(0,245,160,0.14)"; });
        item.addEventListener("mouseleave", function () { item.style.background = ""; });
        item.addEventListener("click", function () {
          bumpUseCount(stageId, engineId, versionId);
          try {
            if (globalThis.cssmvEngines && typeof globalThis.cssmvEngines.setSelection === "function") {
              globalThis.cssmvEngines.setSelection(stageId, engineId, versionId);
            }
          } catch (_e) {}
          try {
            const isAdmin = String((globalThis.authState?.tier || globalThis.authState?.role || "")).toLowerCase() === "admin";
            if (isAdmin) {
              fetch("/api/admin/engine/default", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ kind: stageId, provider: engineId, model: versionId }),
              }).catch(function () {});
            }
          } catch (_e) {}
          const lbl = panel.querySelector("[data-engine-for='" + stageId + "']");
          if (lbl) lbl.textContent = engineId + "/" + versionId;
          dd.remove();
        });
        dd.appendChild(item);
      }
      renderEngineItems();
      // Skip the legacy un-sorted forEach below.
      const SKIP_LEGACY_RENDER = true;
      if (SKIP_LEGACY_RENDER) {
        const closer2 = function (e) {
          if (!dd.contains(e.target) && e.target !== gear) {
            dd.remove();
            document.removeEventListener("mousedown", closer2, true);
          }
        };
        setTimeout(function () { document.addEventListener("mousedown", closer2, true); }, 0);
        panel.appendChild(dd);
        return;
      }
      // Engine pick list — engines[] is a flat list of {engine, version}
      // pairs from the catalog. Real labels surface as "engine · version".
      stageEntry.engines.forEach(function (eng) {
        const engineId = String(eng.engine || eng.id || eng.name || "?");
        const versionId = String(eng.version || eng.default_version || "default");
        const item = document.createElement("button");
        item.type = "button";
        item.textContent = engineId + " · " + versionId;
        item.style.cssText =
          "all:unset;cursor:pointer;padding:7px 10px;border-radius:6px;" +
          "font:600 12px/1.1 ui-monospace,monospace;color:#daffee;text-align:left;";
        item.addEventListener("mouseenter", function () { item.style.background = "rgba(0,245,160,0.14)"; });
        item.addEventListener("mouseleave", function () { item.style.background = ""; });
        item.addEventListener("click", function () {
          try {
            if (globalThis.cssmvEngines && typeof globalThis.cssmvEngines.setSelection === "function") {
              globalThis.cssmvEngines.setSelection(stageId, engineId, versionId);
            }
          } catch (_e) {}
          try {
            const isAdmin = String((globalThis.authState?.tier || globalThis.authState?.role || "")).toLowerCase() === "admin";
            if (isAdmin) {
              fetch("/api/admin/engine/default", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ kind: stageId, provider: engineId, model: versionId }),
              }).catch(function () {});
            }
          } catch (_e) {}
          const lbl = panel.querySelector("[data-engine-for='" + stageId + "']");
          if (lbl) lbl.textContent = engineId + "/" + versionId;
          dd.remove();
        });
        dd.appendChild(item);
      });
      // Close on outside click.
      const closer = function (e) {
        if (!dd.contains(e.target) && e.target !== gear) {
          dd.remove();
          document.removeEventListener("mousedown", closer, true);
        }
      };
      setTimeout(function () { document.addEventListener("mousedown", closer, true); }, 0);
      panel.appendChild(dd);
    });

    /* CSSOS_PHASE3_PARAMS_INLINE 20260507 — params now live INSIDE the
     * cover/video stage gear dropdowns (see hover ⚙ click handler).
     * Hydrate state from localStorage on mount so runAll() sees them
     * even if user never opens the gear. */
    try {
      state.coverCount = Number(localStorage.getItem("cssos_mvp_param_cover_count")) || 3;
      state.hybridMixPct = Number(localStorage.getItem("cssos_mvp_param_hybrid_mix_pct")) || 30;
      state.cinematicRes = localStorage.getItem("cssos_mvp_param_cinematic_res") || "1080p";
    } catch (_e) {}
    // CSSOS_MV_DAG_WAVE_2_7B_RESUME 20260507 — try restoring an unfinished
    // run for the active person (cinema mode) so a refresh picks up where
    // it left off without forcing the user to re-enter everything.
    try {
      const personId = globalThis.cssmvCurrentPersonId
        || (globalThis.cinemaSt && globalThis.cinemaSt.personId)
        || null;
      const saved = personId ? loadResumeState(personId) : null;
      if (saved) {
        state.runId = saved.runId || state.runId;
        state.mvId = saved.mvId || state.mvId;
        if (saved.prompt && !state.prompt) state.prompt = saved.prompt;
        if (saved.style && !state.style) state.style = saved.style;
        /* CSSOS_WAVE_208 20260516 — Jing: "Du Fu × Yueyang Tower / 西部狂野
         * 妖怪" — DB query reveals 6 different work_ids all titled "西部狂野"
         * generated within 10 minutes for different prompts. Root cause:
         * loadResumeState pre-populates state.title from a localStorage
         * snapshot of the LAST run. The lyrics-LLM applyStageOutput guard
         * `if (output.title && !state.title)` then refuses to overwrite,
         * so the saved title sticks for the entire NEW pipeline run and
         * commits to DB as the new work's title.
         *
         * Fix: only restore saved.title when saved.prompt MATCHES the
         * current prompt (== same job resumed). Different prompt =
         * different work, must NOT inherit title. */
        var promptMatchesSaved =
          String(saved.prompt || "").trim() === String(state.prompt || "").trim();
        if (saved.title && !state.title && promptMatchesSaved) state.title = saved.title;
        /* CSSOS_WAVE_209 — same logic for lyrics. If saved.lyrics is a
         * full 京典-shape body (>=200 chars + section markers), restore
         * only when prompt matches. Otherwise drop — never resurrect a
         * 4-char snippet like "西部狂野" that will fool the LLM-skip
         * check in runLyricsStage. */
        var savedLyricsIsReal =
          String(saved.lyrics || "").trim().length >= 200 &&
          /\[(Verse|Chorus|Bridge|Outro|Intro|Hook)/i.test(saved.lyrics || "");
        if (saved.lyrics && !state.lyrics && promptMatchesSaved && savedLyricsIsReal) {
          state.lyrics = saved.lyrics;
        }
        // CSSOS_WAVE_209 — disabled unguarded restore (see W209 block above).
        // if (saved.lyrics && !state.lyrics) state.lyrics = saved.lyrics;
        if (saved.coverUrl) state.coverUrl = saved.coverUrl;
        if (saved.audioUrl) state.audioUrl = saved.audioUrl;
        if (saved.videoUrl) state.videoUrl = saved.videoUrl;
        if (saved.subtitlesSrt) state.subtitlesSrt = saved.subtitlesSrt;
        if (saved.shotScripts) state.shotScripts = saved.shotScripts;
        if (saved.duration) state.duration = saved.duration;
        if (saved.personId) state.personId = saved.personId;
        state._resumeCompleted = Array.isArray(saved.completedStages) ? saved.completedStages.slice() : [];
        // Mark prior stages as done so the UI reflects restored progress.
        try {
          state._resumeCompleted.forEach(function (sid) {
            if (state.stageState) state.stageState[sid] = "done";
          });
        } catch (_e2) {}
        console.info("%c[mv-pipeline][resume] restored unfinished run for person " + personId,
          "color:#0a8;font-weight:bold");
        // CSSOS_MV_DAG_WAVE_2_7C_RESUME_BANNER 20260507 — broadcast so the
        // cinema/panel UI can show "已恢复 X 阶段进度，继续生成…".
        try {
          window.dispatchEvent(new CustomEvent("cssmv:resume-detected", {
            detail: {
              stages: state._resumeCompleted.slice(),
              personId: personId,
              runId: state.runId || ""
            }
          }));
        } catch (_evtErr) { /* non-fatal */ }
      }
    } catch (_resumeErr) { /* non-fatal */ }
    // CSSOS_PHASE2_MV_PANEL_TIDY 20260505 — Jing
    // "进度条们，全部隐藏，留个按钮显示就行". Stages are hidden by
    // default; tap the summary banner to reveal the per-stage rows.
    try {
      const stages = panel.querySelector(".mvp-stages");
      if (stages && !stages.dataset.cssosCollapseBound) {
        stages.dataset.cssosCollapseBound = "1";
        // Initial summary string — refreshed on every stage update.
        if (!stages.dataset.statusSummary) {
          stages.dataset.statusSummary = "Pipeline · ready";
        }
        stages.addEventListener("click", function (ev) {
          // Only toggle when clicking the banner area, not when
          // clicking a stage row inside.
          if (ev.target.closest(".mvp-stage")) return;
          stages.classList.toggle("is-expanded");
        });
      }
    } catch (_e) { /* non-fatal */ }
    // CSSOS_PHASE2_MV_TIER_LABEL 20260419 — wire the tier cost label. Click
    // or Enter/Space cycles through Lite/Hybrid/Cinematic (v0 picker; the
    // full slider lands in task #47). Refresh once on mount so the label
    // paints the default tier even before cssmv:tiers-ready fires.
    const tierLabel = panel.querySelector("#mvp-tier-label");
    if (tierLabel) {
      tierLabel.addEventListener("click", cycleTier);
      tierLabel.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          cycleTier();
        }
      });
    }
    /* CSSOS_WAVE_1783 20260726 — 三档胶囊的点击。事件委托挂在容器上, 因为胶囊会被
     * renderTierPills() 整体重绘(选中者要移到第一位), 直接绑在按钮上会随重绘丢失。 */
    const tierPills = panel.querySelector("#mvp-tier-pills");
    if (tierPills) {
      tierPills.addEventListener("click", function (ev) {
        const b = ev.target && ev.target.closest ? ev.target.closest("[data-tier]") : null;
        if (!b) return;
        const id = String(b.getAttribute("data-tier") || "").toLowerCase();
        if (!id) return;
        const api = globalThis.cssmvTiers;
        if (!api || typeof api.setTier !== "function") return;
        const prev = String(api.currentTierId ? api.currentTierId() : "hybrid").toLowerCase();
        if (id === prev) return;
        api.setTier(id);
        // Jing:「用户已选择真视频, 马上提醒」—— 选中即弹, 不等点 START。
        if (id === "cinematic") {
          let tier = null;
          try { tier = (api.getTiers() || []).filter((t) => String(t.id).toLowerCase() === "cinematic")[0]; } catch (_e) {}
          const ov = warnCinematic(tier);
          // 记住上一档, "切回上一档"才知道回哪儿。
          if (ov) ov.setAttribute("data-prev", prev === "cinematic" ? "hybrid" : prev);
        }
      });
    }
    refreshTierCostLabel();
    // Kick off the tiers fetch (idempotent — module also warms on load).
    try {
      if (globalThis.cssmvTiers && typeof globalThis.cssmvTiers.fetchCatalog === "function") {
        void globalThis.cssmvTiers.fetchCatalog(false).then(refreshTierCostLabel);
      }
    } catch (_err) { /* ignore */ }
    // P2-62 — click a stage row to resume from that stage. Only fires when
    // the pipeline is idle AND the clicked stage is in an error/idle state
    // (so clicking a "done" or "running" row doesn't silently rerun work).
    panel.addEventListener("click", function (ev) {
      const row = ev.target.closest ? ev.target.closest(".mvp-stage") : null;
      if (!row || !row.dataset || !row.dataset.stage) return;
      if (state.running) return;
      const stageId = row.dataset.stage;
      if (STAGE_ORDER.indexOf(stageId) < 0) return;
      const curState = state.stageState[stageId];
      if (curState !== "error" && curState !== "idle") return;
      runAll({ resumeAt: stageId });
    });
  }

  function refreshStageBadges() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    STAGES.forEach(function (s) {
      const el = panel.querySelector('[data-engine-for="' + s.id + '"]');
      if (!el) return;
      const sel = selectedEngine(s.id);
      if (sel.engine && sel.version) {
        el.textContent = sel.engine + "/" + sel.version;
      } else {
        el.textContent = "";
      }
    });
  }

  // CSSOS_PHASE2_MV_TIER_LABEL 20260419 —
  // Persistent tier-cost label next to the Generate button. Rendered here
  // rather than hardcoded because the tier list + prices are authoritative
  // on the backend (see billing_matrix.rs::mv_tiers) and can be re-tuned by
  // ops via env vars without a frontend redeploy.
  /* CSSOS_WAVE_1783 20260726 — 三档胶囊: 幻灯 / 混合视频 / 真视频。
   * 数据来自 /api/mv/tiers(globalThis.cssmvTiers), 不硬编码 —— 后端改价 UI 自动跟。
   * 中文名按 Jing 的叫法, 英文用后端 label; 每档直接标价, "丰俭由人"要看得见才成立。 */
  const TIER_ZH = { lite: "幻灯", hybrid: "混合视频", cinematic: "真视频" };
  const TIER_ICON = { lite: "🎞️", hybrid: "🎬", cinematic: "🎥" };

  function renderTierPills() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const host = panel.querySelector("#mvp-tier-pills");
    if (!host) return;
    const api = globalThis.cssmvTiers;
    if (!api || typeof api.getTiers !== "function") return;   // 目录还没到, 等 cssmv:tiers-ready
    const tiers = api.getTiers() || [];
    if (!tiers.length) return;
    const currentId = String(api.currentTierId ? api.currentTierId() : "").toLowerCase();

    /* 选中者到第一位 —— 与平台胶囊宪法的 Dock 规则一致(W1782 刚在音乐源那排定的同一条):
     * 选中项当"凸"的锚点岛, 其余凹向它, 整条才读作一条连贯的雕刻带。 */
    const ordered = tiers.slice().sort((a, b) =>
      ((String(a.id).toLowerCase() === currentId ? -1 : 0) -
       (String(b.id).toLowerCase() === currentId ? -1 : 0)));

    host.innerHTML = ordered.map((t) => {
      const id = String(t.id || "").toLowerCase();
      const active = id === currentId;
      const zh = TIER_ZH[id] || t.label || id;
      const label = copy(t.label || id, zh);
      let price = "";
      try {
        const p = t.pricing || {};
        const usd = Number(p.retail_usd != null ? p.retail_usd : (t.cost_breakdown || {}).total_usd || 0);
        if (usd > 0) price = "$" + usd.toFixed(2);
      } catch (_e) { /* 价格读不到就只显示名字, 不阻断渲染 */ }
      return '<button type="button" class="mvp-tier-pill' + (active ? " active" : "") + '"' +
        ' data-pill-key="' + escapeHtml(id) + '" data-tier="' + escapeHtml(id) + '"' +
        ' role="radio" aria-checked="' + (active ? "true" : "false") + '">' +
        '<span class="ic">' + (TIER_ICON[id] || "🎬") + "</span>" +
        "<span>" + escapeHtml(label) + "</span>" +
        (price ? '<span class="pr">' + escapeHtml(price) + "</span>" : "") +
        "</button>";
    }).join("");
  }

  /* Jing:「真视频也要走刹车。用户已选择真视频，马上提醒。」
   * 注意是【选中即提醒】, 不是等点 START 才提醒 —— 让用户在还能改主意的时候就知道代价。
   * Cinematic 每一秒都由 AI 视频模型生成, 参考价 $29.99, 比三部曲还贵。 */
  function warnCinematic(tier) {
    if (document.getElementById("mvp-cinematic-warn")) return;
    let usd = "";
    try {
      const p = (tier && tier.pricing) || {};
      const v = Number(p.retail_usd != null ? p.retail_usd : 0);
      if (v > 0) usd = "$" + v.toFixed(2);
    } catch (_e) {}

    const ov = document.createElement("div");
    ov.id = "mvp-cinematic-warn";
    ov.style.cssText =
      "position:fixed;inset:0;z-index:10096;display:flex;align-items:center;justify-content:center;" +
      "background:rgba(2,10,7,0.72);backdrop-filter:blur(3px);";
    const box = document.createElement("div");
    box.style.cssText =
      "width:min(430px,calc(100vw - 32px));background:linear-gradient(148deg,#07130e,#0d1a14 60%,#020806);" +
      "border:1px solid rgba(255,207,106,0.42);border-radius:18px;padding:20px 22px;color:#eafff6;" +
      "box-shadow:0 20px 60px rgba(2,10,7,0.75);";
    box.innerHTML =
      '<div style="font:700 16px/1.3 inherit;margin-bottom:10px;">🎥  ' +
        escapeHtml(copy("Real video — the expensive one", "真视频 —— 最贵的一档")) + "</div>" +
      '<div style="font:500 13px/1.65 inherit;color:#bfe9d8;margin-bottom:14px;">' +
        escapeHtml(copy(
          "Every second is generated by an AI video model. Highest production value, longest render, and by far the highest cost" +
          (usd ? " (about " + usd + " per run)" : "") + ". You can switch back to Slideshow or Hybrid any time before starting.",
          "每一秒画面都由 AI 视频模型生成。成品最好，但渲染最久、花费也远高于其他两档" +
          (usd ? "（每次约 " + usd + "）" : "") + "。开始之前你随时可以切回幻灯或混合视频。")) + "</div>" +
      '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
        '<button type="button" data-a="back" style="background:transparent;border:1px solid rgba(255,255,255,0.22);' +
          'color:#cfeee0;font:600 13px/1 inherit;padding:10px 16px;border-radius:999px;cursor:pointer;">' +
          escapeHtml(copy("Switch back", "切回上一档")) + "</button>" +
        '<button type="button" data-a="ok" style="background:linear-gradient(135deg,#ffcf6a,#f0a93c);' +
          'color:#2a1a00;border:0;font:700 13px/1 inherit;padding:10px 18px;border-radius:999px;cursor:pointer;">' +
          escapeHtml(copy("Keep real video", "就要真视频")) + "</button>" +
      "</div>";
    box.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest("[data-a]") : null;
      if (!b) return;
      const a = b.getAttribute("data-a");
      ov.remove();
      if (a === "back") {
        // 切回上一档(默认回 hybrid; 若本来就在 hybrid 则回 lite)。
        try {
          const api = globalThis.cssmvTiers;
          const prev = ov.getAttribute("data-prev") || "hybrid";
          if (api && typeof api.setTier === "function") api.setTier(prev);
        } catch (_e) {}
      }
    });
    ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
    ov.appendChild(box);
    document.body.appendChild(ov);
    return ov;
  }

  function refreshTierCostLabel() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    renderTierPills();                     // W1783 — 胶囊与 cost label 同步刷新
    const el = panel.querySelector("#mvp-tier-label");
    if (!el) return;
    const api = globalThis.cssmvTiers;
    if (!api || typeof api.currentTier !== "function") {
      // Module hasn't loaded yet — leave the label blank and retry on the
      // "cssmv:tiers-ready" event fired by app.mv-tiers-catalog.js.
      el.textContent = "";
      el.setAttribute("data-tier-id", "");
      return;
    }
    const tier = api.currentTier();
    if (!tier) {
      el.textContent = "";
      el.setAttribute("data-tier-id", "");
      return;
    }
    const formatted = api.formatCostLabel(tier);
    el.textContent = formatted.text || "";
    if (formatted.title) el.setAttribute("title", formatted.title);
    el.setAttribute("data-tier-id", formatted.tierId || "");
    // Expose the whole breakdown as data- attrs so a future tooltip / modal
    // (the upcoming new-user picker) can read it without re-fetching.
    try {
      const breakdown = tier.cost_breakdown || {};
      const pricing = tier.pricing || {};
      el.setAttribute("data-gen-cost-usd", String(breakdown.total_usd || 0));
      el.setAttribute("data-creator-credit-usd", String(pricing.creator_credit_usd || 0));
      el.setAttribute("data-suggested-buyout-usd", String(pricing.suggested_buyout_usd || 0));
      el.setAttribute("data-suggested-listen-usd", String(pricing.suggested_listen_usd || 0));
      el.setAttribute("data-breakeven-listens", String(pricing.breakeven_listens || 0));
      el.setAttribute("data-ai-video-ratio-pct", String(tier.ai_video_ratio_pct || 0));
    } catch (_err) { /* non-fatal */ }
  }

  // Click the cost label to cycle Lite → Hybrid → Cinematic → Lite. This is
  // a v0 tier picker; the full segment-planner slider lands in task #47.
  // Keyboard access: Enter / Space on the focused label also cycles.
  function cycleTier() {
    const api = globalThis.cssmvTiers;
    if (!api || typeof api.getTiers !== "function") return;
    const tiers = api.getTiers();
    if (!tiers || tiers.length === 0) return;
    const currentId = api.currentTierId();
    let idx = 0;
    for (let i = 0; i < tiers.length; i++) {
      if (String(tiers[i].id || "").toLowerCase() === String(currentId).toLowerCase()) {
        idx = i;
        break;
      }
    }
    const next = tiers[(idx + 1) % tiers.length];
    if (next && next.id) api.setTier(next.id);
  }

  // CSSOS_PHASE2_6STAGE_PASSTHROUGH 20260419 — the Watch panel's border chase
  // now owns 6 arc slots (cover/lyrics/music/video/subtitles/compose), so
  // every pipeline stage id flows through untouched. Previously we collapsed
  // subtitles→video and compose→mv because the old Watch bars only had 5
  // slots; that's no longer the case.
  function watchBarKeyForStage(id) {
    /* CSSOS_WAVE_2137 20260922 — cover 的进度并到 video 那一格。
     * cover 已经不是用户看得见的步骤了(它是 video 的内部第一步: 出定妆照),
     * 而 Watch 面板那圈进度环的格子清单也同步删成 4 个 —— 再把 cover 原样传过去,
     * 它就会去点一个【不存在的格子】, 定妆照那十几秒的进度整段丢失。
     * Jing 在截图里看到的「Cover 56%」就是这条没改干净的证据。 */
    return id === "cover" ? "video" : id;
  }

  // CSSOS_MV_DAG_WAVE_2_7B_RESUME 20260507 — Jing
  // "6流程如果因为某些因素而退出/中断/刷新，请保存进度". Persist key
  // pipeline state to localStorage after each stage so that a refresh
  // before compose finishes can pick up where it left off.
  const RESUME_TTL_MS = 24 * 60 * 60 * 1000;
  function resumeKey(state) {
    if (!state) return "";
    if (state.personId) return "cssos_mvp_resume_person_" + String(state.personId);
    const id = state.runId || state.mvId || state.taskId || "default";
    return "cssos_mvp_resume_" + String(id);
  }
  function persistResumeState(state, justCompletedStage) {
    try {
      const key = resumeKey(state);
      if (!key) return;
      const completed = Array.isArray(state._resumeCompleted)
        ? state._resumeCompleted.slice()
        : [];
      if (justCompletedStage && completed.indexOf(justCompletedStage) < 0) {
        completed.push(justCompletedStage);
      }
      state._resumeCompleted = completed;
      const payload = {
        runId: state.runId || null,
        mvId: state.mvId || null,
        prompt: state.prompt || "",
        style: state.style || "",
        title: state.title || "",
        lyrics: state.lyrics || "",
        coverUrl: state.coverUrl || "",
        audioUrl: state.audioUrl || "",
        videoUrl: state.videoUrl || "",
        subtitlesSrt: state.subtitlesSrt || "",
        shotScripts: state.shotScripts || null,
        duration: state.duration || 0,
        personId: state.personId || null,
        completedStages: completed,
        savedAt: Date.now()
      };
      localStorage.setItem(key, JSON.stringify(payload));
    } catch (_e) { /* non-fatal */ }
  }
  function clearResumeState(state) {
    try {
      const key = resumeKey(state);
      if (key) localStorage.removeItem(key);
      if (state) state._resumeCompleted = [];
    } catch (_e) {}
  }
  function loadResumeState(personId) {
    try {
      const key = personId
        ? "cssos_mvp_resume_person_" + String(personId)
        : null;
      if (!key) return null;
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== "object") return null;
      if (!obj.savedAt || (Date.now() - Number(obj.savedAt)) > RESUME_TTL_MS) {
        try { localStorage.removeItem(key); } catch (_e) {}
        return null;
      }
      const done = Array.isArray(obj.completedStages) ? obj.completedStages : [];
      /* CSSOS_WAVE_2137 20260922 — 判"这一跑已经完成"的标志从 compose 改成 subtitles。
       * compose 节点已删(永不烧录), 它永远不会再出现在 completedStages 里 ——
       * 不改这一行, 断点续跑的存档就【永远不会被清掉】, 用户下次打开面板会被一份
       * 早已跑完的存档一直勾着。subtitles 现在是管线的最后一步。
       * 旧存档里若还留着 compose, 也一并认成完成(兼容改动前存下的那些)。 */
      if (done.indexOf("subtitles") >= 0 || done.indexOf("compose") >= 0) {
        try { localStorage.removeItem(key); } catch (_e) {}
        return null;
      }
      return obj;
    } catch (_e) { return null; }
  }
  try {
    globalThis.cssmvLoadResume = loadResumeState;
    globalThis.cssmvClearResume = clearResumeState;
  } catch (_e) {}

  // CSSOS_MV_DAG_WAVE_2_7B 20260507 — Jing
  // Shared MV-progress block: 5 stage chips + rainbow bar + percentage,
  // listening to `cssos:run_progress`. Used by both the ordinary MV
  // PIPELINE panel and (in the future) cinema mode. Today cinema still
  // owns its own copy in renderCinemaHeroLoading() — see migration TODO.
  function mountMvOverallProgress(host) {
    if (!host) return;
    if (host.dataset && host.dataset.cssosOverallMounted) return;
    if (host.dataset) host.dataset.cssosOverallMounted = "1";
    // CSSOS_WAVE_2021 20260828 — 【5 个胶囊, 不是 6 个】。Jing 第二次指出:
    //   「不要再有 6 胶囊, 上次已经说了, 只有 5 胶囊。为什么? 因为我们不需要把
    //     歌词/字幕/音乐/视频/画面烧录在一起, 都是分开的, compose 已经失去了功能。」
    // 交付物是【可重组的舞台】, 不是一个视频文件 —— 四条轨(歌词/音乐/视频/情绪字幕)
    // 永远分开, 播放端实时合成。所以 Compose 这一阶段本身已经没有意义,
    // 进度条上却还占着 10% 的权重, 让用户等一个不会发生的东西。
    // 权重按原比例摊回其余五个, 重新合到 100 (6+11+33+44+6)。
    // (原 W158 的 6 胶囊版留档于此: lyrics5/cover10/music30/video40/subs5/compose10)
    /* CSSOS_WAVE_2164 20260924 — 【4 个胶囊, 不是 5 个】。Jing 第三次指出 Cover 还在。
     *
     * 为什么 W2137 没治到这里: 那一波只改了面板的阶段行(UI_STAGES), 而这个
     * 「Generating a new MV」覆盖层有它【自己一份写死的 STAGE_META】—— 两套表,
     * 改一套另一套纹丝不动。(W2021 把 6 胶囊改 5 胶囊时踩的是同一个位置。)
     *
     * cover 阶段【仍然在跑】, 它出的是定妆照, 现在是 video 的内部第一步。所以它的
     * 权重 11 全部并进 video(44→55), 而不是摊给其余四个 —— 摊开会让出定妆照的那十几秒
     * 进度条原地不动, 那是假进度。下面的 onProgress 也把 pr.cover 折进 video 那一格。
     * 权重仍合到 100: 6 + 33 + 55 + 6。 */
    const STAGE_META = [
      { id: "lyrics",    weight: 6,  icon: "✍️", label: "Lyrics" },
      { id: "music",     weight: 33, icon: "🎵", label: "Music" },
      { id: "video",     weight: 55, icon: "🎬", label: "Video" },
      { id: "subtitles", weight: 6,  icon: "💬", label: "Subtitles" }
    ];
    host.innerHTML =
      '<div class="cinema-hero-progress" data-mvp-progress>' +
        '<div class="cinema-hero-progress-stages" data-mvp-progress-stages data-pill-bar data-pill-equal data-pill-compact></div>' +
        '<div class="cinema-hero-progress-bar"><div class="cinema-hero-progress-fill" data-mvp-progress-fill></div></div>' +
        '<div class="cinema-hero-progress-pct" data-mvp-progress-pct>0%</div>' +
      '</div>';
    const stagesEl = host.querySelector("[data-mvp-progress-stages]");
    const fillEl = host.querySelector("[data-mvp-progress-fill]");
    const pctEl = host.querySelector("[data-mvp-progress-pct]");
    let lastPcts = { lyrics: 0, music: 0, video: 0, subtitles: 0 };
    const _chipHues = {};
    const _hueFor = function (id) {
      if (_chipHues[id] == null) _chipHues[id] = Math.floor(Math.random() * 360);
      return _chipHues[id];
    };
    const renderChips = function (pcts) {
      if (!stagesEl) return;
      stagesEl.innerHTML = STAGE_META.map(function (s) {
        const p = Math.max(0, Math.min(100, Math.round(pcts[s.id] || 0)));
        const tag = p >= 100 ? "✓" : (p > 0 ? (p + "%") : "…");
        const cls = p >= 100 ? "done" : (p > 0 ? "active" : "pending");
        const styleAttr = (cls === "active")
          ? ' style="--chip-hue:' + _hueFor(s.id) + '"' : '';
        // CSSOS_WAVE_322 — i18n: 英文为唯一真源, 经 loginCopy 交运行时翻译.
        var lbl = (typeof globalThis.loginCopy === "function") ? globalThis.loginCopy(s.label) : s.label;
        return '<span class="cinema-hero-progress-chip ' + cls + '"' + styleAttr + '>' +
          s.icon + " " + lbl + " " + tag + "</span>";
      }).join("");
      /* CSSOS_WAVE_223 — active 居中: 直接计算 scrollLeft, 避免 smooth
       * 在每帧 re-render 时被打断, 也绕过 scroll-snap 在小内容时不生效
       * 的问题. */
      try {
        const a = stagesEl.querySelector(".cinema-hero-progress-chip.active");
        if (a) {
          const target = a.offsetLeft - (stagesEl.clientWidth / 2 - a.offsetWidth / 2);
          stagesEl.scrollLeft = Math.max(0, target);
        }
      } catch (_e) {}
    };
    const compute = function (pcts) {
      let total = 0, denom = 0;
      for (let i = 0; i < STAGE_META.length; i++) {
        const s = STAGE_META[i];
        const p = Math.max(0, Math.min(100, Number(pcts[s.id] || 0)));
        total += (p / 100) * s.weight;
        denom += s.weight;
      }
      return denom ? Math.round((total / denom) * 100) : 0;
    };
    const onProgress = function (ev) {
      try {
        const pr = ev && ev.detail && ev.detail.progress;
        if (!pr) return;
        // CSSOS_WAVE_158 — subtitles is now its own capsule; compose
        // no longer absorbs it. kara is the legacy merged key.
        const composePct = (pr.compose != null) ? pr.compose : (pr.kara || 0);
        /* W2164 — cover 不再占一格胶囊, 但它【仍在跑】(定妆照 = video 的内部第一步)。
         * 折进 video 那一格: 定妆照占前 20%, 真视频占后 80%。不折的话出定妆照的那段
         * 进度条原地不动 —— 假进度比多一格更糟。 */
        var _coverPct = Number(pr.cover || 0);
        var _videoPct = Number(pr.video || 0);
        var _videoMerged = _videoPct > 0 ? (20 + _videoPct * 0.8) : (_coverPct * 0.2);
        lastPcts = {
          lyrics: Number(pr.lyrics || 0),
          music: Number(pr.music || 0),
          video: Math.max(0, Math.min(100, _videoMerged)),
          subtitles: Number(pr.subtitles != null ? pr.subtitles : 0),
          compose: Number(composePct || 0),
        };
        const overall = compute(lastPcts);
        if (fillEl) fillEl.style.width = overall + "%";
        if (pctEl) pctEl.textContent = overall + "%";
        renderChips(lastPcts);
      } catch (_e) {}
    };
    try { window.addEventListener("cssos:run_progress", onProgress); } catch (_e) {}
    renderChips(lastPcts);
  }
  // Expose for cinema migration / external callers.
  try { globalThis.cssmvMountOverallProgress = mountMvOverallProgress; } catch (_e) {}

  function showMvOverallProgress(visible) {
    try {
      const panel = document.getElementById(PANEL_ID);
      const host = panel && panel.querySelector("#mvp-overall-progress");
      if (!host) return;
      host.hidden = !visible;
      if (visible) mountMvOverallProgress(host);
    } catch (_e) {}
  }

  function setStage(id, newState, detail, costCents) {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    state.stageState[id] = newState;
    // Drive Watch panel border chase — 6 slot arcs, one per pipeline stage
    try {
      const barKey = watchBarKeyForStage(id);
      if (newState === "running" && typeof globalThis.cssmvStageBarsSetProgress === "function") {
        globalThis.cssmvStageBarsSetProgress(barKey, 0);
      } else if (newState === "done" && typeof globalThis.cssmvStageBarsSetDone === "function") {
        globalThis.cssmvStageBarsSetDone(barKey);
      }
    } catch (_err) { /* non-fatal */ }
    const dot = panel.querySelector(
      '.mvp-stage[data-stage="' + id + '"] .mvp-stage-dot'
    );
    if (dot) dot.setAttribute("data-state", newState);
    if (detail !== undefined) {
      const el = panel.querySelector('[data-detail-for="' + id + '"]');
      if (el) el.textContent = detail || "";
    }
    if (costCents !== undefined) {
      state.costs[id] = costCents;
      const el = panel.querySelector('[data-cost-for="' + id + '"]');
      if (el) el.textContent = formatUsd(costCents);
    }
    if (newState === "running") startStageProgress(id);
    else if (newState === "done") completeStageProgress(id);
    else if (newState === "error") failStageProgress(id, detail);
    else if (newState === "idle") resetStageProgress(id);
    // CSSOS_MV_DAG_WAVE_2_7B_RESUME — persist on each stage completion
    // so a mid-run refresh can resume. Compose-done clears the key.
    try {
      if (newState === "done") {
        if (id === "compose") clearResumeState(state);
        else persistResumeState(state, id);
      }
    } catch (_e) { /* non-fatal */ }
    renderSummary();
    // CSSOS_PHASE2_NOTIF_PROGRESS_BROADCAST 20260429 #168.6 — Jing
    // "通知面板进度条卡死 — mv-pipeline 状态没 sync 到 notifications panel"
    // Notifications-panel listens to `cssos:run_progress` events that
    // legacy watch-audio-polling used to fire. Now that MV Pipeline owns
    // the run, that path is gated off and no events are dispatched, so
    // the notification card stays frozen at lyrics-only-100%. Emit the
    // SAME shape from mv-pipeline so the notification bars (and Watch
    // title bar via the same listener) live-update from this stage.
    try {
      const stagePct = (sid) => {
        const stState = state.stageState[sid];
        if (stState === "done") return 100;
        const p = state.progress[sid];
        if (p && Number.isFinite(p.pct)) return Math.round(p.pct);
        return 0;
      };
      const cover_p = stagePct("cover");
      const lyrics_p = stagePct("lyrics");
      const music_p = stagePct("music");
      const video_p = stagePct("video");
      const subtitles_p = stagePct("subtitles");
      const compose_p = stagePct("compose");
      const runId = state.runId || state.taskId || `mv-${state.startedAt || Date.now()}`;
      window.dispatchEvent(new CustomEvent("cssos:run_progress", {
        detail: {
          run_id: runId,
          title: String(state.title || "").trim(),
          stage_label: `Cover ${cover_p}% · Lyrics ${lyrics_p}% · Music ${music_p}% · Video ${video_p}% · Subs ${subtitles_p}%`,
          progress: {
            cover: cover_p,
            lyrics: lyrics_p,
            music: music_p,
            video: video_p,
            subtitles: subtitles_p,
            compose: compose_p,
            kara: compose_p,
          },
          source: "mv-pipeline-panel"
        }
      }));
    } catch (_broadcastErr) { /* non-fatal */ }
  }

  function stageDef(id) {
    for (let i = 0; i < STAGES.length; i++) {
      if (STAGES[i].id === id) return STAGES[i];
    }
    return null;
  }

  function startStageProgress(id) {
    const def = stageDef(id);
    if (!def) return;
    stopStageProgress(id);
    state.progress[id] = {
      startedAt: Date.now(),
      etaSecs: Math.max(1, def.etaSecs || 10),
      pct: 0,
      verb: stageVerb(def),
      timer: null,
      finished: false
    };
    showProgress(id, true, "error-state", false);
    tickStageProgress(id);
    state.progress[id].timer = setInterval(function () {
      tickStageProgress(id);
    }, 250);
  }

  function tickStageProgress(id) {
    const p = state.progress[id];
    if (!p || p.finished) return;
    // CSSOS_PHASE2_TITLE_BAR_TICK 20260426 #140 — Jing
    // Every progress tick, kick the Watch panel title rotator so the
    // bar bar text updates in lockstep with the MV Pipeline panel's
    // own progress bar instead of staying frozen.
    try {
      if (typeof globalThis.syncWatchProgressRotatorModule === "function") {
        globalThis.syncWatchProgressRotatorModule();
      }
    } catch (_e) { /* non-fatal */ }
    const tSecs = (Date.now() - p.startedAt) / 1000;
    // CSSOS_PHASE2_PROGRESS_CURVE 20260425 #119 — Jing
    // Old curve hit 95 % asymptote and parked there for the entire
    // long tail of the job, so users saw "95 % then dies" even when
    // the engine was still working. New curve:
    //   • Approach 95 % over `etaSecs` (1 - 1/e ≈ 63 %, then 86 %, …)
    //   • From 95 % onward, creep slowly toward 99.5 % over the next
    //     ~5 × etaSecs so the user can see the bar IS still moving
    //     and the engine isn't stuck. Hard cap at 99.5 % so we don't
    //     jump to 100 % before the response arrives.
    // CSSOS_PHASE2_NO_99_TRAP 20260429 #196 — Jing
    // "无法播放，旧卡在99%". Old asymptote climbed to 99.5% and looked
    // like a hard stall while the engine was still actually busy. Cap
    // visually at 96% so a long-running job clearly reads as "still
    // rendering" rather than "100% done but UI broken". The real jump
    // to 100% only happens when the API actually returns successfully
    // and completeStageProgress sets p.pct = 100 explicitly.
    /* CSSOS_WAVE_2464 20261209 — 【补上 t=eta 处的 34 点跳变】。Jing 同意。
     *
     * 改动只有一个时间常数 EASE_K, 以及第二支的起点从 92 改成 90(= 第一支现在
     * 真正到达的值)。上面 #119 / #196 两段注释描述的意图一个字没变, 这次是让
     * 代码终于做到它自己写的那件事。
     *
     * 原来断在哪:
     *   第一支 92 × (1 − e^(−t/eta)), 在 t = eta 处只到 92 × (1 − 1/e) = 58.2%;
     *   第二支却从 92 起步。于是跨过 t = eta 的那一帧, 进度条【一跳 33.8 个点】。
     *   #119 的注释写的是「Approach 95 % over etaSecs」—— 作者本意就是要在 t=eta
     *   到顶, 指数衰减在一个时间常数里只走 63%, 代码从来没做到。
     *
     * 现在: EASE_K = ln(46) ≈ 3.8286 使第一支在 t = eta 处【自然到 90.0%】
     *   92 × (1 − e^(−3.8286)) = 92 × 0.978261 = 90.000
     * 第二支从 90 起, 用掉的量 6.0(原 4.0)——
     *   **天花板仍然是 96%, 一个点都没动**, 爬升时间常数仍是 5 × eta。
     *   也就是说「平台期」行为逐字不变, 变的只有 t < eta 那一段的形状和接缝。
     *
     * 为什么不是把第二支改成从 58.2 起: 那样长尾会从 58% 爬到 96%, 一个真的
     * 超时作业会显得「才过半」—— #196 要的恰恰相反(「清楚读成 still rendering」)。
     * 接缝要消失, 只能让第一支爬到位, 不能让第二支降下来。
     *
     * 这条曲线由 STAGES 里每一条共用, 但【真正在跑的只有五个阶段】——
     * compose 那条记录自 W2137 起就不在 DAG 里了(铁律「永不烧录·四轨分离」:
     * 歌词/音乐/画面/字幕四条轨永远分开, 播放端实时合成, 没有"合成一个文件"这一步),
     * 它留在 STAGES 里【只是为了不打乱 STAGE_ORDER 的索引】, 见本文件 277 行那段。
     * 当年 #183(music)/ #196(compose)调的是 etaSecs 和 96% 这个顶, 不是这个形状,
     * 所以它们的平台期全部不受影响。 */
    const EASE_K = 3.8286; // = ln(46), 使第一支在 t = eta 处恰好到 90%
    let eased;
    if (tSecs <= p.etaSecs) {
      eased = 92 * (1 - Math.exp(-tSecs * EASE_K / p.etaSecs));
    } else {
      const extraT = tSecs - p.etaSecs;
      // From 90% (第一支的终点) creep slowly toward the same 96% ceiling over 5 × etaSecs.
      eased = 90 + 6.0 * (1 - Math.exp(-extraT / (p.etaSecs * 5)));
    }
    p.pct = Math.min(96, Math.max(p.pct, eased));
    renderProgress(id);
    // Mirror pipeline progress into the Watch panel's 6 border-chase slots.
    try {
      if (typeof globalThis.cssmvStageBarsSetProgress === "function") {
        globalThis.cssmvStageBarsSetProgress(watchBarKeyForStage(id), p.pct);
      }
    } catch (_err) { /* non-fatal */ }
    // CSSOS_PHASE2_NOTIF_PROGRESS_TICK 20260429 #168.6 — Jing
    // Broadcast live progress to notifications panel + Watch title bar
    // (both listen to `cssos:run_progress`). Rate-limited to once per
    // 800 ms so we don't storm the event bus when 6 stages all tick at
    // 250 ms intervals.
    try {
      const NOTIF_THROTTLE_MS = 800;
      const _now = Date.now();
      if (!state.__lastNotifBroadcastAt || (_now - state.__lastNotifBroadcastAt) >= NOTIF_THROTTLE_MS) {
        state.__lastNotifBroadcastAt = _now;
        const stagePct = (sid) => {
          const stState = state.stageState[sid];
          if (stState === "done") return 100;
          const sp = state.progress[sid];
          if (sp && Number.isFinite(sp.pct)) return Math.round(sp.pct);
          return 0;
        };
        const cover_p = stagePct("cover");
        const lyrics_p = stagePct("lyrics");
        const music_p = stagePct("music");
        const video_p = stagePct("video");
        const subtitles_p = stagePct("subtitles");
        const compose_p = stagePct("compose");
        const runId = state.runId || state.taskId || `mv-${state.startedAt || Date.now()}`;
        window.dispatchEvent(new CustomEvent("cssos:run_progress", {
          detail: {
            run_id: runId,
            title: String(state.title || "").trim(),
            stage_label: `Cover ${cover_p}% · Lyrics ${lyrics_p}% · Music ${music_p}% · Video ${video_p}% · Subs ${subtitles_p}%`,
            progress: {
              cover: cover_p,
              lyrics: lyrics_p,
              music: music_p,
              video: video_p,
              subtitles: subtitles_p,
              compose: compose_p,
              kara: compose_p,
            },
            source: "mv-pipeline-tick"
          }
        }));
      }
    } catch (_e) { /* non-fatal */ }
  }

  function completeStageProgress(id) {
    // CSSOS_PHASE2_FORCE_DONE 20260429 #196 — Jing
    // "无法播放，旧卡在99%". Belt-and-suspenders: kill the tick interval,
    // force pct=100, render twice, and broadcast a final progress event
    // so the Watch title bar + notifications panel + border-ring all
    // snap to 100% in lockstep.
    let p = state.progress[id];
    if (!p) {
      // Even if state.progress[id] never got initialized, broadcast the
      // 100% completion so listeners can finalize their UI.
      try {
        const cover_p = id === "cover" ? 100 : (state.stageState.cover === "done" ? 100 : 0);
        const lyrics_p = id === "lyrics" ? 100 : (state.stageState.lyrics === "done" ? 100 : 0);
        const music_p = id === "music" ? 100 : (state.stageState.music === "done" ? 100 : 0);
        const video_p = id === "video" ? 100 : (state.stageState.video === "done" ? 100 : 0);
        const subtitles_p = id === "subtitles" ? 100 : (state.stageState.subtitles === "done" ? 100 : 0);
        const compose_p = id === "compose" ? 100 : (state.stageState.compose === "done" ? 100 : 0);
        window.dispatchEvent(new CustomEvent("cssos:run_progress", {
          detail: {
            run_id: state.runId || state.taskId || "",
            title: state.title || "",
            progress: { cover: cover_p, lyrics: lyrics_p, music: music_p, video: video_p, subtitles: subtitles_p, compose: compose_p, kara: compose_p },
            source: "mv-pipeline-panel-complete"
          }
        }));
      } catch (_e) { /* non-fatal */ }
      showProgress(id, false);
      return;
    }
    stopStageProgress(id);
    p.pct = 100;
    p.finished = true;
    renderProgress(id);
    // Mirror to Watch border-ring immediately so it never lags behind.
    try {
      if (typeof globalThis.cssmvStageBarsSetProgress === "function") {
        globalThis.cssmvStageBarsSetProgress(watchBarKeyForStage(id), 100);
      }
    } catch (_err) { /* non-fatal */ }
    // Broadcast cssos:run_progress with the freshly-100%'d stage so the
    // Watch title bar + notifications card snap up in lockstep.
    try {
      const stagePct = (sid) => {
        const stState = state.stageState[sid];
        if (stState === "done" || sid === id) return 100;
        const sp = state.progress[sid];
        if (sp && Number.isFinite(sp.pct)) return Math.round(sp.pct);
        return 0;
      };
      window.dispatchEvent(new CustomEvent("cssos:run_progress", {
        detail: {
          run_id: state.runId || state.taskId || "",
          title: String(state.title || "").trim(),
          progress: {
            cover: stagePct("cover"),
            lyrics: stagePct("lyrics"),
            music: stagePct("music"),
            video: stagePct("video"),
            subtitles: stagePct("subtitles"),
            compose: stagePct("compose"),
            kara: stagePct("compose"),
          },
          source: "mv-pipeline-panel-complete"
        }
      }));
    } catch (_e) { /* non-fatal */ }
    setTimeout(function () {
      if (state.stageState[id] === "done") showProgress(id, false);
    }, 500);
    // CSSOS_PHASE2_AUTOPLAY_ON_COMPOSE_DONE 20260429 #197 — Jing
    // "API 返回的瞬间，强制 setStage 同步把 timer 杀掉 + bar=100%，
    //  并自动启动 MV 自动播放".
    // Belt-and-suspenders: even if the subsequent autoplay block in
    // the runAll() compose-done path skips for any reason (race,
    // exception, timing), this safety net opens Watch + plays the
    // freshly-rendered MV the moment compose hits 100%.
    if (id === "compose" && state.mvUrl) {
      try {
        const watchPanel = document.getElementById("watch-panel");
        if (watchPanel) {
          if (typeof globalThis.openWatchPreviewShellModule === "function") {
            globalThis.openWatchPreviewShellModule({ fallbackTab: "mv" });
          } else {
            watchPanel.classList.remove("hidden");
            watchPanel.dataset.minimized = "false";
          }
          if (watchPanel.dataset.maximized !== "true") {
            if (typeof globalThis.openAndMaximize === "function") {
              globalThis.openAndMaximize(watchPanel);
            } else if (typeof globalThis.togglePanelMaximize === "function") {
              globalThis.togglePanelMaximize(watchPanel);
            }
          }
        }
        if (typeof globalThis.setWatchVideoFromArtifact === "function") {
          globalThis.setWatchVideoFromArtifact(state.mvUrl, {
            sourceKind: "mv-pipeline-final"
          });
        }
        if (typeof globalThis.activateWatchTab === "function") {
          globalThis.activateWatchTab("mv");
        }
        if (typeof globalThis.attemptWatchVideoPlaybackModule === "function") {
          globalThis.attemptWatchVideoPlaybackModule({
            allowFallback: true,
            maxRetries: 3
          });
        }
        console.info(
          "%c[mv-pipeline][completeStage] compose=100% → Watch open + autoplay",
          "color:#0c0;font-weight:bold"
        );
      } catch (_autoplayErr) {
        console.warn("[mv-pipeline][completeStage] autoplay safety-net failed:", _autoplayErr);
      }
    }
  }

  function failStageProgress(id, errMsg) {
    const p = state.progress[id];
    stopStageProgress(id);
    if (p) {
      p.finished = true;
      renderProgress(id);
    }
    showProgress(id, true, "error-state", true);
    // CSSOS_PERSON_MV_CINEMA_PROGRESS 20260507 — Jing
    // Surface stage-level failures to cinema-mode loading screen so the
    // user gets a "❌ 失败 · 重试" affordance instead of a forever spinner.
    try {
      globalThis.dispatchEvent(new CustomEvent("cssmv:stage-error", {
        detail: { stage: id, message: String(errMsg || "") }
      }));
    } catch (_dispatchErr) {}
  }

  function resetStageProgress(id) {
    stopStageProgress(id);
    state.progress[id] = null;
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const fill = panel.querySelector('[data-progress-fill-for="' + id + '"]');
    if (fill) fill.style.width = "0%";
    const label = panel.querySelector('[data-progress-label-for="' + id + '"]');
    if (label) label.textContent = "";
    showProgress(id, false);
  }

  function stopStageProgress(id) {
    const p = state.progress[id];
    if (p && p.timer) {
      clearInterval(p.timer);
      p.timer = null;
    }
  }

  function renderProgress(id) {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const p = state.progress[id];
    if (!p) return;
    const fill = panel.querySelector('[data-progress-fill-for="' + id + '"]');
    if (fill) fill.style.width = Math.round(p.pct) + "%";
    const label = panel.querySelector('[data-progress-label-for="' + id + '"]');
    if (label) label.textContent = p.verb + "…" + Math.round(p.pct) + "%";
  }

  function showProgress(id, visible, modClass, modOn) {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const el = panel.querySelector('[data-progress-for="' + id + '"]');
    if (!el) return;
    el.classList.toggle("visible", !!visible);
    if (modClass) el.classList.toggle(modClass, !!modOn);
  }

  function renderSummary() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    // CSSOS_WAVE_218 — repaint billing pre-flight whenever the summary
    // changes (after each stage finishes the cost ticks down live).
    try { if (typeof refreshBillingPreflight === "function") refreshBillingPreflight(panel); } catch (_) {}
    const box = panel.querySelector("#mvp-summary");
    if (!box) return;
    const total = Object.values(state.costs).reduce(function (a, b) {
      return a + (b || 0);
    }, 0);
    if (!total && !state.mvUrl) {
      box.innerHTML = "";
      return;
    }
    const costLabel = copy(
      "3rd-party engine cost",
      "第三方引擎成本"
    );
    let html = '<div class="mvp-summary-head">' + escapeHtml(costLabel) + ': <strong>' +
      formatUsd(total) + '</strong></div>';
    // Per-engine breakdown table.
    const rows = STAGES.map(function (s) {
      const eng = state.engines[s.id] || {};
      const cost = state.costs[s.id];
      if (!eng.engine && cost == null) return "";
      const engineLabel = (eng.engine || "") + (eng.version ? "/" + eng.version : "");
      return (
        '<div class="mvp-summary-row">' +
          '<span>' + escapeHtml(stageLabel(s)) + '</span>' +
          '<span>' + escapeHtml(engineLabel) + '</span>' +
          '<span>' + escapeHtml(formatUsd(cost || 0)) + '</span>' +
        '</div>'
      );
    }).filter(Boolean).join("");
    if (rows) {
      html += '<div class="mvp-summary-table">' + rows + '</div>';
    }
    /* CSSOS_WAVE_206 20260516 — Jing: "去掉底部的媒体框". The summary
     * box used to embed a second <video> tag at the bottom of the
     * MV PIPELINE panel — redundant with the cinema-hero playback up
     * top + the watch frame, and shows a stray black bar with a
     * default-styled volume slider after each run. Remove it; the
     * mv-pipeline panel's job ends at the cost summary, playback
     * happens in the watch frame. */
    // (intentionally no <video> element here — see W206 note above) */
    box.innerHTML = html;
    // #147: #mvp-save button removed — no enable/disable toggle needed.
  }

  function formatUsd(cents) {
    if (typeof globalThis.formatUsdFromCents === "function") {
      return globalThis.formatUsdFromCents(cents || 0, "$0.00");
    }
    if (!cents) return "$0.00";
    return "$" + (cents / 100).toFixed(2);
  }

  async function postJson(url, body) {
    // CSSOS_PHASE2_P2_54_POSTJSON_DIAG 20260418 — capture rich diagnostics
    // on failure so the stage card can show the REAL upstream error
    // (Runway/MusicGPT/ffmpeg detail) instead of nginx's generic "Internal
    // Server Error" HTML. We keep the response text verbatim in err.rawBody
    // so the user can copy-paste a full bug report.
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {})
      });
    } catch (netErr) {
      const err = new Error("network error: " + (netErr && netErr.message ? netErr.message : String(netErr)));
      err.status = 0;
      err.url = url;
      err.networkError = true;
      err.requestBody = body || null;
      throw err;
    }
    const text = await res.text();
    let json;
    // CSSOS_PHASE2_MV_KEEPALIVE 20260425 #112 — long-running endpoints
    // now stream a chunked-transfer body where the FIRST bytes are
    // single space heartbeats (used to keep nginx from issuing 504)
    // followed by the real JSON. JSON.parse already tolerates leading
    // whitespace, so a simple parse still works. Trim defensively in
    // case any other byte slipped in.
    const trimmedText = text ? text.replace(/^[\s\x00]+/, "") : text;
    try { json = trimmedText ? JSON.parse(trimmedText) : {}; } catch (_parseErr) { json = null; }
    // Body-level failure: with the keepalive wrapper we always reply
    // HTTP 200 (status is already on the wire when the heartbeat
    // flushed). Successes carry `ok: true`; failures carry
    // `{ok: false, error, detail, status_code}`. Treat body.ok === false
    // as if the HTTP response was non-2xx so the existing error path
    // surfaces a useful message in the stage card.
    const bodyFailed = !!(json && json.ok === false);
    // CSSOS_WAVE_218 — short-circuit insufficient_balance with a clean
    // toast instead of dumping the raw error blob into the stage card.
    if ((res.status === 402 || bodyFailed) && json && json.error === "insufficient_balance") {
      try { if (typeof globalThis.cssmvHandleInsufficientBalance === "function") globalThis.cssmvHandleInsufficientBalance(json); } catch (_) {}
      const err = new Error(json.hint || "Insufficient balance");
      err.status = 402;
      err.body = json;
      err.insufficientBalance = true;
      throw err;
    }
    // CSSOS_WAVE_220A — generation timeout. Detect the hard-timeout
    // marker the W218 fetch wrapper throws and route to the guided
    // dialog with auto-retry on the same URL.
    if (!res.ok && json && /timeout/i.test(String(json.error || json.detail || ""))) {
      const u = String(url || "");
      const stageMatch = u.match(/\/api\/mv\/([a-z]+)/i);
      const stageName = stageMatch ? stageMatch[1] : "this";
      if (typeof globalThis.cssmvShowGenerationTimeout === "function") {
        globalThis.cssmvShowGenerationTimeout({
          stage: stageName,
          retryFn: function () {
            try { postJson(url, body); } catch (_) {}
          },
        });
      }
    }
    if (!res.ok || bodyFailed) {
      // Extract the most useful human-readable message we can find.
      //   rust-api { ok:false, error, detail }     → detail
      //   RFC 7807 { type, title, status, detail } → detail || title
      //   plain HTML 500                           → snippet of raw text
      //   nothing                                  → HTTP <status>
      let msg = null;
      if (json) {
        msg = json.detail || json.error || json.title || null;
      }
      if (!msg && text) {
        // Strip HTML and keep the first 200 chars so the stage card shows
        // something useful even when nginx serves its default 5xx page.
        const snippet = String(text).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
        if (snippet) msg = snippet;
      }
      if (!msg) msg = "HTTP " + res.status;
      const err = new Error(msg);
      // Use the body-level status_code when our keepalive wrapper
      // signaled a failure with a 200 wire status.
      err.status = (json && Number(json.status_code)) || res.status;
      err.url = url;
      err.body = json;
      err.rawBody = text;
      err.requestBody = body || null;
      // Always log the full diagnostic to console so devtools has the record.
      try {
        console.error("[mv-pipeline] HTTP " + res.status + " from " + url, {
          responseJson: json,
          responseText: text && text.length > 800 ? text.slice(0, 800) + "…(truncated)" : text,
          requestBody: body || null
        });
      } catch (_logErr) { /* non-fatal */ }
      throw err;
    }
    return json || {};
  }

  // Merges the user's per-stage engine selection into a request body. Returns
  // a new body — never mutates input.
  function withEngine(stageId, body) {
    const sel = selectedEngine(stageId);
    const out = Object.assign({}, body || {});
    if (sel.engine && !out.engine) out.engine = sel.engine;
    if (sel.version && !out.version) out.version = sel.version;
    return out;
  }

  function recordEngine(stageId, payload) {
    const sel = selectedEngine(stageId);
    state.engines[stageId] = {
      engine: payload?.engine || sel.engine || null,
      version: payload?.version || sel.version || null,
      provider_model: payload?.provider_model || null,
      cost_cents: Number(payload?.cost_cents || 0),
      input_tokens: payload?.input_tokens ?? null,
      output_tokens: payload?.output_tokens ?? null
    };
  }

  // P2-24 Jing 2026-04-18: Promise.race helper so every long-running stage can
  // have a hard frontend ceiling without copy-pasting the setTimeout dance.
  // Error message includes stage id so the failure surface is unambiguous.
  function withTimeout(promise, ms, stageId) {
    let timer = null;
    const timeout = new Promise(function (_resolve, reject) {
      timer = setTimeout(function () {
        const err = new Error(
          (stageId || "stage") + " timeout after " + Math.round(ms / 1000) + "s"
        );
        err.code = "stage_timeout";
        err.stage = stageId || null;
        reject(err);
      }, ms);
    });
    return Promise.race([promise, timeout]).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  // P2-24 Jing 2026-04-18: music-only autoplay fallback.
  //
  // When the video stage (or anything downstream of music) fails, the user
  // has already paid for + received the audio track — the compose MV is a
  // nice-to-have. Switch to the Music tab, snap the progress rotator to 100,
  // and begin playback so the app never "just stops" at 90%.
  //
  // Returns true if we successfully kicked off audio playback, false otherwise.
  function fallbackToMusicOnly(reason) {
    try {
      if (globalThis.engineProgressState && typeof globalThis.engineProgressState === "object") {
        // Snap everything to 100 so the weighted rotator stops cycling
        // "正在渲染视频 90%" and the Watch panel shows a terminal state.
        globalThis.engineProgressState.music = 100;
        globalThis.engineProgressState.video = 100;
        globalThis.engineProgressState.kara  = 100;
      }
      if (typeof globalThis.syncWatchProgressRotatorModule === "function") {
        globalThis.syncWatchProgressRotatorModule();
      }
    } catch (_progErr) { /* non-fatal */ }

    /* CSSOS_WAVE_110C 20260510 — Jing
     * If the user's own music isn't ready, don't return silence
     * (which feels like a horror movie). Fall back to a curated
     * demo song from /assets/examples/. Each call picks randomly
     * so the same fallback isn't always the same track. */
    if (!state.audioUrl) {
      var demos = [
        "/assets/examples/Brothers.Sacred.Song.我替你挡住世界.mp3",
        "/assets/examples/Cai.Wei.采薇.mp3",
      ];
      state.audioUrl = demos[Math.floor(Math.random() * demos.length)];
      try {
        console.warn("[mv-pipeline] no user audio — falling back to demo:", state.audioUrl);
      } catch (_) {}
    }

    try {
      // Make sure the <audio> element has the src loaded. The preload block
      // in the main pipeline sets this already, but if the failure happened
      // before that ran we set it here as a belt-and-suspenders guard.
      const audioEl = document.getElementById("watch-audio-preview");
      if (audioEl) {
        if (audioEl.src !== state.audioUrl) {
          audioEl.src = state.audioUrl;
          audioEl.preload = "auto";
          if (typeof audioEl.load === "function") audioEl.load();
        }
      }

      // Switch to the Music tab — the MV tab has nothing to show.
      if (typeof globalThis.activateWatchTab === "function") {
        globalThis.activateWatchTab("music");
      }

      // Delegate to the shared music-fallback routine if the Watch module
      // exposes one (it handles labels, retries, and the disc animation).
      if (typeof globalThis.fallbackWatchPlaybackToMusicModule === "function") {
        globalThis.fallbackWatchPlaybackToMusicModule(reason || "Playing music fallback");
        return true;
      }

      // Last-resort: play the preview element directly.
      if (audioEl && typeof audioEl.play === "function") {
        audioEl.play().catch(function () { /* autoplay may be blocked on first load */ });
        return true;
      }
    } catch (err) {
      console.warn("[mv-pipeline] music fallback failed:", err);
    }
    return false;
  }
  // Exposed so other modules (watch playback, dock, etc.) can trigger the
  // same fallback without duplicating logic.
  globalThis.cssmvFallbackToMusicOnly = fallbackToMusicOnly;

  // CSSOS_WAVE_833 — 边出边播 (true progressive playback). The moment the music
  // stage finishes — lyrics + cover are already done by stage order, and the
  // cinema view is already rendering the emotion subtitles + cover slideshow —
  // we START PLAYING the song immediately, WITHOUT waiting for the slow video
  // and compose stages. By the time compose finishes, the work may have played
  // a full loop. Compose then hot-swaps the final muxed MV in (compose-done
  // pauses this <audio> first via the data-cssmv-early-play marker so there's
  // no double audio). The <audio> element was unlocked under the create gesture
  // (#159b silent prime), so unmuted play() is granted; if a browser still
  // blocks it we surface a guided tap-to-play cue — never W325's silent flashing
  // covers. Kill switch: set globalThis.CSSMV_EARLY_PLAY = false.
  function cssmvTryEarlyPlay(state) {
    try {
      if (globalThis.CSSMV_EARLY_PLAY === false) return;
      /* W2550 — 创作画面开着时, 声音只归它一家。两边抢着放同一首歌, 就会一边响着
       * 一边弹「Your song is ready — tap to play」(Jing 2026-12-28 录屏)。 */
      if (cinemaLiveActive()) return;
      if (!state || state.__earlyPlayStarted) return;
      if (!state.audioUrl) return;
      const audioEl = document.getElementById("watch-audio-preview");
      if (!audioEl) return;
      // Visual layer: make sure the cover slideshow is running.
      try {
        if (state.coverUrl && typeof globalThis.cssmvStartCoverSlideshow === "function") {
          globalThis.cssmvStartCoverSlideshow({ mv: true, music: true });
        }
      } catch (_s) { /* non-fatal */ }
      if (audioEl.src !== state.audioUrl) {
        audioEl.src = state.audioUrl;
        audioEl.preload = "auto";
        try { audioEl.load(); } catch (_l) {}
      }
      audioEl.muted = false;
      audioEl.volume = 1;
      audioEl.dataset.cssmvEarlyPlay = "1";
      const p = audioEl.play();
      if (p && typeof p.then === "function") {
        p.then(function () {
          state.__earlyPlayStarted = true;
          console.info("%c[mv-pipeline][边出边播] audio playing before compose — video renders in background", "color:#0c8;font-weight:bold");
          try {
            if (typeof globalThis.cssosGuidedToast === "function") {
              globalThis.cssosGuidedToast(copy(
                "▶ Playing now · the full video is still rendering",
                "▶ 已开始播放 · 完整视频仍在后台合成"
              ));
            }
          } catch (_t) {}
        }).catch(function (err) {
          // Autoplay blocked — guided tap-to-play cue, NEVER silent flashing.
          console.warn("[mv-pipeline][早播] autoplay blocked — guided tap cue:", err);
          try {
            if (typeof globalThis.cssosGuidedToast === "function") {
              globalThis.cssosGuidedToast(
                copy("🎵 Your song is ready — tap to play", "🎵 歌曲已就绪 —— 点击即可播放"),
                { actions: [{ label: copy("▶ Play", "▶ 播放"), onClick: function () {
                  try { audioEl.muted = false; audioEl.volume = 1; audioEl.play().catch(function () {}); state.__earlyPlayStarted = true; } catch (_e) {}
                } }] }
              );
            }
          } catch (_t2) {}
        });
      } else {
        state.__earlyPlayStarted = true;
      }
    } catch (e) {
      console.warn("[mv-pipeline][early-play] failed:", e);
    }
  }
  globalThis.cssmvTryEarlyPlay = cssmvTryEarlyPlay;

  // P2-31: syncWatchOutputs
  //
  // Writes the pipeline's current lyrics+title into #watch-lyrics-editor and a
  // structured storyboard into #watch-script-editor. Called idempotently after
  // every milestone stage (lyrics / music / video / subtitles / compose). Fires
  // "input" events so downstream listeners (watch-ui state.lines parser, song
  // seed sync, etc.) pick up the new text.
  //
  // 一切参数化: title prefix format + section separator are pulled from locale
  // helpers so CN/EN presentation differs only at the join layer.
  function syncWatchOutputs() {
    const copyFn = (typeof copy === "function") ? copy : function (en, zh) {
      return (globalThis.currentLocale === "zh") ? zh : en;
    };
    try {
      const lyricsEl = document.getElementById("watch-lyrics-editor");
      if (lyricsEl) {
        const titleLine = state.title
          ? (globalThis.currentLocale === "zh"
              ? "《" + state.title + "》"
              : state.title)
          : "";
        const body = String(state.lyrics || "").trim();
        const merged = titleLine
          ? (body ? titleLine + "\n\n" + body : titleLine)
          : body;
        if (lyricsEl.value !== merged) {
          lyricsEl.value = merged;
          try { lyricsEl.dispatchEvent(new Event("input", { bubbles: true })); } catch (_e) {}
        }
      }
      const scriptEl = document.getElementById("watch-script-editor");
      if (scriptEl) {
        const parts = [];
        if (state.title) {
          parts.push(copyFn("# Title", "# 标题") + ": " + state.title);
        }
        if (state.prompt) {
          parts.push(copyFn("# Prompt", "# 创意提示") + ":\n" + state.prompt);
        }
        if (state.style) {
          parts.push(copyFn("# Style", "# 风格") + ": " + state.style);
        }
        if (state.duration) {
          parts.push(
            copyFn("# Duration (s)", "# 时长（秒）") + ": " + state.duration.toFixed(1)
          );
        }
        if (state.coverUrl) {
          parts.push(copyFn("# Cover", "# 封面") + ": " + state.coverUrl);
        }
        if (state.videoUrl) {
          parts.push(copyFn("# Video", "# 视频") + ": " + state.videoUrl);
        }
        // Build rough storyboard sections from lyrics — split on blank lines.
        // This is a stop-gap until a real LLM-written storyboard exists.
        if (state.lyrics) {
          const sections = String(state.lyrics)
            .split(/\n{2,}/)
            .map(function (s) { return s.trim(); })
            .filter(Boolean);
          const sectionHdr = copyFn("# Storyboard", "# 分镜");
          const sceneLabel = copyFn("Scene", "场景");
          const sceneLines = sections.map(function (sec, i) {
            return sceneLabel + " " + (i + 1) + ":\n" + sec;
          });
          if (sceneLines.length) {
            parts.push(sectionHdr + "\n" + sceneLines.join("\n\n"));
          }
        }
        const merged = parts.join("\n\n");
        if (scriptEl.value !== merged) {
          scriptEl.value = merged;
          try { scriptEl.dispatchEvent(new Event("input", { bubbles: true })); } catch (_e) {}
        }
      }
    } catch (_err) {
      // Non-fatal: editor sync is a UX convenience, not a pipeline requirement.
    }
  }

  // CSSOS_PHASE2_MV_TIER_PICKER_MODAL 20260419 — low-balance check helpers.
  // Returns { needed: true, balanceUsd, neededUsd, tierId } when the user's
  // balance is below 50% of the current tier's creator_credit_usd.
  // Returns { needed: false } when the check passes or can't be performed
  // (missing API, 401/403, malformed response). We default to not prompting
  // on any uncertainty so a flaky /api/billing/status never blocks a run.
  async function shouldPromptLowBalance() {
    const api = globalThis.cssmvTiers;
    if (!api || typeof api.currentTier !== "function") return { needed: false };
    const tier = api.currentTier();
    if (!tier || !tier.pricing) return { needed: false };
    const neededUsd = Number(tier.pricing.creator_credit_usd) || 0;
    if (neededUsd <= 0) return { needed: false };
    let balanceUsd = null;
    try {
      const res = await fetch("/api/billing/status", {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return { needed: false };
      const json = await res.json();
      const data = (json && json.data) || json || {};
      // billing_status in routes.rs emits { balance_cents, ... } — can also
      // sit inside { authenticated: true, data: {...} } depending on the
      // ok()/no_data() wrappers, so we probe both shapes.
      const cents =
        typeof data.balance_cents === "number" ? data.balance_cents :
        (typeof json.balance_cents === "number" ? json.balance_cents : null);
      if (cents == null) return { needed: false };
      balanceUsd = cents / 100;
    } catch (_err) {
      return { needed: false };
    }
    // Threshold — fire the modal when the balance covers less than half
    // of what the current tier will consume. Gives the user a clear choice
    // (switch to Lite, confirm with current, or cancel).
    if (balanceUsd < neededUsd * 0.5) {
      return {
        needed: true,
        balanceUsd,
        neededUsd,
        tierId: String(tier.id || ""),
      };
    }
    return { needed: false };
  }

  // Dispatch the low-balance open event and await the modal's resolved
  // event. Resolves to { picked: boolean, tierId?: string }. Timeout after
  // 60s to avoid leaking a pending run if the modal script is missing.
  function requestLowBalancePrompt(detail) {
    return new Promise(function (resolve) {
      let done = false;
      function cleanup() {
        globalThis.removeEventListener("cssmv:tier-picker-resolved", onResolved);
        clearTimeout(timer);
      }
      function onResolved(ev) {
        if (done) return;
        done = true;
        cleanup();
        const d = (ev && ev.detail) || {};
        resolve({ picked: !!d.picked, tierId: d.tierId || null, reason: d.reason || "" });
      }
      const timer = setTimeout(function () {
        if (done) return;
        done = true;
        cleanup();
        // Timeout: proceed as if user confirmed — prevents hanging forever
        // on a mis-wired environment. Logs a console warning so ops notices.
        console.warn("[mv-pipeline] low-balance prompt timed out — proceeding with current tier");
        resolve({ picked: true, tierId: detail && detail.tierId, reason: "timeout" });
      }, 60_000);
      globalThis.addEventListener("cssmv:tier-picker-resolved", onResolved);
      try {
        globalThis.dispatchEvent(new CustomEvent("cssmv:request-low-balance-prompt", { detail }));
      } catch (err) {
        done = true;
        cleanup();
        resolve({ picked: true, tierId: detail && detail.tierId, reason: "dispatch_failed" });
      }
    });
  }

  async function runAll(opts) {
    if (state.running) return;
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const options = opts || {};
    /* CSSOS_WAVE_2169 20260924 — 并发闸提到【最前面】。
     *
     * 原来唯一的闸是上面那句 `if (state.running) return`, 可 state.running 要到
     * 本函数第 ~940 行才置 true, 中间还隔着一次 await(低余额弹窗)。于是两次进入
     * 都能穿过去, 各自跑一遍歌词阶段 —— 各花一次 LLM 的钱。
     *
     * 实测(服务器日志, 不是推测): 同一秒里两条 [mv-lyrics][SRC], 一条带标题行一条不带;
     * 23:39:19 与 23:52:17 各一对。其中扫空的那条触发了当时「拿提示词当歌词」的兜底,
     * 把 15482 字送进 Suno → 422。
     *
     * 【第二个调用方是谁, 我没查出来】: #mvp-run 只绑一次(ensurePanel 有 if(panel) return),
     * mv-lite.js 没被加载。所以闸装在必经之处, 并把重复触发连栈 warn 出来 ——
     * 下次它再来, 日志里直接有调用栈, 不用再猜。
     *
     * 用时间窗而不是布尔标志: 入口到 state.running=true 之间有十几处提前 return
     * (标题校验、余额取消…), 布尔标志漏清一处就把「开始」按钮永久卡死。
     * 时间窗会自己过期, 最坏等几秒, 绝不会把人锁在外面。
     * 低余额弹窗后的自我重入带 _bypassTierPrompt, 直接放行。 */
    if (!options._bypassTierPrompt) {
      const _now = Date.now();
      const _prev = Number(state._startedAt || 0);
      if (_prev && (_now - _prev) < 8000) {
        try {
          console.warn("[mv-pipeline][W2169] %dms 内重复触发 runAll —— 已拦下。调用栈:",
            _now - _prev, new Error("duplicate runAll").stack);
        } catch (_e) {}
        return;
      }
      state._startedAt = _now;
    }
    // CSSOS_PHASE2_TITLE_VALIDATION 20260430 #207b — Jing
    // (a) Title is REQUIRED for cssOS (Suno itself treats it as optional;
    //     we mandate it because a missing or generic title degrades Suno's
    //     style/voice priors and produced "Verse 1 demo" outputs).
    // (b) Forbid mixed-language with `/` (e.g. "Mount Hermon Oath / 黑门之誓"):
    //     Suno parses the slash as a multi-track separator and downgrades
    //     the arrangement. Single language only.
    // CSSOS_PHASE2_TITLE_VALIDATION_RELAX 20260430 #207d — Jing
    // "好像还没完整修复" — the MV PIPELINE panel uses #mvp-prompt (the
    // textarea actually visible in this panel), not #title-input or
    // #prompt-input from the global creation flow. Reading those IDs
    // returned blank because they're outside this panel's DOM, so even
    // a filled-in PROMPT/THEME box looked empty. Read from the panel's
    // own #mvp-prompt + #mvp-style first, then fall back to the global
    // state and finally the legacy IDs.
    try {
      const panelPromptEl = document.getElementById("mvp-prompt");
      const panelTitleEl = document.getElementById("mvp-title");
      const panelPromptVal = String(panelPromptEl?.value || "").trim();
      const panelTitleVal = String(panelTitleEl?.value || "").trim();
      const titleField = (
        panelTitleVal ||
        String(state.title || "").trim() ||
        String(document.getElementById("title-input")?.value || "").trim()
      );
      let promptSrc = (
        panelPromptVal ||
        String(state.prompt || "").trim() ||
        String(document.getElementById("prompt-input")?.value || "").trim() ||
        String(opts?.seed?.prompt || "").trim() ||
        String(opts?.seed?.transcript || "").trim()
      );
      // CSSOS_PHASE2_ZERO_INPUT_SEED 20260430 #230 — Jing
      // "万能入口们还是没有走新的流程…MV PIPELINE的进度条们都没有走动."
      // Universal entries (logo / dock-play / right-click 一键MV) often
      // arrive with everything blank because the user hasn't typed
      // anything yet. Synthesise a random prompt+style from the local
      // seed bank so runAll always has something to work with — the
      // pipeline will then ask the LLM for a real title + lyrics. This
      // is "缺啥补啥 + 零输入必须随机" implemented at the validation
      // gate. If the seed bank module isn't loaded we fall back to a
      // small inline pool that always lands on a plausible cssOS prompt.
      if (!titleField && !promptSrc) {
        try {
          const bank = globalThis.cssmvLocalSeedBank || globalThis.__cssmvSeedBank;
          let seeded = null;
          if (bank && typeof bank.pickRandomSeed === "function") {
            seeded = bank.pickRandomSeed();
          }
          if (!seeded) {
            // CSSOS_PHASE2_SEED_POOL_EXPANSION 20260504 — Jing
            // "我已经刷到多少次'穿越四季的旅人和一只老怀表'，就我一个人,
            //  就这么短的时间，就可以这样'随机'到第二次".
            // 6-entry pool → birthday paradox: ~50% collision after 4 picks.
            // Expand to 80+ across multiple genres & languages, plus a
            // localStorage no-repeat-recent guard so the last 16 picks
            // are filtered out before we pick again. Combined with a
            // crypto.getRandomValues seed, this makes back-to-back
            // collisions effectively impossible until the user has
            // exhausted ~80 distinct prompts.
            const inlinePool = [
              // English ballads / pop
              { prompt: "a hopeful synth-pop ballad about chasing the dawn", style: "synth-pop, cinematic, warm" },
              { prompt: "a slow piano elegy for an old friend", style: "piano, melancholic, intimate" },
              { prompt: "a cyber-funk anthem for the after-hours crew", style: "synth-funk, retro, groovy" },
              { prompt: "a midnight indie-folk lullaby for restless dreamers", style: "indie-folk, hushed, candlelit" },
              { prompt: "an arena rock anthem about leaving a small town behind", style: "stadium-rock, anthemic, soaring" },
              { prompt: "a dream-pop confessional under flickering streetlights", style: "dream-pop, reverb, twilight" },
              { prompt: "a hip-hop sketch of a barber shop on a rainy Tuesday", style: "boom-bap, jazzy samples, mellow" },
              { prompt: "a country waltz about an unsent letter to mama", style: "country-folk, fingerpicked, sepia" },
              { prompt: "a disco strut about the last call before sunrise", style: "nu-disco, glittering, tight pocket" },
              { prompt: "a punk shout-along about quitting a soul-crushing job", style: "punk-rock, fast, defiant" },
              { prompt: "a lo-fi study-room loop watching snow on a window", style: "lo-fi hip-hop, vinyl crackle, soft" },
              { prompt: "a future-bass love letter from a satellite to its planet", style: "future-bass, glassy, euphoric" },
              { prompt: "a gospel-choir hymn about the long road home", style: "gospel-soul, hammond organ, fervent" },
              { prompt: "an outlaw country tale of a runaway and an old map", style: "outlaw-country, dusty, baritone" },
              { prompt: "an EDM festival bloom about the moment the drop hits", style: "big-room edm, build-and-release, peak-time" },
              { prompt: "a jazz-noir torch song in a smoke-filled lounge", style: "jazz-noir, brushed drums, sultry" },
              { prompt: "a math-rock puzzle about debugging at 3 a.m.", style: "math-rock, polyrhythmic, bright" },
              { prompt: "a trap ode to the grandmother who raised the block", style: "trap-soul, 808s, reverent" },
              { prompt: "a shoegaze sigh through wet train windows", style: "shoegaze, walls of guitar, bittersweet" },
              { prompt: "a synthwave drive across a neon desert highway", style: "synthwave, retro, propulsive" },
              // Chinese (Mandarin) prompts
              { prompt: "夜风穿过霓虹城市,孤身追寻一盏灯", style: "city-pop, dreamy, mid-tempo" },
              { prompt: "穿越四季的旅人与一只老怀表", style: "folk-rock, narrative, warm" },
              { prompt: "梅雨时节的旧巷子,屋檐下两把伞慢慢靠近", style: "中式民谣, 温柔, 雨声" },
              { prompt: "高铁穿过云海,奶奶手心里那粒糖还没化", style: "新民谣, 思乡, 钢琴主导" },
              { prompt: "凌晨四点的便利店,关东煮和一段未发出的语音", style: "都市抒情, 慵懒电音, 自语" },
              { prompt: "故宫红墙下,猫和落叶争一片夕阳", style: "古风新民乐, 笛箫, 闲适" },
              { prompt: "深圳地铁三号线,一首没听完的歌循环了二十分钟", style: "city-pop, 舒缓, 城市夜归" },
              { prompt: "外卖员的电瓶车,载着一整个小区的晚饭", style: "民谣摇滚, 温暖, 真实" },
              { prompt: "毕业那天教学楼前的大樟树,最后一次合影", style: "校园民谣, 木吉他, 回忆" },
              { prompt: "胡同里大爷的鸽哨,飞过新装的玻璃幕墙", style: "新中式电子, 钹与笙, 时空交错" },
              { prompt: "台风夜的阳台,风铃和母亲的电话同频", style: "氛围流行, 钢琴 + 弦乐, 安然" },
              { prompt: "凉山小卖部老板娘的儿子,考上了北京的大学", style: "民族民谣, 山歌, 真挚" },
              { prompt: "上海老洋房里被一条围巾盖住的老唱机", style: "复古爵士, 黑胶质感, 怀旧" },
              { prompt: "敦煌月牙泉边一支被风吹响的羌笛", style: "新世界音乐, 笛与琵琶, 苍茫" },
              { prompt: "高考前最后一节晚自习的窗外烟花", style: "青春流行, 弦乐推升, 奋进" },
              // Cantonese / Hong Kong vibes
              { prompt: "尖沙咀渡轮上一封没寄出的旧情书", style: "粤语 city-pop, 复古, 海风" },
              { prompt: "茶餐厅卡座的菠萝油与一段未说出口的告白", style: "粤语流行, 钢琴 + 萨克斯, 暖意" },
              // Korean
              { prompt: "한적한 해변에서 들리는 첫사랑의 노래", style: "k-ballad, acoustic, tender" },
              { prompt: "서울 지하철 마지막 칸의 늦은 밤 이어폰", style: "k-r&b, mellow, late-night" },
              { prompt: "할머니의 자개장 위에 놓인 오래된 라디오", style: "k-folk, warm strings, nostalgic" },
              // Japanese
              { prompt: "京都の路地裏、桜が散る前の最後の自転車", style: "j-pop, acoustic, 春" },
              { prompt: "新宿の終電に乗り遅れた二人と一缶の缶コーヒー", style: "city-pop, 80s japan, 夜霧" },
              { prompt: "瀬戸内海のフェリーから見えた朝焼け", style: "j-folk, 弦楽四重奏, 静謐" },
              // Spanish / Portuguese
              { prompt: "una bossa nova en una cafetería de Lisboa al atardecer", style: "bossa-nova, nylon guitar, gentle" },
              { prompt: "una cumbia para bailar en la cocina con la abuela", style: "cumbia, accordion, joyful" },
              { prompt: "uma serenata para quem partiu sem dizer adeus", style: "fado, mournful, voice-forward" },
              { prompt: "un reggaetón suave sobre volver a casa después de años", style: "reggaeton-pop, smooth, dembow-lite" },
              // French
              { prompt: "une chanson sur un café fumant et un journal froissé", style: "chanson, accordéon, mélancolique" },
              { prompt: "un slow électronique pour les nuits sur le périph", style: "french-touch, late night, filtered" },
              // Arabic / Middle Eastern
              { prompt: "أغنية عن قهوة الفجر وصوت الأذان البعيد", style: "arabic-soul, oud + qanun, 黎明" },
              { prompt: "a desert caravan ghazal under a thousand stars", style: "world-fusion, oud, ney, hypnotic" },
              // Hindi / Indian
              { prompt: "मॉनसून की पहली बारिश और छत पर पुरानी छतरी", style: "indian-folk-pop, harmonium, monsoon" },
              { prompt: "a Mumbai local-train romance written in raindrops", style: "fusion, sitar + electronics, monsoon" },
              // Genres / moods less language-bound
              { prompt: "a tango about a watch repairman who lost his pocketwatch", style: "neo-tango, bandoneón, dramatic" },
              { prompt: "an Irish folk reel about the lighthouse keeper's daughter", style: "celtic-folk, fiddle, briny" },
              { prompt: "a string quartet meditation on the first cup of morning tea", style: "neo-classical, chamber, contemplative" },
              { prompt: "a metal anthem about the launch of a tiny rocket from a backyard", style: "power-metal, anthemic, soaring" },
              { prompt: "a children's lullaby for a robot learning to dream", style: "lullaby, music-box, tender" },
              { prompt: "a Saturday-morning bossa about pancakes and old vinyl", style: "bossa-pop, lazy, sun-dappled" },
              { prompt: "a campfire singalong about a fox who hated being alone", style: "acoustic-folk, communal, warm" },
              { prompt: "an ambient wash mapping the weather inside an empty mailbox", style: "ambient, drone, hushed" },
              { prompt: "a bluegrass barn-dance about a tractor named Hope", style: "bluegrass, banjo, foot-stomping" },
              { prompt: "a hyperpop diary entry from a cat with WiFi anxiety", style: "hyperpop, glitchy, playful" },
              { prompt: "a soul ballad about the bus driver who knows everyone", style: "neo-soul, hammond, conversational" },
              { prompt: "a klezmer waltz at a wedding where the cake fell", style: "klezmer, clarinet, joyous-chaotic" },
              { prompt: "a trip-hop monologue from a payphone that still works", style: "trip-hop, dusty samples, late-90s" },
              { prompt: "a Hawaiian slack-key tribute to a grandfather's surfboard", style: "hawaiian-folk, slack-key, sun-warm" },
              { prompt: "a pirate sea-shanty about a parrot who went to college", style: "sea-shanty, communal, jaunty" },
              { prompt: "a stadium ballad about the last home game of the season", style: "arena-pop, anthemic, bittersweet" },
              { prompt: "a film-noir score for a detective afraid of cilantro", style: "cinematic-jazz, brushed drums, comic-noir" }
            ];
            // Avoid the last 16 prompts the user has seen on this device.
            const RECENT_KEY = "cssos_seed_recent";
            const MAX_RECENT = 16;
            let recent = [];
            try {
              recent = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
              if (!Array.isArray(recent)) recent = [];
            } catch (_e) { recent = []; }
            const recentSet = new Set(recent);
            const fresh = inlinePool.filter((s) => !recentSet.has(s.prompt));
            const candidates = fresh.length > 0 ? fresh : inlinePool;
            // Use crypto.getRandomValues for a non-Math.random index so
            // back-to-back picks don't share a PRNG seed (mobile Safari
            // re-seeds Math.random per JS context which can produce
            // sequences that feel "sticky").
            let pickIdx = 0;
            if (typeof crypto !== "undefined" && crypto.getRandomValues) {
              const buf = new Uint32Array(1);
              crypto.getRandomValues(buf);
              pickIdx = buf[0] % candidates.length;
            } else {
              pickIdx = Math.floor(Math.random() * candidates.length);
            }
            seeded = candidates[pickIdx];
            // Remember this pick so it's filtered out next time.
            try {
              recent.push(seeded.prompt);
              while (recent.length > MAX_RECENT) recent.shift();
              localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
            } catch (_e) { /* localStorage full or disabled — ignore */ }
            console.info(
              "%c[seed-bank] picked %s/%d (recent-excluded=%d)",
              "color:#0a0", String(seeded.prompt).slice(0, 40) + "…",
              candidates.length, recent.length
            );
          }
          if (seeded?.prompt) {
            promptSrc = String(seeded.prompt).trim();
            // Reflect the synthesized prompt back into the panel so the
            // user sees what we filled in for them.
            const promptEl = document.getElementById("mvp-prompt");
            if (promptEl && !promptEl.value) promptEl.value = promptSrc;
            const styleEl = document.getElementById("mvp-style");
            if (styleEl && !styleEl.value && seeded?.style) {
              styleEl.value = String(seeded.style);
              state.style = String(seeded.style);
            }
            state.prompt = promptSrc;
            console.info("[runAll] synthesized zero-input seed:", seeded);
          }
        } catch (_seedErr) { /* fall through to user-prompt requirement */ }
      }
      const promptHead = promptSrc.split(/\r?\n/)[0].trim();
      // CSSOS_PHASE2_TITLE_EXTRACT 20260504 — Jing
      // "标题，写明是 PROMPT / THEME，也就是提示词或者主题都可以，如果有
      //  明确标题，就不用再提炼标题，可是，这明显是提示词/PROMPT，应该
      //  提炼出一个标题…请不要再把这些 PROMPT 直接当成标题了".
      //
      // The PROMPT/THEME field is for prompts (long instructions) OR
      // titles (short noun phrases). Previously we always used the
      // first line of the prompt as the title — which produced the
      // ridiculous "WATCH · KN是韩国汽车品牌KIA的新LOGO，由于设计得
      // 很古怪，很多人都误以为是KN…" banner. Detect "this is a long
      // instruction, not a title" and extract a short title instead.
      //
      // Strategy: first try cheap heuristics (quoted strings, 以X为题,
      // 关于X, 《X》, the most prominent Latin-letters token). If none
      // match, set state.title to "" so the lyrics-derive step (line
      // ~3225) adopts the LLM-generated title from /api/mv/lyrics
      // response — which is exactly what the design intended.
      const extractTitleFromPrompt = (raw) => {
        const s = String(raw || "").trim();
        if (!s) return "";
        // Short enough to BE a title.
        if ([...s].length <= 24) return s;
        // Quoted strings: "X", 'X', 「X」, 『X』, 《X》
        const quoteRx = /(?:[「『《"'“‘])([^「『《"'“”’》」』]+?)(?:[》」』"'”’])/u;
        const qMatch = s.match(quoteRx);
        if (qMatch && qMatch[1] && [...qMatch[1].trim()].length <= 24) {
          return qMatch[1].trim();
        }
        // Chinese hint: "以X为题" / "关于X的" / "X 之歌"
        const zhTitle = s.match(/以\s*([^，。,?\s]{1,20})\s*为题/) ||
                        s.match(/关于\s*([^，。,?\s]{1,20})\s*的/) ||
                        s.match(/([^，。,?\s]{1,16})\s*之歌/);
        if (zhTitle && zhTitle[1]) return zhTitle[1].trim();
        // CSSOS_PHASE2_NO_ACRONYM_FALLBACK 20260504 — drop the dangerous
        // 2-letter all-caps fallback (was promoting "KN" / "ACT" etc.).
        //
        // CSSOS_PHASE2_NL_PROMPT_TITLE 20260505 — Jing
        // "a trap-soul song about the matchmaker of a small village …
        //  系统随机生成的prompt也要提炼标题". Natural-language seeds
        // (Surprise Me, voice-to-text) typically follow the pattern
        //   "a <genre> song about <subject> who/that/—/at <modifier>"
        // Extract <subject> (the noun phrase right after "about") and
        // tidy it into a title. Capitalise each word, drop trailing
        // articles, cap to ~28 chars / 5 words.
        const titleCase = (str) => str
          .toLowerCase()
          .replace(/\b([a-z])/g, (m) => m.toUpperCase())
          // Lowercase common tiny words mid-phrase: of, the, a, an, in,
          // on, at, and, or, with — but keep them upper-cased at start.
          .replace(/(\s)(Of|The|A|An|In|On|At|And|Or|With|To|For|By|From)\b/g,
                   (_m, p, w) => p + w.toLowerCase())
          .trim();
        const trimSubject = (sub) => {
          let out = String(sub || "").trim();
          // Stop at any clause delimiter that signals "modifier follows".
          out = out.split(/\s+(?:who|that|which|where|when|while|—|–|-)\s+/i)[0].trim();
          // Drop trailing connectors / prepositions.
          out = out.replace(/\s+(of|in|on|at|with|to|for|by|from|and|or)\s*$/i, "");
          // Cap word count to 5 for a tight title.
          const words = out.split(/\s+/).filter(Boolean);
          if (words.length > 5) out = words.slice(0, 5).join(" ");
          // Cap chars at 28.
          if ([...out].length > 28) out = [...out].slice(0, 28).join("").trim();
          return out;
        };
        // Pattern A: "song about <X>" / "ballad about <X>" / "<genre> about <X>"
        const aboutMatch = s.match(/\b(?:song|ballad|tune|track|piece|melody|anthem|chant|hymn|elegy|aria|opus|lullaby|serenade)\s+about\s+(.+?)(?:[.,;:!?]|$)/i)
                       || s.match(/\babout\s+(.+?)(?:[.,;:!?]|$)/i);
        if (aboutMatch && aboutMatch[1]) {
          const sub = trimSubject(aboutMatch[1]);
          if (sub && [...sub].length >= 3) return titleCase(sub);
        }
        // Pattern B: "<X> who/that…" — extract leading noun phrase before relative.
        const relMatch = s.match(/^(?:a|an|the)?\s*(.{4,40}?)\s+(?:who|that|which|where|when)\s+/i);
        if (relMatch && relMatch[1]) {
          const sub = trimSubject(relMatch[1]);
          if (sub && [...sub].length >= 3) return titleCase(sub);
        }
        // First short clause (split on punctuation).
        const firstClause = s.split(/[，。,.?!？！\n;；]/)[0].trim();
        if (firstClause && [...firstClause].length <= 24) return firstClause;
        // Last resort: title-case the first 4 words so we never hand the
        // user the raw prompt as a title.
        const firstWords = s.split(/\s+/).slice(0, 4).join(" ");
        if (firstWords && [...firstWords].length <= 28) return titleCase(firstWords);
        return "";
      };
      // CSSOS_PHASE2_BRACKETED_PROMPT 20260504 — Jing
      // "如果用户输入了 prompt（系统必须智能判断/提炼是长标题，还是
      //  prompt），系统返回提炼后标题，如'KN'，然后旧的 prompt 放在第 2
      //  行 [...] 中括号里".
      //
      // The panel's PROMPT/THEME textarea is now a hybrid widget. Two
      // user-facing forms it can hold:
      //   (a) "<title>\n[<original prompt>]"  — what we rewrite TO once
      //       we've extracted a title from a long prompt.
      //   (b) anything else (single line title OR a fresh long prompt).
      //
      // Re-runs need to recognise form (a) and parse it back into
      // (title=line1, prompt=bracketed-text-without-brackets) without
      // re-bracketing. Detection: line1 short (≤ 24 chars), line2 wrapped
      // in matching [ … ] (allow trailing whitespace).
      let parsedTitleFromBracketForm = "";
      let parsedPromptFromBracketForm = "";
      try {
        const lines = String(panelPromptVal || "").split(/\r?\n/);
        if (lines.length >= 2) {
          const firstLine = lines[0].trim();
          const rest = lines.slice(1).join("\n").trim();
          const bracketRx = /^\[\s*([\s\S]+?)\s*\]\s*$/;
          const bm = rest.match(bracketRx);
          if (firstLine && [...firstLine].length <= 24 && bm && bm[1]) {
            parsedTitleFromBracketForm = firstLine;
            parsedPromptFromBracketForm = bm[1].trim();
          }
        }
      } catch (_e) { /* */ }

      const promptForExtraction = parsedPromptFromBracketForm || promptHead;
      const heuristicTitle =
        titleField ||
        parsedTitleFromBracketForm ||
        extractTitleFromPrompt(promptForExtraction);
      const titleRaw = heuristicTitle;
      if (!titleRaw && !promptForExtraction) {
        if (typeof globalThis.showToast === "function") {
          globalThis.showToast(
            "Please give your song a title (title field) or a prompt — both are empty."
          );
        }
        try {
          (document.getElementById("mvp-prompt") ||
            document.getElementById("title-input") ||
            document.getElementById("prompt-input"))?.focus();
        } catch (_e) {}
        return;
      }
      // If we DID extract a heuristic title, use it. Otherwise leave
      // state.title empty so the derive-from-lyrics step (line ~3225)
      // adopts the LLM-generated title once /api/mv/lyrics returns.
      if (!titleField) {
        state.title = heuristicTitle || "";
      }
      // The actual prompt text downstream stages should see — strips
      // the bracket wrapper if we parsed form (a); otherwise the raw
      // panel prompt.
      const actualPromptText = parsedPromptFromBracketForm || panelPromptVal;
      if (actualPromptText && state.prompt !== actualPromptText) {
        state.prompt = actualPromptText;
      }
      // Rewrite the mvp-prompt textarea into the "title\n[prompt]" form
      // so the user sees what was extracted vs what was kept as context.
      // Skip when:
      //   • already in bracket form (don't double-bracket)
      //   • no extraction happened (prompt IS a short title)
      //   • user typed an explicit titleField (which won the title slot)
      try {
        const promptEl = document.getElementById("mvp-prompt");
        if (
          promptEl &&
          heuristicTitle &&
          !parsedTitleFromBracketForm &&
          !titleField &&
          actualPromptText &&
          actualPromptText !== heuristicTitle
        ) {
          const formatted = `${heuristicTitle}\n[${actualPromptText}]`;
          promptEl.value = formatted;
          promptEl.classList.add("mvp-flash");
          setTimeout(() => promptEl.classList.remove("mvp-flash"), 600);
        }
      } catch (_e) { /* non-fatal — pipeline still runs */ }
      // CSSOS_PHASE2_TITLE_EXTRACT 20260504 — when we deliberately leave
      // titleRaw empty (long prompt → LLM derives the real title), skip
      // the slash/length/emoji validations. They'll be re-applied to the
      // LLM-generated title in the derive-resp adoption step (line ~3225).
      if (!titleRaw) { /* skip validation; LLM will fill in */ }
      else {
      // CSSOS_PHASE2_DROP_SLASH_GATE 20260504 — Jing
      // "Suno 是可以接受带 / 等特殊字符的多语言标题的，特殊字符，Suno
      //  也会智能过滤（甚至一些敏感字符）。所以，请取消我们狗拿耗子多
      //  管闲事的多语言特殊字符的拦截提示".
      // Removed the over-eager "mixed-language with slash" gate that
      // refused titles like "Mount Hermon Oath / 黑门之誓". Suno
      // handles them fine on its end; trust the upstream.
      // CSSOS_PHASE2_TITLE_LENGTH_EMOJI 20260430 #218 — Jing
      // Suno's `title` field tolerates ~80 chars; longer titles get
      // truncated mid-word and confuse the style hint. Emojis (especially
      // ZWJ sequences like 👨‍👩‍👧) and certain combining marks make Suno's
      // tokenizer emit garbled phonetic guesses ("eee em ojee").
      // Cap to 80 chars and reject standalone emoji-only titles. Allow
      // mixed text+emoji but warn so the user knows what's happening.
      const titleCharCount = [...titleRaw].length;
      if (titleCharCount > 80) {
        if (typeof globalThis.showToast === "function") {
          globalThis.showToast(
            `Title is ${titleCharCount} chars — Suno truncates at ~80. Please shorten before generating.`
          );
        }
        try { (document.getElementById("title-input") || document.getElementById("prompt-input"))?.focus(); } catch (_e) {}
        return;
      }
      // Strict-emoji detection: pictographic codepoints + variation selectors.
      const emojiRx = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;
      const stripped = titleRaw.replace(new RegExp(emojiRx.source, "gu"), "").trim();
      if (!stripped) {
        if (typeof globalThis.showToast === "function") {
          globalThis.showToast(
            "Title is emoji-only — Suno can't pronounce emoji. Please add at least one word."
          );
        }
        try { (document.getElementById("title-input") || document.getElementById("prompt-input"))?.focus(); } catch (_e) {}
        return;
      }
      } // close: else (titleRaw non-empty validation block)
    } catch (_e) { /* validation best-effort */ }
    // CSSOS_PHASE2_KILL_STALE_HARD 20260429 #168.3 + 20260504 — Jing
    // "stale audio kill 不彻底（旧恐怖音效还能播完 5 分钟）— 改 destroy
    //  + recreate audio element + cache-bust src 时间戳"
    //
    // 2026-05-04 update: "MV PIPELINE 走流程的时候，正在播放的媒体是
    //  否可以不用暂停？等新的媒体输出完毕，直接替换正在播放的媒体，
    //  全新播放？" — keep currently-playing media flowing through the
    //  whole pipeline; only swap when new compose-done lands. The
    //  hard-kill stays in place for STALE / FAILED runs (those are the
    //  reason this block was added — old horror audio from a crashed
    //  run would otherwise loop for 5 minutes).
    //
    // Decision rule: if the currently-playing element carries
    // `dataset.cssmvSafeStream = "1"` (set by compose-done after a
    // successful previous run, see line ~4741) AND it's actively
    // playing (not paused, not ended), we DON'T kill it. Otherwise
    // (no marker = unknown provenance, or already paused = nothing
    // to preserve) we run the legacy hard-kill.
    try {
      const SILENT_DATAURI = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
      const audioEl = document.getElementById("watch-audio-preview");
      const videoEl = document.getElementById("watch-video");
      const isSafeStream = (el) =>
        !!el &&
        el.dataset &&
        el.dataset.cssmvSafeStream === "1" &&
        !el.paused &&
        !el.ended &&
        Number(el.currentTime || 0) > 0;
      const audioSafe = isSafeStream(audioEl);
      const videoSafe = isSafeStream(videoEl);
      if (audioEl && !audioSafe) {
        try { audioEl.pause(); } catch (_e) {}
        try { audioEl.muted = true; } catch (_e) {}
        try { audioEl.volume = 0; } catch (_e) {}
        try { audioEl.srcObject = null; } catch (_e) {}
        try { audioEl.src = SILENT_DATAURI; audioEl.load && audioEl.load(); } catch (_e) {}
        try { audioEl.removeAttribute("src"); audioEl.load && audioEl.load(); } catch (_e) {}
        try { audioEl.volume = 1; } catch (_e) {}
      }
      if (videoEl && !videoSafe) {
        try { videoEl.pause(); } catch (_e) {}
        try { videoEl.muted = true; } catch (_e) {}
        try { videoEl.srcObject = null; } catch (_e) {}
        try { videoEl.src = SILENT_DATAURI; videoEl.load && videoEl.load(); } catch (_e) {}
        try { videoEl.removeAttribute("src"); videoEl.load && videoEl.load(); } catch (_e) {}
        try { videoEl.loop = false; videoEl.removeAttribute("loop"); } catch (_e) {}
      }
      // Other rogue <audio>: still safe to neutralise (none of them
      // should be a "safe stream" — the watch panel owns playback).
      document.querySelectorAll("audio").forEach((el) => {
        if (el.id === "watch-audio-preview") return;
        if (el.id === "mic-capture-audio") return;
        // CSSOS_WAVE_1446s 20260627 — Jing「第一部播一半被第二部输出打断」根因: 影院的【预览
        // 音乐】用 <audio data-cinema-audio>(无 id), 不在豁免名单 → 后一部 runAll 启动时这个单音频
        // 裁判把它 pause+muted → 正在播的前一部音乐被掐, 用户空等。修: 豁免 data-cinema-audio ——
        // 它是影院当前正在播的预览音乐, 合法占用音频, 不该被生成动作打断。后一部生成完自己接管时
        // (hero startMusic)才换源, 那是有意切换, 不是这里乱掐。
        if (el.hasAttribute && el.hasAttribute("data-cinema-audio")) return;
        try { el.pause(); } catch (_e) {}
        try { el.muted = true; } catch (_e) {}
      });
      // Reset MediaSession only when we actually killed our own stream;
      // if we preserved playback the metadata should stay too.
      if (!audioSafe && !videoSafe) {
        try {
          if (navigator.mediaSession) {
            navigator.mediaSession.playbackState = "none";
            navigator.mediaSession.metadata = null;
          }
        } catch (_msErr) { /* non-fatal */ }
      }
      console.info(
        "%c[mv-pipeline][kill-stale-hard] audioSafe=%s videoSafe=%s — %s",
        "color:#a40;font-weight:bold",
        audioSafe, videoSafe,
        (audioSafe || videoSafe) ? "PRESERVED current playback (will hot-swap on compose-done)" : "killed all"
      );
    } catch (_killErr) { /* non-fatal */ }
    // CSSOS_PHASE2_AUDIO_CONTEXT_PRIME 20260428 #168.2 — Jing
    // "真零点击 unmuted autoplay — 当前 silent dataURI prime 不可靠，
    //  改 AudioContext.resume()，当前必须点击等再一次操作才播放有声音
    //  的媒体，必须改进，点击-直达MV自动播放。"
    //
    // The silent-mp3-dataURI prime worked on Chrome but Safari requires
    // a real AudioContext.resume() inside the user-gesture stack. Once
    // any AudioContext is resumed under user activation, ALL subsequent
    // `<video>.play()` and `<audio>.play()` calls in this tab session
    // are granted unmuted autoplay — no second click needed.
    try {
      if (!globalThis.__cssmvAudioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) {
          globalThis.__cssmvAudioCtx = new Ctx();
        }
      }
      const ctx = globalThis.__cssmvAudioCtx;
      if (ctx && ctx.state === "suspended" && typeof ctx.resume === "function") {
        ctx.resume()
          .then(() => {
            console.info(
              "%c[mv-pipeline][audio-ctx] AudioContext resumed under user gesture — unmuted autoplay enabled session-wide",
              "color:#0a8;font-weight:bold"
            );
          })
          .catch((err) => {
            console.warn("[mv-pipeline][audio-ctx] resume rejected:", err);
          });
      } else if (ctx && ctx.state === "running") {
        console.info("[mv-pipeline][audio-ctx] AudioContext already running");
      }
    } catch (_ctxErr) {
      console.warn("[mv-pipeline][audio-ctx] init failed:", _ctxErr);
    }
    // CSSOS_PHASE2_AUDIO_GESTURE_PRIME 20260427 #159b — Jing
    // "兄弟，我已经答应用户，只需点击，视频画面必须和真音乐同步，
    //  不能让用户再点击。" — TRUE zero-click: user's click on the universal
    // entry IS the gesture. Prime the <audio> element NOW (still inside
    // user gesture stack) so when compose-done sets src + .play() later,
    // the browser still grants UNMUTED autoplay. Without this prime,
    // browsers require a fresh user gesture for any unmuted .play()
    // on a media element that hasn't yet played in this user-activation.
    try {
      const audioPrime = document.getElementById("watch-audio-preview");
      if (audioPrime) {
        // Set a 1-frame silent data URL — short, valid, doesn't 404.
        // 1KB silent mp3 base64 (44.1kHz mono, 0.04s).
        const silentMp3DataUri =
          "data:audio/mpeg;base64,SUQzBAAAAAABEVRYWFgAAAAtAAADY29tbWVudABCaWdT" +
          "b3VuZEJhbmsuY29tIC8gTGFTb25vdGhlcXVlLm9yZwBURU5DAAAAHQAAA1N3aXRjaCB" +
          "QbHVzIMKpIE5DSCBTb2Z0d2FyZQBUSVQyAAAABgAAAzIyMzUAVFNTRQAAAA8AAANMYXZmNTcuODMuMTAwAAAAAAAAAAAAAAD/+0DAAAAAAAAAAAAAAAAAAAAAAABJbmZvAAAADwAAAAEAAAEgAA";
        // .play() inside a click handler is allowed; the result resolves
        // and the element is "unlocked" for future muted/unmuted .play().
        audioPrime.muted = false;
        audioPrime.volume = 1;
        audioPrime.preload = "auto";
        audioPrime.src = silentMp3DataUri;
        const _gesturePromise = audioPrime.play();
        if (_gesturePromise && typeof _gesturePromise.then === "function") {
          _gesturePromise
            .then(function () {
              // Pause the silent priming, leave the element unlocked.
              try { audioPrime.pause(); } catch (_e) {}
              audioPrime.removeAttribute("src");
              audioPrime.load && audioPrime.load();
              console.info(
                "%c[mv-pipeline][audio-prime] <audio> unlocked under user gesture — unmuted autoplay enabled",
                "color:#0a8;font-weight:bold"
              );
            })
            .catch(function (err) {
              console.warn("[mv-pipeline][audio-prime] gesture prime rejected:", err);
            });
        }
        // Same trick on <video>.
        const videoPrime = document.getElementById("watch-video");
        if (videoPrime && typeof videoPrime.play === "function") {
          videoPrime.muted = true;
          const _vGesturePromise = videoPrime.play();
          if (_vGesturePromise && typeof _vGesturePromise.then === "function") {
            _vGesturePromise.catch(function () { /* expected if no src yet */ });
          }
        }
      }
    } catch (_e) { /* non-fatal */ }
    // CSSOS_PHASE2_UNIFIED_ENTRY 20260426 #138 — Jing
    // "万能入口"统一到 MV Pipeline 流程. Any external caller of runAll()
    // (logo long-press, mic, play, right-click 一键MV, Apply Render, etc.)
    // can land here once they're rewired to call
    // `globalThis.cssmvMvPipelineRunAll(opts)`.
    void options; // explicit no-op so the linter doesn't strip the comment
    const seed = options.seed || null;
    // CSSOS_WAVE_182 — stash the live seed on state so per-stage code
    // (music engine prefer / instrumental flag for shortplay) can read
    // it without re-threading through every helper.
    state._seed = seed;

    // CSSOS_PHASE2_MV_TIER_PICKER_MODAL 20260419 — low-balance prompt. Before
    // we spend credit, pull the account balance and compare against the
    // current tier's `creator_credit_usd`. If balance < 50% of that, fire
    // the tier picker with mode="low-balance" and wait for the user to
    // either pick a cheaper tier, confirm-with-current, or cancel.
    // Silent (options._bypassTierPrompt) lets the modal-resolved handler
    // re-enter runAll without re-prompting.
    if (!options._bypassTierPrompt) {
      try {
        const needsPrompt = await shouldPromptLowBalance();
        if (needsPrompt && needsPrompt.needed) {
          const picked = await requestLowBalancePrompt(needsPrompt);
          if (!picked.picked) {
            // User cancelled / dismissed — abort the run quietly.
            state._startedAt = 0; // W2169 — 主动取消 → 立刻放开闸门, 不让用户干等
            return;
          }
          // Re-enter runAll with the (possibly updated) tier selection.
          return runAll(Object.assign({}, options, { _bypassTierPrompt: true }));
        }
      } catch (_err) { /* non-fatal — proceed without the prompt */ }
    }
    // P2-62 — resume support. When `resumeAt` is supplied (e.g. user clicked
    // a stuck music stage), compute the stage index to start from. All
    // earlier stages retain their prior state (coverUrl/lyrics/audioUrl/etc.)
    // so we don't pay to regenerate them. When `resumeAt` is missing or
    // invalid we treat it as a full run from stage 0.
    const resumeAt = options.resumeAt ? String(options.resumeAt) : "";
    const resumeStartIdx = resumeAt
      ? Math.max(0, STAGE_ORDER.indexOf(resumeAt))
      : 0;
    const isResume = resumeStartIdx > 0;
    state.prompt = (panel.querySelector("#mvp-prompt").value || "").trim();
    state.style = (panel.querySelector("#mvp-style").value || "").trim();
    state.lyrics = (panel.querySelector("#mvp-lyrics").value || "").trim();
    // CSSOS_WAVE_1081 — Jing「手输标题=最高优先, 系统绝不覆盖」根治: 运行起点会两处
    //   state.title="" 清空 → 用户填的标题被抹掉 → 后面 LLM/Suno 的"仅当 state.title 为空才采用"
    //   守卫误以为没标题, 灌入随机英文标题。修: 每次运行先从 #mvp-title 捕获用户标题并加锁,
    //   下面的清空改为"保留用户标题"; 用户没填才清空让 LLM 生成。
    state.userTitle = String((panel.querySelector("#mvp-title") || {}).value || "").trim();
    state.userTitleLocked = !!state.userTitle;

    /* CSSOS_WAVE_198/199 20260516 — Jing: "每次输出歌词等 25 项信息，首先要
     * 全面地清除旧的，确保回灌全新的内容，不得保留任何旧的内容。" My first
     * stab put the reset inside runLyricsStage's `if (!_userProvidedLyrics)`
     * branch — but the leftover lyrics in the textarea from a previous run
     * made state.lyrics truthy, so _userProvidedLyrics=true, so the reset
     * was skipped, so the OLD lyrics were piped straight into the music
     * stage. New strategy:
     *   1. Track _lastPipelineLyrics — the exact string the pipeline last
     *      wrote into the textarea (set in applyStageOutput).
     *   2. At runAll() entry, if textarea === _lastPipelineLyrics, treat
     *      it as STALE leftover and wipe. If they differ (user typed),
     *      preserve.
     *   3. Always wipe ALL 25+ output fields at runAll() entry (regardless
     *      of lyrics source). Title, derived settings, audio URLs, video
     *      URLs, subtitles — all per-run, not per-session. Resume mode
     *      (resumeAt set) preserves them by skipping this whole block. */
    if (!isResume) {
      const taLyrics = panel.querySelector("#mvp-lyrics");
      const lastPipeline = String(state._lastPipelineLyrics || "").trim();
      const lastPrompt = String(state._lastPipelinePrompt || "").trim();
      const currentLyricsTrim = state.lyrics;
      const currentPromptTrim = String(state.prompt || "").trim();
      /* CSSOS_WAVE_212 20260517 — Jing: "第二次输出《李白·将进酒》却用了
       * 刚输出的孔子的歌词". The W198 stale-detection required EXACT
       * lyric-string match — but the agent_chat → MV-pipeline path
       * (used when user generates via AI Assistant) skips applyStage-
       * Output's lyric-tracking, so _lastPipelineLyrics stays empty
       * and the exact-match check fails → old lyrics survive.
       *
       * New rule: ANY change in prompt vs the last pipeline run = new
       * job, ALWAYS wipe lyrics. Same prompt = treat as retry/edit,
       * preserve. This catches the agent_chat path too because the
       * prompt is the one thing that always changes when the user
       * starts a different work. */
      const promptChanged = lastPrompt && currentPromptTrim && lastPrompt !== currentPromptTrim;
      // W217: expose for harvest block below (runs after _lastPipelinePrompt is updated)
      window.__cssosW217PromptChanged = !!promptChanged;
      const isStaleLeftover =
        promptChanged ||
        (lastPipeline && currentLyricsTrim && currentLyricsTrim === lastPipeline);
      if (isStaleLeftover) {
        console.info(
          "%c[mv-pipeline][W212] wiping stale lyrics — reason: %s",
          "color:#a40;font-weight:bold",
          promptChanged ? "prompt changed" : "matches last pipeline output"
        );
        state.lyrics = "";
        if (taLyrics) taLyrics.value = "";
        /* CSSOS_WAVE_2168 20260924 — 风格框也得清, 但【只清确认是残留的那一种】。
         *
         * Jing 2026-09-24:《鶴の恩返し/白鹤报恩》他在提示词里写明「音乐风格请使用日本雅乐」,
         * 而实际发给 Suno 的 style 是 `ambient shoegaze` —— 上一首残留在风格框里的。
         * 歌出来了, 但不是他要的那种歌, 而且是事后看日志才发现的。
         *
         * 为什么 W212 当年只清歌词没清风格: 歌词是【上一步的产物】, 清掉没有歧义;
         * 风格是【用户可能刚为这一首填好的】, 一律清会把他的意图抹掉。
         *
         * 判据: 只有当 ①换了新活(promptChanged) 且 ②风格框内容与【上一次运行用过的】
         * 一模一样 —— 即从那以后没人动过它 —— 才判定是残留并清掉。
         * 用户自己改过的风格, 哪怕只改一个字, 都原样保留。 */
        try {
          var _lastStyle = String(state._lastPipelineStyle || "").trim();
          var _elStyle = panel.querySelector("#mvp-style");
          var _curStyle = String((_elStyle && _elStyle.value) || "").trim();
          if (promptChanged && _curStyle && _lastStyle && _curStyle === _lastStyle) {
            console.info("%c[mv-pipeline][W2168] 换了新活且风格框未被改动 → 清掉上一首的残留风格: %s",
              "color:#a40;font-weight:bold", _curStyle.slice(0, 60));
            state.style = "";
            if (_elStyle) {
              _elStyle.value = "";
              try { _elStyle.dispatchEvent(new Event("input", { bubbles: true })); } catch (_evErr) {}
            }
          }
        } catch (_styErr) { /* 绝不因为这道清理让运行失败 */ }
      }
      // Always remember current prompt so the NEXT runAll can detect
      // whether the user has changed jobs.
      state._lastPipelinePrompt = currentPromptTrim;
      // W2168 — 同样记住这一次用的风格, 下一次才分得清「残留」和「用户新填的」。
      try {
        var _elStyle2 = panel.querySelector("#mvp-style");
        state._lastPipelineStyle = String((_elStyle2 && _elStyle2.value) || "").trim();
      } catch (_sErr) {}
      // Wipe ALL downstream output fields regardless of lyrics source.
      state.title = state.userTitle || "";   // W1081 — 保留用户手输标题(最高优先)
      state.sections = null;
      state.shotScripts = null;
      state.derivedSettings = null;
      state.derived_settings = null;
      state.workType = null;
      state.voiceGender = null;
      state.tempoBpm = null;
      state.musicKey = null;
      state.genre = null;
      state.mood = null;
      state.instrument = null;
      state.ambience = null;
      state.vocalStyle = null;
      state.ensembleStyle = null;
      state.instrumentation = null;
      state.sectionForm = null;
      state.articulationBias = null;
      state.voicingRegister = null;
      state.expressionCcBias = null;
      state.inspirationNotes = null;
      state.referenceArtists = null;
      state.audioUrl = "";
      state.audioUrlBackendOnly = null;
      state.altAudioUrl = "";
      state.duration = 0;
      state.altDuration = 0;
      state.alignedLyrics = null;
      state.karaJson = null;
      state.targetDurationSecs = 0;
      state.videoUrl = null;
      state.videoSegments = null;
      state.videoDurSecs = 0;
      state.subtitlesSrt = null;
      state.subtitlesAss = null;
      state.engines = {};
      // Clear title input field too — old title shouldn't haunt new prompt.
      const taTitle = panel.querySelector("#mvp-title");
      if (taTitle && state._lastPipelineTitle && taTitle.value === state._lastPipelineTitle) {
        taTitle.value = "";
      }
      console.info(
        "%c[mv-pipeline][W198] runAll entry: wiped 25+ output fields for fresh generation",
        "color:#0a8;font-weight:bold"
      );
    }
    // CSSOS_PHASE2_HARVEST_USER_LYRICS 20260429 #168.7c — Jing
    // "我手动输入的歌词 ... 怪不得字幕只显示一个'{' ... 谁吃掉了我的歌词？"
    //
    // User typed lyrics into Advanced Settings (#custom-lyrics), NOT the
    // MV Pipeline's own textarea. runAll then saw empty #mvp-lyrics → ran
    // lyrics LLM → got English junk → broadcaster overwrote user's
    // Chinese in #custom-lyrics with English. NEVER again. Read from
    // every known lyric source first; whoever has the longest non-empty
    // body wins (that's the user's intentional input).
    // CSSOS_WAVE_217 20260517 — Jing: 即使手动清空 #mvp-lyrics，
    // 切到 Einstein 还出来 将进酒。根因：上面 W212 检测到 promptChanged
    // 已把 state.lyrics 清掉，但这个 harvest 块从 #watch-lyrics-editor
    // （仍显示上一首播放的将进酒）重新捞回来，又灌回 #mvp-lyrics。
    // 修复：prompt 变了就完全跳过 harvest——新作品就该走 LLM 生成。
    const _w217PromptChanged = !!(
      String(state._lastPipelinePrompt || "").trim() &&
      String(state.prompt || "").trim() &&
      String(state._lastPipelinePrompt || "").trim() !==
        String(state.prompt || "").trim()
    );
    // (Note: by this point W212 already updated _lastPipelinePrompt, so
    // recompute from a snapshot saved before that update.)
    if (!state.lyrics && !window.__cssosW217PromptChanged) {
      const candidates = [
        document.getElementById("custom-lyrics"),
        document.getElementById("creation-lyrics-input"),
        document.getElementById("watch-lyrics-editor"),
        document.getElementById("song-seed-lyrics"),
        document.querySelector("textarea[data-creation-field='lyrics']"),
      ];
      let longest = "";
      candidates.forEach((el) => {
        if (!(el instanceof HTMLTextAreaElement)) return;
        const v = String(el.value || "").trim();
        if (v.length > longest.length) longest = v;
      });
      // Also check creationState as a final fallback.
      const csLyrics = String(globalThis.creationState?.lyrics || "").trim();
      if (csLyrics.length > longest.length) longest = csLyrics;
      if (longest) {
        state.lyrics = longest;
        // Mirror back into the MV Pipeline textarea so the UI reflects what
        // we'll actually use.
        const mvpTa = panel.querySelector("#mvp-lyrics");
        if (mvpTa) mvpTa.value = longest;
        console.info(
          "%c[mv-pipeline][harvest-lyrics] adopted %d chars of user-typed lyrics from external textareas",
          "color:#0a8;font-weight:bold", longest.length
        );
      }
    }
    // Seed from caller (universal entry) has priority over empty inputs.
    if (seed) {
      if (!state.prompt && seed.prompt) state.prompt = String(seed.prompt).trim();
      if (!state.style && seed.style) state.style = String(seed.style).trim();
      if (!state.lyrics && seed.lyrics) state.lyrics = String(seed.lyrics).trim();
    }
    // CSSOS_PHASE2_LYRICS_BROADCAST_MANUAL 20260429 #168.7 — Jing
    // "我手动输入的是完整的歌词，可是MY pipeline面板回灌（广播）给别的
    //  相关的面板的歌词却是不完整的，有的面板甚至没有通知到，如高级
    //  设置面板，歌词为空."
    //
    // The lyrics-stage broadcaster (#167) only fires AFTER the lyrics
    // engine returns. Manual lyrics typed into MV Pipeline never reach
    // Advanced Settings textarea. Broadcast NOW so all surfaces see the
    // user's full body before any engine runs. Use a stronger overwrite
    // policy for this path: ALWAYS write into empty fields; for non-empty
    // fields write only when the new content is at least as long as
    // what's there (don't truncate user-typed Advanced text).
    if (state.lyrics) {
      try {
        const fullLyrics = state.lyrics;
        const targets = [
          document.getElementById("custom-lyrics"),
          document.getElementById("creation-lyrics-input"),
          document.getElementById("watch-lyrics-editor"),
          document.getElementById("song-seed-lyrics"),
          document.querySelector("textarea[data-creation-field='lyrics']"),
        ];
        let touched = 0;
        targets.forEach((el) => {
          if (!(el instanceof HTMLTextAreaElement)) return;
          // CSSOS_PHASE2_MANUAL_NEVER_CLOBBER 20260429 #168.7c — Jing
          // The manual-path broadcaster mirrors the user's MV Pipeline
          // textarea into other surfaces. Only fill empty fields —
          // never overwrite user-typed content elsewhere.
          if (!String(el.value || "").trim()) {
            el.value = fullLyrics;
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            touched += 1;
          }
        });
        if (globalThis.creationState) {
          globalThis.creationState.lyrics = fullLyrics;
        }
        document.dispatchEvent(new CustomEvent("cssmv:lyrics-updated", {
          detail: { lyrics: fullLyrics, source: "mv-pipeline-runAll-manual" }
        }));
        console.info(
          "%c[mv-pipeline][lyrics-broadcast-manual] echoed %d chars to %d targets at runAll start",
          "color:#0a8;font-weight:bold", fullLyrics.length, touched
        );
      } catch (_e) { /* non-fatal */ }
    }
    // P2-41 Jing 2026-04-18: wire UI/creation language into pipeline state so
    // the lyrics LLM call actually gets language="ja"/"ko"/"fr"/etc. when UI
    // is in that language. 使用 primary helper 返回完整 ISO 主码 (ko/fr/es...)，
    // 不做 zh/ja/en 的人为收敛 — LLM 对 16 种主流语言都能原生生成。
    //
    // CSSOS_WAVE_197 20260516 — Jing: "fallback 到英文，可接受；fallback
    // 到中文，不可接受". Two concrete changes:
    //   1. csLang (the sticky creationState language) is the source of
    //      the bug where past zh choices haunt new runs. Drop it from
    //      the fallback chain for person-MV mode (state.personId set).
    //   2. Hard-fallback to "en" when both seedLang and uiPrimaryLang
    //      are empty (was implicit, now explicit).
    const cs = globalThis.creationState || {};
    const uiPrimaryLang = globalThis.resolveUiPrimaryLanguageModule?.()
      || globalThis.resolveUiDefaultCreationLanguageModule?.()
      || "en";
    const seedLang = seed && seed.language ? String(seed.language).trim().toLowerCase() : "";
    const csLang = String(cs.language || "").trim().toLowerCase();
    const isPersonMvSeed = !!(seed && (seed.__personId || state.personId));
    state.language = isPersonMvSeed
      ? (seedLang || uiPrimaryLang || "en")          // person-MV: ignore sticky csLang
      : (seedLang || csLang || uiPrimaryLang || "en"); // ad-hoc: legacy chain
    state.creationLanguage = state.language;
    const seedCiv = seed && seed.civilization ? String(seed.civilization).trim() : "";
    state.civilization = seedCiv || String(cs.civilization || "").trim() || null;
    const seedFrame = seed && (seed.culturalFrame || seed.cultural_frame) ? String(seed.culturalFrame || seed.cultural_frame).trim() : "";
    state.culturalFrame = seedFrame || String(cs.culturalFrame || cs.cultural_frame || "").trim() || null;
    // Zero-input principle: 缺啥补啥 + 零输入必须随机. If prompt is still
    // empty, synthesise one from the local seed bank. Style is also filled
    // in from the bank when missing so the music stage gets a real tag.
    if (!state.prompt) {
      const synth = synthesizeZeroInputSeed();
      state.prompt = synth.prompt;
      if (!state.style) state.style = synth.style;
    } else if (!state.style) {
      // Prompt provided but style missing — still randomise style so music
      // engine doesn't fall back to a single default.
      state.style = pickOne(ZERO_INPUT_STYLE_BANK);
    }
    // Reflect the synthesised/seeded values back into the input fields so
    // the user can see what got rendered (and edit before re-running).
    const promptEl = panel.querySelector("#mvp-prompt");
    const styleEl = panel.querySelector("#mvp-style");
    const lyricsEl = panel.querySelector("#mvp-lyrics");
    if (promptEl && !promptEl.value) promptEl.value = state.prompt;
    if (styleEl && !styleEl.value) styleEl.value = state.style;
    if (lyricsEl && !lyricsEl.value && state.lyrics) lyricsEl.value = state.lyrics;
    // Make sure the engines catalog is loaded before we send any request with
    // engine/version selections, so the fallback defaults are populated from
    // the server.
    if (globalThis.cssmvEngines?.fetchCatalog) {
      try { await globalThis.cssmvEngines.fetchCatalog(false); } catch (_err) { /* ignore */ }
      refreshStageBadges();
    }
    // CSSOS_WAVE_989 20260618 — Jing「统一创作入口」: 任何走到这里、且还没在
    // 影院里的创作(尤其 MV 管线面板自己的「开始生成 / #mvp-run」按钮,以及
    // 高级设置的 cssmvRunPipeline),都必须进入【影院 6 胶囊总进度】等待输出,
    // 而不是停留在 MV 管线自己的面板里跑 stages —— 和 AI 助理/万能入口体验一致。
    // 守卫: AI 路径(openMvPipelinePanel({cinema:true}))已先进影院, dataset.cinema
    // 已为 "true", 会被跳过, 不会二次 enterCinemaMode 清掉 cinemaSt.seed/queue/person。
    try {
      const _mvPanel = document.getElementById(PANEL_ID);
      const _alreadyCinema =
        (_mvPanel && _mvPanel.dataset.cinema === "true") ||
        (document.body && document.body.dataset.cinema === "true");
      if (!_alreadyCinema && typeof enterCinemaMode === "function") {
        enterCinemaMode({ seed: (opts && opts.seed) || null });
      }
    } catch (_cineErr) { /* non-fatal — fall back to in-panel run */ }
    state.running = true;
    // CSSOS_MV_DAG_WAVE_2_7B 20260507 — show overall-progress block on the
    // ordinary MV PIPELINE panel for the duration of the run.
    try { showMvOverallProgress(true); } catch (_e) {}
    // CSSOS_PHASE2_PIN_RUN_ID 20260429 #170 — Jing
    // "我只点击一次，应该生成一首歌。可是通知面板...一下在出现48个作品"
    //
    // Root cause: every cssos:run_progress emit re-evaluated
    //   `state.runId || state.taskId || \`mv-${state.startedAt || Date.now()}\``
    // and since none of those were ever initialized, Date.now() produced a
    // FRESH runId per tick. Notifications panel keyed by runId → 1 ms tick =
    // 1 new card. Throttled at 800 ms ticks ≈ 48 cards over a typical run.
    //
    // Pin a single runId + startedAt for the whole run, so every emitter
    // (run_progress, run_created, kara_ready, autosave) reuses the same key
    // and the notification card stays as ONE card per run.
    if (!isResume || !state.runId) {
      state.startedAt = Date.now();
      state.runId = `mv-${state.startedAt}`;
    }
    // Announce the run so the notifications panel can create the canonical
    // card RIGHT NOW (before the 800ms-throttled progress ticks even fire).
    try {
      window.dispatchEvent(new CustomEvent("cssos:run_created", {
        detail: {
          run_id: state.runId,
          title: String(state.title || state.prompt || "").trim(),
          source: "mv-pipeline-panel-runAll"
        }
      }));
    } catch (_e) { /* non-fatal */ }
    if (!isResume) {
      state.costs = {};
      state.engines = {};
      state.coverUrl = null;
      state.plateUrls = [];       // W2546 — 上一首的画面不许带进这一首
      state.plateRun = null;
      state.audioUrl = null;
      state.audioUrlBackendOnly = null;
      state.videoUrl = null;
      state.subtitlesSrt = null;
      state.alignedLyrics = null; // #148-D — cleared per fresh run
      state.lyricSections = null; // #148-A2 — cleared per fresh run
      state.shotScripts = null;   // #148-B  — cleared per fresh run
      state.videoSegments = null; // #148-E  — cleared per fresh run
      state.mvUrl = null;
      // #147 — fresh pipeline run starts with a clean autosave guard so the
      // new mv_id (different from any prior run) is allowed to commit.
      state.committedMvId = "";
    } else {
      // On resume, preserve prior outputs and per-stage cost/engine records
      // for completed stages. Only clear the slots we're about to rerun.
      if (resumeStartIdx <= STAGE_ORDER.indexOf("cover"))     state.coverUrl     = null;
      if (resumeStartIdx <= STAGE_ORDER.indexOf("music"))     state.audioUrl     = null;
      if (resumeStartIdx <= STAGE_ORDER.indexOf("video"))     state.videoUrl     = null;
      if (resumeStartIdx <= STAGE_ORDER.indexOf("subtitles")) state.subtitlesSrt = null;
      if (resumeStartIdx <= STAGE_ORDER.indexOf("compose"))   state.mvUrl        = null;
    }
    // P2-51: resolve the output aspect-ratio spec ONCE per pipeline run so
    // the cover image, video, and ffmpeg compose all agree on the same
    // target ratio. This is what makes "regenerate at target ratio" work
    // end-to-end — no letterbox, no forced crop, no mismatch between the
    // cover's portrait/landscape intent and the final video frame.
    try {
      if (typeof globalThis.resolveCreationAspectRatio === "function") {
        state.outputSpec = globalThis.resolveCreationAspectRatio();
      }
    } catch (_specErr) {
      state.outputSpec = null;
    }
    if (!state.outputSpec) {
      // Hard fallback to 16:9 so legacy builds that somehow don't load
      // app.aspect-ratio.js still produce valid Runway requests.
      state.outputSpec = {
        presetKey: "16:9",
        width: 1920,
        height: 1080,
        runwayImageRatio: "1920:1080",
        runwayVideoRatio: "1280:720",
        cssAspect: "1920 / 1080",
        orientation: "landscape"
      };
    }
    // Push the CSS var so the Watch preview frame matches this run's spec.
    try {
      if (typeof globalThis.applyAspectRatioCssVar === "function") {
        globalThis.applyAspectRatioCssVar(state.outputSpec);
      }
    } catch (_cssErr) { /* non-fatal — preview just falls back to the stylesheet default */ }
    if (!isResume) {
      state.duration = 0;
      state.title = state.userTitle || "";   // W1081 — 保留用户手输标题(P2-31 原为无条件清空, 会抹掉用户标题)
    }
    // Only reset the stage-state for stages we're actually going to rerun.
    // Earlier stages keep their prior "done" marker so the top-border bars
    // stay complete for them and we don't visually regress.
    STAGES.forEach(function (s, idx) {
      if (idx >= resumeStartIdx) setStage(s.id, "idle", "", 0);
    });
    try {
      if (!isResume && typeof globalThis.cssmvStageBarsReset === "function") {
        globalThis.cssmvStageBarsReset();
      }
      if (typeof globalThis.cssmvStageBarsShow === "function") {
        globalThis.cssmvStageBarsShow();
      }
      // P2-28b: clear any prior MV art title only on a full run; on resume
      // the title surface may already have useful content from the last pass.
      if (!isResume && typeof globalThis.cssmvHideMvArtTitle === "function") {
        globalThis.cssmvHideMvArtTitle();
      }
    } catch (_err) { /* non-fatal */ }
    renderSummary();
    try {
      // PARALLEL PIPELINE — Jing 2026-05-07
      // "6个可以同时呀，只要拿到了自己需要的东西，就走呀，别一个等一个."
      // Cover and lyrics have no inter-dependency (lyrics never reads
      // state.coverUrl; cover never reads state.lyrics). Music DOES depend on
      // state.lyrics (lyric-line counter drives target duration), so it stays
      // serial after lyrics. Video depends on cover.image_url + state.shotScripts
      // (set inside lyrics) — also stays serial. By kicking cover + lyrics off
      // concurrently we eliminate the cover-finishes-before-lyrics-starts wait,
      // which is the dominant T0 overlap available in this pipeline.
      //
      // Each stage block is wrapped in an async IIFE that throws on internal
      // stage failure, exactly like the original `await` chain did. We join
      // with Promise.allSettled then rethrow the first rejection so the outer
      // catch still resolves `failingStage` via findRunningStage().
      // CSSOS_MV_DAG_WAVE_7A 20260508 — Jing
      // Pure-function refactor skeleton. Stage helpers return plain output
      // objects; state mutations and fire-and-forget UX dispatches are
      // hoisted into applyStageOutput() / dispatchStageEvents() so the DAG
      // closure sequences them deterministically. 7a wires up the cover
      // branch only — lyrics/music/video/subs/compose still mutate inline
      // and will be lifted in 7b–7f.
      function applyStageOutput(state, stageId, output) {
        if (!output) return;
        if (stageId === "cover") {
          if (output.image_url) state.coverUrl = output.image_url;
        }
        // CSSOS_MV_DAG_WAVE_7B 20260508 — lyrics state mutations lifted out
        // of runLyricsStage. Output contract:
        //   { lyrics, sections?, shotScripts?, title?, engineRecord, userProvided }
        if (stageId === "lyrics") {
          if (typeof output.lyrics === "string") {
            state.lyrics = output.lyrics;
            // CSSOS_WAVE_198 — track the pipeline-written lyrics so runAll
            // can distinguish "stale leftover" (textarea === this) from
            // "user-typed" (textarea !== this) on the next run.
            state._lastPipelineLyrics = output.lyrics.trim();
          }
          if (Object.prototype.hasOwnProperty.call(output, "sections")) {
            state.lyricSections = output.sections;
          }
          if (Object.prototype.hasOwnProperty.call(output, "shotScripts")) {
            state.shotScripts = output.shotScripts;
          }
          if (output.title && !String(state.title || "").trim()) {
            state.title = output.title;
            state._lastPipelineTitle = output.title;
          }
          if (output.userProvided && output.engineRecord) {
            state.engines = state.engines || {};
            state.engines["lyrics"] = output.engineRecord;
          }
        }
        // CSSOS_MV_DAG_WAVE_7C 20260508 — music state mutations lifted out
        // of runMusicStage. Output contract:
        //   { audioUrl, audioUrlBackendOnly?, duration, alignedLyrics?,
        //     karaJson?, title?, _resp, cost_cents }
        // Closure-bound DOM/dual-track state (altAudioUrl, tierCapSecs,
        // _switchToTake, etc.) stays inside the helper because those
        // mutations are produced by DOM closures we can't externalize
        // cleanly without churn — they're idempotent UX state, not
        // pipeline-correctness state.
        if (stageId === "music") {
          if (typeof output.audioUrl === "string") state.audioUrl = output.audioUrl;
          if (Object.prototype.hasOwnProperty.call(output, "audioUrlBackendOnly")) {
            state.audioUrlBackendOnly = output.audioUrlBackendOnly;
          }
          if (typeof output.duration === "number") state.duration = output.duration;
          if (Object.prototype.hasOwnProperty.call(output, "alignedLyrics")) {
            state.alignedLyrics = output.alignedLyrics;
          }
          if (Object.prototype.hasOwnProperty.call(output, "karaJson") && output.karaJson) {
            state.karaJson = output.karaJson;
          }
          if (output.title && !String(state.title || "").trim()) {
            state.title = output.title;
          }
        }
        // CSSOS_MV_DAG_WAVE_7D 20260508 — video state mutations lifted out
        // of runVideoStage. Output contract:
        //   { video_skipped?:bool, skipReason?:string, video_url?, segments?,
        //     videoDurSecs?, _resp?, cost_cents }
        if (stageId === "video") {
          if (output.video_skipped) {
            state.engines = state.engines || {};
            state.engines["video"] = {
              engine: "skipped",
              version: output.skipReason || "skipped",
              provider_model: null,
              cost_cents: 0,
              input_tokens: null,
              output_tokens: null
            };
            state.videoUrl = null;
          } else {
            if (typeof output.video_url === "string") state.videoUrl = output.video_url;
            if (Object.prototype.hasOwnProperty.call(output, "segments")) {
              state.videoSegments = output.segments;
            }
            if (typeof output.videoDurSecs === "number") {
              state.videoDurSecs = output.videoDurSecs;
            }
          }
        }
        // CSSOS_MV_DAG_WAVE_7E 20260508 — subs state mutations lifted out
        // of runSubsStage. Output contract:
        //   { subtitlesSrt?, subtitlesAss?, skipped?:bool, _resp?, cost_cents,
        //     lineCount? }
        if (stageId === "subs") {
          if (output.skipped) {
            state.subtitlesSrt = null;
            state.engines = state.engines || {};
            state.engines["subtitles"] = {
              engine: "skipped",
              version: "none",
              provider_model: null,
              cost_cents: 0,
              input_tokens: null,
              output_tokens: null
            };
          } else {
            state.subtitlesSrt = output.subtitlesSrt || null;
            state.subtitlesAss = output.subtitlesAss || null;
          }
        }
        // CSSOS_MV_DAG_WAVE_7F 20260508 — compose state mutations lifted out
        // of runComposeStage. Output contract:
        //   { composed?, public_url?, mv_id?, cost_cents }
        // Note: state.duration backfill from <audio> loadedmetadata stays
        // inside the helper because it's an async DOM-driven correction
        // (not part of the pipeline-correctness contract).
        if (stageId === "compose") {
          if (output.public_url) state.mvUrl = output.public_url;
        }
      }
      function dispatchStageEvents(state, stageId, output, meta) {
        if (meta && meta.cached) return;
        if (!output) return;
        if (stageId === "cover" && output.image_url) {
          // Face detect — fire-and-forget, non-blocking.
          void detectCoverFaceFocusOnce(output.image_url).catch(() => {});
          // Slideshow start — fire-and-forget UX enhancement.
          try {
            // W2550 — 底下的播放器此刻绑着【上一首】, 别把新歌的图塞给它。
            if (cinemaLiveActive()) return;
            if (typeof globalThis.cssmvSetCoverSlides === "function") {
              globalThis.cssmvSetCoverSlides([output.image_url]);
            }
            if (typeof globalThis.cssmvStartCoverSlideshow === "function") {
              globalThis.cssmvStartCoverSlideshow({ mv: true, music: true });
            }
          } catch (_slideshowErr) { /* non-blocking UX; swallow */ }
        }
        // CSSOS_MV_DAG_WAVE_7B 20260508 — lyrics broadcast lifted out of
        // runLyricsStage. Mirrors the original P2-LYRICS_BROADCAST flow:
        // fill empty target textareas + creationState + custom event +
        // syncWatchOutputs. All idempotent (only writes empty fields).
        if (stageId === "lyrics" && typeof output.lyrics === "string") {
          try {
            const fullLyrics = output.lyrics;
            const targets = [
              document.getElementById("custom-lyrics"),
              document.getElementById("creation-lyrics-input"),
              document.getElementById("watch-lyrics-editor"),
              document.getElementById("song-seed-lyrics"),
              document.getElementById("mvp-lyrics"),
              document.querySelector("textarea[data-creation-field='lyrics']"),
            ];
            targets.forEach((el) => {
              if (!(el instanceof HTMLTextAreaElement)) return;
              if (!el.value.trim()) {
                el.value = fullLyrics;
                el.dispatchEvent(new Event("input", { bubbles: true }));
                el.dispatchEvent(new Event("change", { bubbles: true }));
              }
            });
            if (globalThis.creationState) {
              globalThis.creationState.lyrics = fullLyrics;
            }
            document.dispatchEvent(new CustomEvent("cssmv:lyrics-updated", {
              detail: { lyrics: fullLyrics, source: "mv-pipeline-panel" }
            }));
          } catch (_broadcastErr) {
            console.warn("[mv-pipeline][lyrics-broadcast] failed:", _broadcastErr);
          }
          try { syncWatchOutputs(); } catch (_e) { /* non-fatal */ }
        }
        // CSSOS_MV_DAG_WAVE_7C 20260508 — music broadcast lifted out of
        // runMusicStage. The kara_ready dispatch fires from compose (not
        // music), so it isn't lifted here — the only music-stage broadcast
        // is syncWatchOutputs(), which re-syncs Watch editors with the new
        // title + duration. cssos:title_resolved stays inline because it's
        // tightly coupled to runId resolution that lives inside the helper.
        if (stageId === "music") {
          try { syncWatchOutputs(); } catch (_e) { /* non-fatal */ }
          // CSSOS_WAVE_833 20260616 — 边出边播 reborn (supersedes the W325 revert).
          // W325 disabled early play because the <audio> wasn't gesture-unlocked
          // and src wasn't ready → iOS blocked play() → silent flashing covers.
          // Both are fixed now: the create gesture pre-unlocks <audio> (#159b)
          // AND state.audioUrl is set by the time this music-stage event fires,
          // and the cinema view is already rendering subtitles + slideshow.
          // cssmvTryEarlyPlay degrades to a guided tap-cue if a browser still
          // blocks autoplay — so it never regresses to W325's silent flashing.
          try { cssmvTryEarlyPlay(state); } catch (_ep) { /* non-fatal */ }
        }
        // CSSOS_MV_DAG_WAVE_7D 20260508 — video broadcast lifted out of
        // runVideoStage. Only re-syncs Watch editors after a successful
        // video stage so the storyboard line picks up state.videoUrl.
        if (stageId === "video" && !output.video_skipped && output.video_url) {
          try { syncWatchOutputs(); } catch (_e) { /* non-fatal */ }
        }
        // CSSOS_MV_DAG_WAVE_7F 20260508 — compose broadcast lifted out of
        // runComposeStage. Two events:
        //   1) cssos:kara_ready — notification panel hydration payload.
        //   2) cssmv:run-finish — fired AFTER saveAsWork resolves so
        //      cinema-mode storm + auto-cinema can react. The autosave
        //      itself stays inside the helper (it's a fire-and-forget
        //      side-effect tightly coupled to autoplay/hot-swap UX);
        //      we intercept its callback here only to re-fire run-finish.
        // The autoplay / fullscreen / <video>+<audio> hot-swap stays in
        // the helper because it's all DOM manipulation (no state.* writes)
        // and lifting would balloon dispatchStageEvents.
        if (stageId === "compose" && output && output.composed) {
          const composed = output.composed;
          try {
            window.dispatchEvent(new CustomEvent("cssos:kara_ready", {
              detail: {
                run_id: state.runId || composed.mv_id || "",
                stage: "ready",
                title: state.title || "",
                workTitle: state.title || "",
                mvUrl: state.mvUrl || "",
                audioUrl: state.audioUrl || "",
                coverUrl: state.coverUrl || "",
                subtitlesSrt: state.subtitlesSrt || "",
                workId: composed.mv_id || "",
                duration: state.duration || 0
              }
            }));
          } catch (_dispatchErr) { /* non-fatal */ }
        }
      }

      // Stage 1 — cover (+ 4 parallel variations for 5-image slideshow)
      // CSSOS_MV_DAG_WAVE_7A 20260508 — Jing
      // Pure helper: returns the cover output. No state mutation, no
      // setStage, no recordEngine, no slideshow dispatch, no face-detect.
      // Variations remain here as a TODO for wave 7b — they're already
      // fire-and-forget so they don't taint the return contract, but they
      // belong in dispatchStageEvents alongside the slideshow trigger.
      /* W2546 — 把这一首至今画好的图整份补存(服务端按 URL 查重); 一次一个, 失败再试一次。 */
      function attachLatePlates(run) {
        const send = function () {
          return postJson("/api/works/" + encodeURIComponent(run.workId) + "/pipeline-assets", {
            slideshow_frames: run.urls.slice()
          });
        };
        run.chain = run.chain.then(send).catch(function () {
          return new Promise(function (ok) { setTimeout(ok, 5000); }).then(send);
        }).catch(function (e) {
          console.warn("[mv-pipeline][assets] late image not saved", e);
        });
      }
      async function runCoverStage(state, _opts) {
        /* CSSOS_WAVE_110E4 20260510 — Jing
         * Always start with the cinematic + anti-distortion baseline,
         * then layer a style-derived visual idiom on top so the cover
         * matches the music genre (rock-concert atmosphere for rock,
         * Tang-painterly for tang, etc.). When state.style is empty
         * the cinematic baseline alone gives a film-still look that
         * matches the default cinematic music output. */
        const isZh = globalThis.currentLocale === "zh";
        /* W2546 — 每跑一首歌一份自己的画面清单。原来 state.plateUrls 从不清空:
         * 同一个页面连做两首, 上一首的画面会带进下一首。
         * run.workId 在作品存好那一刻写上, 之后才画完的图凭它补存进【这一首】。 */
        const plateRun = { urls: [], workId: "", chain: Promise.resolve() };
        state.plateRun = plateRun;
        state.plateUrls = plateRun.urls;
        const coverSuffix = isZh ? COVER_PROMPT_SUFFIX_ZH : COVER_PROMPT_SUFFIX_EN;
        const styleSuffix = deriveCoverStyleSuffix(state.style, isZh);
        // CSSOS_WAVE_829 — Jing「各引擎要文明联动, 别各干各的拼凑怪胎」: 封面 prompt 不再只用原始主题,
        // 而是【人物身份(画这个人, 文明/年代锚定相貌) + 标题 + 歌词主题 + 原始主题】组合, 让封面忠实于作品。
        // cover 阶段现在依赖 lyrics(W829: DAG 加 ["lyrics"]), 故此时 state.title/state.lyrics 已就绪。
        const _coverBase = (function buildCoherentCoverPrompt() {
          const parts = [];
          const p = (globalThis.cssmvActivePerson && typeof globalThis.cssmvActivePerson === "object") ? globalThis.cssmvActivePerson : null;
          const civ = String((p && p.civ) || state.civilization || state.culturalFrame || "").trim();
          if (p && p.name) {
            const nm = String(p.name).trim();
            const nat = String(p.nameNative || "").trim();
            const era = String(p.era || "").trim();
            parts.push(isZh
              ? `${nm}${(nat && nat !== nm) ? "（" + nat + "）" : ""}的忠实肖像${era ? "，" + era : ""}${civ ? "，" + civ + "文明" : ""}，相貌与气质须符合其真实身份与时代，不要换成无关的人`
              : `a faithful portrait of ${nm}${(nat && nat !== nm) ? " (" + nat + ")" : ""}${era ? ", " + era : ""}${civ ? ", " + civ + " civilization" : ""}, true to the real figure's appearance and era — not a generic or unrelated person`);
          } else if (civ) {
            parts.push(isZh ? `${civ}文明的场景` : `a scene in the ${civ} civilization`);
          }
          const title = String(state.title || "").trim();
          if (title) parts.push(isZh ? `主题《${title}》` : `themed "${title}"`);
          const lyr = String(state.lyrics || "").replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
          if (lyr) parts.push((isZh ? "意境：" : "evoking: ") + lyr.slice(0, 160));
          if (state.prompt) parts.push(String(state.prompt));
          return parts.filter(Boolean).join(isZh ? "；" : "; ") || String(state.prompt || "");
        })();
        /* CSSOS_WAVE_2137 20260922 — 出【定妆照】, 不再出专辑封面。
         *
         * Jing:「删掉 cover 和 compose 这两个步骤, 只需要 4 个步骤就够了。」
         * 但 cover 阶段【不只是封面】—— 它产出的 state.coverUrl 正是
         * /api/mv/video 的 prompt_image_url(本文件原注释:"Video depends on
         * cover.image_url"), 也是幻灯的唯一图源。所以不是删掉这一步, 是【改接线】:
         * 按 W2087 的本意把锚图换成定妆照 —— 「即时根据 MV 的画面生成、并以此为基调
         * 生成整部 MV」, 它同时落进 work_assets.slideshow_frame, 播放端本就读这个。
         *
         * 带 work_id 是关键: 没有它, 这张图就只是个 URL, 既不进幻灯素材、
         * 也不会在作品没封面时升格 —— 那正是 W2087 说的「定妆照永远升不上来」。
         *
         * CSSOS_WAVE_2161 20260924 —— 但【绝不能回落到"当前正在播的作品"】。
         * 我 W2137 写的是 `state.workId || cssosCurrentWorkId()`, 而全新一次运行里
         * state.workId 是空的(作品要到 commit 才建), 于是回落生效, 把这一首的定妆照
         * 挂到了 Watch 面板里【正在播的那首】身上。
         * 实测事故: 2026-09-22 16:56-16:58, 《鶴の恩返し》那次 lite 跑的 6 张白鹤定妆照
         * 全部挂进了《李清照·声声慢三部曲·寻寻觅觅》(4b357bc9) —— 而鶴 那首连作品都没建成。
         * Jing 截图看到的就是这个: 李清照的标题配着白鹤的画面。
         *
         * 这个回落本来就是多余的: 定妆照在 commit 之后会随 slideshow_frames 一起
         * 归位到正确的新作品(本文件 :8436-8448)。运行中传 work_id 只对【续跑已有作品】
         * 有意义 —— 那种情况下 state.workId 本来就有值。
         * 所以只认 state.workId, 拿不到就不传, 宁可这一步不落库, 也绝不落到别人身上。 */
        const cover = await postJson(
          "/api/mv/plate",
          withEngine("cover", {
            prompt: _coverBase + coverSuffix + styleSuffix,
            work_id: String(state.workId || "") || undefined,
            ratio: state.outputSpec && state.outputSpec.runwayImageRatio
              ? state.outputSpec.runwayImageRatio
              : null
          })
        );
        try {
          if (cover && cover.image_url) {
            if (plateRun.urls.indexOf(cover.image_url) === -1) plateRun.urls.push(cover.image_url);
          }
        } catch (_p0) {}
        // TODO(wave 7b): lift variations into dispatchStageEvents("cover").
        /* CSSOS_WAVE_2140 20260922 — Jing:「删掉 cover 之后, 以后如果是 lite 档的作品,
         * 只生成一张封面图即可。」
         *
         * 所以 lite 恢复【只出主定妆照那一张】, 不出变体。
         * 我上一版(W2137)判断错了: 当时推理是"compose 删了, lite 再跳过变体就只剩一张静止图,
         * 比原来更差", 于是让三档一视同仁各出 3 张。但那是我替 Jing 做的产品决定 ——
         * lite 是 $1.61 的档位, 多出两张图是他的钱, 该由他定。他定了: 一张。
         *
         * 其余档位(hybrid / cinematic)维持 coverCount 张(默认 3), 不动。 */
        try {
          var _coverTierId = "";
          try {
            if (globalThis.cssmvTiers && typeof globalThis.cssmvTiers.currentTierId === "function") {
              _coverTierId = String(globalThis.cssmvTiers.currentTierId() || "").toLowerCase();
            }
          } catch (_e) { /* 取不到档位 → 按非 lite 处理, 宁可多一张也别让别的档少图 */ }
          /* CSSOS_WAVE_2181 20260925 — Jing 选 C:「所有档位都按 take 数出满」。
           *
           * 起因: 每个 take 要有自己的一张画面(W2179 已把"第 N 张定妆照 ↔ 第 N 版音频"
           * 的配对接上), 但 lite 只出 1 张(W2140), 于是 lite 作品只有 ♪1 有专属画面。
           * Jing 定: 所有档位都出满。
           *
           * 「take 数」= Suno 一份歌词出几首。现在固定 2(♪1/♪2), 但 W2116 之后
           * ♪N 已经无上限 —— 所以这里【不写死 2】, 按已知的 take 数算, 拿不到才退回 2。
           * 取 max(take 数, 用户设的封面数): 用户把封面数调到 5 就仍是 5,
           * 不能因为"只有 2 版"把他要的图砍掉。
           *
           * 这一改让 lite 从 1 张变 2 张 —— 是 Jing 花钱, 他明确选了 C。 */
          var _takeCount = 2;
          try {
            var _tkn = Number(globalThis.__cssosExpectedTakeCount || 0);
            if (_tkn >= 1) _takeCount = _tkn;
          } catch (_tkErr) {}
          if (_coverTierId === "lite") {
            state.coverCount = Math.max(_takeCount, Number(state.coverCount) || 1);
          } else {
            state.coverCount = Math.max(_takeCount, Number(state.coverCount) || 3);
          }
          if (true) {
            // CSSOS_WAVE_622 — Jing「封面数控件 3→8 真正接到生成」: 之前变体数写死 4, 无视 state.coverCount。
            // 现在按用户设置的封面数(默认 3, max 8)生成: 主封面已出 1 张, 再出 coverCount-1 张变体 →
            // 总共正好 coverCount 张, 全部进幻灯帧池(cssmvAddCoverSlide)。变体后缀池扩到 8 个角度。
            /* CSSOS_WAVE_2191 20260925 — Jing:「把 8 张上限改掉, 让封面数跟着 ♪ 数走。」
             *
             * 上限【不止是那个数字】: 变体后缀池本来正好 8 条, slice(0, n-1) 用完就没了。
             * 只把 Math.min(8,…) 改大, ♪9 往后会共用同一条提示词 —— 生成出来长得一样,
             * 正好毁掉「六张张张不同」那个效果。所以数字和池子必须一起改。
             *
             * 前 8 条【一个字不动】(W220.A 纪律: 没让改的不碰), 后面按
             * 【取景 × 光线/时辰】两轴组合续上 —— 两轴相乘天然不重样, 也不用手写几十条。
             * 仍留一个 64 的硬顶: 每张都是真花钱的图, 一次请求要几百张一定是哪里算错了,
             * 而不是用户的真实意图(钱包刹车之外再加一道结构性的刹车)。 */
            const _coverCount = Math.max(1, Math.min(64, Number(state.coverCount) || 3));
            const _zh = (globalThis.currentLocale === "zh");
            const _baseZh = ["，特写", "，广角", "，侧光", "，柔雾", "，逆光剪影", "，俯拍", "，黄金时刻", "，雨夜霓虹"];
            const _baseEn = [", close-up framing", ", wide-angle composition", ", rim light", ", soft haze", ", backlit silhouette", ", high-angle shot", ", golden hour", ", rainy neon night"];
            const _axis2Zh = ["", "，黎明", "，暮色", "，雪霁", "，薄暮流云", "，深夜静谧", "，晨雾", "，星夜"];
            const _axis2En = ["", ", at dawn", ", at dusk", ", after snowfall", ", drifting clouds at twilight", ", deep-night stillness", ", morning mist", ", starlit night"];
            const _base = _zh ? _baseZh : _baseEn;
            const _axis2 = _zh ? _axis2Zh : _axis2En;
            const _need = Math.max(0, _coverCount - 1);   // 主封面已出 1 张
            const variationSuffixes = [];
            for (let _i = 0; _i < _need; _i++) {
              variationSuffixes.push(_base[_i % _base.length] + _axis2[Math.floor(_i / _base.length) % _axis2.length]);
            }
            // CSSOS_WAVE_833 — show the live "封面 N/总数" count the user asked for
            // (primary cover already landed = 1, each variation bumps the tally).
            let _coverDone = 1;
            // Keep state "done" (primary cover already landed → pipeline moved on);
            // only the DETAIL text counts up so the progress weighting never regresses.
            try {
              setStage("cover", "done", copy(
                "Cover " + _coverDone + "/" + _coverCount,
                "封面 " + _coverDone + "/" + _coverCount
              ));
            } catch (_cs0) {}
            variationSuffixes.forEach(function (suffix) {
              postJson(
                "/api/mv/plate",
                withEngine("cover", {
                  prompt: _coverBase + coverSuffix + styleSuffix + suffix,
                  // W2137 — 变体也必须带 work_id; W2161 去掉"回落到正在播的作品"(见上方主调用点注释)。
                  work_id: String(state.workId || "") || undefined,
                  ratio: state.outputSpec && state.outputSpec.runwayImageRatio
                    ? state.outputSpec.runwayImageRatio
                    : null
                })
              )
                .then(function (extra) {
                  if (!extra || !extra.image_url) return;
                  if (plateRun.urls.indexOf(extra.image_url) === -1) {
                    plateRun.urls.push(extra.image_url);
                    /* W2546 — 8K 一张要一两分钟, 常常比作品存库还晚。晚到的也是付过钱的, 补存进去。 */
                    if (plateRun.workId) attachLatePlates(plateRun);
                  }
                  if (state.plateRun !== plateRun) return;   // 页面已经在做下一首: 图存好就行, 不动它的界面
                  /* W2550 — 好一张就给创作画面一张。播放器那边只在它正放着【这一首】时才加,
                   * 否则晚到的图会混进用户已经切过去的别的歌。 */
                  const _onStage = cinemaLiveAddSlide(extra.image_url);
                  const _playerWid = String(globalThis.__cssosCurrentWorkId || "");
                  const _playerIsThis = plateRun.workId ? _playerWid === String(plateRun.workId) : !_onStage;
                  if (_playerIsThis && typeof globalThis.cssmvAddCoverSlide === "function") {
                    globalThis.cssmvAddCoverSlide(extra.image_url);
                  }
                  _coverDone += 1;
                  try {
                    setStage("cover", "done", copy(
                      "Cover " + _coverDone + "/" + _coverCount,
                      "封面 " + _coverDone + "/" + _coverCount
                    ));
                  } catch (_cs1) {}
                })
                .catch(function (_err) { /* variation failures are non-fatal */ });
            });
          } else {
            // W2140 — lite 只要主定妆照那一张(Jing 定的), 不出变体。
            try { console.info("[mv-pipeline][plate] lite 档 — 只出 1 张定妆照"); } catch (_e) {}
          }
        } catch (_variationsErr) { /* non-blocking UX; swallow */ }
        return cover;
      }

      // CSSOS_MV_DAG_WAVE_2_7C 20260507 — Jing
      // Cover/lyrics/music/video/subs/compose all run via the DAG executor
      // below (after every stage helper is declared). Cover task wraps
      // runCoverStage with the same setStage/recordEngine semantics the
      // legacy IIFE used so behavior is byte-identical.

      // Stage 2 — lyrics (real LLM call when user provided no lyrics)
      // CSSOS_MV_DAG_WAVE_2_7B 20260507 — body lifted into runLyricsStage()
      // so both legacy IIFE path and DAG executor path can call it.
      // CSSOS_MV_DAG_WAVE_7B 20260508 — pure-helper refactor:
      //   • returns { lyrics, sections, shotScripts, title, engineRecord,
      //     userProvided, _resp } so caller can sequence applyStageOutput +
      //     recordEngine + dispatchStageEvents deterministically.
      //   • setStage / recordEngine / state mutations / lyrics-updated event
      //     and syncWatchOutputs are owned by the DAG callback.
      //   • Advanced-Settings writeDom block remains inline as a
      //     fire-and-forget UX echo (idempotent fill-empty, not part of the
      //     pipeline correctness contract). deriveSettingsForUserLyrics IIFE
      //     also stays inline (already async/non-deterministic).
      async function runLyricsStage(state, _opts) {
      if (!(STAGE_ORDER.indexOf("lyrics") >= resumeStartIdx)) return null;
      /* CSSOS_WAVE_209 20260516 — Jing: "歌词，就是源头，源头不干净，下游
       * 的水都是脏的". A user's prior session can leave a 4-character
       * leftover (e.g. "西部狂野") in the lyrics textarea. The original
       * truthy check treated this as USER-PROVIDED lyrics → skipped the
       * LLM → Suno was handed 4 chars as the entire song body → DB row
       * committed with garbage lyrics. New rule: text is "user-provided"
       * ONLY if it's BOTH ≥200 chars AND contains at least one of the
       * 京典 section markers ([Verse N] / [Chorus N] / [Outro]). Anything
       * shorter is treated as a title/theme hint, attached to the prompt
       * so the LLM still runs and produces real 40-50 line, 10-section
       * lyrics. The leftover snippet doesn't pollute the output. */
      const _rawLyrics = String(state.lyrics || "").trim();
      const _hasJingdianMarker = /\[(Verse|Chorus|Bridge|Outro|Intro|Hook)/i.test(_rawLyrics);
      const _userProvidedLyrics =
        _rawLyrics.length >= 200 && _hasJingdianMarker;
      if (!_userProvidedLyrics && _rawLyrics) {
        // Demote leftover snippet to a prompt hint; clear the field so
        // the LLM can output a fresh lyric body.
        console.info(
          "%c[mv-pipeline][W209] demoting short lyric snippet to prompt hint: %s",
          "color:#a40;font-weight:bold",
          _rawLyrics.slice(0, 80)
        );
        // Append as a parenthetical hint to the prompt (LLM treats it as inspiration).
        const _hint = _rawLyrics.slice(0, 200);
        const _existingPrompt = String(state.prompt || "").trim();
        if (_existingPrompt && !_existingPrompt.includes(_hint)) {
          state.prompt = `${_existingPrompt}\n[Inspiration: ${_hint}]`;
        }
        // Clear so the LLM path runs.
        state.lyrics = "";
        const _taLyrics = document.getElementById("mvp-lyrics");
        if (_taLyrics) _taLyrics.value = "";
      }
      if (!_userProvidedLyrics) {
        // CSSOS_WAVE_198 20260516 — Jing: "歌词引擎输出 25 项信息，总是保留
        // 上一次的歌词…我要求：在输出歌词等 25 项信息前，首先要全面清除
        // 旧的，确保回灌全新的内容". When we're about to regenerate lyrics
        // from a fresh prompt, every downstream-derived field is now stale.
        // Wipe them so the new lyrics don't inherit the previous title /
        // music style / BPM / shot scripts / audio etc.
        //
        // We keep INPUT fields (prompt, style hint, language, civilization,
        // personId, workId, coverPool, etc.) and CONFIG fields (tier,
        // tierCapSecs, targetDurationSecs). Everything else is output and
        // gets nuked here.
        const _w198Reset = function () {
          // Lyrics output
          state.title = "";
          state.sections = null;
          state.shotScripts = null;
          // Derived musical settings (these are the 25-ish fields the
          // lyrics LLM emits in derived_settings and that downstream
          // music / video stages pick up)
          state.derivedSettings = null;
          state.derived_settings = null;
          state.workType = null;
          state.voiceGender = null;
          state.tempoBpm = null;
          state.musicKey = null;
          state.genre = null;
          state.mood = null;
          state.instrument = null;
          state.ambience = null;
          state.vocalStyle = null;
          state.ensembleStyle = null;
          state.instrumentation = null;
          state.sectionForm = null;
          state.articulationBias = null;
          state.voicingRegister = null;
          state.expressionCcBias = null;
          state.inspirationNotes = null;
          state.referenceArtists = null;
          // Music stage output
          state.audioUrl = "";
          state.audioUrlBackendOnly = null;
          state.altAudioUrl = "";
          state.duration = 0;
          state.altDuration = 0;
          state.alignedLyrics = null;
          state.karaJson = null;
          state.targetDurationSecs = 0;
          // Video stage output
          state.videoUrl = null;
          state.videoSegments = null;
          state.videoDurSecs = 0;
          // Subs stage output
          state.subtitlesSrt = null;
          state.subtitlesAss = null;
          // Per-stage engine record (so cost / engine attribution starts fresh)
          state.engines = {};
          // Broadcast the wipe so any panel listening to lyrics-updated
          // can clear its own cached display BEFORE the new LLM call
          // returns (prevents the user briefly seeing OLD lyrics in the
          // textarea while the new request is in flight).
          /* CSSOS_WAVE_2025 20260828 — 这道清空【从来没有生效过】。
           * 现象(Jing 截图): 标题已经是「Σαπφώ · 萨福三部曲」, 影院 hero 左下角
           * 流的却是上一部【鲁米的波斯语歌词】。
           * 根因两条, 各自单独就足以让它失效:
           *   ① 派发目标错了 —— 这里发在 globalThis(window), 而三个显示歌词的监听器
           *      (app.mv-early-lyrics / 本文件 hero / app.watch-ui) 【全部挂在 document 上】。
           *      window 上派发的事件不会往 document 传(反向才会冒泡, 而且这里 bubbles 还是默认 false)。
           *   ② 就算传到了, app.mv-early-lyrics 里有一句 `if (!d.lyrics) return;` ——
           *      空字符串的【清空指令】被当成"没内容"直接丢掉。
           * 真正的歌词事件(本文件另两处)发的是 document, 所以它们能显示、却清不掉。
           * 现在: 与真实歌词事件【同一个派发目标】。 */
          try {
            document.dispatchEvent(new CustomEvent("cssmv:lyrics-updated", {
              detail: { lyrics: "", wipe: true, source: "mv-pipeline-panel" }
            }));
          } catch (_e) {}
        };
        _w198Reset();
        console.info(
          "%c[mv-pipeline][lyrics] W198 state reset — cleared 25+ output fields before new generation",
          "color:#0a8;font-weight:bold"
        );
        // P2-41 Jing 2026-04-18: pass language + civilization to LLM so the
        // lyrics come back in the intended locale and cultural frame. Without
        // this, the backend default prompt always produces EN/ZH lyrics.
        //
        // CSSOS_PHASE2_CIVILIZATION_LYRICS_V2 20260430 #219b — Jing
        // "lang=en civ=(none) frame=(none) ... 输出英文歌词，请再继续修复，
        //  让文明真正智能联动."
        //
        // Root cause of the previous miss: `resolveUiPrimaryLanguageModule`
        // defaults to "en" when nothing's been set explicitly, so it ALWAYS
        // returned a value — and the title-script inference branch (which
        // would have caught `妲己` as zh) never ran because it was last in
        // the chain.
        //
        // New priority (highest → lowest), with title-script jumping ahead
        // of the UI default because the user's TYPED CONTENT is a stronger
        // signal than a sticky UI flag:
        //   1. Explicit per-run state.language (if MV PIPELINE has its own)
        //   2. Per-run creationState.language explicitly chosen
        //   3. **Title-script inference** (`妲己` Han → zh, kana → ja,
        //      Latin-only → en) — the user's actual content wins over UI
        //      defaults so a Chinese title generates Chinese lyrics even
        //      when the UI was last set to English
        //   4. document.documentElement.lang (current i18n locale)
        //   5. globalThis.resolveUiPrimaryLanguageModule() — UI fallback
        //      (this is the one that defaults to "en" — DEMOTED last)
        //   6. "en" hardcoded last resort
        //
        // Also logs each step so future regressions are traceable.
        // CSSOS_PHASE2_USER_TOUCHED_LANG 20260430 #219d — Jing
        // "state=en creation=en title-script=zh ... → resolved=en, 还是英文歌词"
        // Root cause: state.language and creationState.language come from
        // a sticky default "en" that gets persisted across sessions. The
        // user typed `妲己` (clearly Chinese content) but the default
        // shadowed the actual signal.
        //
        // Fix: only let state.language / creationState.language win if the
        // user EXPLICITLY chose a language via the picker (markCreationField-
        // Touched("language") was called). If they're just defaults, fall
        // through to title-script inference and let the content speak.
        const userTouchedLanguage = (function () {
          try {
            return typeof globalThis.hasCreationFieldTouchedModule === "function" &&
              !!globalThis.hasCreationFieldTouchedModule("language");
          } catch (_e) {
            return false;
          }
        })();
        const stateLangRaw = String(state.language || "").trim().toLowerCase();
        const creationLangRaw = String(
          state.creationLanguage || globalThis.creationState?.language || ""
        ).trim().toLowerCase();
        // Only honor explicit values when user explicitly touched the picker.
        const tryStateExplicit = userTouchedLanguage ? stateLangRaw : "";
        const tryCreationExplicit = userTouchedLanguage ? creationLangRaw : "";
        // Title-script inference. Pull from EVERY likely source (panel
        // input + state) so we don't miss when state.title hasn't synced.
        const titleSource = (function () {
          const panelTitleEl = document.getElementById("mvp-title");
          const panelPromptEl = document.getElementById("mvp-prompt");
          return [
            String(panelTitleEl?.value || "").trim(),
            String(panelPromptEl?.value || "").trim(),
            String(state.title || "").trim(),
            String(state.prompt || "").trim(),
          ].filter(Boolean).join(" ");
        })();
        const tryTitleScript = (function () {
          if (!titleSource) return "";
          // Hiragana/Katakana → ja first (Han is also valid in ja but
          // kana-presence is the strongest "this is Japanese" signal).
          if (/[぀-ゟ゠-ヿ]/.test(titleSource)) return "ja";
          if (/[一-鿿]/.test(titleSource)) return "zh";
          if (/[가-힯]/.test(titleSource)) return "ko";
          if (/[А-я]/.test(titleSource)) return "ru";
          if (/[A-Za-z]/.test(titleSource)) return "en";
          return "";
        })();
        const tryHtmlLang = String(document.documentElement.lang || "").split(/[-_]/)[0].toLowerCase();
        let tryUiModule = "";
        try {
          if (typeof globalThis.resolveUiPrimaryLanguageModule === "function") {
            tryUiModule = String(globalThis.resolveUiPrimaryLanguageModule() || "").trim().toLowerCase();
          }
        } catch (_e) {}
        // CSSOS_PHASE2_NON_LATIN_WINS 20260430 #219e — Jing
        // "user-touched-lang=yes ... title-script=zh ... → resolved=en, 还是英文歌词."
        // The touched-lang flag fires from too many code paths (apply-
        // derive, civilization defaults, etc.) so it can't be trusted as
        // "user explicitly chose this language". A deterministic, user-
        // intent-respecting rule that beats every flag-races: NON-LATIN
        // SCRIPT IN THE TITLE ALWAYS WINS. If the user types `妲己`
        // (Han chars) the lyrics MUST be Chinese. If the title contains
        // hiragana/kana → Japanese. Hangul → Korean. Cyrillic → Russian.
        // Latin-only is ambiguous (en/es/fr/de all share the alphabet)
        // so we fall through to state.language → UI module → "en".
        //
        // This is the stop-asking-questions rule that gets the user
        // what they meant 99% of the time. They can still override by
        // explicitly writing English lyrics into the lyrics box for the
        // run; the user-typed lyrics path bypasses this LLM call entirely.
        /* CSSOS_WAVE_110C 20260510 — Jing
         * Person-MV mode: UI locale ALWAYS wins. The title is the
         * person's mother-tongue name (e.g. "孔子" / "ベートーヴェン"),
         * but the user is browsing in their UI language and wants
         * lyrics in THAT language — Confucius MV in English UI →
         * English lyrics, not Chinese. Title-script-wins rule only
         * applies to AD-HOC MVs where the user typed the non-Latin
         * content themselves.
         *
         * Priority for person MV:
         *   1. user explicit pick (language panel touched)
         *   2. UI locale module
         *   3. html lang attribute
         *   4. fallback "en"
         *
         * Priority for ad-hoc MV (unchanged):
         *   1. non-Latin title-script (user typed → must match)
         *   2. user explicit pick
         *   3. title-script Latin
         *   4. html lang / UI module
         *   5. fallback "en"
         */
        const isPersonMv = !!state.personId;
        const nonLatinScripts = new Set(["zh", "ja", "ko", "ru"]);
        let resolvedLang;
        if (isPersonMv) {
          resolvedLang =
            tryStateExplicit ||
            tryCreationExplicit ||
            tryUiModule ||
            tryHtmlLang ||
            "en";
        } else if (tryTitleScript && nonLatinScripts.has(tryTitleScript)) {
          // Hard override — user typed non-Latin content, lyrics MUST match.
          resolvedLang = tryTitleScript;
        } else {
          resolvedLang =
            tryStateExplicit ||
            tryCreationExplicit ||
            tryTitleScript ||
            tryHtmlLang ||
            tryUiModule ||
            "en";
        }
        const resolvedCiv = String(
          state.civilization ||
          globalThis.creationState?.civilization ||
          ""
        ).trim() || null;
        const resolvedFrame = String(
          state.culturalFrame ||
          globalThis.creationState?.culturalFrame ||
          ""
        ).trim() || null;
        // CSSOS_PHASE2_TRACE_VISIBLE 20260430 #219c — Jing
        // "civilization-cascade v2 都没有出现" — the previous trace used
        // console.info which Safari's "240 messages filtered" hides by
        // default. Promote to console.warn so it survives the default
        // info filter; tag with [VISIBLE] prefix for fast grepping.
        const nonLatinOverride =
          tryTitleScript && nonLatinScripts.has(tryTitleScript);
        console.warn(
          "[VISIBLE][mv-pipeline][lyrics] civilization-cascade v2: " +
          "title-script=" + (tryTitleScript || "(none)") +
          (nonLatinOverride
            ? " [NON-LATIN OVERRIDE — title beats every other signal]"
            : " (latin-only, falling through to state/ui)") +
          " state=" + (tryStateExplicit || "(none)") +
          " creation=" + (tryCreationExplicit || "(none)") +
          " html-lang=" + (tryHtmlLang || "(none)") +
          " ui-module=" + (tryUiModule || "(none)") +
          " user-touched-lang=" + (userTouchedLanguage ? "yes" : "no") +
          " → resolved=" + resolvedLang
        );
        console.warn(
          "[VISIBLE][mv-pipeline][lyrics] " +
          "civ=" + (resolvedCiv || "(none)") +
          " frame=" + (resolvedFrame || "(none)") +
          " title-source=" + (titleSource || "(empty)").slice(0, 60)
        );
        const lyricsResp = await postJson(
          "/api/mv/lyrics",
          withEngine("lyrics", {
            prompt: state.prompt,
            style: state.style || null,
            language: resolvedLang || null,
            civilization: resolvedCiv,
            cultural_frame: resolvedFrame,
            // CSSOS_PHASE2_JINGDIAN_TEMPLATE 20260501 #261 — Jing
            // "歌词引擎没有使用京典模版，而是随机输出歌词结构。请优先
            //  使用京典模版10节歌词结构."
            // Default to the 10-section 京典 template unless a caller
            // explicitly overrides via state.sectionForm.
            section_form: Array.isArray(state.sectionForm) && state.sectionForm.length
              ? state.sectionForm
              : (globalThis.CSSOS_JINGDIAN_SECTIONS
                  ? Array.from(globalThis.CSSOS_JINGDIAN_SECTIONS)
                  : ["Verse 1","Verse 2","Chorus 1","Verse 3","Verse 4",
                     "Chorus 2","Bridge","Chorus 3","Chorus 4","Outro"]),
            template: "jingdian_10",
          })
        );
        // Normalize whatever shape comes back into clean section-divided
        // text BEFORE storing it on state.lyrics — downstream broadcast
        // hands the textarea exactly what the user wants to read.
        const _normLyrics = (typeof globalThis.cssosNormalizeLyricsText === "function")
          ? globalThis.cssosNormalizeLyricsText
          : (s) => String(s || "").trim();
        const _outLyrics = _normLyrics(lyricsResp.lyrics || "");
        // CSSOS_PHASE2_LYRICS_TITLE_BACKFILL 20260505 — title only adopted
        // by applyStageOutput when state.title is still empty.
        const _outTitle = String(lyricsResp.title || "").trim() || null;
        // CSSOS_PHASE2_LYRIC_SECTIONS 20260426 #148-A2 + #148-B — Jing
        // Capture structured sections + shot scripts when LLM emitted them.
        // Both fields are optional in the response — when absent (older
        // models, transient runs) the pipeline falls back to single-clip
        // video and even-divide subtitles, preserving prior behavior.
        const _outSections = Array.isArray(lyricsResp.sections) && lyricsResp.sections.length > 0
          ? lyricsResp.sections
          : null;
        const _outShotScripts = Array.isArray(lyricsResp.shot_scripts) && lyricsResp.shot_scripts.length > 0
          ? lyricsResp.shot_scripts
          : null;
        console.info(
          "%c[mv-pipeline][lyrics] sections=%s shot_scripts=%s",
          "color:#0c0;font-weight:bold",
          _outSections ? _outSections.length : "none",
          _outShotScripts ? _outShotScripts.length : "none"
        );
        // CSSOS_PHASE2_CIV_DERIVED_SETTINGS 20260427 #160 — Jing
        // "所有 Advanced Settings 字段都由 lyrics 引擎根据 UI 主语言文明
        //  联动派生" — apply lyrics-engine-derived settings into the
        // creationState UI so VOICE GENDER, WORK TYPE, DURATION,
        // MUSIC STYLE, TEMPO, KEY, VOCAL STYLE, ENSEMBLE, INSTRUMENTATION,
        // SECTION FORM, REFERENCE ARTISTS all reflect the civilization
        // the lyrics belong to. Only fills empty fields — never overrides
        // a value the user explicitly set.
        try {
          const derived = lyricsResp.derived_settings || lyricsResp.suggested || {};
          const cs = globalThis.creationState;
          const sels = (cs && cs.selections) || {};
          const fillIfEmpty = function (key, value) {
            if (value == null || value === "") return;
            if (cs[key] == null || cs[key] === "" || (typeof cs[key] === "number" && !cs[key])) {
              cs[key] = value;
            }
          };
          if (cs) {
            fillIfEmpty("workType", String(derived.work_type || "").trim());
            fillIfEmpty("duration", Number(derived.duration_secs || 0) || null);
            fillIfEmpty("tempo", Number(derived.tempo_bpm || 0) || null);
            fillIfEmpty("key", String(derived.key || "").trim());
            fillIfEmpty("vocalStyle", String(derived.vocal_style || "").trim());
            fillIfEmpty("ensembleStyle", String(derived.ensemble_style || "").trim());
            fillIfEmpty("instrumentation", String(derived.instrumentation || "").trim());
            fillIfEmpty("sectionForm", String(derived.section_form || "").trim());
            fillIfEmpty("articulationBias", String(derived.articulation_bias || "").trim());
            fillIfEmpty("voicingRegister", String(derived.voicing_register || "").trim());
            fillIfEmpty("expressionCcBias", String(derived.expression_cc_bias || "").trim());
            fillIfEmpty("inspirationNotes", String(derived.inspiration_notes || "").trim());
            fillIfEmpty("referenceArtists", String(derived.reference_artists || "").trim());
            fillIfEmpty("language", String(derived.language || "").trim());
            // VocalGender lives in selections.
            if (derived.voice_gender && (!sels.vocalGender || sels.vocalGender === "")) {
              sels.vocalGender = String(derived.voice_gender).trim();
            }
            // Genre/mood/instrument/ambience also flow through selections.
            if (derived.genre && (!sels.genre || sels.genre === "")) {
              sels.genre = String(derived.genre).trim();
            }
            if (derived.mood && (!sels.mood || sels.mood === "")) {
              sels.mood = String(derived.mood).trim();
            }
            if (derived.instrument && (!sels.instrument || sels.instrument === "")) {
              sels.instrument = String(derived.instrument).trim();
            }
            if (derived.ambience && (!sels.ambience || sels.ambience === "")) {
              sels.ambience = String(derived.ambience).trim();
            }
            console.info(
              "%c[mv-pipeline][derived-settings] applied to creationState: %o",
              "color:#0c0;font-weight:bold", derived
            );
            // CSSOS_PHASE2_DERIVED_TO_DOM 20260429 #168.7b — Jing
            // "其他选项都在静静等待着回灌呢. 比如：标题，声线性别，出处/
            //  故事链接，总视频提纲，音乐结构，分节视频脚本，音乐风格，
            //  速度（BPM），调式，时长（秒），语言，WORK TYPE，
            //  INSTRUMENTATION, 演唱风格, 编制风格, 授权风格包, 外部音频
            //  适配器, 编曲密度, 动态曲线, 段落结构, 奏法偏向, 声部音区,
            //  打击活跃度, EXPRESSION CC BIAS, HUMANIZATION, INSPIRATION
            //  NOTES, REFERENCE ATLAS, DEFAULT LISTEN PRICE, CURRENT
            //  UNIVERSE."
            //
            // CSSOS_PHASE2_EMPTY_DEFAULTS_v3 20260430 #181c — Jing
            // "高级设置面板仍然被自动塞了 15 项数据，应该有 25 项左右选项的
            //  数据吧？应该根据文明智能联动的原则由标题/歌词内容/音乐风格
            //  来影响这些选项的数据的随机输出，并由万能入口们回灌这些数据。"
            //
            // Reversal of #181b: re-enable auto-fill by DEFAULT, because
            // after #219e the cascade actually picks the right language
            // for the content (`妲己` → zh), so the LLM-derived values
            // are NOW civilization-aware (中国风/古风, mandopop, dizi,
            // pipa, etc.) — not the random English-default leak that
            // motivated #181b. The 25 Advanced Settings fields are part
            // of the "content-driven smart cascade" the user wants.
            //
            // Toggle is now OPT-OUT: default `true`. Set
            // `state.allowDerivedSettingsAutoFill = false` to suppress.
            // writeDom still respects user-typed values (won't override).
            const _autoFillAdvancedAllowed = state.allowDerivedSettingsAutoFill !== false;
            // Write derived_settings directly into the DOM input IDs.
            // Only fill empty inputs (don't override user-typed values).
            const writeDom = function (selector, value) {
              if (value == null || value === "") return;
              const el = document.querySelector(selector);
              if (!el) return;
              const cur = String(el.value || "").trim();
              if (cur) return; // don't override user
              el.value = String(value);
              el.dispatchEvent(new Event("input", { bubbles: true }));
              el.dispatchEvent(new Event("change", { bubbles: true }));
            };
            // Always-fill (these are essential for the pipeline + already
            // in the visible top-level form, not the dense Advanced panel):
            //   - title, voice gender, lyrics broadcast, music structure
            // Title — only set if user didn't type one. lyricsResp.title is
            // the engine's chosen title; fall back to lyrics first line.
            writeDom("#creation-title", lyricsResp.title || derived.title);
            writeDom("#mvp-title", lyricsResp.title || derived.title);
            if (!_autoFillAdvancedAllowed) {
              console.info(
                "%c[mv-pipeline][derived-settings] auto-fill OFF (default). " +
                "Advanced Settings inputs stay blank — click the magic wand " +
                "to fill from this run's derived_settings.",
                "color:#888"
              );
            } else {
            // Voice gender select.
            writeDom("#voice-input", derived.voice_gender);
            writeDom("#creation-voice-gender", derived.voice_gender);
            // Sources / story links.
            writeDom("#wiki-sources", derived.story_sources || derived.reference_atlas);
            writeDom("#creation-story-links", derived.story_sources || derived.reference_atlas);
            // Video outline / music structure / section scene prompts.
            writeDom("#video-outline-input", derived.video_outline);
            writeDom("#creation-video-outline", derived.video_outline);
            writeDom("#music-structure-input", derived.music_structure || derived.section_form);
            writeDom("#creation-music-structure", derived.music_structure || derived.section_form);
            writeDom("#section-scene-prompts", derived.section_scene_prompts);
            // Music style + tempo + key + duration + language.
            writeDom("#mvp-style", derived.genre || derived.music_style);
            writeDom("#creation-style", derived.genre || derived.music_style);
            writeDom("#creation-tempo", derived.tempo_bpm);
            writeDom("#creation-key", derived.key);
            writeDom("#creation-duration", derived.duration_secs);
            writeDom("#creation-language", derived.language);
            // Work type.
            writeDom("#creation-work-type", derived.work_type);
            // Instrumentation / vocal style / ensemble / license / adapter.
            writeDom("#creation-instrumentation", derived.instrumentation);
            writeDom("#creation-vocal-style", derived.vocal_style);
            writeDom("#creation-ensemble", derived.ensemble_style);
            writeDom("#creation-license", derived.licensed_style_pack);
            writeDom("#creation-adapter", derived.external_audio_adapter);
            // Arrangement density / dynamics curve / section form / articulation /
            // register / percussion / expression / humanization.
            writeDom("#creation-arrangement-density", derived.arrangement_density);
            writeDom("#creation-dynamics-curve", derived.dynamics_curve);
            writeDom("#creation-section-form", derived.section_form);
            writeDom("#creation-articulation", derived.articulation_bias);
            writeDom("#creation-register", derived.voicing_register);
            writeDom("#creation-percussion", derived.percussion_activity);
            writeDom("#creation-expression-cc", derived.expression_cc_bias);
            writeDom("#creation-humanization", derived.humanization);
            // Inspiration notes / reference atlas.
            writeDom("#creation-inspiration", derived.inspiration_notes);
            writeDom("#creation-reference-atlas", derived.reference_artists || derived.reference_atlas);
            // Default listen price (cents → $X.XX).
            if (derived.default_listen_price_cents != null) {
              const dollars = (Number(derived.default_listen_price_cents) / 100).toFixed(2);
              writeDom("#creation-default-listen", dollars);
            } else if (derived.default_listen_price_usd != null) {
              writeDom("#creation-default-listen", Number(derived.default_listen_price_usd).toFixed(2));
            }
            // Current Universe — civilization summary string.
            writeDom("#creation-current-universe", derived.current_universe || derived.civilization_summary);
            console.info(
              "%c[mv-pipeline][derived-to-dom] echoed derived_settings into Advanced Settings inputs",
              "color:#0c0;font-weight:bold"
            );
            // Re-render Advanced Settings UI so the user sees the filled values.
            try { globalThis.renderAdvancedSettingsModule?.(); } catch (_e) {}
            try { globalThis.syncCreationStateToLegacyInputs?.(); } catch (_e) {}
            } // end if (_autoFillAdvancedAllowed)
          }
        } catch (_derivedErr) {
          console.warn("[mv-pipeline][derived-settings] apply failed:", _derivedErr);
        }
        // P2-31: syncWatchOutputs lifted to dispatchStageEvents("lyrics").
        return {
          lyrics: _outLyrics,
          sections: _outSections,
          shotScripts: _outShotScripts,
          title: _outTitle,
          userProvided: false,
          _resp: lyricsResp,
          cost_cents: lyricsResp.cost_cents || 0,
        };
      } else {
        // User-provided lyrics don't incur LLM cost; still record the stage.
        // CSSOS_MV_DAG_WAVE_7B — engineRecord lifted into applyStageOutput.
        // CSSOS_PHASE2_DERIVE_FROM_USER_LYRICS 20260429 #178 — Jing
        // "标题没有回灌. 声线默认女声. 总视频提纲... 默认应该留空"
        // When user provides lyrics, we skip the lyrics LLM call entirely,
        // so derived_settings (title, voice gender, music style, BPM, key,
        // instrumentation, story sources, video outline, etc.) never get
        // populated. Fire a separate "derive-only" LLM call that takes
        // user lyrics as input and returns ONLY the derived_settings + a
        // good title + sections + shot_scripts. Same /api/mv/lyrics
        // endpoint but with the user's lyrics inlined into the prompt
        // and a system instruction telling the LLM to keep the lyrics
        // unchanged.
        (async function deriveSettingsForUserLyrics() {
          try {
            const deriveResp = await postJson(
              "/api/mv/lyrics",
              withEngine("lyrics", {
                prompt:
                  "Derive a title, video outline, music style, BPM, key, " +
                  "instrumentation, voice gender, vocal style, and full " +
                  "derived_settings envelope for the lyrics below. " +
                  "Do NOT rewrite the lyrics — return them unchanged in " +
                  "the lyrics field. Also produce shot_scripts (one " +
                  "visual scene description per section). Lyrics:\n\n" +
                  String(state.lyrics).slice(0, 4000),
                style: state.style || null,
                language: state.language || state.creationLanguage || null,
                civilization: state.civilization || null,
                cultural_frame: state.culturalFrame || null,
              })
            );
            // Don't overwrite the user's lyrics with whatever LLM returned —
            // user-provided lyrics are sacred. Only adopt sections/shot
            // scripts/derived_settings.
            state.lyricSections =
              Array.isArray(deriveResp.sections) && deriveResp.sections.length > 0
                ? deriveResp.sections
                : null;
            state.shotScripts =
              Array.isArray(deriveResp.shot_scripts) &&
              deriveResp.shot_scripts.length > 0
                ? deriveResp.shot_scripts
                : null;
            // Adopt title if user didn't have one yet.
            if (!state.title && deriveResp.title) {
              state.title = String(deriveResp.title).trim();
            }
            // Apply derived_settings — same logic as the regenerate path.
            const derived = deriveResp.derived_settings || {};
            try {
              const cs = globalThis.creationState;
              if (cs) {
                const fillIfEmpty = function (key, value) {
                  if (value == null || value === "") return;
                  if (
                    cs[key] == null ||
                    cs[key] === "" ||
                    (typeof cs[key] === "number" && !cs[key])
                  ) {
                    cs[key] = value;
                  }
                };
                fillIfEmpty("workType", String(derived.work_type || "").trim());
                fillIfEmpty("duration", Number(derived.duration_secs || 0) || null);
                fillIfEmpty("tempo", Number(derived.tempo_bpm || 0) || null);
                fillIfEmpty("key", String(derived.key || "").trim());
                fillIfEmpty("vocalStyle", String(derived.vocal_style || "").trim());
                fillIfEmpty("ensembleStyle", String(derived.ensemble_style || "").trim());
                fillIfEmpty("instrumentation", String(derived.instrumentation || "").trim());
                fillIfEmpty("sectionForm", String(derived.section_form || "").trim());
                fillIfEmpty("articulationBias", String(derived.articulation_bias || "").trim());
                fillIfEmpty("voicingRegister", String(derived.voicing_register || "").trim());
                fillIfEmpty("expressionCcBias", String(derived.expression_cc_bias || "").trim());
                fillIfEmpty("inspirationNotes", String(derived.inspiration_notes || "").trim());
                fillIfEmpty("referenceArtists", String(derived.reference_artists || "").trim());
                fillIfEmpty("language", String(derived.language || "").trim());
              }
              const writeDom = function (selector, value) {
                if (value == null || String(value).trim() === "") return;
                try {
                  const el = document.querySelector(selector);
                  if (!el) return;
                  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
                    if (!el.value || !String(el.value).trim()) {
                      el.value = String(value);
                      el.dispatchEvent(new Event("input", { bubbles: true }));
                      el.dispatchEvent(new Event("change", { bubbles: true }));
                    }
                  }
                } catch (_e) { /* non-fatal */ }
              };
              writeDom("#creation-title", state.title || derived.title);
              writeDom("#mvp-title", state.title || derived.title);
              writeDom("#voice-input", derived.voice_gender);
              writeDom("#creation-voice-gender", derived.voice_gender);
              writeDom("#wiki-sources", derived.story_sources || derived.reference_atlas);
              writeDom("#creation-story-links", derived.story_sources || derived.reference_atlas);
              writeDom("#video-outline-input", derived.video_outline);
              writeDom("#creation-video-outline", derived.video_outline);
              writeDom("#music-structure-input", derived.music_structure || derived.section_form);
              writeDom("#creation-music-structure", derived.music_structure || derived.section_form);
              // Section scene prompts: VISUAL storyboard per section, NOT lyrics.
              writeDom("#section-scene-prompts", derived.section_scene_prompts);
              writeDom("#mvp-style", derived.genre || derived.music_style);
              writeDom("#creation-style", derived.genre || derived.music_style);
              writeDom("#creation-tempo", derived.tempo_bpm);
              writeDom("#creation-key", derived.key);
              writeDom("#creation-duration", derived.duration_secs);
              writeDom("#creation-language", derived.language);
              writeDom("#creation-work-type", derived.work_type);
              writeDom("#creation-instrumentation", derived.instrumentation);
              writeDom("#creation-vocal-style", derived.vocal_style);
              writeDom("#creation-ensemble", derived.ensemble_style);
              writeDom("#creation-license", derived.licensed_style_pack);
              writeDom("#creation-adapter", derived.external_audio_adapter);
              writeDom("#creation-arrangement-density", derived.arrangement_density);
              writeDom("#creation-dynamics-curve", derived.dynamics_curve);
              writeDom("#creation-section-form", derived.section_form);
              writeDom("#creation-articulation", derived.articulation_bias);
              writeDom("#creation-register", derived.voicing_register);
              writeDom("#creation-percussion", derived.percussion_activity);
              writeDom("#creation-expression-cc", derived.expression_cc_bias);
              writeDom("#creation-humanization", derived.humanization);
              writeDom("#creation-inspiration", derived.inspiration_notes);
              writeDom("#creation-reference-atlas", derived.reference_artists || derived.reference_atlas);
              if (derived.default_listen_price_cents != null) {
                const dollars = (Number(derived.default_listen_price_cents) / 100).toFixed(2);
                writeDom("#creation-default-listen", dollars);
              } else if (derived.default_listen_price_usd != null) {
                writeDom("#creation-default-listen", Number(derived.default_listen_price_usd).toFixed(2));
              }
              writeDom("#creation-current-universe", derived.current_universe || derived.civilization_summary);
              console.info(
                "%c[mv-pipeline][derive-from-user-lyrics] echoed derived_settings into Advanced Settings inputs",
                "color:#0c0;font-weight:bold"
              );
              try { globalThis.renderAdvancedSettingsModule?.(); } catch (_e) {}
              try { globalThis.syncCreationStateToLegacyInputs?.(); } catch (_e) {}
            } catch (_applyErr) {
              console.warn("[mv-pipeline][derive-from-user-lyrics] apply failed:", _applyErr);
            }
          } catch (_deriveErr) {
            console.warn("[mv-pipeline][derive-from-user-lyrics] LLM call failed (non-fatal):", _deriveErr);
          }
        })();
        // P2-31: syncWatchOutputs lifted to dispatchStageEvents("lyrics").
        return {
          lyrics: state.lyrics,
          // sections/shotScripts/title arrive async from the derive IIFE
          // (preserved fire-and-forget behavior). Don't include them in the
          // sync output — applyStageOutput would clobber the eventual async
          // assignments otherwise.
          userProvided: true,
          engineRecord: {
            engine: "user",
            version: "manual",
            provider_model: null,
            cost_cents: 0,
            input_tokens: null,
            output_tokens: null,
          },
          cost_cents: 0,
        };
      }
      } // end runLyricsStage

      // Stage 3 — music
      // CSSOS_MV_DAG_WAVE_2_7B 20260507 — body lifted into runMusicStage()
      // so both legacy IIFE path and DAG executor path can call it.
      // CSSOS_MV_DAG_WAVE_7C 20260508 — pure-helper refactor:
      //   • returns { audioUrl, audioUrlBackendOnly?, duration, alignedLyrics?,
      //     karaJson?, title?, _resp, cost_cents } so caller can sequence
      //     applyStageOutput + recordEngine + dispatchStageEvents +
      //     setStage("done") deterministically.
      //   • setStage / recordEngine / final syncWatchOutputs are owned by
      //     the DAG callback.
      //   • Helper still mutates state.audioUrl / duration / alignedLyrics
      //     INLINE because downstream DOM closures inside the helper
      //     (audio probe, audio prime, take-toggle injection, karaoke
      //     timeline cache seed, take-2 dual-track block) all read these
      //     fields synchronously. applyStageOutput re-applies the same
      //     values from the envelope — idempotent.
      //   • Closure-bound state mutations stay inline by design:
      //       - state.targetDurationSecs (compose-stage fallback)
      //       - state.altAudioUrl / altDuration (dual-track Take 2)
      //       - state.tierCapSecs / userTier (cap-toast)
      //       - state.currentTake / loopMode / _switchToTake / _cycleLoopMode
      //         (closures reference each other)
      //       - cssos:title_resolved (depends on activePipelineRunId)
      //       - watchKaraokeTimelineCache seed (DOM-bound; produces karaJson
      //         which we additionally surface in the return envelope)
      async function runMusicStage(state, _opts) {
      if (STAGE_ORDER.indexOf("music") >= resumeStartIdx) {
      // CSSOS_PHASE2_TARGET_DURATION 20260426 #148-C — Jing
      // "京典模板10节歌词，输出的音乐一般在5分钟左右，现在只有30秒。"
      //
      // Estimate target duration from lyric structure so the music engine
      // generates a track that actually accommodates all the lyrics. We
      // count lyric content lines (skipping section markers like
      // [Verse 1] / **Chorus** / blank separators) and assume ~3.5s per
      // line at typical singing tempo (a verse line with 8-10 syllables
      // sung at 90-110 BPM lands in 3-4 seconds).
      //
      // Floor: 30s (engine min). Ceiling: 300s (ElevenLabs max single
      // call). Pure-instrumental requests use a 90s default — the user's
      // full attention isn't on lyric coverage there.
      let _targetSecs = null;
      try {
        const lyricLines = String(state.lyrics || "")
          .split(/\r?\n/)
          .map(function (s) { return s.trim(); })
          .filter(function (s) {
            if (!s) return false;
            // Skip section markers / parentheticals / asterisk-wrapped
            const stripped = s
              .replace(/^[\*\[\(]+/, "")
              .replace(/[\*\]\)]+$/, "")
              .trim()
              .toLowerCase();
            if (!stripped) return false;
            return ![
              "verse", "verse 1", "verse 2", "verse 3", "verse 4", "verse 5",
              "chorus", "bridge", "outro", "intro", "pre-chorus", "hook"
            ].includes(stripped);
          })
          .length;
        if (lyricLines > 0) {
          const SECS_PER_LINE = 3.5;
          // Add a 12s buffer for intro/outro instrumental.
          _targetSecs = Math.round(lyricLines * SECS_PER_LINE + 12);
          // CSSOS_PHASE2_LONG_SONG 20260428 #168.1 — Jing
          // "我曾在Suno用Extend一首歌到6:30分钟" — bump cap from 300 (5 min)
          // to 600 (10 min) so opera / triptych / film-script lyrics
          // render their full natural length. Backend per-engine adapters
          // re-clamp to whichever maximum each engine supports.
          _targetSecs = Math.max(30, Math.min(_targetSecs, 600));
        } else {
          // CSSOS_PHASE2_INSTRUMENTAL_FULL 20260428 #168.1 — Jing said
          // "歌词需要有多少分钟，就应该有多少分钟" — even instrumental
          // shouldn't be a 90s blip; default to 180s = 3 min minimum.
          _targetSecs = 180;
        }
        console.info(
          "%c[mv-pipeline][music] target_duration=%ds (lyric_lines=%d)",
          "color:#08f;font-weight:bold",
          _targetSecs,
          lyricLines
        );
      } catch (_durErr) {
        console.warn("[mv-pipeline][music] duration estimate failed, falling back to engine default:", _durErr);
        _targetSecs = null;
      }
      // CSSOS_PHASE2_MUSIC_STYLE_ENRICH 20260429 #186 — Jing
      // "我们高级设置面板里的所有那些参数，都编进去了吗？"
      // Pull every Advanced-Settings DOM input that informs the music
      // engine and concatenate into the `music_style` text so the
      // sidecar's positive_global_styles array sees them. Skip empty
      // fields. Order matters: genre first (sets the family), then
      // tempo/key (musical anchor), then ensemble/instrumentation
      // (timbral palette), then voice attributes, then dynamics nuance.
      const _enrichMusicStyle = () => {
        // CSSOS_PHASE2_STYLE_NOISE_FILTER 20260430 #213 — Jing
        // Several Advanced-Settings fields default to literally "1" or
        // "Verse 1" when the LLM derive step couldn't infer a real value.
        // Emitting "1 arrangement, Verse 1 form, 1 humanization" into the
        // Suno style field caused V5 to interpret the song as a one-section
        // Verse-1 demo and stop after ~40s. Filter those noise values out.
        const isNoise = (raw) => {
          const t = String(raw || "").trim();
          if (!t) return true;
          if (t.toLowerCase() === "auto") return true;
          if (t.startsWith("creation.option")) return true;
          // Pure single number ("1", "2"): meaningless density indicator.
          if (/^\d{1,2}$/.test(t)) return true;
          // "Verse 1", "Section 1", "Chorus 1": auto-derive placeholder
          // (the lyrics will already imply the actual structure).
          if (/^(verse|section|chorus|bridge|intro|outro|hook)\s*\d*$/i.test(t)) {
            return true;
          }
          return false;
        };
        const readVal = (id) => {
          const el = document.getElementById(id);
          if (!el) return "";
          const v = String(el.value || el.textContent || "").trim();
          return isNoise(v) ? "" : v;
        };
        const parts = [];
        const baseStyle = String(state.style || "").trim();
        if (baseStyle) parts.push(baseStyle);
        // CSSOS_PHASE2_STYLE_FROM_LYRICS 20260430 #213 — Jing
        // Detect actual song structure from the lyrics' bracket markers
        // (`[Verse]`, `[Chorus]`, `[Bridge]`, `[Act I]`, `[Scene I]`, etc.)
        // and emit a real form descriptor like "Verse-Chorus-Bridge form"
        // — much better than a hardcoded "Verse 1 form" placeholder.
        try {
          const lyricsText = String(state.lyrics || "");
          const sectionMarkers = (lyricsText.match(/\[([^\]\n]{1,40})\]/g) || [])
            .map((m) => m.slice(1, -1).trim().toLowerCase())
            .map((s) => {
              if (/^verse/.test(s)) return "Verse";
              if (/^chorus/.test(s)) return "Chorus";
              if (/^bridge/.test(s)) return "Bridge";
              if (/^pre[-\s]?chorus/.test(s)) return "Pre-Chorus";
              if (/^post[-\s]?chorus/.test(s)) return "Post-Chorus";
              if (/^hook/.test(s)) return "Hook";
              if (/^intro/.test(s)) return "Intro";
              if (/^outro/.test(s)) return "Outro";
              if (/^interlude/.test(s)) return "Interlude";
              return "";
            })
            .filter(Boolean);
          // Dedupe consecutive duplicates (Verse Verse Chorus → Verse Chorus)
          // and dedupe overall to make a clean form descriptor.
          const uniqueOrdered = [...new Set(sectionMarkers)];
          if (uniqueOrdered.length >= 2) {
            parts.push(uniqueOrdered.join("-") + " form");
          }
        } catch (_e) { /* lyric parsing best-effort */ }
        const language = readVal("creation-language");
        if (language) parts.push(language + " vocals");
        const bpm = readVal("creation-tempo");
        if (bpm) parts.push(bpm + " BPM");
        const key = readVal("creation-key");
        if (key) parts.push(key + " key");
        const voiceGender = readVal("creation-voice-gender") || readVal("voice-input");
        if (voiceGender) parts.push(voiceGender.toLowerCase() + " lead vocal");
        const vocalStyle = readVal("creation-vocal-style");
        if (vocalStyle) parts.push(vocalStyle);
        const ensemble = readVal("creation-ensemble") || readVal("creation-ensemble-style");
        if (ensemble) parts.push(ensemble);
        const instrumentation = readVal("creation-instrumentation");
        if (instrumentation) parts.push(instrumentation);
        const percussion = readVal("creation-percussion");
        if (percussion) parts.push(percussion + " percussion");
        const arrangementDensity = readVal("creation-arrangement-density");
        if (arrangementDensity) parts.push(arrangementDensity + " arrangement");
        const dynamicsCurve = readVal("creation-dynamics-curve");
        if (dynamicsCurve) parts.push(dynamicsCurve + " dynamics");
        const articulation = readVal("creation-articulation");
        if (articulation) parts.push(articulation + " articulation");
        const register = readVal("creation-register");
        if (register) parts.push(register + " register");
        const sectionForm = readVal("creation-section-form");
        if (sectionForm) parts.push(sectionForm + " form");
        const expressionCc = readVal("creation-expression-cc");
        if (expressionCc) parts.push("expression: " + expressionCc);
        const humanization = readVal("creation-humanization");
        if (humanization) parts.push(humanization + " humanization");
        const inspiration = readVal("creation-inspiration");
        if (inspiration) parts.push("inspired by " + inspiration);
        // Dedupe while preserving order; cap total to ~2000 chars (was
        // 600 — Jing #187 wants room for many positive_global_styles
        // entries on long-form pieces). ElevenLabs Music's prompt window
        // tolerates ~4k easily; 2000 leaves headroom + a safety belt
        // against pathological enrichment of every field.
        const seen = new Set();
        const deduped = [];
        for (const p of parts) {
          const key = p.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            deduped.push(p);
          }
        }
        const joined = deduped.join(", ");
        return joined.length > 2000 ? joined.slice(0, 2000) : joined;
      };
      const _enrichedStyle = _enrichMusicStyle();
      console.info(
        "%c[mv-pipeline][music] enriched style → %s",
        "color:#08f", _enrichedStyle.slice(0, 200) + (_enrichedStyle.length > 200 ? "…" : "")
      );
      // CSSOS_PHASE2_MAKE_INSTRUMENTAL_TOGGLE 20260429 #188 — Jing
      // "make_instrumental 请在高级设置面板才参数开关". Read it from
      // the new checkbox in Advanced Settings; default off so existing
      // behaviour stays the same when the user never touches it.
      const _instrumentalCheckbox = document.getElementById("creation-make-instrumental");
      // CSSOS_WAVE_182 — seed.make_instrumental forces instrumental
      // BGM for shortplay episodes (the script is dialogue, not lyrics
      // to sing). Same flag also keys music-engine preference toward
      // Mubert / Stable Audio over Suno via seed.prefer_music.
      const _seedRef = (typeof globalThis.cssosMvPipelinePanelState === "function"
        && globalThis.cssosMvPipelinePanelState() && globalThis.cssosMvPipelinePanelState()._seed)
        || (state && state._seed) || null;
      const _seedInstrumental = !!(_seedRef && (_seedRef.make_instrumental || _seedRef.instrumental));
      const _makeInstrumental = _seedInstrumental
        || !!(_instrumentalCheckbox && _instrumentalCheckbox.checked);
      const _seedPreferMusic = (_seedRef && Array.isArray(_seedRef.prefer_music) && _seedRef.prefer_music.length)
        ? _seedRef.prefer_music.slice(0, 6)
        : null;
      const _musicPayload = withEngine("music", {
        prompt: state.prompt,
        music_style: _enrichedStyle || state.style || null,
        lyrics: _makeInstrumental ? null : state.lyrics,
        make_instrumental: _makeInstrumental,
        ...(_seedPreferMusic ? { prefer: _seedPreferMusic } : {}),
        // CSSOS_PHASE2_KIE_TITLE 20260429 #207 — Jing
        // Pass the user's actual song title to Suno. Without this the
        // backend was deriving title from prompt's first line, which Suno
        // treats as a strong style/voice hint — bad titles tilted the
        // arrangement off (Mount Hermon Oath rendered as a generic
        // "battle anthem"-titled track). Empty title → backend falls
        // back to prompt-derived; either way the field is plumbed.
        title: String(state.title || "").trim() || null
      });
      if (_targetSecs && _targetSecs > 0) {
        _musicPayload.target_duration_secs = _targetSecs;
        // CSSOS_PHASE2_PRESERVE_TARGET_DURATION 20260429 #176 — Jing
        // "3分多钟的那个媒体呢？请接进来"
        // Stash the lyric-derived target duration so the compose stage
        // can fall back to it when ElevenLabs returns duration_secs=null
        // (sync-binary path). Without this, compose plans 60s slideshow
        // and ffmpeg -shortest cuts the actual 226s audio to 60s.
        state.targetDurationSecs = _targetSecs;
      }
      const music = await postJson("/api/mv/music", _musicPayload);
      // CSSOS_PHASE2_FILE_URL_GUARD 20260426 #144 — Jing
      // "Not allowed to load local resource: file:///tmp/cssos-music/eleven-sync-..."
      // ElevenLabs sync stage delivers a backend-local file:// path. The
      // backend's compose pipeline handles file:// (#124), but the FRONTEND
      // <audio> element rejects file:// URLs as a security violation. If
      // the engine returns file://, suppress it from frontend playback —
      // the compose step still has the file path for ffmpeg, but the user
      // doesn't try to play raw file:// from a webpage.
      const _rawAudioUrl = String(music.audio_url || "").trim();
      if (_rawAudioUrl.startsWith("file://")) {
        console.warn(
          "[mv-pipeline] music engine returned file:// URL — frontend " +
          "cannot play this directly. Compose stage will still consume " +
          "it via the backend file-aware download path. URL:", _rawAudioUrl
        );
        // Keep the path internally for compose payload, expose empty to
        // any frontend player that would otherwise try to fetch it.
        state.audioUrlBackendOnly = _rawAudioUrl; // for compose() payload
        state.audioUrl = ""; // prevents <audio>.src = file:// CORS/security trap
      } else {
        state.audioUrl = _rawAudioUrl;
        state.audioUrlBackendOnly = null;
      }
      state.duration = Number(music.duration_secs || 0);
      // CSSOS_PHASE2_AUDIO_PROBE 20260430 #217 — Jing
      // "frontend slideshow planner 反向延展（音频更长时不再 freeze 最后一帧）"
      // The slideshow planner already targets state.duration when computing
      // segment counts, so reverse-extend math is correct in the common
      // path. The one residual case where video < audio: ElevenLabs
      // sync-binary returns duration_secs=null, leaving state.duration=0
      // and falling back to a 200s default that may not match the actual
      // mp3. As a safety net, asynchronously load the audio's metadata
      // and patch state.duration if it differs by >2s — ffmpeg will then
      // get a planner output that matches the real audio length.
      try {
        if ((!state.duration || state.duration < 2) && state.audioUrl) {
          const probe = new Audio();
          probe.preload = "metadata";
          probe.src = state.audioUrl;
          probe.addEventListener("loadedmetadata", () => {
            const measured = Number(probe.duration || 0);
            if (measured > 2 && Math.abs((state.duration || 0) - measured) > 2) {
              console.info(
                "%c[mv-pipeline][audio-probe] patched state.duration: %s → %s (engine reported missing/short)",
                "color:#08f",
                String(state.duration || 0).slice(0, 6),
                measured.toFixed(2)
              );
              state.duration = measured;
            }
          }, { once: true });
        }
      } catch (_e) { /* metadata probe best-effort */ }
      // CSSOS_PHASE2_KEEP_HEURISTIC_TITLE 20260504 — Jing
      // "进度条下面的 music，就不要再显示旧的 prompt 做标题，而是提炼
      //  出来的新标题".
      // The heuristic title-extractor (or LLM-derive) already filled
      // state.title with a short, human-readable title (e.g. "KN" from
      // a long instruction prompt). Suno's response.music.title is
      // sometimes the long prompt verbatim — overwriting state.title
      // with it would re-pollute every downstream surface (Watch
      // banner, music card, work record). Only adopt Suno's title
      // when our state.title is empty.
      if (!String(state.title || "").trim()) {
        state.title = String(music.title || "").trim();   // P2-31: capture title for Watch editors
      }
      // CSSOS_PHASE2_DUAL_TRACK 20260430 #208 — Jing
      // Capture Take 2 (Suno returns 2 clips per generation). Watch panel
      // surfaces a toggle so users can A/B between takes without paying
      // for a second generation. Single-track engines leave alt_audio_url
      // null and the toggle is hidden.
      const _altUrl = String(music.alt_audio_url || "").trim();
      if (_altUrl && !_altUrl.startsWith("file://")) {
        state.altAudioUrl = _altUrl;
        // CSSOS_PHASE2_TAKE2_BACKSTOP 20260501 #254 — Jing
        // "刚才第一对歌的第二首歌没有播放就直接进入第二对歌."
        // Suno often returns alt_duration_secs=0/null. Fall back to
        // Take 1's duration (Suno takes are typically same length) so
        // the take-switch backstop has a sane upper bound. Without this
        // the backstop falls back to a 60s minimum and prematurely
        // advances during a 3-minute Take 2.
        state.altDuration = Number(
          music.alt_duration_secs || music.duration_secs || 0
        );
      } else {
        state.altAudioUrl = "";
        state.altDuration = 0;
      }
      // CSSOS_PHASE2_PRIME_PIPELINE_AUDIO 20260430 #240 — Jing
      // "万能入口们输出完2首歌，播完第一首，进入第二首的时候，没有声音,
      //  必须手动点一下。请修复，不需要点击."
      //
      // Pipeline-generated output: when the music stage finishes we have
      // both Take 1 (state.audioUrl) and Take 2 (state.altAudioUrl) URLs.
      // The video element is the one that auto-plays (with Take 1 baked
      // in), but the <audio> element is never user-activated. By the
      // time Take 1 ends and switchToTake(2) calls audio.play(), the
      // browser treats it as a fresh-element first-play and rejects.
      //
      // Fix: prime the <audio> element NOW (we still have sticky user
      // activation from the "Start Pipeline" click), with src=Take 1 +
      // muted=true + play(). Once it's been play()'d once, future src
      // swaps + unmutes work without an autoplay prompt. The MUTED play
      // is also explicitly allowed by every browser regardless of
      // gesture state, so this can't fail silently.
      // CSSOS_PHASE2_PRIME_NO_MUTE 20260501 #256 — Jing
      // "为什么也默认静音音乐呢？请修复，无论是在什么环境中..."
      //
      // Don't preemptively mute the video. Safari silently resolves
      // audio.play() with muted=true then pauses the element when we
      // unmute it without a fresh user gesture — the result is total
      // silence (video muted + audio paused).
      //
      // New strategy: video plays Take 1 with its baked-in audio
      // (the engine ALWAYS includes Take 1 in the MP4). The <audio>
      // element gets PRIMED with Take 1 URL + muted play(), but we
      // never unmute it on Take 1. Switching to Take 2 is the only
      // path that mutes the video and unmutes the audio element —
      // and that path always runs from a fresh user gesture (click
      // on ♪2 pill, or ended event in an already-active gesture
      // chain), so Safari is happy.
      try {
        if (state.audioUrl && !String(state.audioUrl).startsWith("file://")) {
          const audioEl = document.getElementById("watch-audio-preview");
          if (audioEl) {
            audioEl.src = state.audioUrl;
            audioEl.muted = true; // stays muted on Take 1; user hears video
            audioEl.load && audioEl.load();
            const primePromise = audioEl.play && audioEl.play();
            if (primePromise && typeof primePromise.then === "function") {
              primePromise.catch(() => {}); // silent prime; video has the sound
            }
          }
        }
      } catch (_primeErr) { /* prime best-effort */ }
      // 创建点 1/2 —— 见本文件顶部 W2453 说明。另一处在下面的
      // globalThis.__cssosInjectTakeToggle 里, 改这里必须一起改那里。
      try {
        const watchScreen = document.querySelector(".watch-frame .watch-screen") || document.getElementById("watch-panel");
        /* W2453 — 右上角 ♪1/♪2 切换器已撤。只清理残留, 永不创建。 */
        {
          const _stale2453 = document.getElementById("watch-take-toggle");
          if (_stale2453 && _stale2453.parentNode) _stale2453.parentNode.removeChild(_stale2453);
        }
        if (false && watchScreen && state.altAudioUrl) {
          let toggle = document.getElementById("watch-take-toggle");
          if (!toggle) {
            toggle = document.createElement("div");
            toggle.id = "watch-take-toggle";
            toggle.style.cssText =
              "position:absolute;top:12px;right:12px;display:flex;gap:4px;" +
              "background:rgba(0,0,0,0.55);backdrop-filter:blur(8px);" +
              "border:1px solid rgba(255,255,255,0.18);border-radius:999px;" +
              "padding:3px;z-index:30;font-size:12px;font-weight:600;letter-spacing:.04em;";
            const mkBtn = (label, take) => {
              const b = document.createElement("button");
              b.type = "button";
              b.dataset.take = String(take);
              b.textContent = label;
              b.style.cssText =
                "background:transparent;color:rgba(255,255,255,0.65);" +
                "border:none;padding:6px 14px;border-radius:999px;" +
                "cursor:pointer;transition:all .15s ease;";
              b.addEventListener("click", () => {
                try { switchToTake(take); } catch (e) { console.warn("[take-toggle]", e); }
              });
              // CSSOS_PHASE2_LOOP_MENU 20260430 #208 — right-click cycles
              // loop modes for that take (off → single → both takes).
              b.addEventListener("contextmenu", (ev) => {
                ev.preventDefault();
                try { cycleLoopMode(take); } catch (e) { console.warn("[take-loop]", e); }
              });
              return b;
            };
            // CSSOS_PHASE2_DUAL_TRACK 20260430 #227 — Jing
            // "请在后台去掉这些'Take 2'。这是单曲，先循环自己的两首,
            //  再播放别人的." Drop the "Take" framing — to the user
            // these are simply two songs that share a title and play
            // back-to-back. Labels become "♪ 1" / "♪ 2".
            toggle.appendChild(mkBtn("♪ 1", 1));
            toggle.appendChild(mkBtn("♪ 2", 2));
            watchScreen.style.position = watchScreen.style.position || "relative";
            watchScreen.appendChild(toggle);
          }
          // Highlight active take.
          const active = state.currentTake || 1;
          toggle.querySelectorAll("button").forEach((b) => {
            const isActive = Number(b.dataset.take) === active;
            b.style.background = isActive ? "rgba(0,245,160,0.25)" : "transparent";
            b.style.color = isActive ? "#00f5a0" : "rgba(255,255,255,0.65)";
          });
          /* CSSOS_WAVE_205 20260516 — Jing: "每次输出结束，都只播放第一首
           * 歌而已，第二首歌呢？" By default, when Take 1's video.ended
           * fires, the up-next-strip's natural advance kicks in and skips
           * Take 2 entirely. Fix: install a one-shot `ended` listener on
           * the VIDEO element (Take 1's audio is baked into the MP4) so
           * that as soon as Take 1 finishes, we auto-switch to Take 2.
           * Only fires when currentTake === 1; Take 2 ending falls
           * through to natural next-round/next-work advance. */
          try {
            const videoEl = document.getElementById("watch-video");
            if (videoEl) {
              // Remove any previous W205 handler so it doesn't accumulate.
              if (state._w205AutoTake2Handler) {
                videoEl.removeEventListener("ended", state._w205AutoTake2Handler);
              }
              state._w205AutoTake2Handler = function () {
                try {
                  if ((state.currentTake || 1) === 1 && state.altAudioUrl) {
                    console.info(
                      "%c[mv-pipeline][W205] Take 1 ended → auto-switching to Take 2",
                      "color:#0a8;font-weight:bold"
                    );
                    switchToTake(2);
                  }
                } catch (e) { console.warn("[W205][auto-take2]", e); }
              };
              videoEl.addEventListener("ended", state._w205AutoTake2Handler);
            }
          } catch (_e) { /* auto-take2 wiring best-effort */ }
        }
      } catch (_e) { /* toggle injection best-effort */ }
      // Helper closures hoisted onto state for context-menu reuse.
      // CSSOS_PHASE2_DUAL_TRACK 20260430 #228 — Jing
      // "胶囊已经显示 ♪ 1 / ♪ 2 切换，但是切换之后，没有自动播放。
      //  严格说自动播放了画面，但是没有自动播放音频."
      // Audio comes from <audio> only; video is always muted.
      // play() rejection (autoplay policy in ended-event handler) is
      // surfaced via console + toast + one-tap recover instead of being
      // swallowed silently.
      const switchToTake = (take) => {
        const url = take === 2 ? state.altAudioUrl : state.audioUrl;
        if (!url) {
          if (typeof globalThis.showToast === "function") {
            const _lc = (typeof loginCopy === "function" ? loginCopy : (en) => en);
            globalThis.showToast(_lc(`♪ ${take} unavailable for this work.`,
                                     `♪ ${take} 暂不可用。`));
          }
          return;
        }
        state.currentTake = take;
        const audioEl = document.getElementById("watch-audio-preview");
        const videoEl = document.getElementById("watch-video");
        // CSSOS_WAVE_220B_B3 20260520 — Jing: Take 2 is a full sibling MV.
        // Switch the ENTIRE MV — title, video source, duration, slideshow
        // pool — not just the audio. Reads per-take metadata published by
        // app.market-commerce.js. Defensive: only swaps a field when the
        // metadata carries it (older single-video works fall through to
        // the shared-video behaviour below).
        var _tm = null;
        try { _tm = globalThis.__cssosTakeMeta && globalThis.__cssosTakeMeta[take]; } catch (_e) {}
        if (_tm) {
          try {
            if (_tm.title) {
              var _tEl = document.getElementById("watch-title");
              if (_tEl) _tEl.textContent = _tm.title;
              if (globalThis.safeSetWatchSubtitleModule) {
                globalThis.safeSetWatchSubtitleModule(_tm.title);
              }
            }
            if (_tm.video && videoEl) {
              var _curV = String(videoEl.src || "");
              if (!_curV.endsWith(_tm.video) && _curV !== _tm.video) {
                videoEl.src = _tm.video;
                try { videoEl.load && videoEl.load(); } catch (_e) {}
              }
            }
            if (_tm.slides && _tm.slides.length && globalThis.cssosApplySlideshowPool) {
              try { globalThis.cssosApplySlideshowPool(_tm.slides); } catch (_e) {}
            }
            if (_tm.duration && globalThis.cssosSetWatchDurationCeiling) {
              try { globalThis.cssosSetWatchDurationCeiling(Number(_tm.duration)); } catch (_e) {}
            }
          } catch (_applyErr) { /* swap best-effort */ }
        }
        // CSSOS_PHASE2_TAKE_SHARE_VIDEO 20260501 #258 — Jing
        // "歌1，歌2复用同一个画面同一个视频." Same MP4 plays for both
        // takes — only audio differs. Restart from start so visuals
        // play fresh through Take 2 instead of freezing on final frame.
        if (videoEl) {
          try { videoEl.currentTime = 0; } catch (_e) {}
          videoEl.muted = take === 2;
          videoEl.play && videoEl.play().catch(() => {});
        }
        if (audioEl) {
          const sameSrc = audioEl.src && audioEl.src.endsWith(url);
          if (!sameSrc) {
            audioEl.src = url;
            audioEl.load && audioEl.load();
          }
          audioEl.muted = false;
          try {
            const t = videoEl ? Number(videoEl.currentTime || 0) : 0;
            if (Number.isFinite(t) && t > 0 && !sameSrc) {
              audioEl.currentTime = Math.min(t, audioEl.duration || t);
            }
          } catch (_e) {}
          if (audioEl.play) {
            audioEl.play().catch((err) => {
              console.warn("[take-switch] audio.play() rejected:", err);
              if (typeof globalThis.showToast === "function") {
                const _lc = (typeof loginCopy === "function" ? loginCopy : (en) => en);
                globalThis.showToast(_lc(`♪ ${take} ready — tap the panel to start.`,
                                         `♪ ${take} 已就绪 — 点击面板继续。`));
              }
              const recover = () => {
                audioEl.play && audioEl.play().catch(() => {});
                document.removeEventListener("click", recover, true);
              };
              document.addEventListener("click", recover, true);
            });
          }
        }
        // Refresh toggle highlight.
        const toggle2 = document.getElementById("watch-take-toggle");
        if (toggle2) {
          toggle2.querySelectorAll("button").forEach((b) => {
            const a = Number(b.dataset.take) === take;
            b.style.background = a ? "rgba(0,245,160,0.25)" : "transparent";
            b.style.color = a ? "#00f5a0" : "rgba(255,255,255,0.65)";
          });
        }
        if (typeof globalThis.showToast === "function") {
          const _lc = (typeof loginCopy === "function" ? loginCopy : (en) => en);
          globalThis.showToast(_lc(`♪ ${take} playing.`, `正在播放 ♪ ${take}`));
        }
      };
      const cycleLoopMode = (take) => {
        const audioEl = document.getElementById("watch-audio-preview");
        const videoEl = document.getElementById("watch-video");
        // Modes: off → single (loop current) → both (cycle Take 1 & Take 2)
        const next = ((state.loopMode | 0) + 1) % 3;
        state.loopMode = next;
        const labels = ["loop off", "loop single", "loop both takes"];
        if (audioEl) {
          audioEl.loop = (next === 1); // single-track loop
          // For "both takes" we hook audio.ended to swap.
          if (next === 2) {
            audioEl.loop = false;
            const swap = () => {
              const otherTake = (state.currentTake === 2) ? 1 : 2;
              if (state.loopMode === 2 && state.altAudioUrl) {
                switchToTake(otherTake);
              }
            };
            audioEl.removeEventListener("ended", state._loopBothHandler || (() => {}));
            state._loopBothHandler = swap;
            audioEl.addEventListener("ended", swap);
          } else if (state._loopBothHandler) {
            audioEl.removeEventListener("ended", state._loopBothHandler);
            state._loopBothHandler = null;
          }
        }
        if (videoEl) {
          videoEl.loop = (next === 1);
        }
        if (typeof globalThis.showToast === "function") {
          globalThis.showToast(labels[next]);
        }
      };
      state._switchToTake = switchToTake;
      state._cycleLoopMode = cycleLoopMode;
      // Bridge to watch-ui.js (ArrowUp/ArrowDown + touch swipe).
      try {
        globalThis.__cssosWatchTakeSwitcher = switchToTake;
        globalThis.__cssosWatchLoopCycler = cycleLoopMode;
        globalThis.cssosMvPipelinePanelState = () => state;
      } catch (_e) { /* globalThis bridge best-effort */ }
      // CSSOS_PHASE2_DUAL_TRACK 20260430 #229 — Jing
      // "媒体框右上角的♪1 ♪2不显示了。请修复。" Hoist a reusable
      // injector that watch-ui's queue-advance and market-commerce's
      // card-click paths can both call (the original injection only
      // ran inside the pipeline music handler — saved-work playback
      // never re-rendered the toggle). Uses the existing global
      // bridges so the click handlers always wire to the live
      // switchToTake / cycleLoopMode closures.
      try {
        globalThis.__cssosInjectTakeToggle = function(opts) {
          /* 创建点 2/2 —— 见本文件顶部 W2453 说明。
           * 这一行原本把 :408 W439 写好的【纯移除器】重新定义成会创建的版本,
           * 后赋值的赢 → W439 当场变成死代码, 右上角那颗按钮于是一直回来。
           * 现在无条件只移除、不创建, 与 :408 行为一致。
           * 函数本身保留(四个调用方还在调它), 只是它现在只会清理。 */
          {
            const _stale2453 = document.getElementById("watch-take-toggle");
            if (_stale2453 && _stale2453.parentNode) _stale2453.parentNode.removeChild(_stale2453);
          }
          return;
          /* eslint-disable no-unreachable */
          const altUrl = String(opts?.altAudioUrl || "").trim();
          const watchScreen =
            document.querySelector(".watch-frame .watch-screen") ||
            document.getElementById("watch-panel");
          if (!watchScreen) return;
          let toggle = document.getElementById("watch-take-toggle");
          if (!altUrl) {
            // No second take for this work — strip the toggle entirely.
            if (toggle && toggle.parentNode) toggle.parentNode.removeChild(toggle);
            return;
          }
          if (!toggle) {
            toggle = document.createElement("div");
            toggle.id = "watch-take-toggle";
            toggle.style.cssText =
              "position:absolute;top:12px;right:12px;display:flex;gap:4px;" +
              "background:rgba(0,0,0,0.55);backdrop-filter:blur(8px);" +
              "border:1px solid rgba(255,255,255,0.18);border-radius:999px;" +
              "padding:3px;z-index:30;font-size:12px;font-weight:600;letter-spacing:.04em;";
            const mkBtn = (label, take) => {
              const b = document.createElement("button");
              b.type = "button";
              b.dataset.take = String(take);
              b.textContent = label;
              b.style.cssText =
                "background:transparent;color:rgba(255,255,255,0.65);" +
                "border:none;padding:6px 14px;border-radius:999px;" +
                "cursor:pointer;transition:all .15s ease;";
              b.addEventListener("click", () => {
                try {
                  const sw = globalThis.__cssosWatchTakeSwitcher;
                  if (typeof sw === "function") sw(take);
                } catch (e) { console.warn("[take-toggle]", e); }
              });
              b.addEventListener("contextmenu", (ev) => {
                ev.preventDefault();
                try {
                  const cyc = globalThis.__cssosWatchLoopCycler;
                  if (typeof cyc === "function") cyc(take);
                } catch (e) { console.warn("[take-loop]", e); }
              });
              return b;
            };
            toggle.appendChild(mkBtn("♪ 1", 1));
            toggle.appendChild(mkBtn("♪ 2", 2));
            watchScreen.style.position = watchScreen.style.position || "relative";
            watchScreen.appendChild(toggle);
          }
          // Highlight active take.
          const active = Number(opts?.currentTake || 1);
          toggle.querySelectorAll("button").forEach((b) => {
            const isActive = Number(b.dataset.take) === active;
            b.style.background = isActive ? "rgba(0,245,160,0.25)" : "transparent";
            b.style.color = isActive ? "#00f5a0" : "rgba(255,255,255,0.65)";
          });
        };
      } catch (_e) { /* injector hoist best-effort */ }
      // CSSOS_PHASE2_TIER_DURATION_CAP 20260430 #209 — Jing
      // Surface the membership cap so the Watch UI can show
      // "your X-min ceiling — upgrade to extend" if the user hit it.
      state.tierCapSecs = Number(music.tier_cap_secs || 0);
      state.userTier = String(music.user_tier || "").trim();
      try {
        if (typeof globalThis.showToast === "function" && state.tierCapSecs > 0 && state.duration > 0) {
          const epsilon = 2; // seconds — Suno often lands within ±1s of the cap
          if (Math.abs(state.duration - state.tierCapSecs) <= epsilon) {
            globalThis.showToast(
              `Hit your ${Math.round(state.tierCapSecs/60)}-min ${state.userTier || "membership"} cap — upgrade to extend.`
            );
          }
        }
      } catch (_e) { /* toast best-effort */ }
      // CSSOS_PHASE2_ALIGNED_LYRICS 20260426 #148-D — Jing
      // "音乐引擎渲染音乐的时候，是否正确并且同时输出带有时间戳的歌词时间轴
      //  json？不然字幕无法渲染。" — Suno + ElevenLabs both expose per-line
      // timing. Capture into state so the subtitles stage can pass them
      // through to /api/mv/subtitles for real-timing SRT generation.
      // Engines that don't emit alignment (MusicGPT, Stable Audio, ElevenLabs
      // sync-binary path) leave this null and the backend falls back to
      // the legacy even-divide algorithm — no regression for those flows.
      const _aligned = Array.isArray(music.aligned_lyrics) ? music.aligned_lyrics : null;
      state.alignedLyrics = (_aligned && _aligned.length > 0) ? _aligned : null;
      console.info(
        "[mv-pipeline][music] aligned_lyrics: %s (engine=%s)",
        state.alignedLyrics ? state.alignedLyrics.length + " lines" : "none",
        music.engine || "?"
      );
      // CSSOS_PHASE2_KARAOKE_TIMELINE_SEED 20260429 #168.8 — Jing
      // "字幕也还没有对齐，只显示第一行，就停了 ... 应该是音乐时长有
      //  多长，就应该渲染字幕多长."
      //
      // Watch panel reads `watchKaraokeTimelineCache.data` for cue
      // rendering. The cache loader tries to fetch
      // ./build/karaoke.timeline.json from the LEGACY creative-engine
      // run dir — MV Pipeline doesn't write that file. So the timeline
      // stays null and the karaoke overlay falls through to first-line-
      // only. Seed the cache directly from `state.alignedLyrics` (the
      // music engine's per-line timing) OR from a synthetic even-divide
      // fallback over the music duration when the engine didn't emit
      // alignment (MusicGPT, ElevenLabs sync-binary path, etc.).
      let _karaTimeline = null;
      try {
        const cache = globalThis.watchKaraokeTimelineCache;
        if (cache) {
          const runIdForCache = state.runId || state.taskId || `mv-${state.startedAt || Date.now()}`;
          let timeline = null;
          if (state.alignedLyrics && state.alignedLyrics.length > 0) {
            // Engine-emitted: { text, start_ms, end_ms, ... }
            timeline = state.alignedLyrics.map((line) => {
              const start_s = Number(
                line.start_s !== undefined ? line.start_s : (Number(line.start_ms || 0) / 1000)
              ) || 0;
              const end_s = Number(
                line.end_s !== undefined ? line.end_s : (Number(line.end_ms || 0) / 1000)
              ) || (start_s + 3);
              return {
                start_s,
                end_s: Math.max(start_s + 0.25, end_s),
                text: String(line.text || "").trim(),
              };
            }).filter((c) => c.text);
          } else if (state.lyrics) {
            // CSSOS_PHASE2_KARAOKE_SEED_ALWAYS 20260429 #168.8b — Jing
            // "字幕压根就没有显示."
            // ElevenLabs sync-binary path returns duration_secs=null so
            // state.duration is 0 here. Don't gate on duration — estimate
            // from line count × 3.5s/line + 8s intro/outro. Then when
            // <audio>.loadedmetadata fires (handler installed below) we
            // re-seed with the actual duration.
            const lines = String(state.lyrics)
              .split("\n")
              .map((s) => s.trim())
              // Drop section markers like [Verse 1] / [Chorus] — they
              // shouldn't appear in subtitles.
              .filter((s) => s && !/^\[.*\]$/.test(s) && !/^\(.*\)$/.test(s));
            if (lines.length > 0) {
              const total = state.duration > 0
                ? state.duration
                : (lines.length * 3.5 + 8);
              const step = total / lines.length;
              timeline = lines.map((text, i) => ({
                start_s: Number((i * step).toFixed(3)),
                end_s: Number(((i + 1) * step).toFixed(3)),
                text,
              }));
            }
          }
          if (timeline && timeline.length) {
            cache.runId = runIdForCache;
            cache.data = timeline;
            cache.error = "";
            cache.pending = false;
            _karaTimeline = timeline;
            console.info(
              "%c[mv-pipeline][karaoke-seed] seeded cache with %d cues spanning %.1fs",
              "color:#0a8;font-weight:bold",
              timeline.length,
              timeline[timeline.length - 1].end_s
            );
            // Kick a re-render so the bottom subtitle starts updating.
            try { globalThis.renderWatchKaraokeOverlayModule?.(); } catch (_e) {}
          }
        }
      } catch (_seedErr) {
        console.warn("[mv-pipeline][karaoke-seed] failed:", _seedErr);
      }
      // P2-36: publish the authoritative title into the global creation state
      // so notifications panel + works center commit see the SAME title as
      // the Watch panel. Previously each surface resolved a title from its
      // own source (Watch ← mv-pipeline state, Notifications ← app.js state,
      // Works ← state.prompt slice), producing three different titles for
      // one song. Now the music engine's title is the single source of truth.
      try {
        if (state.title) {
          if (globalThis.state && typeof globalThis.state === "object") {
            globalThis.state.title = state.title;
          }
          window.dispatchEvent(new CustomEvent("cssos:title_resolved", {
            detail: {
              title: state.title,
              run_id: String(globalThis.activePipelineRunId || globalThis.currentWatchAudioRunId || "").trim()
            }
          }));
        }
      } catch (_titleSyncErr) { /* non-fatal */ }
      // CSSOS_MV_DAG_WAVE_7C 20260508 — recordEngine + setStage("music","done")
      // + final syncWatchOutputs lifted into the DAG callback so the
      // helper is pure-output. The done-label is computed by the caller
      // from state.title + state.duration + state.altDuration.

      // P2-34: preload <audio> for the music-tab fallback path.
      //
      // If video autoplay is blocked later (mobile Safari, Tesla, sandboxed
      // iframe, etc.), `attemptWatchVideoPlaybackModule` will bounce the user
      // to the Music tab. For that fallback to be *zero-click*, the audio
      // element must already be loaded and ready to play.
      try {
        const audioEl = document.getElementById("watch-audio-preview");
        if (audioEl && state.audioUrl) {
          audioEl.src = state.audioUrl;
          audioEl.preload = "auto";
          // Do not start playback here — playback begins when the user lands
          // on the Music tab (either via compose-done autoplay or the blocked
          // video fallback). Pre-loading only.
          if (typeof audioEl.load === "function") {
            audioEl.load();
          }
        }
      } catch (_audioWarmErr) {
        console.warn("[mv-pipeline] music preload failed:", _audioWarmErr);
      }
      // CSSOS_MV_DAG_WAVE_7C 20260508 — pure-helper return envelope.
      // applyStageOutput re-applies these from state's perspective
      // (idempotent — helper already wrote them inline so DOM closures
      // above had access). Caller uses these for setStage("done") +
      // recordEngine sequencing.
      return {
        audioUrl: state.audioUrl,
        audioUrlBackendOnly: state.audioUrlBackendOnly,
        duration: state.duration,
        alignedLyrics: state.alignedLyrics,
        karaJson: _karaTimeline,
        title: state.title,
        _resp: music,
        cost_cents: Number(music.cost_cents || 0),
      };
      } // end Stage 3 (music) resume guard
      return null;
      } // end runMusicStage

      // Stage 4 — video
      // CSSOS_MV_DAG_WAVE_2_7C 20260507 — body lifted into runVideoStage()
      // CSSOS_MV_DAG_WAVE_7D 20260508 — pure-helper refactor:
      //   • returns { video_skipped?, skipReason?, video_url?, segments?,
      //     videoDurSecs?, _resp?, cost_cents } so caller can sequence
      //     applyStageOutput + recordEngine + dispatchStageEvents + setStage.
      //   • Returns null when STAGE_ORDER resume guard short-circuits.
      //   • Hard-failure path: helper still calls setStage("subtitles","error")
      //     and setStage("compose","error") and fallbackToMusicOnly, then
      //     throws an Error with __shortCircuit:"video" so the DAG executor
      //     marks downstream stages cancelled. Documented residual: those
      //     two cross-stage setStage calls cancel DOWNSTREAM stage UI when
      //     video hard-fails — they can't be lifted into apply/dispatch
      //     cleanly because the failure is signalled via throw, not a
      //     return value (DAG never invokes apply for failed nodes).
      async function runVideoStage(state) {
      let video = null;
      // CSSOS_PHASE2_LITE_SEGMENT_PLANNER 20260426 #47 — Jing
      // Lite tier is image-only by definition. Skipping /api/mv/video saves
      // ~$0.60 of Runway gen4_turbo per run. The compose call later routes
      // to the Ken-Burns-segments path so an empty state.videoUrl is fine.
      // Mark the video stage as `skipped` (not `error`) so the Watch panel
      // bar shows a clean done-skip instead of a red failure.
      if (STAGE_ORDER.indexOf("video") < resumeStartIdx) return null;
      let _liteSkipsVideo = false;
      try {
        if (globalThis.cssmvTiers && typeof globalThis.cssmvTiers.currentTierId === "function") {
          _liteSkipsVideo = String(globalThis.cssmvTiers.currentTierId() || "").toLowerCase() === "lite";
        }
      } catch (_e) { /* ignore */ }
      if (_liteSkipsVideo) {
        return { video_skipped: true, skipReason: "lite_tier", cost_cents: 0 };
      }
      {
      setStage("video", "running", "");
      // CSSOS_PHASE2_P2_54_VIDEO_FIX 20260418 — Runway Gen-3 Turbo only
      // accepts { duration: 5|10, ratio: 1280:768|768:1280 }. P2-51 started
      // sending Gen-4 ratios (1280:720, 960:960, 1584:672, …) and duration
      // up to 30s, which Runway rejects upstream → rust-api 502
      // "upstream_failed", which nginx/Cloudflare rewrites to 500 "Internal
      // Server Error" in the browser. Two synchronised fixes:
      //   1) clamp duration to the exact set {5, 10} (Runway literal)
      //   2) explicitly request `model: "gen4_turbo"` so the backend knows
      //      the Gen-4 ratio is legal. Backend's RunwayClient passes model
      //      through verbatim; falls back to gen3a_turbo only if `model` is
      //      absent.
      const rawDuration = state.duration ? Math.round(state.duration) : VIDEO_DEFAULT_DURATION_SECS;
      const clampedDuration = rawDuration >= 8 ? 10 : 5;
      const videoRatio = state.outputSpec && state.outputSpec.runwayVideoRatio
        ? state.outputSpec.runwayVideoRatio
        : "1280:720";
      // Gen-4 Turbo is required for P2-51 ratios (720p-class) and for
      // square / 21:9 / 32:9. Gen-3 Turbo would 400 on these.
      const videoModel = "gen4_turbo";
      // CSSOS_PHASE2_SHOT_SCRIPTS 20260426 #148-E — Jing
      // When the lyrics LLM emitted shot_scripts (one per lyric section),
      // request multi-segment video generation. Backend runs N parallel
      // Runway calls and returns segments[]; compose stage xfade-chains
      // them into the final MV. Falls back to single-clip when shots
      // absent so older / fallback runs still work.
      /* CSSOS_WAVE_2452 20261208 — Jing「话筒入口也无法顺利生成」的真因 —— 就是这两个键的名字。
       *
       * 后端 POST /api/mv/video 读的是 (src/index.ts:19559-19572):
       *     prompt   = body.prompt
       *     imageUrl = body.image_url || body.cover_url
       *     if (!prompt && !imageUrl) → 400 empty_prompt      (W861 的空烧闸)
       * 而这里发的是 prompt_text / prompt_image_url —— 这两个名字在整个后端
       * 一次都没被读过(只在一行注释里出现过)。于是 prompt 与 imageUrl 恒为空串
       * → 【无条件 400】。
       *
       * 不是偶发、不是余额、不是厂商。线上 nginx 留存日志里【全部 10 次
       * /api/mv/video 请求, 10 次 400, 成功 0 次】—— 画面阶段从未成功过一次。
       * 所有入口(话筒 / logo / play / Person-MV)都汇到这一条上, 所以看起来是
       * 「生成入口最多却一个都不管用」—— 它们坏在同一处。
       *
       * 两套键都带上: 新名字让后端读得到; 旧名字原样保留 —— 别的调用方或旧
       * 客户端可能还在看旧名字, 删它没好处。
       *
       * 还未修(另一波, 已报 Jing): shot_scripts / segment_duration_secs / model
       * 这三个键后端一个都不读(shot_scripts 全后端只出现 2 次, 都不在该 handler
       * 里)。所以逐镜多段生成这条路仍是哑的, 修完 prompt 也只会出单段。
       */
      const _videoBody = {
        prompt: state.prompt,
        image_url: state.coverUrl,
        prompt_image_url: state.coverUrl,
        prompt_text: state.prompt,
        duration_secs: clampedDuration,
        ratio: videoRatio,
        model: videoModel
      };
      if (state.shotScripts && state.shotScripts.length > 0) {
        // Per-segment duration: 5 or 10s, default 8 (round to nearest legal).
        const _segDur = clampedDuration; // re-use the clamp logic above
        _videoBody.shot_scripts = state.shotScripts;
        _videoBody.segment_duration_secs = _segDur;
        console.info(
          "%c[mv-pipeline][video] requesting %d-segment generation × %ds (total %ds)",
          "color:#0ff;font-weight:bold",
          state.shotScripts.length,
          _segDur,
          state.shotScripts.length * _segDur
        );
      }
      try {
        video = await withTimeout(
          postJson(
            "/api/mv/video",
            withEngine("video", _videoBody)
          ),
          VIDEO_TIMEOUT_MS,
          "video"
        );
      } catch (videoErr) {
        const videoErrorMsg = videoErr && videoErr.message ? videoErr.message : String(videoErr);
        console.warn("[mv-pipeline] video stage failed, falling back to music-only:", videoErr);
        // Tag the stage card so the user sees what happened.
        setStage(
          "video",
          "error",
          copy(
            "Video failed (" + videoErrorMsg + ") · playing music fallback",
            "视频失败（" + videoErrorMsg + "）· 已切换到音乐播放"
          ),
          0
        );
        // CSSOS_PHASE2_P2_54_NO_FAKE_GREEN 20260418 — Jing
        // Residual cross-stage UI cleanup: when video hard-fails, mark the
        // DOWNSTREAM subtitles + compose stage chips as error so the Watch
        // panel doesn't paint them green. Cannot be lifted into apply/dispatch
        // because the failure is signalled via thrown sentinel; DAG never
        // invokes apply for failed/cancelled nodes. Equivalent to the
        // executor's onStageError hook applied to subs + compose.
        state.engines = state.engines || {};
        state.engines["subtitles"] = {
          engine: "skipped",
          version: "video_failed",
          provider_model: null,
          cost_cents: 0,
          input_tokens: null,
          output_tokens: null
        };
        setStage("subtitles", "error", copy(
          "Not run — video stage failed upstream",
          "未运行 — 视频阶段上游失败"
        ), 0);
        state.engines["compose"] = {
          engine: "skipped",
          version: "video_failed",
          provider_model: null,
          cost_cents: 0,
          input_tokens: null,
          output_tokens: null
        };
        setStage("compose", "error", copy(
          "Not run — video stage failed upstream",
          "未运行 — 视频阶段上游失败"
        ), 0);
        fallbackToMusicOnly(copy(
          "Video timed out · playing music",
          "视频超时 · 播放音乐"
        ));
        renderSummary();
        const sentinel = new Error("__CSSMV_SHORT_CIRCUIT__:video:" + videoErrorMsg);
        sentinel.__shortCircuit = "video";
        throw sentinel;
      }

      // CSSOS_PHASE2_SHOT_SCRIPTS 20260426 #148-E — Jing
      const _segments = Array.isArray(video.segments) && video.segments.length >= 2
        ? video.segments
        : null;
      if (_segments) {
        console.info(
          "%c[mv-pipeline][video] received %d segments, total %ds AI video",
          "color:#0ff;font-weight:bold",
          _segments.length,
          _segments.reduce(function (a, s) { return a + Number(s.duration_secs || 0); }, 0)
        );
      }
      const _videoDurSecs =
        (video && Number(video.duration_secs) > 0)
          ? Number(video.duration_secs)
          : clampedDuration;
      return {
        video_skipped: false,
        video_url: video.video_url,
        segments: _segments,
        videoDurSecs: _videoDurSecs,
        cost_cents: video.cost_cents || 0,
        _resp: video
      };
      } // end runVideoStage primary block
      } // end runVideoStage

      // Stage 5 — subtitles (real /api/mv/subtitles call)
      // CSSOS_MV_DAG_WAVE_2_7C 20260507 — body lifted into runSubsStage().
      // CSSOS_MV_DAG_WAVE_7E 20260508 — pure-helper refactor:
      //   • returns { subtitlesSrt, subtitlesAss, _resp, lineCount, skipped,
      //     skipReason, cost_cents } so caller can sequence applyStageOutput +
      //     recordEngine + setStage deterministically.
      //   • setStage / recordEngine / state mutations are owned by the DAG
      //     callback. Returns null when the resume guard skips this stage.
      async function runSubsStage(state) {
        if (STAGE_ORDER.indexOf("subtitles") < resumeStartIdx) return null;
        // CSSMV_CONSOLE_CLEANUP 20260423 #88 — Jing: the only implemented
        // subtitles engine today is cssmv-local/srt-v1. If the user's picker
        // selected anything else, omit the engine so the backend falls back
        // to the stage default instead of returning 501 Not Implemented.
        const subtitlesBody = withEngine("subtitles", {
          lyrics: state.lyrics,
          duration_secs: state.duration || SUBTITLES_DEFAULT_DURATION_SECS,
          // CSSOS_PHASE2_ASS_OUTPUT 20260504 — Jing: pass title so the
          // ASS [Script Info] header can include it (purely cosmetic).
          title: String(state.title || "").trim() || undefined
        });
        // CSSOS_PHASE2_ALIGNED_LYRICS 20260426 #148-D — Jing
        if (state.alignedLyrics && state.alignedLyrics.length > 0) {
          subtitlesBody.aligned_lyrics = state.alignedLyrics;
          console.info(
            "%c[mv-pipeline][subtitles] sending %d aligned_lyrics lines for tight SRT",
            "color:#0a0;font-weight:bold",
            state.alignedLyrics.length
          );
        }
        if (subtitlesBody.engine && subtitlesBody.engine !== "cssmv-local") {
          delete subtitlesBody.engine;
          delete subtitlesBody.version;
        }
        try {
          const subs = await postJson("/api/mv/subtitles", subtitlesBody);
          return {
            subtitlesSrt: subs.srt || null,
            subtitlesAss: subs.ass || null,
            lineCount: subs.line_count || 0,
            engine: subs.engine || "",
            version: subs.version || "",
            cost_cents: subs.cost_cents || 0,
            _resp: subs,
            skipped: false
          };
        } catch (subErr) {
          // Subtitles are non-fatal: keep the pipeline going without them.
          return {
            subtitlesSrt: null,
            subtitlesAss: null,
            skipped: true,
            skipReason: subErr.message || "unknown",
            cost_cents: 0
          };
        }
      } // end runSubsStage

      // Stage 6 — compose
      // CSSOS_MV_DAG_WAVE_2_7C 20260507 — body lifted into runComposeStage().
      // CSSOS_MV_DAG_WAVE_7F 20260508 — pure-helper refactor:
      //   • returns { composed, public_url, mv_id, cost_cents, _resp } so
      //     caller can sequence applyStageOutput + recordEngine + setStage
      //     + dispatchStageEvents (kara_ready) deterministically.
      //   • Hard-failure path: helper still calls setStage("compose","error")
      //     and fallbackToMusicOnly + renderSummary, then throws an Error
      //     with __shortCircuit:"compose" so the DAG executor short-circuits.
      //   • Returns null when STAGE_ORDER resume guard short-circuits.
      //   • Post-compose autoplay / hot-swap / autosave (with run-finish
      //     dispatch) stays inside the helper — pure DOM manipulation, no
      //     state.* mutations except state.duration backfill from <audio>
      //     loadedmetadata (documented residual; async DOM-driven).
      async function runComposeStage(state) {
      //
      // P2-34: wrap in a hard timeout so a hung Rust ffmpeg mux does not
      // leave the UI stuck at "96%" forever. If compose times out, we
      // still proceed to the music-only fallback path below.
      // P2-24 Jing 2026-04-18: reuse the shared withTimeout helper and
      // gracefully fall back to music-only if compose fails/times out.
      if (STAGE_ORDER.indexOf("compose") < resumeStartIdx) return null;
      let composed = null;
      {
      setStage("compose", "running", "");
      const mvId = "mv_" + Date.now();
      // CSSOS_WAVE_832 — hoist _composeBase OUT of the try block so the
      // 502/504 retry path (in the catch below) can still reference it.
      // Previously `const _composeBase` was block-scoped to the try, so the
      // ONE place it's needed on retry threw "_composeBase is not defined" —
      // which surfaced exactly on the slow gateway-timeout compose that the
      // retry exists to rescue (root cause of "卡在最后合成" failures).
      let _composeBase = null;
      try {
        // CSSOS_PHASE2_LITE_SEGMENT_PLANNER 20260426 #47 — Jing
        // Resolve current MV tier (lite | hybrid | cinematic). Lite users
        // get a Ken-Burns slideshow over the cover image; the backend's
        // xfade chain (compose_xfade_chain, #126) glues the slides with
        // 1.2s cross-dissolves. Hybrid + Cinematic still go through the
        // single-AI-video path until #127 (slider) ships.
        let _liteTierId = "hybrid";
        try {
          if (globalThis.cssmvTiers && typeof globalThis.cssmvTiers.currentTierId === "function") {
            _liteTierId = String(globalThis.cssmvTiers.currentTierId() || "hybrid").toLowerCase();
          }
        } catch (_e) { /* fall through */ }
        const _litePlan = planComposeSegments({
          tierId: _liteTierId,
          coverUrl: state.coverUrl,
          // CSSOS_PHASE2_DURATION_FALLBACK 20260429 #176 — Jing
          // ElevenLabs sync-binary leaves state.duration=0 (no duration in
          // response). Without a fallback, the planner defaulted to 60s
          // and the 226s song got cut to 60s by ffmpeg -shortest. Use the
          // lyric-derived target duration we stashed before the music call
          // as the next-best fallback (it's what we asked Eleven for).
          durationSecs: state.duration > 1
            ? state.duration
            : (Number(state.targetDurationSecs) || 0),
          // CSSOS_PHASE2_HYBRID_MIXER 20260426 #132 — pass the AI clip URL
          // and its duration so Hybrid/Cinematic can splice it into the
          // timeline instead of leaving it on the cutting-room floor.
          aiVideoUrl: state.videoUrl,
          aiVideoDurSecs: state.videoDurSecs,
          // CSSOS_WAVE_110C 20260510 — Jing — accumulated cover gallery
          // for this person, supplied at cinema-entry from the codex API.
          coverPool: Array.isArray(state.coverPool) ? state.coverPool : []
        });
        _composeBase = {
          mv_id: mvId,
          // CSSOS_PHASE2_FILE_URL_GUARD 20260426 #144 — when state.audioUrl
          // was zeroed because the engine returned file://, prefer the
          // backend-only path so the rust-api compose can still find it
          // via download_to's file:// branch (#124).
          audio_url: state.audioUrl || state.audioUrlBackendOnly || "",
          subtitles_srt: state.subtitlesSrt,
          // CSSOS_PHASE2_P2_97_COMPOSE_AR 20260424 — honor the per-run
          // aspect spec resolved at runAll() start so ffmpeg composes to
          // the canvas the user picked (Landscape/Portrait/Square/4:5/
          // 21:9/2.39:1/32:9/Custom) instead of defaulting to 1920×1080.
          // Backend ComposeRequest already accepts width/height as
          // Option<u32> (mv_compose.rs) so this is a zero-risk additive
          // change for old runs that still send only mv_id/*_url.
          width: state.outputSpec && state.outputSpec.width
            ? state.outputSpec.width : null,
          height: state.outputSpec && state.outputSpec.height
            ? state.outputSpec.height : null
        };
        // CSSOS_WAVE_836 — membership-tier compose-resolution lock. Encoding a
        // 2560×1072 anamorphic on CPU x264 is the dominant compose cost; cap the
        // LONG side per tier (Pro = 720p-class → a 2.39:1 frame becomes 1280×536),
        // then the <video> upscales on playback (imperceptible on a phone). Admin
        // is uncapped for QA. Raise these caps when funds/GPU allow. ONLY the
        // compose output is capped — image & video generation keep their full
        // outputSpec aspect untouched.
        try {
          const _tier = String((globalThis.authState && globalThis.authState.tier) || "").toLowerCase();
          const _longCap = _tier === "admin" ? 0 /* uncapped */
            : (_tier === "studio" || _tier === "max" || _tier === "enterprise") ? 1920
            : 1280; /* free / pro / unknown → 720p-class */
          if (_longCap > 0 && _composeBase.width && _composeBase.height) {
            const _w = Number(_composeBase.width), _h = Number(_composeBase.height);
            const _long = Math.max(_w, _h);
            if (_long > _longCap) {
              const _scale = _longCap / _long;
              _composeBase.width = Math.max(2, Math.round(_w * _scale / 2) * 2);
              _composeBase.height = Math.max(2, Math.round(_h * _scale / 2) * 2);
              console.info("%c[mv-pipeline][res-lock] tier=%s compose %dx%d → %dx%d (cap %d)",
                "color:#08a", _tier || "?", _w, _h, _composeBase.width, _composeBase.height, _longCap);
            }
          }
        } catch (_resLockErr) { /* non-fatal */ }
        // CSSOS_PHASE2_HYBRID_MIXER_DEBUG 20260426 #132b — Jing
        // The Hybrid AI video was reportedly still ignored on user end.
        // Loud diagnostic log so we can see EXACTLY what happens at compose
        // time. Paste these lines from DevTools console when reporting bugs.
        // CSSOS_PHASE2_AUDIO_LOG_CLARITY 20260426 #146 — Jing
        // The previous "audio=no" was misleading when audioUrlBackendOnly
        // held a file:// path. Distinguish three states:
        //   yes-https   → public URL goes to <audio> AND compose
        //   yes-file    → compose-only (file://, frontend can't play raw)
        //   no          → music stage failed entirely
        let _audioState = "no";
        if (state.audioUrl) _audioState = "yes-https";
        else if (state.audioUrlBackendOnly) _audioState = "yes-file";
        console.info(
          "[mv-pipeline][compose-decision] tier=%s · cover=%s · audio=%s · video=%s · videoDur=%s · plan=%s · segments=%s",
          _liteTierId,
          state.coverUrl ? "yes" : "no",
          _audioState,
          state.videoUrl ? state.videoUrl.slice(0, 80) + "…" : "no",
          state.videoDurSecs || 0,
          _litePlan ? _litePlan.plan : "none",
          _litePlan && _litePlan.segments ? _litePlan.segments.length : 0
        );
        // CSSOS_PHASE2_MULTI_SEGMENT 20260426 #148-G — Jing
        // When the video stage produced N segments (one per lyric section
        // via shot_scripts), build a true multi-clip timeline. This is the
        // Cinematic tier full-length MV path: each lyric section gets its
        // own AI clip, xfade-chained, with the music engine's full-length
        // audio + tight aligned-lyric SRT layered on top.
        //
        // Each AiVideo segment carries duration_secs from the Runway call's
        // requested length (5-10s) and a default fade transition. The
        // Cinematic case typically needs 5-12 sections × 8s = 40-96s of
        // AI video, looped/extended to match the full track length. When
        // total AI duration < audio duration, we fall through to the
        // existing _litePlan path so Ken Burns slides fill the gap.
        let _videoSegments = null;
        try {
          if (Array.isArray(state.videoSegments) && state.videoSegments.length >= 2) {
            const xfadeSecs = 1.2;
            _videoSegments = state.videoSegments.map(function (seg, idx) {
              return {
                kind: "ai_video",
                source_url: seg.video_url,
                duration_secs: Number(seg.duration_secs || 5),
                // Skip xfade on the very first segment.
                transition: idx === 0 ? null : "fade",
                transition_duration_secs: idx === 0 ? null : xfadeSecs
              };
            });
            const _totalAiSecs = _videoSegments.reduce(function (acc, s) {
              return acc + Number(s.duration_secs || 0);
            }, 0);
            const _audioSecs = Number(state.duration || 0);
            console.info(
              "%c[mv-pipeline][compose-decision] CINEMATIC multi-segment: " +
              _videoSegments.length + " AI clips × avg " +
              (_totalAiSecs / _videoSegments.length).toFixed(1) +
              "s = " + _totalAiSecs.toFixed(1) + "s of AI video " +
              "(audio=" + _audioSecs.toFixed(1) + "s)",
              "color:#0ff;font-weight:bold"
            );
            // If AI total < audio, append Ken Burns padding to cover the gap.
            if (_audioSecs > 0 && _totalAiSecs + 0.5 < _audioSecs && state.coverUrl) {
              const padSecs = _audioSecs - _totalAiSecs;
              _videoSegments.push({
                kind: "kenburns_image",
                source_url: state.coverUrl,
                duration_secs: padSecs,
                effect: "zoom_in",
                transition: "fade",
                transition_duration_secs: xfadeSecs
              });
              console.info(
                "[mv-pipeline][compose-decision] padded with Ken Burns cover for %ds",
                padSecs.toFixed(1)
              );
            }
          }
        } catch (_segBuildErr) {
          console.warn("[mv-pipeline] multi-segment compose build failed:", _segBuildErr);
          _videoSegments = null;
        }
        if (_videoSegments && _videoSegments.length >= 2) {
          _composeBase.segments = _videoSegments;
        } else if (_litePlan && _litePlan.segments && _litePlan.segments.length >= 2) {
          _composeBase.segments = _litePlan.segments;
          // video_url intentionally omitted on the segments path — backend
          // dispatches on segments[]. The Hybrid/Cinematic plan ALREADY
          // includes the AI video clip as one of the segments, so the
          // backend doesn't need it as a separate top-level URL.
          if (_litePlan.plan === "hybrid_mixer") {
            console.info(
              "%c[mv-pipeline] Hybrid mixer ACTIVE: " + _litePlan.kbCount +
              " Ken Burns × " + _litePlan.kbEachSecs.toFixed(2) +
              "s + 1 AI clip × " + _litePlan.aiClipSecs.toFixed(2) +
              "s with " + _litePlan.transitionSecs.toFixed(2) + "s xfade",
              "color:#0f0;font-weight:bold"
            );
          } else {
            console.info(
              "[mv-pipeline] Lite slideshow plan: " + _litePlan.segmentCount +
              " slides × " + _litePlan.eachSecs.toFixed(2) + "s with " +
              _litePlan.transitionSecs.toFixed(2) + "s xfade"
            );
          }
        } else {
          // Hybrid / Cinematic with NO segments path → real video gets
          // truncated by `-shortest` in compose_legacy. Warn loudly because
          // this is a money-leak bug for the user. Should never happen
          // unless state.videoUrl is null (video stage skipped/failed) or
          // the user picked an unknown tier.
          if (_liteTierId === "hybrid" || _liteTierId === "cinematic") {
            console.warn(
              "%c[mv-pipeline] WARN: " + _liteTierId +
              " tier fell through to legacy single-clip path — AI video " +
              "would be wasted. videoUrl=%s, coverUrl=%s, plan=%s",
              "color:#f80;font-weight:bold",
              state.videoUrl ? "set" : "MISSING",
              state.coverUrl ? "set" : "MISSING",
              _litePlan ? _litePlan.plan : "null"
            );
          }
          _composeBase.video_url = state.videoUrl;
        }
        // CSSOS_PHASE2_COMPOSE_ETA_DYNAMIC 20260429 #183 — Jing
        // "Composing MV 总是卡在 99%". The progress curve plateaus at 99.5%
        // after ~6×etaSecs. With static etaSecs=180 a 23-segment xfade
        // chain (observed 213 s) plateaus exactly when the user notices
        // "stuck at 99%". Recompute eta from the real segment count we're
        // about to send so the bar tracks actual ffmpeg runtime: roughly
        // 9 s of real time per segment for xfade encoding.
        try {
          const _segCount = Array.isArray(_composeBase.segments)
            ? _composeBase.segments.length
            : (_composeBase.video_url ? 1 : 0);
          if (_segCount > 0 && state.progress && state.progress.compose) {
            const _newEta = Math.max(60, _segCount * 9);
            state.progress.compose.etaSecs = _newEta;
            console.info(
              "%c[mv-pipeline][compose-eta] dynamic etaSecs=%ds for %d segments",
              "color:#08a", _newEta, _segCount
            );
          }
        } catch (_etaErr) { /* non-fatal */ }
        composed = await withTimeout(
          postJson(
            "/api/mv/compose",
            withEngine("compose", _composeBase)
          ),
          COMPOSE_TIMEOUT_MS,
          "compose"
        );
      } catch (composeErr) {
        const composeMsg = composeErr && composeErr.message ? composeErr.message : String(composeErr);
        const composeStatus = Number((composeErr && composeErr.status) || 0);
        /* CSSOS_WAVE_110B 20260510 — Jing
         * 502 / 504 from nginx-or-node frequently means rust IS still
         * working and our connection just timed out. Try ONE retry
         * after a short delay before falling through to music-only.
         * Most retries succeed because rust has cached the partial
         * work (probes, segment renders) and resumes from where it
         * left off. */
        const isGatewayTimeout = composeStatus === 502 || composeStatus === 504 || /502\b|504\b|gateway/i.test(composeMsg);
        if (isGatewayTimeout && !composeErr.__retried) {
          try {
            console.warn("[mv-pipeline] compose 502/504 — retrying once after 4s");
            setStage("compose", "running", copy(
              "Compose connection lost — retrying…",
              "合成连接丢失，正在重试…"
            ), 50);
            await new Promise(function (r) { setTimeout(r, 4000); });
            composed = await withTimeout(
              postJson("/api/mv/compose", withEngine("compose", _composeBase)),
              COMPOSE_TIMEOUT_MS,
              "compose"
            );
            // Success on retry — fall out of catch into the success path.
          } catch (retryErr) {
            retryErr.__retried = true;
            const retryMsg = retryErr && retryErr.message ? retryErr.message : String(retryErr);
            console.warn("[mv-pipeline] compose retry also failed:", retryErr);
            // CSSOS_WAVE_832 — friendly, non-dead-end copy: the song IS playing
            // and lyrics/cover are saved; only the final video mux is pending.
            // Keep the raw error in console; never show it to the user.
            setStage("compose", "error",
              copy("🎵 Your song is playing — only the video render is still pending. Tap Retry to finish it (no extra charge), or find it later in Works Center.",
                   "🎵 你的歌已经在播放 —— 只差最后一步视频合成。点「重试」补上(不额外扣费),或稍后在作品中心找到它。"), 0);
            fallbackToMusicOnly(copy("Song playing · video render pending", "歌曲播放中 · 视频合成待补"));
            renderSummary();
            const sentinel2 = new Error("__CSSMV_SHORT_CIRCUIT__:compose:" + retryMsg);
            sentinel2.__shortCircuit = "compose";
            throw sentinel2;
          }
          // Retry succeeded — fall through to the success continuation below.
        } else {
          console.warn("[mv-pipeline] compose stage failed, falling back to music-only:", composeErr);
          // CSSOS_WAVE_832 — friendly, non-dead-end copy (raw error → console only).
          setStage(
            "compose",
            "error",
            copy(
              "🎵 Your song is playing — only the video render is still pending. Tap Retry to finish it (no extra charge), or find it later in Works Center.",
              "🎵 你的歌已经在播放 —— 只差最后一步视频合成。点「重试」补上(不额外扣费),或稍后在作品中心找到它。"
            ),
            0
          );
          fallbackToMusicOnly(copy(
            "Song playing · video render pending",
            "歌曲播放中 · 视频合成待补"
          ));
          renderSummary();
          const sentinel = new Error("__CSSMV_SHORT_CIRCUIT__:compose:" + composeMsg);
          sentinel.__shortCircuit = "compose";
          throw sentinel;
        }
      }

      // CSSOS_MV_DAG_WAVE_7F 20260508 — state.mvUrl + recordEngine + setStage
      // are now sequenced by the DAG callback via applyStageOutput. The
      // helper still does syncWatchOutputs() + renderSummary() because they
      // read state.mvUrl which the caller has just written via apply.
      // Pre-write state.mvUrl here so the DOM-side autoplay/hot-swap below
      // (still inline) sees it. The DAG callback re-writes it idempotently.
      state.mvUrl = composed.public_url;
      // P2-31: final sync so anything that appeared late (e.g. mvUrl) is reflected.
      syncWatchOutputs();
      renderSummary();
      // CSSOS_PHASE2_HOT_SWAP 20260504 — Jing
      // "MV PIPELINE 走流程的时候，正在播放的媒体是否可以不用暂停？
      //  等新的媒体输出完毕，直接替换正在播放的媒体，全新播放."
      // Tag the watch <audio> + <video> as "safe stream" — the next
      // pipeline run's KILL_STALE_HARD block will see this marker and
      // skip the kill, letting playback continue uninterrupted until
      // THIS run's compose-done lands new URLs (which the syncWatch
      // pipeline above hot-swaps in atomically — browser stops the
      // old src + starts the new in microseconds, no perceptible gap).
      try {
        const audioElTag = document.getElementById("watch-audio-preview");
        const videoElTag = document.getElementById("watch-video");
        if (audioElTag && audioElTag.dataset) audioElTag.dataset.cssmvSafeStream = "1";
        if (videoElTag && videoElTag.dataset) videoElTag.dataset.cssmvSafeStream = "1";
      } catch (_e) { /* non-fatal */ }

      // CSSOS_PHASE2_PIPELINE_RESULT_LOCK 20260426 #137 — Jing
      // "Watch 面板再次跑整个流程而不播放已有 mvUrl"
      //
      // Publish the MV Pipeline run's authoritative result globally so any
      // Watch-panel entry point (logo, mic, play, right-click, advanced
      // settings, openWatchPreviewFlow) can adopt it and SKIP its own legacy
      // creative-engine kickoff. Watch-ui guards on
      // `cssmvPipelineLastResult.tsAt` being within `freshMs` (default 10
      // minutes) before deciding to play vs. spawn a new run.
      try {
        globalThis.cssmvPipelineLastResult = {
          mvUrl: state.mvUrl,
          audioUrl: state.audioUrl,
          coverUrl: state.coverUrl,
          subtitlesSrt: state.subtitlesSrt,
          title: state.title,
          duration: state.duration,
          mvId: composed.mv_id || "",
          runId: state.runId || "",
          tsAt: Date.now(),
          freshMs: 10 * 60 * 1000,
          source: "mv-pipeline-panel"
        };
        /* CSSOS_WAVE_223 20260518 — Jing: "MV PIPELINE 面板里的内容,
         * 每次输出结束, 请自动清空所有内容, 不然会感染下一次输出".
         * 输出成功后, 清空面板的 prompt/style/lyrics/title 4 个输入框
         * + 对应 state, 让下一次输出从 0 开始. _lastPipelinePrompt 等
         * 追踪字段也一起清, 让 W212 的 promptChanged 检测从干净状态
         * 重新计算. */
        /* CSSOS_WAVE_224 20260518 — Jing: "一定要播放新输出的两首 MV,
         * 再进入下一轮输出". 历史 onMediaEnded 链路依赖 pairKey =
         * workId||runId||title, 在新管线刚跑完时这几个可能都空/异步未到,
         * 导致 Take 1 ended → 直接 advance 而非切 Take 2. 这里在
         * compose-done 时主动挂一个 ONE-SHOT audio.ended 监听器:
         * Take 1 自然结束 → 立刻切 Take 2 (绕开 pairKey 判定);
         * Take 2 自然结束 → 再触发 W223 清空 + 允许后续 advance. */
        try {
          if (state.altAudioUrl && state.audioUrl) {
            const audioElForTake = document.getElementById("watch-audio-preview");
            if (audioElForTake) {
              state.currentTake = 1;
              state._w224TakePairFired = false;
              const onTake1End = function () {
                audioElForTake.removeEventListener("ended", onTake1End);
                if (state._w224TakePairFired) return;
                state._w224TakePairFired = true;
                try {
                  const sw = globalThis.__cssosWatchTakeSwitcher;
                  if (typeof sw === "function") {
                    console.info("%c[mv-pipeline][W224] Take 1 ended → switching to Take 2",
                      "color:#0a8;font-weight:bold");
                    sw(2);
                    // Install Take 2 ended → clear panel + allow advance
                    const onTake2End = function () {
                      audioElForTake.removeEventListener("ended", onTake2End);
                      try { _w223ClearPanelInputs(); } catch (_e) {}
                    };
                    audioElForTake.addEventListener("ended", onTake2End, { once: true });
                  }
                } catch (_e) {}
              };
              audioElForTake.addEventListener("ended", onTake1End, { once: true });
            }
          } else {
            // Single-track path: clear immediately at compose-done.
            _w223ClearPanelInputs();
          }
        } catch (_e) {}
        // Helper used by both single-track and dual-track flows.
        function _w223ClearPanelInputs() {
          try {
            const panel = document.getElementById("mv-pipeline-panel");
            ["#mvp-prompt", "#mvp-style", "#mvp-lyrics", "#mvp-title"].forEach(function (sel) {
              const el = (panel || document).querySelector(sel);
              if (el) el.value = "";
            });
            state.prompt = "";
            state.style = "";
            state.lyrics = "";
            state.title = "";
            state._lastPipelinePrompt = "";
            state._lastPipelineLyrics = "";
            state._lastPipelineTitle = "";
            console.info(
              "%c[mv-pipeline][W223] auto-cleared panel inputs after output (post-takes)",
              "color:#0a8;font-weight:bold"
            );
          } catch (_e) {}
        }
        // CSSOS_MV_DAG_WAVE_7F 20260508 — cssos:kara_ready dispatch lifted
        // into dispatchStageEvents("compose"). Notification-panel hydration
        // payload is now fired from the DAG callback.
        // CSSOS_PHASE2_AUDIO_OVERRIDE 20260426 #139 — Jing
        // "音乐引擎还是fallback到之前旧的音乐"
        // Force-push the freshly-generated audio URL into <audio> so the
        // remembered-final-audio path can't steal back the old mp3 when
        // Watch panel opens. Must run AFTER the lock so any race-condition
        // adopt code reads the new URL too.
        if (state.audioUrl) {
          const audioEl = document.getElementById("watch-audio-preview");
          if (audioEl && audioEl.src !== state.audioUrl) {
            audioEl.src = state.audioUrl;
            audioEl.preload = "auto";
            if (typeof audioEl.load === "function") audioEl.load();
            // CSSOS_PHASE2_AUDIO_DURATION_BACKFILL 20260429 #168.8b — Jing
            // ElevenLabs sync-binary path returns duration_secs=null. We
            // also need to re-seed karaoke timeline with the REAL audio
            // duration once the browser parses the file headers.
            const onMeta = function () {
              try {
                const realDur = Number(audioEl.duration);
                if (Number.isFinite(realDur) && realDur > 0 && Math.abs(realDur - state.duration) > 1) {
                  console.info(
                    "%c[mv-pipeline][audio-duration] backfilled state.duration %ds → %ds from <audio>.duration",
                    "color:#0a8;font-weight:bold", state.duration, Math.round(realDur)
                  );
                  state.duration = realDur;
                  // Re-seed karaoke timeline with the real number.
                  try {
                    const cache = globalThis.watchKaraokeTimelineCache;
                    if (cache && state.lyrics && (!state.alignedLyrics || state.alignedLyrics.length === 0)) {
                      const lines = String(state.lyrics)
                        .split("\n")
                        .map((s) => s.trim())
                        .filter((s) => s && !/^\[.*\]$/.test(s) && !/^\(.*\)$/.test(s));
                      if (lines.length > 0) {
                        const step = realDur / lines.length;
                        cache.data = lines.map((text, i) => ({
                          start_s: Number((i * step).toFixed(3)),
                          end_s: Number(((i + 1) * step).toFixed(3)),
                          text,
                        }));
                        cache.runId = state.runId || state.taskId || `mv-${state.startedAt || Date.now()}`;
                        cache.error = "";
                        cache.pending = false;
                        try { globalThis.renderWatchKaraokeOverlayModule?.(); } catch (_e) {}
                        console.info(
                          "%c[mv-pipeline][karaoke-reseed] re-seeded %d cues to span %.1fs",
                          "color:#0a8;font-weight:bold", lines.length, realDur
                        );
                      }
                    }
                  } catch (_e) { /* non-fatal */ }
                }
              } catch (_e) { /* non-fatal */ }
              audioEl.removeEventListener("loadedmetadata", onMeta);
            };
            audioEl.addEventListener("loadedmetadata", onMeta);
          }
          // CSSOS_PHASE2_3STREAM_PARALLEL_PLAY 20260427 #159 — Jing
          // "看不到视频了，好像只有图片在幻灯，没有了声音。"
          // After #151 separated streams, state.mvUrl is video-only (no
          // audio track inside) and state.audioUrl is the music engine
          // URL. The Watch <video> playing alone is silent. We must:
          //   1. The <audio> element was already gesture-primed at runAll()
          //      entry, so unmuted .play() is granted here without any
          //      additional user click. (#159b zero-click hardening)
          //   2. Start audio.play() alongside video.play() — UNMUTED.
          //   3. Mirror video's play/pause/seek lifecycle into audio.
          if (audioEl) {
            audioEl.muted = false;
            audioEl.volume = 1;
            audioEl.playsInline = true;
            audioEl.play().then(function () {
              globalThis.__cssosAudioUnlocked = true; globalThis.__cssosWatchAudioUnlocked = true;
            }).catch(function (err) {
              // CSSOS_WAVE_627 20260604 — Jing「新作品也必须自动有声, 进面板的点击就是手势」根治。
              // 旧逻辑被拒就【退静音】(= "必须再点一下" 的根源)。但被拒绝大多是【生成完才起播,
              // 进面板的手势上下文已过期】, 不是真无权限。改为: 在 canplay 时【带声】重试;
              // 已解锁过(进面板那一下就解锁了)→ 绝不退静音, 真放不出就回退视频原声;
              // 仅【从未解锁】才万不得已静音陪跑(首触解锁)。
              console.warn("[mv-pipeline][3stream] unmuted play deferred → canplay retry:", err);
              var _retryAudible = function () {
                audioEl.muted = false; try { audioEl.volume = 1; } catch (_e) {}
                var pr = audioEl.play && audioEl.play();
                if (pr && pr.then) pr.then(function () {
                  globalThis.__cssosAudioUnlocked = true; globalThis.__cssosWatchAudioUnlocked = true;
                }).catch(function () {
                  if (globalThis.__cssosWatchAudioUnlocked || globalThis.__cssosAudioUnlocked) {
                    if (typeof globalThis.cssosFallbackToVideoAudio === "function") globalThis.cssosFallbackToVideoAudio("3stream-rejected");
                    return;
                  }
                  try { audioEl.muted = true; var pm = audioEl.play && audioEl.play(); if (pm && pm.catch) pm.catch(function () {}); globalThis.__cssosWatchPendingUnmute = true; } catch (_e) {}
                });
              };
              var _onCP = function () { audioEl.removeEventListener("canplay", _onCP); _retryAudible(); };
              audioEl.addEventListener("canplay", _onCP);
              setTimeout(function () { if (audioEl.paused || audioEl.muted) _retryAudible(); }, 300);
            });
          }
          // Wire video<->audio sync (idempotent — install once per session)
          const videoElForSync = document.getElementById("watch-video");
          if (videoElForSync && audioEl && !globalThis.__cssmv3StreamSyncInstalled) {
            const syncAudioToVideo = function () {
              try {
                const drift = Math.abs((audioEl.currentTime || 0) - (videoElForSync.currentTime || 0));
                if (drift > 0.30) {
                  audioEl.currentTime = videoElForSync.currentTime || 0;
                }
              } catch (_e) { /* non-fatal */ }
            };
            videoElForSync.addEventListener("play", function () {
              audioEl.play().catch(function () {});
            });
            videoElForSync.addEventListener("pause", function () {
              try { audioEl.pause(); } catch (_e) {}
            });
            videoElForSync.addEventListener("seeked", syncAudioToVideo);
            videoElForSync.addEventListener("ratechange", function () {
              try { audioEl.playbackRate = videoElForSync.playbackRate || 1; } catch (_e) {}
            });
            // Drift-correct every 2s during normal playback.
            setInterval(function () {
              if (!videoElForSync.paused && !audioEl.paused) syncAudioToVideo();
            }, 2000);
            globalThis.__cssmv3StreamSyncInstalled = true;
            console.info(
              "%c[mv-pipeline][3stream] video<->audio sync installed",
              "color:#08f;font-weight:bold"
            );
          }
        }
      } catch (_e) { /* non-fatal */ }

      // ──────────────────────────────────────────────────────────────
      // P2-34: zero-click autoplay.
      //
      // The Watch panel title was stalling at "正在渲染视频 96%" because:
      //   1. The progress label is driven by `engineProgressState.{video,kara}`
      //      populated by the creative-engine polling path (app.watch-audio-polling.js),
      //      NOT by the MV pipeline panel. Those fields stayed <100 after compose
      //      finished.
      //   2. Nothing pushed the final `mvUrl` into `watchVideo.src` or called
      //      `attemptWatchVideoPlaybackModule`, so no auto-play ever fired.
      //
      // Fix (zero input UX — 零门槛):
      //   a) Force engineProgressState.{music,video,kara} to 100 so the label
      //      snaps to the "Complete" card and the weighted rotator stops at 100%.
      //   b) Activate the MV tab and load the composed public_url into the
      //      <video> element.
      //   c) Try `attemptWatchVideoPlaybackModule` with fallback — if the
      //      browser blocks autoplay, it will fall back to the Music tab
      //      which already has the audio preloaded (see music-stage block below).
      try {
        if (globalThis.engineProgressState && typeof globalThis.engineProgressState === "object") {
          globalThis.engineProgressState.music = 100;
          globalThis.engineProgressState.video = 100;
          globalThis.engineProgressState.kara  = 100;
        }
        if (typeof globalThis.syncWatchProgressRotatorModule === "function") {
          globalThis.syncWatchProgressRotatorModule();
        }

        // CSSMV_CONSOLE_CLEANUP 20260423 #89 — Jing: "祖国江山一片红".
        // `composed.public_url` points at /artifacts/mv/<mv_id>.mp4, served by
        // nginx from /var/lib/cssos/mv/. On a healthy build the file is there
        // by the time the Rust handler returns. But there are two windows
        // where the URL resolves to a 404 and the <video> element paints the
        // console red:
        //   1. The run is resumed from history/notifications after the file
        //      has been TTL-pruned from /var/lib/cssos/mv/.
        //   2. A proxy between us and nginx cached a 404 from a prior failed
        //      build while the backend was still finishing the retry.
        // HEAD-probe the URL before handing it to <video>. If it 404s, skip
        // the video tab and fall straight into the music-only fallback —
        // that's what the user ends up with anyway, but without the red
        // "Failed to load resource: 404" line.
        let mvUrlPlayable = true;
        if (state.mvUrl) {
          try {
            const probe = await fetch(state.mvUrl, { method: "HEAD", cache: "no-store" });
            if (!probe.ok) {
              mvUrlPlayable = false;
              console.info(
                "[mv-pipeline] composed MV unavailable (status " + probe.status +
                ") — falling back to music-only. URL:", state.mvUrl
              );
            }
          } catch (probeErr) {
            // Network error on HEAD; let the <video> element try anyway —
            // browsers sometimes block HEAD but allow GET on the same origin.
            console.info("[mv-pipeline] HEAD probe failed (network); attempting video load anyway:", probeErr);
          }
        }

        // CSSOS_PHASE2_ZERO_TOUCH 20260426 #149 — Jing
        // "My pipeline 面板完成所有环节100%之后，应该自动最大化窗口开启 Watch
        //  面板，并且自动播放媒体，不要让用户再有任何的操作。这才是零门槛
        //  用户体验。"
        //
        // Previously we set the <video> src and called attemptPlayback, but
        // never explicitly opened or maximized the Watch panel. If it was
        // hidden (default state on first run after login) the user had to
        // click the dock icon to even see the result. That's not zero-touch.
        //
        // Sequence (zero-touch):
        //   1) Find the Watch panel; create-from-template if not yet mounted.
        //   2) openWatchPreviewShellModule({fallbackTab:"mv"}) — makes panel
        //      visible, primes layout, activates MV tab.
        //   3) Maximize via openAndMaximize / togglePanelMaximize so the
        //      media frame fills the viewport. Watch panel is hardcoded to
        //      fullscreen mode (panel-layout.js:144) so this is full-bleed.
        //   4) THEN setWatchVideoFromArtifact + attemptPlayback.
        //
        // Each step is wrapped in a try so a missing helper degrades to the
        // pre-#149 behavior (silent inner panel, but at least the autoplay
        // attempt still fires).
        try {
          const watchPanel = document.getElementById("watch-panel");
          if (watchPanel) {
            // Open the panel shell first — this also activates the preferred
            // tab and primes the layout via app.watch-ui.js helpers.
            if (typeof globalThis.openWatchPreviewShellModule === "function") {
              globalThis.openWatchPreviewShellModule({ fallbackTab: "mv" });
            } else {
              // Fallback: just remove .hidden and focus
              watchPanel.classList.remove("hidden");
              watchPanel.dataset.minimized = "false";
              if (typeof globalThis.focusPanel === "function") {
                globalThis.focusPanel(watchPanel);
              }
            }
            // Maximize unless the user already moved/maximized it. Watch
            // panel is fullscreen mode — covers the whole viewport.
            const alreadyMax = watchPanel.dataset.maximized === "true";
            if (!alreadyMax) {
              if (typeof globalThis.openAndMaximize === "function") {
                globalThis.openAndMaximize(watchPanel);
              } else if (typeof globalThis.togglePanelMaximize === "function") {
                globalThis.togglePanelMaximize(watchPanel);
              }
            }
            console.info(
              "%c[mv-pipeline][zero-touch] Watch panel opened + maximized (was-max=%s)",
              "color:#0c0;font-weight:bold",
              alreadyMax ? "yes" : "no"
            );

            // CSSOS_PHASE2_TRUE_FULLSCREEN 20260427 #157 — Jing
            // "Watch面板请全屏播放，就像用户手动点了媒体框右下角的全屏按钮
            //  一样。"
            //
            // togglePanelMaximize fills the viewport WITHIN the browser
            // tab (Safari menu bar + tab strip + dock all still visible).
            // requestFullscreen() escapes the browser chrome entirely — that's
            // the "media frame fullscreen button" experience Jing asks for.
            //
            // Fullscreen API requires a user gesture for the request to
            // succeed. The pipeline run was started by a user click, but
            // by the time compose finishes (3-8 minutes later) the gesture
            // has expired and Safari/Chrome will reject the request.
            //
            // Strategy: try it anyway, swallow the rejection silently, and
            // fall through to a one-time click handler that requests
            // fullscreen on the next user interaction. Net effect: if the
            // gesture is still hot, fullscreen fires immediately; if not,
            // the very next click in the panel triggers it.
            // CSSOS_PHASE2_TRUE_FULLSCREEN 20260430 #204b — Jing
            // "现在是输出完毕进入全屏自动播放...这还不是真正的全屏，
            //  证据：用户点击媒体框右下角的全屏按钮，还可以继续全屏."
            //
            // The previous attempt only armed the next-click listener AFTER
            // the requestFullscreen rejection — but in practice the rejection
            // was an async promise, and any clicks that fired between
            // rejection and listener installation were lost. Now we install
            // the listener IMMEDIATELY, then race the direct request. If
            // the direct request succeeds, the listener disarms itself.
            //
            // Target priority: .watch-frame (fills viewport, no chrome) >
            // <video> (Safari iOS fallback). The whole watchPanel is a
            // poor target because it includes the title bar + subtitle
            // bar which pad the actual media frame.
            try {
              const requestFs = (el) => {
                if (!el) return Promise.resolve(false);
                // CSSOS_WAVE_1008 20260619 — Jing「Console 仍报 requestFullscreen ... user gesture」:
                // 关键认知 —— Chrome 即使 .catch() 了 rejection, 只要在【非手势】里调用了
                // requestFullscreen, 仍会在 console 记一条违规错误。必须【根本别调】。这段 zero-touch
                // 自动全屏在创作管线异步流程里跑(非手势)→ 报错。门控: 无活跃用户手势就直接放弃原生
                // 全屏(CSS 影院全屏已铺满, 视觉无损), 不调 API → 报错消除。
                try {
                  var _ua = (typeof navigator !== "undefined" && navigator.userActivation);
                  if (_ua && _ua.isActive === false) return Promise.resolve(false);
                } catch (_e) {}
                const fn =
                  el.requestFullscreen ||
                  el.webkitRequestFullscreen ||
                  el.msRequestFullscreen ||
                  null;
                if (!fn) {
                  // iOS Safari only exposes fullscreen on the <video>
                  // element via webkitEnterFullscreen.
                  if (el.webkitEnterFullscreen) {
                    try { el.webkitEnterFullscreen(); return Promise.resolve(true); }
                    catch (_e) { return Promise.resolve(false); }
                  }
                  return Promise.resolve(false);
                }
                try {
                  const result = fn.call(el);
                  if (result && typeof result.then === "function") {
                    return result.then(() => true).catch((err) => {
                      console.warn("[mv-pipeline][zero-touch] requestFullscreen rejected:", err?.name || err);
                      return false;
                    });
                  }
                  return Promise.resolve(true);
                } catch (e) {
                  console.warn("[mv-pipeline][zero-touch] requestFullscreen threw:", e);
                  return Promise.resolve(false);
                }
              };
              const watchFrame = document.querySelector("#watch-panel .watch-frame");
              const watchVideoEl = document.getElementById("watch-video");
              const fsTargets = [watchFrame, watchVideoEl, watchPanel].filter(Boolean);
              const tryFsChain = async () => {
                for (const t of fsTargets) {
                  const ok = await requestFs(t);
                  if (ok) {
                    console.info(
                      "%c[mv-pipeline][zero-touch] entered TRUE fullscreen on %s",
                      "color:#0a0;font-weight:bold",
                      t.id || t.className || t.tagName
                    );
                    return true;
                  }
                }
                return false;
              };
              // Install the one-shot listener FIRST so any user click that
              // arrives during/after the rejection re-tries fullscreen.
              if (globalThis.__cssmvFsArmHandlerCleanup) {
                try { globalThis.__cssmvFsArmHandlerCleanup(); } catch (_e) {}
              }
              const fsOnInput = function () {
                if (document.fullscreenElement) {
                  cleanup();
                  return;
                }
                tryFsChain().then((ok) => {
                  if (ok) cleanup();
                });
              };
              const cleanup = () => {
                window.removeEventListener("click", fsOnInput, true);
                window.removeEventListener("keydown", fsOnInput, true);
                window.removeEventListener("touchstart", fsOnInput, true);
                globalThis.__cssmvFsArmHandlerCleanup = null;
              };
              window.addEventListener("click", fsOnInput, true);
              window.addEventListener("keydown", fsOnInput, true);
              window.addEventListener("touchstart", fsOnInput, true);
              globalThis.__cssmvFsArmHandlerCleanup = cleanup;
              // Now race the direct attempt. If gesture is still hot, this
              // wins and disarms the listener; otherwise the next user
              // input will succeed.
              tryFsChain().then((ok) => {
                if (ok) cleanup();
                else console.info("[mv-pipeline][zero-touch] fullscreen armed for next user click");
              });
            } catch (_fsErr) { /* non-fatal — maximize still active */ }
          }
        } catch (_openMaxErr) {
          console.warn("[mv-pipeline][zero-touch] open+maximize failed:", _openMaxErr);
        }

        if (mvUrlPlayable && state.mvUrl && typeof globalThis.setWatchVideoFromArtifact === "function") {
          // Push MV URL into the Watch <video> element.
          globalThis.setWatchVideoFromArtifact(state.mvUrl, { sourceKind: "mv-pipeline-final" });
          // CSSOS_PHASE2_FORCE_WATCH_PLAY 20260428 #168 — Jing
          // "图1，只有1分钟，而且只在My pipeline面板这里可以播放有声音，
          //  MV面板没有自动播放. 我知道，mp3,mp4都输出了，就是不知道哪个
          //  地方的代码，没有接过来."
          //
          // setWatchVideoFromArtifact only sets src + load() — never
          // calls play(). After #166 cleared the loop attribute and reset
          // src at runAll start, the Watch <video> sits paused after the
          // src is reassigned. Explicitly play() it here, with the same
          // muted-then-unmute pattern the dock unmute handler uses.
          try {
            const watchV = document.getElementById("watch-video");
            if (watchV) {
              watchV.muted = true;
              watchV.playsInline = true;
              const _kick = () => {
                const p = watchV.play();
                if (p && typeof p.then === "function") {
                  p.catch((err) => {
                    console.warn("[mv-pipeline][force-play] muted play() rejected:", err);
                  });
                }
              };
              if (watchV.readyState >= 2) {
                _kick();
              } else {
                watchV.addEventListener("canplay", _kick, { once: true });
                _kick(); // also try right now in case the metadata is already there
              }
              console.info(
                "%c[mv-pipeline][force-play] kicked Watch <video> with mvUrl",
                "color:#0a8;font-weight:bold"
              );
            }
          } catch (_kickErr) {
            console.warn("[mv-pipeline][force-play] failed:", _kickErr);
          }
        }
        // Switch to MV tab so the user lands on the composed MV — but only
        // if the file is actually playable. Otherwise stay on Music.
        if (mvUrlPlayable && typeof globalThis.activateWatchTab === "function") {
          globalThis.activateWatchTab("mv");
        }
        if (!mvUrlPlayable) {
          // CSSOS_PHASE2_FALLBACK_TIERS 20260427 #157 — Jing
          // "如果MV的视频媒体要fallback的话，请fallback到Music标签页播放
          //  音乐，或者在MV标签页播放封面图幻灯。"
          //
          // Tiered fallback ladder when the composed MV mp4 is not
          // playable (HEAD probe 404, network error, etc.):
          //   Tier 1 — Real MV (handled in the else branch below).
          //   Tier 2 — Cover Ken Burns slideshow on the MV tab.
          //            User still sees video-shaped media + hears music
          //            via separate <audio>. Cover image is real cover,
          //            not the "假视频" abstract shapes.
          //   Tier 3 — Pure music tab (audio + circular vinyl progress).
          //            Used when even the cover is missing.
          //
          // Tier 2 is preferred because it keeps the MV-shaped panel
          // experience. Tier 3 is the absolute floor — never silent.
          let _fallbackHandled = false;
          if (state.coverUrl &&
              typeof globalThis.activateWatchTab === "function" &&
              typeof globalThis.startWatchCoverSlideshowModule === "function") {
            try {
              globalThis.activateWatchTab("mv");
              globalThis.startWatchCoverSlideshowModule({
                coverUrl: state.coverUrl,
                durationSecs: state.duration || 60,
                kenBurns: true
              });
              if (typeof globalThis.showToast === "function") {
                globalThis.showToast(copy(
                  "Video unavailable · cover slideshow with music",
                  "视频不可用 · 已切换到封面幻灯 + 音乐"
                ));
              }
              console.info(
                "%c[mv-pipeline][fallback] tier 2 — cover slideshow on MV tab",
                "color:#f80;font-weight:bold"
              );
              _fallbackHandled = true;
            } catch (_slideErr) {
              console.warn("[mv-pipeline][fallback] cover slideshow failed:", _slideErr);
            }
          }
          if (!_fallbackHandled &&
              typeof globalThis.fallbackWatchPlaybackToMusicModule === "function") {
            globalThis.fallbackWatchPlaybackToMusicModule(copy(
              "Composed video not available · playing music",
              "合成视频不可用 · 已切换到音乐播放"
            ));
            console.info(
              "%c[mv-pipeline][fallback] tier 3 — Music tab (no cover available)",
              "color:#f80;font-weight:bold"
            );
          }
        } else if (typeof globalThis.attemptWatchVideoPlaybackModule === "function") {
          // CSSOS_PHASE2_NO_FAKE_FALLBACK 20260427 #154 — Jing
          // "图1，有时候还fallback到这个视频，我们不是已经有真的视频了吗？
          //  请不要再 fallback 到这个假视频。"
          //
          // Previously the autoplay attempt was unmuted-first, retry-with-
          // music-fallback. The autoplay-block path inside
          // attemptWatchVideoPlaybackModule routes to fallbackWatchPlaybackToMusicModule
          // after maxRetries=3 × interval=800ms = 2.4s — which fires BEFORE
          // any of our muted-retry safety nets. End result: real MV exists
          // but Watch swaps to the Music tab + cover-slideshow ("fake video"
          // in Jing's words).
          //
          // New approach: PRE-MUTE the video element BEFORE the play()
          // attempt. Browsers always allow muted autoplay (no user gesture
          // required), so play() succeeds first try, no fallback ever fires,
          // and the real MV stays visible. The unmute-on-first-input
          // handler installed below restores audio the moment the user
          // clicks/keys/taps anywhere.
          //
          // This is the "muted-first, never fallback" principle —
          // contradicts the original "unmuted-first, fallback to music"
          // design but matches Jing's "the real MV must always show."
          //
          // CSSOS_WAVE_833 — if 边出边播 started the preview <audio>, pause +
          // clear it NOW so the composed MV (audio muxed in) doesn't double up.
          // The hot-swap therefore goes: preview audio → final muxed video.
          try {
            const _earlyAudio = document.getElementById("watch-audio-preview");
            if (_earlyAudio && _earlyAudio.dataset && _earlyAudio.dataset.cssmvEarlyPlay === "1") {
              try { _earlyAudio.pause(); } catch (_pa) {}
              _earlyAudio.removeAttribute("src");
              try { _earlyAudio.load(); } catch (_la) {}
              delete _earlyAudio.dataset.cssmvEarlyPlay;
              console.info("[mv-pipeline][边出边播] paused preview audio — handing off to composed MV");
            }
          } catch (_swapErr) { /* non-fatal */ }
          const watchVideoEl = document.getElementById("watch-video");
          if (watchVideoEl) {
            // CSSOS_PHASE2_UNMUTED_AUTOPLAY 20260429 #174 — Jing
            // "Watch MV面板还没有接过来自动播放" — pre-mute was preventing
            // unmuted autoplay even when AudioContext was successfully
            // resumed under user gesture. Only pre-mute if the gesture
            // grant didn't actually take effect (defensive fallback).
            // When AudioContext.state === "running", the browser already
            // grants unmuted autoplay session-wide.
            let _audioCtxRunning = false;
            try {
              const ctx = globalThis.__cssmvAudioCtx ||
                globalThis.__cssmvSharedAudioContext ||
                null;
              _audioCtxRunning = !!(ctx && ctx.state === "running");
            } catch (_e) { /* ignore */ }
            if (_audioCtxRunning) {
              // Try unmuted autoplay first (gesture grant should allow it).
              watchVideoEl.muted = false;
              watchVideoEl.volume = 1;
              console.info(
                "%c[mv-pipeline][zero-touch] AudioContext running — attempting UNMUTED autoplay (no pre-mute)",
                "color:#0a8;font-weight:bold"
              );
            } else {
              // No gesture grant detected — pre-mute as fallback so video
              // still plays muted; first user input unmutes (legacy path).
              watchVideoEl.muted = true;
              console.info(
                "%c[mv-pipeline][zero-touch] pre-muted video for guaranteed autoplay; first user input will unmute",
                "color:#08f;font-weight:bold"
              );
            }
          }
          // Set up one-time unmute-on-first-input handler BEFORE we try
          // playback. If autoplay succeeds unmuted, this is harmless.
          if (watchVideoEl && !globalThis.__cssmvUnmuteHandlerInstalled) {
            const unmuteOnFirstInput = function () {
              // CSSOS_PHASE2_VIDEO_HAS_AUDIO 20260428 #168 — Jing reverted
              // #151. After #164 the final_mv.mp4 has audio MUXED in via
              // ffmpeg `-c:a aac -map 1:a:0 -shortest`, so unmuting the
              // VIDEO element is what gives sound. The <audio> element
              // is paused/empty after #166 stale-kill — don't touch it.
              try {
                if (watchVideoEl.muted) {
                  watchVideoEl.muted = false;
                  watchVideoEl.volume = 1;
                  if (watchVideoEl.paused) {
                    watchVideoEl.play().catch(function () {});
                  }
                  console.info("[mv-pipeline][unmute] user input → unmuted video (audio muxed in mp4 post-#164)");
                }
              } catch (_e) { /* non-fatal */ }
              window.removeEventListener("click", unmuteOnFirstInput, true);
              window.removeEventListener("keydown", unmuteOnFirstInput, true);
              window.removeEventListener("touchstart", unmuteOnFirstInput, true);
              globalThis.__cssmvUnmuteHandlerInstalled = false;
            };
            window.addEventListener("click", unmuteOnFirstInput, true);
            window.addEventListener("keydown", unmuteOnFirstInput, true);
            window.addEventListener("touchstart", unmuteOnFirstInput, true);
            globalThis.__cssmvUnmuteHandlerInstalled = true;
          }
          // CSSOS_PHASE2_NO_FAKE_FALLBACK 20260427 #154 — pre-muted, so
          // we explicitly disable music-tab fallback. The video WILL
          // autoplay (browsers grant muted autoplay unconditionally);
          // no path that switches Watch to the cover-slideshow Music
          // tab is needed any more.
          globalThis.attemptWatchVideoPlaybackModule({
            maxRetries: 3,
            interval: 800,
            allowFallback: false
          });
          // Defense in depth: 2.5s after kicking the attempt, if the
          // <video> element still hasn't started playing AND it's not
          // muted, force muted=true and retry once. This catches the
          // "autoplay denied because no recent user-interaction signal"
          // case Chrome/Safari throw silently.
          if (watchVideoEl) {
            setTimeout(function () {
              try {
                if (watchVideoEl.paused && !watchVideoEl.ended && watchVideoEl.readyState >= 2) {
                  if (!watchVideoEl.muted) {
                    console.info(
                      "%c[mv-pipeline][zero-touch] still paused after 2.5s — forcing muted autoplay",
                      "color:#f80;font-weight:bold"
                    );
                    watchVideoEl.muted = true;
                    watchVideoEl.play().catch(function (e) {
                      console.warn("[mv-pipeline][zero-touch] muted autoplay also blocked:", e);
                    });
                  }
                }
              } catch (_mutedErr) { /* non-fatal */ }
            }, 2500);
          }
        } else if (state.mvUrl) {
          // Fallback: direct play if the Watch module is not loaded yet.
          const v = document.getElementById("watch-video");
          if (v && typeof v.play === "function") {
            v.play().catch(function () {
              // Autoplay blocked — swap to music tab which has audio preloaded.
              if (typeof globalThis.fallbackWatchPlaybackToMusicModule === "function") {
                globalThis.fallbackWatchPlaybackToMusicModule("Autoplay blocked · playing music");
              }
            });
          }
        }
      } catch (_autoplayErr) {
        // Non-fatal — compose still succeeded, user can click play manually.
        console.warn("[mv-pipeline] zero-click autoplay wiring failed:", _autoplayErr);
      }

      // CSSOS_PHASE2_AUTOSAVE 20260426 #147 — Jing
      // "Save as work不应该有这个按钮，我点了3次，作品中心/为你创作都有3个重复
      //  的作品。系统必须自动做这一步，不能让用户手动添加，而是自动添加。"
      //
      // Auto-fire saveAsWork() exactly once per finished mv_id. The state
      // guard inside saveAsWork() guarantees that even if compose-done re-runs
      // (resume, retry, double-runAll) we POST /api/mv/commit at most once.
      // Server still has source_run_id ON CONFLICT as defense in depth.
      try {
        const composedMvId = composed.mv_id || "";
        if (composedMvId) {
          // Fire-and-forget — do NOT await. This must not block the
          // autoplay handoff. Toast surfaces success/fail, console captures
          // the diagnostic line if anything goes wrong.
          saveAsWork(composedMvId).then(function (res) {
            if (res && res.work_id) {
              console.info(
                "%c[mv-pipeline][autosave] work_id=%s · total=%s · dedup=%s",
                "color:#0a0;font-weight:bold",
                res.work_id,
                formatUsd(res.total_engine_cost_cents),
                res.dedup === true ? "yes" : "no"
              );
              // CSSOS_PHASE2_RUN_FINISH 20260507 — Wave 2.6 polish — Jing
              // Single canonical event so cinema mode (and any future
              // listener) can react to a finished pipeline run.
              try {
                globalThis.dispatchEvent(new CustomEvent("cssmv:run-finish", {
                  detail: { work_id: res.work_id, mv_id: composedMvId }
                }));
              } catch (_dispatchErr) {}
              // CSSOS_WAVE_342 20260522 — Jing: 成功生成完毕 → 清空创作输入(prompt/style
              // /歌词)+ 歌词采集来源(外部 textarea + creationState.lyrics), 类似按"清空".
              // 下次创作就从空白开始, 不会串到这一首的歌词. (只在成功完成清; 刷屏/中断
              // 不走这里, 用户草稿照常保留.) 不清运行态 state.*(收尾的自动播放还要用).
              try { clearCreationInputsAfterSuccessModule(); } catch (_clrErr) {}
            }
          });
        } else {
          console.warn(
            "[mv-pipeline][autosave] skipped — composed.mv_id missing (server should always emit one)"
          );
        }
      } catch (_autosaveErr) {
        console.error("[mv-pipeline][autosave] threw synchronously:", _autosaveErr);
      }
      } // end Stage 6 (compose) primary block
      return {
        composed: composed,
        public_url: composed ? composed.public_url : null,
        mv_id: composed ? composed.mv_id : null,
        cost_cents: composed ? (composed.cost_cents || 0) : 0,
        _resp: composed
      };
      } // end runComposeStage

      // CSSOS_MV_DAG_WAVE_2_7C 20260507 — Jing
      // Single-source-of-truth pipeline: every stage runs via the DAG
      // executor with explicit dependencies. Cover + lyrics fan out as
      // root nodes (no deps); music gates on lyrics; video gates on
      // cover/music/lyrics; subs gates on lyrics/music; compose gates
      // on cover/music/video/subs. The DAG runs whatever can run in
      // parallel and serialises whatever has a true data dependency.
      //
      // Helpers own their own setStage / recordEngine / state mutations
      // (matching the legacy imperative behavior byte-for-byte). Stage
      // callbacks here are minimal — only the cover task wraps its
      // helper to apply the legacy post-processing the cover IIFE used
      // to do (state.coverUrl, recordEngine, setStage("done", …)).
      //
      // Video / compose helpers signal short-circuit failure by setting
      // their own error chips + firing fallbackToMusicOnly internally,
      // then we throw a sentinel so the DAG marks downstream stages as
      // skipped and we exit runPipeline cleanly.
      const _dagCoverCache = (state.coverUrl && (!state._resumeCompleted || state._resumeCompleted.indexOf("cover") >= 0))
        ? { cover: { image_url: state.coverUrl, cost_cents: 0, cached: true } }
        : {};
      // CSSOS_MV_DAG_WAVE_7B 20260508 — NOTE: lyrics is not pre-populated
      // into the DAG cache even when state.lyrics already exists, because
      // the user-provided branch of runLyricsStage still needs to fire the
      // deriveSettingsForUserLyrics LLM call (title + sections + shot
      // scripts + Advanced-Settings derived envelope). Skipping the helper
      // would silently drop those derivations. Resume of a fully-completed
      // lyrics stage is already covered by STAGE_ORDER/resumeStartIdx.
      const _SHORT_CIRCUIT = "__CSSMV_SHORT_CIRCUIT__";
      const _pipelineDag = globalThis.cssmvDag.create()
        // CSSOS_WAVE_829 — Jing「封面必须基于标题/歌词/人物, 不能凭空; 歌词挂了封面也别瞎出」:
        // cover 依赖从 [] 改 ["lyrics"] → 先出歌词(标题+内容)再据此画封面; 歌词失败则跳过封面, 不拼凑怪胎。
        .stage("cover", ["lyrics"], { weight: 10 }, async () => {
          if (STAGE_ORDER.indexOf("cover") < resumeStartIdx) return null;
          setStage("cover", "running", "");
          /* W2137 — 这一步已经不是用户看得见的胶囊了(它是 video 的内部第一步:
           * 出定妆照, 全片以它为基调)。所以把"正在出定妆照"显示到 video 那颗胶囊上,
           * 否则用户会看着 4 颗胶囊全灭、却等上十几秒不知道在干什么。 */
          try { setStage("video", "running", copy("Shooting the key plate", "正在出定妆照")); } catch (_e0) {}
          // CSSOS_MV_DAG_WAVE_7A 20260508 — Jing
          // Pure helper + apply/dispatch skeleton. Order matches the legacy
          // imperative path byte-for-byte: state mutation → engine record →
          // UX dispatch → setStage("done"). Cached pre-population is handled
          // by the executor's onStageDone hook below (skips recordEngine and
          // skips dispatchStageEvents because meta.cached === true).
          const cover = await runCoverStage(state, {});
          applyStageOutput(state, "cover", cover);
          recordEngine("cover", cover);
          dispatchStageEvents(state, "cover", cover, { cached: false });
          setStage("cover", "done", cover.image_url, cover.cost_cents);
          // CSSOS_WAVE_349 20260522 — Jing「边出边播」: 封面一出, 立刻广播给
          // 创作影院 hero, 让它把封面图淡入做"若隐若现/缓慢闪动"的幻灯背景.
          try {
            globalThis.dispatchEvent(new CustomEvent("cssmv:cover-ready", {
              detail: { coverUrl: String(state.coverUrl || cover.image_url || "") }
            }));
          } catch (_e) {}
          return cover;
        })
        .stage("lyrics", [], { weight: 5 }, async () => {
          if (STAGE_ORDER.indexOf("lyrics") < resumeStartIdx) return null;
          setStage("lyrics", "running", "");
          /* CSSOS_WAVE_2463b — 这里【刻意不做】按部数放大 ETA。我上一版加了, 是错的, 拆掉了。
           *
           * 理由: runAll 只服务【单首作品】。多部作品根本到不了这里 ——
           * runCreateDispatch() 里 `state.structure !== "single"` 就转去 runMultiPart(),
           * 那条路走后端 create_work 批量引擎(各部歌词随 parts_plan 返回)+
           * enqueueMultipartPartsGeneration 在 cssOS.service 里【逐部】跑完整生成;
           * 前端自 W1449 起是纯 TV(noAutoRun + 轮询 generation-progress), 不再逐部驱动 runAll
           * (W1449 原话: 旧的前端逐部驱动「违宪: 浏览器一重载/关标签/OOM 就断, 剩余部永不出」)。
           *
           * 所以 state.workType 在这条路上永远不是多部值, 那段代码恒不生效 = 看着在工作的死代码。
           * 更糟的是万一哪天有人给 state.workType 填上 "triptych", 它会把【一部】的 ETA
           * 放大三倍 —— 从"ETA 偏小卡在 96%"直接翻成"ETA 偏大, 进度条爬到 20% 就结束了"。
           *
           * 上面 STAGES 里的 etaSecs: 80 就是按【单首十节 3600 tok】实测标定的, 这条路只需要它。
           * 多部作品的进度由后端 generation-progress 真实驱动, 不经过这条曲线。 */
          // CSSOS_MV_DAG_WAVE_7B 20260508 — pure helper. Helper returns
          // an output envelope; we sequence applyStageOutput +
          // recordEngine + dispatchStageEvents + setStage("done") here so
          // the DAG owns side-effect ordering byte-for-byte with legacy.
          const out = await runLyricsStage(state, {});
          if (!out) return null;
          applyStageOutput(state, "lyrics", out);
          if (!out.userProvided && out._resp) {
            recordEngine("lyrics", out._resp);
          }
          dispatchStageEvents(state, "lyrics", out, { cached: false });
          const _summary = String(state.lyrics || "");
          setStage(
            "lyrics",
            "done",
            _summary.slice(0, 120) + (_summary.length > 120 ? "…" : ""),
            out.cost_cents || 0
          );
          return state.lyrics || null;
        })
        .stage("music", ["lyrics"], { weight: 35 }, async () => {
          if (STAGE_ORDER.indexOf("music") < resumeStartIdx) return null;
          setStage("music", "running", "");
          // CSSOS_MV_DAG_WAVE_7C 20260508 — pure helper. Helper returns
          // an output envelope; we sequence applyStageOutput +
          // recordEngine + dispatchStageEvents + setStage("done") here so
          // the DAG owns side-effect ordering byte-for-byte with legacy.
          const out = await runMusicStage(state, {});
          if (!out) return null;
          applyStageOutput(state, "music", out);
          if (out._resp) recordEngine("music", out._resp);
          dispatchStageEvents(state, "music", out, { cached: false });
          // CSSOS_PHASE2_DUAL_TRACK_DURATION 20260430 #230 — done-label
          // computed here (lifted from helper). Format ♪1 m:ss · ♪2 m:ss.
          const _fmtDur = (secs) => {
            const n = Math.round(Number(secs) || 0);
            const m = Math.floor(n / 60);
            const s = n % 60;
            return `${m}:${String(s).padStart(2, "0")}`;
          };
          const _d1 = state.duration ? _fmtDur(state.duration) : null;
          const _d2 = state.altDuration ? _fmtDur(state.altDuration) : null;
          let _durationLabel = "";
          if (_d1 && _d2) _durationLabel = ` · ♪1 ${_d1} · ♪2 ${_d2}`;
          else if (_d1) _durationLabel = ` · ${_d1}`;
          // CSSOS_WAVE_158 20260514 — Jing: the cinema-hero progress
          // readout must show 歌1/歌2 total durations once the bar hits
          // 100%, mirroring the MV PIPELINE panel. Broadcast the freshly
          // resolved dual-track durations so the hero can stash + render.
          try {
            globalThis.dispatchEvent(new CustomEvent("cssmv:music-durations", {
              detail: {
                d1Secs: Number(state.duration || 0) || 0,
                d2Secs: Number(state.altDuration || 0) || 0,
                d1: _d1 || "",
                d2: _d2 || "",
                // CSSOS_WAVE_349 20260522 — Jing「边出边播」: 把音频/封面地址
                // 一并带上, 创作影院 hero 在音乐 stage 完成的那一刻就能起播
                // (此处仍在用户手势发起的同一条创作链路里, 允许自动播放).
                audioUrl: String(state.audioUrl || ""),
                altAudioUrl: String(state.altAudioUrl || ""),
                coverUrl: String(state.coverUrl || ""),
              },
            }));
          } catch (_e) {}
          const _musicCardTitle =
            String(state.title || (out._resp && out._resp.title) || "").trim() || "Track";
          setStage(
            "music",
            "done",
            _musicCardTitle + _durationLabel,
            out._resp ? out._resp.cost_cents : 0
          );
          return state.audioUrl || null;
        })
        .stage("video", ["cover", "music", "lyrics"], { weight: 35 }, async () => {
          // CSSOS_MV_DAG_WAVE_7D 20260508 — pure helper. Helper returns an
          // output envelope (or throws sentinel on hard fail). DAG owns
          // setStage / recordEngine ordering byte-for-byte with legacy.
          const out = await runVideoStage(state);
          if (!out) return null;
          applyStageOutput(state, "video", out);
          if (out.video_skipped) {
            setStage(
              "video",
              "done",
              copy(
                "Skipped (Lite tier · slideshow only)",
                "已跳过（Lite 档 · 仅幻灯片）"
              ),
              0
            );
          } else {
            if (out._resp) recordEngine("video", out._resp);
            dispatchStageEvents(state, "video", out, { cached: false });
            setStage("video", "done", out.video_url, out.cost_cents);
          }
          return out;
        })
        .stage("subs", ["lyrics", "music"], { weight: 5 }, async () => {
          if (STAGE_ORDER.indexOf("subtitles") < resumeStartIdx) return null;
          setStage("subtitles", "running", "");
          // CSSOS_MV_DAG_WAVE_7E 20260508 — pure helper. Helper returns an
          // output envelope; we sequence applyStageOutput + recordEngine +
          // dispatchStageEvents + setStage("done") here so the DAG owns
          // side-effect ordering byte-for-byte with legacy.
          const out = await runSubsStage(state);
          if (!out) return null;
          applyStageOutput(state, "subs", out);
          if (out.skipped) {
            setStage(
              "subtitles",
              "done",
              copy(
                "Subtitles skipped (" + out.skipReason + ")",
                "字幕已跳过（" + out.skipReason + "）"
              ),
              0
            );
          } else {
            if (out._resp) recordEngine("subtitles", out._resp);
            dispatchStageEvents(state, "subs", out, { cached: false });
            setStage(
              "subtitles",
              "done",
              copy(
                String(out.lineCount) + " lines · " + out.engine + "/" + out.version,
                out.lineCount + " 行 · " + out.engine + "/" + out.version
              ),
              out.cost_cents
            );
          }
          return state.subtitlesSrt || null;
        })
        ;
      /* CSSOS_WAVE_2137 20260922 — 【compose 节点已删除】。
       *
       * 平台铁律「永不烧录·四轨分离」: 歌词/音乐/画面/字幕四条线绝不合成一个文件,
       * 交付物是可重组的舞台, 不是一个烧好的视频。compose 这一步本就没有对应物 ——
       * W2092 早已按这条理由把它从引擎选择器里删掉, 只是这个面板漏改了。
       *
       * 删掉之后画面从哪来: 定妆照(见上面 runCoverStage 的注释)已经全部落进
       * work_assets.slideshow_frame, 播放端本来就从那里读图放幻灯
       * (fetchSlideshow / cssmvSetCoverSlides), 不需要任何播放端改动。
       *
       * runComposeStage() 函数【保留不删】: 旧作品的重新合成入口、以及断点续跑里
       * 按 STAGE_ORDER 取索引的几处仍会引用到它的名字。这里只是不再把它接进 DAG。
       * 已有作品的 mv_url 一个都不动(铁律: 不删不覆盖)。 */
      const _dagResult = await globalThis.cssmvDag.run(_pipelineDag, {
        ctx: { state: state },
        cache: _dagCoverCache,
        /* CSSOS_WAVE_2465 20261209 — 原来这里是 `{ compose: 2, video: 1, music: 1 }`。
         * compose 自 W2137 起就不是 DAG 节点(上面 .stage() 只注册了
         * cover/lyrics/music/video/subs), 而执行器是按 `retryCfg[stage.id]` 逐节点取的
         * (app.mv-dag-executor.js:141), 不存在的键永远读不到 —— 删它是纯粹的空操作。 */
        retry: { video: 1, music: 1 },
        onStageStart: function (_id) { /* helpers own setStage */ },
        onStageDone: function (_id, _output, _meta) { /* helpers own setStage */ },
        onStageError: function (id, err) {
          if (err && err.__shortCircuit) return; // helper already painted UI
          failStageProgress(id, err && err.message ? err.message : String(err));
        }
      });
      if (_dagResult.failed) {
        /* CSSOS_WAVE_2465 20261209 — 原来这里还判 `_dagResult.failed.compose`
         * (短路 return 一处 + `_firstErr` 的或链一处)。compose 不是 DAG 节点,
         * 执行器只会把【注册过的】节点写进 failed, 所以这两处恒为 undefined。
         * 留着的害处不是性能, 是它在说「compose 会失败」—— 下一个人照着它找,
         * 会以为管线里还有一步合成。四轨分离: 没有那一步。 */
        // Video short-circuit: the helper already fired the UI cleanup (error
        // chips, fallbackToMusicOnly, renderSummary). Just exit runPipeline;
        // the `finally` block clears state.running.
        const _videoFail = _dagResult.failed.video;
        if (_videoFail && _videoFail.__shortCircuit) return;
        // Real (non-short-circuit) failure on any stage — rethrow the
        // first one so the outer catch tags failingStage via
        // findRunningStage(), matching legacy behavior.
        const _firstErr = _videoFail
          || _dagResult.failed.cover || _dagResult.failed.lyrics
          || _dagResult.failed.music || _dagResult.failed.subs;
        if (_firstErr) throw _firstErr;
      }

      /* CSSOS_WAVE_2166 20260924 — 收尾。整段原本埋在 runComposeStage 里
       * (saveAsWork / cssmv:run-finish / 清空输入 / 自动播放全在那儿),
       * W2137 把 compose 从 DAG 删掉之后就没人做了。三个症状同一个根:
       *   · 作品不入库(commit 从未被调用)
       *   · 音频留在第三方临时地址(落盘在 commit 之后)
       *   · 进度覆盖层不退场, 还要用户点播放
       * 现在接在 DAG 成功之后 —— subtitles 是新的最后一步。
       * Jing:「生成完毕, 中间这块内容就应该退出, 显示封面图, 播放音乐(不要让用户点击)」 */
      try {
        const _mvId = String(state.runId || "").trim();
        const _haveDeliverable = !!(state.audioUrl || state.audioUrlBackendOnly
          || state.videoUrl || (state.plateUrls && state.plateUrls.length));
        if (_mvId && _haveDeliverable) {
          const _res = await saveAsWork(_mvId);
          if (_res && _res.work_id) {
            console.info("%c[mv-pipeline][W2166] 已入库 work_id=%s", "color:#0a0;font-weight:bold", _res.work_id);
            try {
              globalThis.dispatchEvent(new CustomEvent("cssmv:run-finish", {
                detail: { work_id: _res.work_id, mv_id: _mvId }
              }));
            } catch (_dispErr) {}
            // 只在【确实入库】之后才清创作输入 —— 没入库就清, 等于把用户的词也弄丢了。
            try { clearCreationInputsAfterSuccessModule(); } catch (_clrErr) {}
          } else {
            console.error("[mv-pipeline][W2166] commit 没拿到 work_id — 不清输入, 音频仍在 state");
          }
        }
        // 覆盖层退场
        try { showMvOverallProgress(false); } catch (_ovErr) {}
        // 自动播放音乐 —— 不让用户点
        try {
          const _a = document.getElementById("watch-audio-preview");
          const _src = state.audioUrl || "";
          // W2550 — 创作画面还在放这首歌时不另起一份, 由 cinemaHandOffToPlayer 交接。
          if (_a && _src && !cinemaLiveActive()) {
            if (_a.src !== _src) _a.src = _src;
            const _pr = _a.play();
            if (_pr && typeof _pr.catch === "function") {
              _pr.catch(function () {
                // Safari 在长时间异步之后会判定用户手势已过期 —— 退回平台既有的
                // 音乐播放通道, 它自己带静音重试/解除静音的那套。
                try {
                  if (typeof globalThis.fallbackWatchPlaybackToMusicModule === "function") {
                    globalThis.fallbackWatchPlaybackToMusicModule("");
                  }
                } catch (_fbErr) {}
              });
            }
          }
        } catch (_playErr) {}
      } catch (_finErr) {
        console.error("[mv-pipeline][W2166] 收尾抛错:", _finErr);
      }
    } catch (err) {
      console.error("[mv-pipeline] failed", err);
      const failingStage = findRunningStage() || "cover";
      setStage(failingStage, "error", err.message || String(err));
      // P2-24 Jing 2026-04-18: any uncaught pipeline error must still
      // release the Watch panel from its "rendering…" state. If we have
      // an audio URL by the time we failed, play it; otherwise just snap
      // the rotator to 100 so the UI stops spinning.
      try {
        if (globalThis.engineProgressState && typeof globalThis.engineProgressState === "object") {
          globalThis.engineProgressState.music = 100;
          globalThis.engineProgressState.video = 100;
          globalThis.engineProgressState.kara  = 100;
        }
        if (typeof globalThis.syncWatchProgressRotatorModule === "function") {
          globalThis.syncWatchProgressRotatorModule();
        }
      } catch (_rotErr) { /* non-fatal */ }
      if (state.audioUrl) {
        fallbackToMusicOnly(copy(
          "Pipeline failed · playing music",
          "管线失败 · 播放音乐"
        ));
      }
    } finally {
      state.running = false;
      state._startedAt = 0; // W2169 — 本次结束, 闸门放开
      try { showMvOverallProgress(false); } catch (_e) {}
      // CSSOS_WAVE_834b — NO blanket clear here. SUCCESS already clears inputs
      // at the compose-done path (clearCreationInputsAfterSuccessModule @~7279/
      // 8014). On FAILURE we deliberately KEEP the inputs so the "Retry" remedy
      // (W832) can finish the work — clearing would break retry. If the user
      // declines the remedy (closes the panel / exits cinema), the panel-close
      // listener below clears them — so nothing ever leaks into the next song.
    }
  }

  // CSSOS_PHASE2_UNIFIED_ENTRY 20260426 #138 — Jing
  // Single global entry point for all "万能入口" (universal entrances).
  // Logo long-press, mic button, play button, right-click 一键MV, Advanced
  // Settings Apply Render, etc. should all migrate to call:
  //   await globalThis.cssmvMvPipelineRunAll(opts);
  // The legacy creative-engine pipelines bypass MV-tier billing, skip the
  // segment planner, and fall back to old media — all bugs that the user
  // hit. Anchoring everything on this one entry collapses the divergence.
  if (globalThis) {
    globalThis.cssmvMvPipelineRunAll = runAll;

    // CSSOS_PHASE2_UNIFIED_ENTRY_HELPER 20260426 #138 — Jing
    // Convenience wrapper: opens the MV Pipeline panel (if not already
    // open), kicks runAll, and prints a labeled diagnostic so DevTools
    // shows the exact entry source: [entry:logo-longpress], [entry:mic],
    // [entry:dock-watch], [entry:context-menu-mv], [entry:apply-render].
    //
    // BEFORE calling runAll, also short-circuit on a fresh
    // cssmvPipelineLastResult so a second tap on the same entry doesn't
    // re-run the pipeline (already covered by Watch panel guard #137; this
    // mirrors the protection for entries that bypass openWatchPreviewFlow).
    globalThis.cssmvUnifiedEntry = function unifiedEntry(opts) {
      const o = opts && typeof opts === "object" ? opts : {};
      const source = String(o.source || "unknown");
      try {
        const lastRes = globalThis.cssmvPipelineLastResult;
        if (!o.force && lastRes && lastRes.mvUrl) {
          const tsAt = Number(lastRes.tsAt || 0);
          const freshMs = Number(lastRes.freshMs || 600000);
          if (tsAt && (Date.now() - tsAt) < freshMs) {
            console.info(
              "%c[entry:" + source + "] adopting fresh MV Pipeline result " +
              "(age %dms) — skipping new run",
              "color:#08f", Date.now() - tsAt
            );
            // Just open Watch — its #137 guard will adopt the result.
            if (typeof globalThis.openWatchPreviewFlowModule === "function") {
              return globalThis.openWatchPreviewFlowModule({
                preferredTab: o.preferredTab || "mv"
              });
            }
            return Promise.resolve(true);
          }
        }
      } catch (_e) { /* fall through */ }
      console.info(
        "%c[entry:" + source + "] → MV Pipeline runAll",
        "color:#0c0;font-weight:bold"
      );
      // CSSOS_PHASE2_WATCH_DIRECT 20260429 #169 — Jing
      // "应用并渲染按钮，输入各项参数之后，点击应该显示Watch MV面板输出
      //  MV给用户欣赏，可是现在点击没有动静".
      // Every universal entry (apply-render, dock-watch, mic, longpress, etc.)
      // must POP the Watch panel to front BEFORE kicking the pipeline so the
      // user sees progress + the eventual MV. The earlier code only opened
      // the MV Pipeline panel (often hidden) which left the user staring at
      // an unchanged screen.
      try {
        const watchPanel = globalThis.watchPanel || document.getElementById("watch-panel");
        if (watchPanel && typeof globalThis.openPanel === "function") {
          globalThis.openPanel(watchPanel);
        }
        const preferred = o.preferredTab || "mv";
        if (typeof globalThis.activateWatchTab === "function") {
          const resolveTab =
            globalThis.resolvePreferredWatchOpenTab || ((t) => t);
          globalThis.activateWatchTab(resolveTab(preferred) || preferred);
        }
        if (typeof globalThis.bringPanelToFrontBridge === "function" && watchPanel) {
          globalThis.bringPanelToFrontBridge(watchPanel, { repeatPasses: 3 });
        }
      } catch (_watchErr) { /* non-fatal — pipeline still kicks */ }
      // Open the MV Pipeline panel UI so user sees progress
      try {
        if (typeof globalThis.openMvPipelinePanel === "function") {
          globalThis.openMvPipelinePanel({
            autoStart: true,
            seed: o.seed || null,
            focus: o.focus === true,
            hidden: o.hidden !== false
          });
          return Promise.resolve(true);
        }
      } catch (_panelErr) { /* fall through */ }
      // Direct runAll if panel helper missing
      return runAll(o.runOpts || {});
    };
  }

  function findRunningStage() {
    for (const s of STAGES) {
      if (state.stageState[s.id] === "running") return s.id;
    }
    return null;
  }

  // CSSOS_PHASE2_AUTOSAVE 20260426 #147 — Jing
  // "Save as work不应该有这个按钮，我点了3次，作品中心/为你创作都有3个重复的
  //  作品。系统必须自动做这一步，不能让用户手动添加，而是自动添加。"
  //
  // Now invoked exactly once from the compose-done block with the freshly
  // assigned mv_id. Idempotency layers:
  //   1. State guard: if state.committedMvId === mvId, return immediately.
  //   2. We send `source_run_id: mvId` so the server-side handler can
  //      INSERT … ON CONFLICT (user_id, source_run_id) DO NOTHING and treat
  //      duplicate POSTs as a no-op (defense in depth — see pipeline_mv_api.rs
  //      commit_inner).
  //
  // Replaced alert() with showToast() so the success path doesn't yank
  // focus / block the autoplay handoff. Failure still surfaces via toast +
  // a console.error so we keep visibility without hijacking the run.
  async function saveAsWork(mvId) {
    /* CSSOS_WAVE_2166 20260924 — 闸门从 mvUrl 改成【有没有可交付的东西】。
     *
     * 原来是 `if (!state.mvUrl) return null;` —— mvUrl 是 compose 阶段的产物。
     * W2137 把 compose 从 DAG 删掉(永不烧录)之后, mvUrl 永远是 null,
     * 这一行就让 commit 【从此再没发生过】: 屏幕上 100%, 库里 0 行, 音频留在
     * 第三方临时地址上。2026-09-24《鶴の恩返し》三次运行 6 首全部如此。
     *
     * 按平台「四轨分离」的定义, 交付物是【可重组的舞台】—— 音频就是成品,
     * 不需要先烧成一个视频文件才算数。所以有音频(或视频/定妆照)就该入库。 */
    if (!state.mvUrl && !state.audioUrl && !state.audioUrlBackendOnly
        && !state.videoUrl && !(state.plateUrls && state.plateUrls.length)) return null;
    const targetMvId = mvId || "";
    if (targetMvId && state.committedMvId === targetMvId) {
      console.info(
        "%c[mv-pipeline][autosave] skip — mvId %s already committed",
        "color:#888", targetMvId
      );
      return null;
    }
    try {
      // Build `engine_costs_cents` dynamically so any new stage added to
      // STAGES + COMMIT_COST_KEYS automatically flows through.
      const engineCosts = {};
      STAGES.forEach(function (s) {
        const key = COMMIT_COST_KEYS[s.id];
        if (!key) return;
        engineCosts[key] = Number(state.costs[s.id] || 0);
      });
      // Also persist the engine/version metadata so the work-detail view can
      // show "Cover · runway/gen4-image · $0.08". Unknown keys are ignored
      // by the backend today; when the commit route learns about them it will
      // pick them up automatically.
      const engineMeta = {};
      Object.keys(state.engines).forEach(function (k) {
        const e = state.engines[k];
        if (!e) return;
        engineMeta[k] = {
          engine: e.engine || null,
          version: e.version || null,
          provider_model: e.provider_model || null,
          cost_cents: Number(e.cost_cents || 0),
          input_tokens: e.input_tokens ?? null,
          output_tokens: e.output_tokens ?? null
        };
      });
      const resp = await postJson("/api/mv/commit", {
        // P2-36: prefer the authoritative title resolved by the music engine
        // over the raw user prompt. The prompt is a visual seed, not a song
        // title — using it caused the works center to show a *third*,
        // different title from the Watch panel and notifications panel.
        title:
          (state.title && state.title.trim()) ||
          (state.prompt || "").slice(0, 60) ||
          "Untitled MV",
        style: state.style || null,
        // CSSOS_PHASE2_FULL_LYRICS_PERSIST 20260429 #169 — Jing
        // "MV Pipeline 总是截断歌词，只回灌一节歌词到为你创作面板和作品中心
        //  面板". The 200-char cap turned full multi-section Chinese lyrics
        //  into a 1-section preview that downstream Creation/Works Center
        //  rendered as the canonical lyric body. Send the full body so the
        //  saved work has all sections; backend will store what it can.
        lyrics_preview: state.lyrics ? state.lyrics.slice(0, 8000) : null,
        lyrics_full: state.lyrics || null,
        // CSSOS_PHASE2_PERSIST_DURATION 20260429 #170 — Jing
        // "请显示完整作品时长在为你创作面板/作品中心面板音乐卡片缩略图底部"
        // Persist the final MV duration so cards can render an overlay like
        // "3:42" pinned to the bottom-right of the cover thumbnail.
        duration_secs: Number(state.duration || 0) || null,
        cover_image_url: state.coverUrl,
        preview_image_url: state.coverUrl,
        // CSSOS_PHASE2_PERSIST_PLAYABLE 20260430 #214 — Jing
        // "都变成了无法欣赏，必须从头重新输出". Pass the FINAL composed mp4
        // as the preview_video_url so /api/works/mine returns a playable URL
        // when the user reopens the work — not the raw AI clip (state.videoUrl)
        // which is null on Lite tier and points at a pre-compose intermediate
        // on Pro+. The final MV plays cleanly everywhere.
        preview_video_url: state.mvUrl || state.videoUrl || null,
        final_mv_url: state.mvUrl,
        // CSSOS_PHASE2_PERSIST_PLAYABLE 20260430 #214 — persist the playback
        // payload so reopening a saved work doesn't trigger a re-run.
        audio_url: state.audioUrl || state.audioUrlBackendOnly || null,
        alt_audio_url: state.altAudioUrl || null,
        alt_duration_secs: Number(state.altDuration || 0) || null,
        subtitle_srt_url: state.subtitleSrtUrl || null,
        aligned_lyrics: state.alignedLyrics || null,
        // #147 — server-side dedup key. Same mv_id arriving twice should
        // resolve to the same work_id (no new row inserted).
        source_run_id: targetMvId || null,
        engine_costs_cents: engineCosts,
        // CSSOS_WAVE_146 20260514 — Jing: forward the person identity so
        // the commit handler links this work into person_mvs and the
        // person codex MV gallery shows ALL the user's MVs, not just the
        // system sample.
        person_id: state.personId || null,
        // Extension point — see server-side /api/mv/commit handler. When the
        // route starts persisting this it will show up in the work detail UI
        // without a frontend change. Today it's additive metadata only.
        engine_meta: engineMeta
      });
      // Mark this mv_id committed so subsequent runs (e.g. resumed from
      // history, or compose-done firing twice) become no-ops.
      if (targetMvId) state.committedMvId = targetMvId;
      // CSSOS_WAVE_363 20260523 — Jing「全新作品落库完整性」: Rust /api/mv/commit
      // 的资产 upsert 因 work_assets 改成部分唯一索引(排除 slideshow_frame)后,
      // `ON CONFLICT (work_id, asset_type)` 缺谓词无法匹配 → final_mv/独立音轨/字幕
      // 静默没入库 → 重放按 ID 拿不到音轨/字幕/时长. commit 成功拿到 work_id 后,
      // 用 Node 端点(带正确部分谓词的 ON CONFLICT)幂等补写这些资产, 全部按 ID 落库.
      try {
        var _wid = resp && (resp.work_id || resp.id);
        // CSSOS_WAVE_990 — expose the leaf work_id so runMultiPart can chain,
        // and attach this part into the multi-part tree (parent/root/role/seq)
        // via the Node endpoint. structureContext is null for single songs →
        // no-op, zero impact on the single-song path.
        if (_wid) {
          state.lastCommittedWorkId = _wid;
          var _sc = state.structureContext;
          if (_sc && _sc.rootId) {
            postJson("/api/works/" + encodeURIComponent(_wid) + "/structure", {
              work_type: _sc.workType || "single",
              parent_work_id: _sc.parentId || _sc.rootId,
              root_work_id: _sc.rootId,
              structure_role: _sc.role || "part",
              sequence_index: Number.isFinite(_sc.sequenceIndex) ? _sc.sequenceIndex : 0,
            }).catch(function (e) {
              try { console.warn("[multi-part] structure link failed (non-fatal)", e); } catch (_e3) {}
            });
          }
        }
        /* W2137 — 触发条件补上定妆照: compose 删掉后 state.mvUrl 恒为空,
         * lite 档又没有 state.videoUrl, 只剩 audioUrl。万一音频那一步没落下
         * (例如用户自带音频), 这些定妆照也必须有机会入库, 否则画面全丢。 */
        if (_wid && (state.mvUrl || state.audioUrl || (state.plateUrls && state.plateUrls.length))) {
          var _plateRun = state.plateRun;
          var _assetsDone = postJson("/api/works/" + encodeURIComponent(_wid) + "/pipeline-assets", {
            final_mv_url: state.mvUrl || state.videoUrl || null,
            audio_url: state.audioUrl || state.audioUrlBackendOnly || null,
            alt_audio_url: state.altAudioUrl || null,
            subtitle_srt_url: state.subtitleSrtUrl || null,
            duration_secs: Number(state.duration || 0) || null,
            alt_duration_secs: Number(state.altDuration || 0) || null,
            aligned_lyrics: state.alignedLyrics || null,
            lyrics_full: state.lyrics || null,
            engine_meta: engineMeta,
            // W2137 — 定妆照随资产一起落库(compose 没了, 画面就靠它们)
            slideshow_frames: Array.isArray(state.plateUrls) ? state.plateUrls : [],
          }).then(function (r) {
            try { console.info("%c[mv-pipeline][assets] pipeline-assets written", "color:#0a8", r && r.written, "frames:", r && r.frames_added); } catch (_e) {}
          }).catch(function (e) {
            try { console.warn("[mv-pipeline][assets] attach failed (non-fatal)", e); } catch (_e2) {}
          });
          // W2546 — 从这一刻起, 再画完的图走补存(排在这次存库之后, 不会重复入库)。
          if (_plateRun) { _plateRun.workId = String(_wid); _plateRun.chain = _assetsDone; }
        }
      } catch (_assetErr) { /* non-fatal */ }
      /* CSSOS_WAVE_2466 20261209 — 原来这里 fire-and-forget 调 spawnTake2Mv()
       * 把 Take 2 做成独立作品。整个函数已删(理由见本文件下方那段 W2466 墓碑),
       * 调用点一并删。♪2 的音频仍由上面 commit 的 alt_audio_url 入库, 没有丢。 */
      /* CSSOS_TIER_C_MULTILINGUAL C4 20260520 — Jing: if the user picked
       * extra languages in the picker, queue them now. selected[0] is the
       * work's default (already generated by this run); selected[1..] are
       * the paid extra voice lanes. Server-side bounded queue handles them
       * (fire-and-forget). The wallet is debited per track on success. */
      try {
        var _langs = Array.isArray(state.selectedLanguages) ? state.selectedLanguages : [];
        var _committedWid = resp && (resp.work_id || resp.workId || resp.id);
        // CSSOS_WAVE_622 — 主作品也按 coverCount 持久化封面池(镜像 Take 2)→ "UI 改几张就生成几张"名副其实。
        // 后端 /cover-pool 生成 count 张并写进 slideshow_frame; 与 W619 的 60 帧池合并 → 海量变体。
        try {
          // W2191 — 封面池上限同样跟着 ♪ 数走(原来写死 8), 硬顶 64 见上。
          var _mainPoolCount = Math.max(1, Math.min(64, Number(state.coverCount) || 3));
          if (_committedWid && _mainPoolCount > 1) {
            void postJson("/api/works/" + encodeURIComponent(_committedWid) + "/cover-pool", { count: _mainPoolCount }).catch(function () {});
          }
        } catch (_cpErr) { /* non-fatal */ }
        if (_committedWid && _langs.length > 1) {
          var _extras = _langs.slice(1);
          void postJson("/api/works/" + encodeURIComponent(_committedWid) + "/language-tracks", {
            languages: _extras,
            source_lang: _langs[0] || "en",
          }).then(function (r) {
            if (r && r.ok && typeof globalThis.showToast === "function") {
              globalThis.showToast(copy(
                "Queued " + _extras.length + " language track(s)…",
                "已排入 " + _extras.length + " 条语言轨…"
              ));
            }
          }).catch(function () {});
        }
      } catch (_langErr) { /* multilingual is additive — never block save */ }
      const savedMsg = copy(
        "Saved as work · ",
        "已保存为作品 · "
      );
      const totalLabel = formatUsd(resp.total_engine_cost_cents);
      const dedup = resp.dedup === true;
      const finalMsg = savedMsg + totalLabel + (dedup ? copy(" (deduplicated)", "（已去重）") : "");
      if (typeof globalThis.showToast === "function") {
        globalThis.showToast(finalMsg);
      } else {
        console.info("%c[mv-pipeline][autosave] " + finalMsg, "color:#0a0");
      }
      return resp;
    } catch (err) {
      const failMsg = copy("Auto-save failed: ", "自动保存失败：") + (err.message || String(err));
      console.error("[mv-pipeline][autosave]", err);
      if (typeof globalThis.showToast === "function") {
        globalThis.showToast(failMsg);
      }
      return null;
    }
  }

  /* CSSOS_WAVE_2466 20261209 — 【spawnTake2Mv() 已整体删除】。Jing 同意。
   *
   * 它原本想做的事(W110D): Suno 一次出两份音频, 把 Take 2 做成一部【独立作品】——
   * 自己的标题、自己的 MV、自己的 work_id, 让目录里出现两条。
   *
   * 为什么删而不是修:
   *
   * 1) 它唯一的实现方式就是 POST /api/mv/compose —— 而 compose 按铁律
   *    「永不烧录·四轨分离」已经不存在(W2137 把它从 DAG 里拿掉)。
   *    修它就是把烧录接回活路径。
   *
   * 2) 它从来没成功过一次, 而且是【静默】的: 它读 composedB.mv_url,
   *    而 /api/mv/compose 的响应里只有 public_url(pipeline_mv_api.rs 的
   *    json! 块里逐字可查, 没有 mv_url 这个键)。于是那句
   *    if (!composedB || !composedB.mv_url) return; 恒真 —— 后面起标题、
   *    入库、挂树那 80 行一行都没跑过, 而且那是个裸 return, 连日志都不打。
   *
   * 3) 它坏在了幸运的方向上。mv_compose.rs 的三个 mux 点都带
   *    -c:a aac -b:a 192k, 而 W1881 那道 assertNoAudioBurnIn 闸【当时只装在
   *    Node 侧的 spawnFfmpeg 上(grep assertNoAudioBurnIn 可查), Rust 这条
   *    ffmpeg 路径没有闸】。字段名要是对的, 每次生成都在烧录。
   *    (本波 W2466 已给 Rust 侧补上同义的闸。)
   *
   * 没丢东西: ♪2 的音频本身由 commit 的 alt_audio_url 入库(上面 saveAsWork
   * 的 payload 里就带着它), 多声线胶囊里那颗 ♪2 走的是这条路, 不走这里。
   *
   * 要是将来还想要「Take 2 做成独立作品」: 它【不需要 mux】—— 新建一个 work,
   * 把 Take 2 的音频挂成它的音轨, 画面沿用定妆照组, 播放端实时重组。
   * 不要再从 compose 开始想。 */

  // Dock wiring — adds a dock item for the MV pipeline panel.
  // Guest gate: the item is always inserted into the DOM (so the layout is
  // stable across login/logout), but it starts with `is-hidden` for guests.
  // The click handler also defensively re-checks auth in case a guest
  // un-hides the item via devtools.
  function ensureDockItem() {
    const dock = document.querySelector(".dock");
    if (!dock) return;
    if (dock.querySelector('[data-action="' + DOCK_ACTION + '"]')) {
      // Already mounted — just re-apply the guest visibility state.
      refreshMvPipelineGuestGate();
      return;
    }
    const item = document.createElement("div");
    item.className = "dock-item";
    item.setAttribute("data-action", DOCK_ACTION);
    item.setAttribute("data-actions", "click");
    item.setAttribute("title", "MV Pipeline");
    item.innerHTML = '<span class="dock-icon">🎞️</span>';
    item.addEventListener("click", function () {
      if (!isMvPipelineAllowedForCurrentUser()) {
        routeGuestToLogin();
        return;
      }
      const panel = ensurePanel();
      panel.classList.remove("hidden");
      // CSSOS_PHASE2_OPEN_MAXIMIZED 20260505 — Jing
      // "MV PIPELINE面板…请做成普通面板，最大化状态启动".
      // Same first-open-maximize as openMvPipelinePanel() above so
      // the dock-click path also lands fullscreen.
      try {
        if (panel.dataset.firstOpenMaximized !== "1" &&
            panel.dataset.userUnmaximized !== "1" &&
            panel.dataset.maximized !== "true" &&
            !panel.classList.contains("panel-collapsed") &&
            typeof globalThis.togglePanelMaximize === "function") {
          globalThis.togglePanelMaximize(panel);
          panel.dataset.firstOpenMaximized = "1";
        }
      } catch (_e) {}
      if (typeof globalThis.focusPanel === "function") globalThis.focusPanel(panel);
      refreshStageBadges();
    });
    if (!isMvPipelineAllowedForCurrentUser()) {
      item.classList.add("is-hidden");
    }
    dock.appendChild(item);
  }

  function init() {
    ensureDockItem();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // CSSOS_PHASE2_MV_CINEMA 20260507 — Wave 2.5 Cinema mode
  // Maximize the pipeline panel, hide all chrome, render a black-bg
  // <video> that autoplays through `queue` (work_id list). Supports
  // ↑/↓ skip, ← exit, Space pause, M mute. Last 10s shows other MVs
  // for the same person as a teaser strip. Empty queue auto-triggers
  // a normal pipeline run and pushes the result into the queue.
  let cinemaSt = null;
  /* CSSOS_PERSON_MV_WAVE5_8 20260507 — module-scope cover cache + count fmt
   * shared by teaser posters + view-count toast. Keyed by work_id. */
  const __cinemaWorkCache = new Map();
  function __fmtCinemaCount(n){ var x=Number(n||0); if (x>=1e6) return (x/1e6).toFixed(1).replace(/\.0$/,'')+"M"; if (x>=1e3) return (x/1e3).toFixed(1).replace(/\.0$/,'')+"k"; return String(x); }
  async function __fetchWorkPublic(wid){
    if (!wid) return null;
    if (__cinemaWorkCache.has(wid)) return __cinemaWorkCache.get(wid);
    try {
      const r = await fetch("/api/works/public/" + encodeURIComponent(wid), { credentials: "include" });
      const j = await r.json().catch(function(){ return null; });
      const w = (j && (j.data || j.work || j)) || null;
      __cinemaWorkCache.set(wid, w);
      return w;
    } catch (_e) { return null; }
  }
  function enterCinemaMode(opts) {
    if (!isMvPipelineAllowedForCurrentUser()) {
      routeGuestToLogin();
      return null;
    }
    const panel = ensurePanel();
    // CSSOS_PERSON_MV_CINEMA_FIRST_BUG1 20260507 — Jing
    // Hide the MV PIPELINE panel ENTIRELY during cinema. Previous approach
    // tried to hide chrome via descendant CSS rules — but stale caches +
    // wrapper elements from togglePanelMaximize sometimes left chrome
    // visible. Cinema overlay now mounts at the BODY level (independent
    // of the panel) so the panel can be fully `display:none` and cinema
    // still renders.
    panel.dataset.cinema = "true";
    panel.classList.add("hidden");
    panel.style.display = "none";
    try { document.body.dataset.cinema = "true"; } catch (_e) {}
    ensureCinemaStyles();

    // Body-level cinema stage overlay (survives panel being hidden).
    let stage = document.getElementById("cssos-cinema-stage");
    if (!stage) {
      stage = document.createElement("div");
      stage.id = "cssos-cinema-stage";
      stage.className = "cinema-fullscreen cinema-stage";
      /* CSSOS_WAVE_110B3 20260510 — Jing
       * Top-right "switch to panel view" button — escape hatch from
       * cinema fullscreen to the regular MV pipeline panel WITHOUT
       * stopping the running pipeline. State is preserved (state.running,
       * stage progress, generated assets) — only the rendering target
       * changes.
       *
       * Also adds an "exit" button (×) and minimize (—) so cinema
       * has the same panel-constitution affordances as any other panel. */
      stage.innerHTML =
        '<video class="cinema-video" playsinline></video>' +
        // CSSOS_WAVE_1449 — 无视频(后端"音频+幻灯"part)回退视觉层: 幻灯帧轮播。
        // 默认隐藏; cinemaPlayCurrent 在【有音频无视频】时显示并轮播 cover_slides。
        // 在 video 之上、字幕之下(z-index via CSS)。特斯拉浏览器式: 没视频就放音频+图。
        '<div class="cinema-slideshow" hidden></div>' +
        '<div class="cinema-subs"><div class="cinema-subs-line" hidden></div></div>' +
        '<div class="cinema-strip"></div>' +
        '<div class="cinema-teaser" hidden></div>' +
        '<div class="cinema-loading" hidden></div>';
        /* CSSOS_WAVE_2455 20261208 — Jing「请改进生成作品 UI，
         * 删掉右上角的缩小/关闭按钮」。理由是他给的：生成失败不会丢东西——
         * 下次进来生成/播放会发现未完成作品并自动继续
         * (loadResumeState → state._resumeCompleted, 约 2210 行)。
         * 所以这两个按钮不再是「逃生口」, 只是模板上多出来的两个误触点。
         * 函数 cinemaToPanelView() / exitCinemaMode() 和键盘绑定(Escape / P)
         * 一字未动 —— 删的是按钮, 不是能力。 */
      document.body.appendChild(stage);
    }
    // CSSOS_WAVE_343 20260522 — Jing: 修复"点 Create MV 进不去". 影院层 cinema-stage
    // 之前 z-index 实测是 auto、高度只有 337px(注入 CSS 没生效) → 被上一首 For You 的
    // watch-panel 满屏盖住, 用户看不到新创作. 这里把关键布局【内联】钉死, 不依赖外部样式.
    // CSSOS_WAVE_351 20260522 — Jing「z-index 收敛」: 原来钉到 100001 是为了压过
    // watch-panel, 但 watch-panel 其实只有 10050 (style.css), 根本不需要 6 位数通胀.
    // 统一收敛到顶层小阶梯: dock 10020 < watch 10050 < cinema 10060 < karaoke 10070.
    try {
      stage.style.position = "fixed";
      stage.style.inset = "0";
      stage.style.width = "100vw";
      stage.style.height = "100dvh";
      stage.style.zIndex = "10060";
      stage.style.background = "#000";
      stage.style.display = "flex";
      stage.style.alignItems = "center";
      stage.style.justifyContent = "center";
    } catch (_e) {}

    cinemaSt = {
      panel: panel,
      stage: stage,
      queue: Array.isArray(opts.queue) ? opts.queue.filter(Boolean) : [],
      personId: opts.personId || null,
      idx: 0,
      teaserOn: false,
      keyHandler: null,
      seed: opts.seed || null,
      forceNew: !!opts.forceNew,
      // CSSOS_WAVE_1446 — multipart-cinema orchestrator drives runAll itself
      // (one full 6-capsule run per part). Suppress the empty-queue auto-run so
      // we don't double-fire; the run-finish handler still registers so each
      // part joins the queue + plays (谁先完先播).
      noAutoRun: !!opts.noAutoRun,
      // CSSOS_WAVE_1446k — 多部影院: 纯播放器模式。播到末尾不回绕重播, 等下一部入队续播;
      // multipartTotal=部数(用于底栏 i/N)。_allPartsDone=全部部出完(末尾停住不循环)。
      multipart: !!opts.multipart,
      multipartTotal: Number(opts.multipartTotal || 0) || 0,
      _allPartsDone: false,
      _waitingAtEnd: false,
      person: {
        name: opts.personName || "",
        nameEn: opts.personNameEn || "",
        // CSSOS_WAVE_110E 20260510 — era-aware style picker reads this.
        musicStyleHint: opts.personMusicStyleHint || (opts.seed && opts.seed.style) || "",
        nameNative: opts.personNameNative || "",
        era: opts.personEra || "",
        civ: opts.personCiv || "",
        portrait: opts.personPortrait || "",
        intro: opts.personIntro || "",
      },
    };
    // CSSOS_WAVE_829 — Jing「封面必须画【这个人物】, 不是泛泛'亚洲美女'」: 把人物身份暴露成全局,
    // 让封面阶段(runCoverStage, 只见 state)能据此构建忠实肖像 prompt。每次进面板刷新; 无人物则清空。
    try {
      globalThis.cssmvActivePerson = (opts.personName || opts.personNameEn)
        ? { name: opts.personName || opts.personNameEn || "", nameNative: opts.personNameNative || "", era: opts.personEra || "", civ: opts.personCiv || "" }
        : null;
    } catch (_e) {}

    // CSSOS_WAVE_110B3 20260510 — Jing
    // Wire topbar buttons. cinema-to-panel keeps the running pipeline
    // alive; only the rendering target switches from fullscreen
    // overlay to the floating panel. The user can come back to cinema
    // any time via the dock or the codex CTA.
    /* CSSOS_WAVE_2455 20261208 — 按钮已删(见 stage.innerHTML 处的理由)。
     * querySelector 返回 null, 所以这两段绑定已经永远跑不到 ——
     * 直接删掉, 不留死代码。旧布局若在别处被注入过
     * (比如缓存的旧 DOM), 键盘路径仍然可用。 */

    // Bind keys
    cinemaSt.keyHandler = function (e) {
      if (!document.body.dataset.cinema) return;
      if (e.key === "Escape" || e.key === "ArrowLeft") { exitCinemaMode(); e.preventDefault(); }
      else if (e.key === "ArrowDown") { cinemaSkip(+1); e.preventDefault(); }
      else if (e.key === "ArrowUp") { cinemaSkip(-1); e.preventDefault(); }
      else if (e.key === " ") { cinemaTogglePause(); e.preventDefault(); }
      else if (e.key === "m" || e.key === "M") { cinemaToggleMute(); e.preventDefault(); }
      // CSSOS_WAVE_110B3 — P key: switch to panel view (preserves run)
      else if (e.key === "p" || e.key === "P") { cinemaToPanelView(); e.preventDefault(); }
    };
    document.addEventListener("keydown", cinemaSt.keyHandler, true);

    if (cinemaSt.queue.length && !cinemaSt.forceNew) {
      cinemaPlayCurrent();
    } else {
      // Empty queue (or forceNew) → background pipeline run with hero loading.
      renderCinemaHeroLoading(stage, cinemaSt.person);
      // Pre-fill the (hidden) pipeline inputs from the seed so runAll picks
      // up the multiline prompt + style.
      // CSSOS_WAVE_177 20260515 — Jing: 串词 bug fix.
      // After a Confucius MV finished, the lyrics textarea kept the
      // Confucius lyrics. Then a NEW Harry Potter run started, the
      // runAll lyrics stage saw a non-empty textarea, took it as
      // user-supplied lyrics, and SKIPPED LLM generation entirely —
      // so the Harry Potter MV came out with Confucius lyrics. Root
      // cause: the old clear was gated on `isPersonSeed`, but even
      // that path didn't reset state.lyrics, and the chat W174 seed
      // (no __personId) never cleared at all. Now: any fresh cinema
      // run with a seed (forceNew OR any seed at all) hard-clears
      // BOTH the textarea AND state.lyrics. The work id is the only
      // source of truth — never carry old text across creations.
      try {
        const seed = cinemaSt.seed || {};
        const promptEl = panel.querySelector("#mvp-prompt");
        const styleEl = panel.querySelector("#mvp-style");
        const lyricsEl = panel.querySelector("#mvp-lyrics");
        const isPersonSeed = !!seed.__personId;
        const isFreshRun = !!(cinemaSt.forceNew || seed.prompt || isPersonSeed);
        if (promptEl && seed.prompt && (isFreshRun || !promptEl.value)) {
          promptEl.value = String(seed.prompt);
          try { promptEl.dispatchEvent(new Event("input", { bubbles: true })); } catch (_e) {}
        }
        if (styleEl && seed.style && (isFreshRun || !styleEl.value)) {
          styleEl.value = String(seed.style);
          try { styleEl.dispatchEvent(new Event("input", { bubbles: true })); } catch (_e) {}
        }
        if (isFreshRun) {
          if (lyricsEl) {
            lyricsEl.value = "";
            try { lyricsEl.dispatchEvent(new Event("input", { bubbles: true })); } catch (_e) {}
          }
          // Also clear in-memory state.lyrics so runAll's textarea-read
          // at line ~3386 doesn't get back-filled from a stale state.
          try {
            if (typeof globalThis.cssosMvPipelinePanelState === "function") {
              const ps = globalThis.cssosMvPipelinePanelState();
              if (ps) {
                ps.lyrics = "";
                ps.alignedLyrics = null;
                ps.title = ""; // re-derived from seed prompt
              }
            }
          } catch (_e) {}
        }
      } catch (_e) {}
      // fire normal pipeline run in background
      // CSSOS_WAVE_1446 — skip when the multipart orchestrator drives runs itself.
      try {
        if (!cinemaSt.noAutoRun && typeof globalThis.cssmvRunPipeline === "function") {
          globalThis.cssmvRunPipeline({ seed: cinemaSt.seed });
        }
      } catch (_e) {}
      // Listen for runFinish events to push new mvs into the queue.
      // CSSOS_WAVE_159b 20260514 — Jing: "明明输出2首歌，总是只播放
      // 第一首." Suno outputs 2 songs → the pipeline commits Take 1 then
      // a Take 2 sibling, each firing its own cssmv:run-finish. The
      // listener used to be { once:true }, so the SECOND event (Take 2)
      // was silently dropped and the cinema queue only ever had one
      // work. Now the handler stays subscribed and is idempotent: it
      // appends every distinct work_id, hides the loading hero + starts
      // playback only on the first, and lets cinemaPlayCurrent advance
      // through Take 1 → Take 2 naturally on `ended`.
      const finishHandler = function (ev) {
        try {
          const wid = ev && ev.detail && (ev.detail.work_id || ev.detail.workId);
          if (!wid || !cinemaSt) return;
          if (cinemaSt.queue.indexOf(wid) !== -1) return; // dedup
          const wasEmpty = cinemaSt.queue.length === 0;
          cinemaSt.queue.push(wid);
          if (wasEmpty) {
            // CSSOS_WAVE_1446t→撤回 20260627 — Jing 复议:「空闲藏(画面干净)+ 用户一操作就显示
            // (随时能查进度)」才是最佳平衡, 不必强制常驻挡画面。恢复出片即藏 hero(配合
            // armCinemaInfoAutoHide 的"10s 藏 / 活动即显")。
            cinemaShowFirstWork(wid);
          } else if (cinemaSt._waitingAtEnd) {
            // CSSOS_WAVE_1446k — 多部影院: 之前播到末尾在等下一部, 现在新 take 入队 → 续播,
            // 不打断、不重播。前一首自然 ended 后停在末尾, 这里把它推进到刚入队的下一首。
            cinemaSt._waitingAtEnd = false;
            if (cinemaSt.idx < cinemaSt.queue.length - 1) {
              cinemaSt.idx += 1;
              cinemaPlayCurrent();
            }
          }
        } catch (_e) {}
      };
      // CSSOS_PHASE2_RUN_FINISH 20260507 — Wave 2.6 polish — Jing
      // Canonical event name: `cssmv:run-finish`. Dispatched from the
      // autosave block (~line 5942) right after /api/mv/commit returns
      // a work_id, AND from the Take 2 sibling commit. Not { once } —
      // both takes must be captured. Torn down in destroyCinema().
      globalThis.addEventListener("cssmv:run-finish", finishHandler);
      if (cinemaSt) cinemaSt._finishHandler = finishHandler;
    }
    return panel;
  }
  /* CSSOS_WAVE_110B3 20260510 — Jing
   * Switch from full-screen cinema view to the regular MV pipeline
   * panel WITHOUT stopping anything that's running. The pipeline
   * state (state.running, stage progress, cssos:run_progress events,
   * generated assets) is module-level and survives the rendering
   * target swap. We just:
   *   1. Hide the cinema body-level stage overlay
   *   2. Drop body[data-cinema] so panel chrome rules apply again
   *   3. Reveal the MV pipeline panel + maximize it
   *   4. Detach the cinema key handler so its shortcuts don't fight
   *      the panel's own ones
   *
   * Esc / × from the panel closes as usual; the user can re-enter
   * cinema via the dock or codex CTA at any time. */
  function cinemaToPanelView() {
    if (!cinemaSt) return;
    const panel = cinemaSt.panel || document.getElementById(PANEL_ID);
    const stage = cinemaSt.stage || document.getElementById("cssos-cinema-stage");
    try {
      // Pause the cinema <video> — the panel has its own preview
      // surface, no need to keep two playbacks running.
      if (stage) {
        const v = stage.querySelector(".cinema-video");
        if (v) { try { v.pause(); } catch (_e) {} }
        stage.style.display = "none";
      }
      cinemaLiveStop();
      cinemaSpeaker(null);
      cinemaReleaseSound();
    } catch (_e) {}
    try { delete document.body.dataset.cinema; } catch (_e) {}
    if (panel) {
      delete panel.dataset.cinema;
      panel.classList.remove("hidden");
      panel.style.display = "";
      try {
        if (panel.dataset.maximized !== "true" &&
            !panel.classList.contains("panel-collapsed") &&
            typeof globalThis.togglePanelMaximize === "function") {
          globalThis.togglePanelMaximize(panel);
        }
      } catch (_e) {}
      try {
        if (typeof globalThis.focusPanel === "function") globalThis.focusPanel(panel);
      } catch (_e) {}
    }
    // Detach cinema key handler — let the panel's own keys win.
    if (cinemaSt.keyHandler) {
      try { document.removeEventListener("keydown", cinemaSt.keyHandler, true); } catch (_e) {}
      cinemaSt.keyHandler = null;
    }
    // Toast so the user knows the run is still alive.
    try {
      if (typeof globalThis.showToast === "function") {
        globalThis.showToast("Switched to panel view · pipeline still running / 已切换到面板视图，生成继续");
      }
    } catch (_e) {}
    // Don't null out cinemaSt — re-entering cinema later restores it.
  }

  function exitCinemaMode() {
    /* CSSOS_WAVE_110E2 20260510 — tear down info auto-hide listeners. */
    try { if (cinemaSt && typeof cinemaSt._infoAutoHide === "function") cinemaSt._infoAutoHide(); } catch (_e) {}
    try { delete document.body.dataset.cinema; } catch (_e) {}
    if (!cinemaSt) return;
    cinemaLiveStop();
    cinemaSpeaker(null);
    cinemaReleaseSound();
    const panel = cinemaSt.panel;
    if (panel) {
      delete panel.dataset.cinema;
      // Codex flow never wants the user dumped into the MV PIPELINE editor
      // after cinema exits. Keep the panel hidden so they fall back to
      // whatever was open underneath (typically the person codex page).
      panel.classList.add("hidden");
      panel.style.display = "none";
    }
    const stage = cinemaSt.stage || document.getElementById("cssos-cinema-stage");
    if (stage) {
      const v = stage.querySelector(".cinema-video");
      if (v) { try { v.pause(); v.removeAttribute("src"); v.load(); } catch (_e) {} }
      cinemaPictureStop(stage);
      stage.style.display = "none";
    }
    if (cinemaSt.keyHandler) {
      document.removeEventListener("keydown", cinemaSt.keyHandler, true);
    }
    // CSSOS_PERSON_MV_CINEMA_PROGRESS 20260507 — Jing
    // Tear down progress / error listeners attached by renderCinemaHeroLoading.
    if (typeof cinemaSt._cleanup === "function") {
      try { cinemaSt._cleanup(); } catch (_e) {}
    }
    // CSSOS_WAVE_159b — tear down the (no longer { once }) run-finish
    // listener that appends Take 1 / Take 2 to the cinema queue.
    if (cinemaSt._finishHandler) {
      try { globalThis.removeEventListener("cssmv:run-finish", cinemaSt._finishHandler); } catch (_e) {}
      cinemaSt._finishHandler = null;
    }
    // CSSOS_WAVE_1449 — 退影院: 清幻灯轮播定时器 + 多部订阅轮询定时器(OOM 安全)。
    try { if (cinemaSt._slideshowTimer) { clearInterval(cinemaSt._slideshowTimer); cinemaSt._slideshowTimer = null; } } catch (_e) {}
    try { if (cinemaSt._mpPollTimer) { clearTimeout(cinemaSt._mpPollTimer); cinemaSt._mpPollTimer = null; } } catch (_e) {}
    // CSSOS_WAVE_1451/1452 — 用户退出多部影院 → 持久标记此 root 已看过, 刷新/关机/隔天都不再自动
    // 续播它(localStorage 持久, 尊重"除非用户干预"; 未看过被关机打断的仍会自动续播)。
    try { if (cinemaSt._mpRootId) localStorage.setItem("cssos_mp_exited_" + cinemaSt._mpRootId, "1"); } catch (_e) {}
    // CSSOS_PHASE2_MV_WAVE6 20260507 — Jing
    // Tear down end-of-MV CTAs overlay + storm grid + bound key handlers.
    if (cinemaSt._w6KeyHandler) {
      try { document.removeEventListener("keydown", cinemaSt._w6KeyHandler, true); } catch (_e) {}
    }
    if (cinemaSt._w6Timer) { try { clearInterval(cinemaSt._w6Timer); } catch (_e) {} }
    if (cinemaSt._stormKeyHandler) {
      try { document.removeEventListener("keydown", cinemaSt._stormKeyHandler, true); } catch (_e) {}
    }
    if (cinemaSt._storm && cinemaSt._storm.runFinishHandler) {
      try { globalThis.removeEventListener("cssmv:run-finish", cinemaSt._storm.runFinishHandler); } catch (_e) {}
      cinemaSt._storm.cancelled = true;
    }
    cinemaSt = null;
  }
  /* CSSOS_WAVE_110E2 20260510 — Jing
   * Center info auto-hide. After 10s of playback the strip + any
   * lingering loading text fade to 0. Cursor / touch / key wakes
   * them and re-arms the timer. Honors prefers-reduced-motion via
   * existing transition CSS.
   *
   * CSSOS_WAVE_158 20260514 — Jing — screen-dimming bug fix.
   * "只有第一次输出的时候图1是亮着的，第二次之后界面就暗下来。"
   * Root cause: hideAll() was setting `loading.style.opacity = 0.18`,
   * dimming the ENTIRE hero element (background, progress, video — the
   * whole interface) instead of just the central text. Correct
   * behavior: hide ONLY the central output info (person name, bio,
   * chips, status line) — leave the background / video / progress at
   * full brightness. The info reappears on activity OR when the
   * 情绪字幕 engine randomly switches a font (cssmv:font-shuffle), then
   * auto-hides again after 10s of no operation. */
  function armCinemaInfoAutoHide() {
    if (!cinemaSt || !cinemaSt.stage) return;
    const stage = cinemaSt.stage;
    const strip = stage.querySelector(".cinema-strip");
    const loading = stage.querySelector(".cinema-loading");
    /* CSSOS_WAVE_159b 20260514 — Jing: "我要求是播放时是一个干净的
     * 视频/幻灯。6胶囊和输出时的总进度条，也和人物名字、简介一样，
     * 播放媒体10秒后必须隐藏，让画面干净。" So the idle fade-out now
     * also covers the 6 stage capsules + the overall progress bar +
     * pct readout (the whole `.cinema-hero-progress` block) — not just
     * the name / bio. Only the hero background, portrait and the
     * playing video stay visible: a clean frame after 10s. */
    function infoEls() {
      const root = loading || stage;
      // CSSOS_WAVE_1446t→撤回 — Jing 复议: 6 胶囊"10s 自动藏 / 用户活动即显"才是最佳平衡(不老
      // 挡画面、又随时能查进度)。恢复把 .cinema-hero-progress 纳入自动隐藏(单曲/多部一致)。
      return Array.prototype.slice.call(
        root.querySelectorAll(
          ".cinema-hero-name, .cinema-hero-sub, .cinema-hero-chips," +
          " .cinema-hero-status-line, .cinema-hero-intro," +
          " .cinema-hero-progress, .cinema-hero-lyrics"
        )
      );
    }
    let hideTimer = 0;
    function showAll() {
      if (strip) strip.style.opacity = "";
      if (loading) loading.style.opacity = ""; /* never dim the whole hero */
      infoEls().forEach(function (el) { el.style.opacity = ""; });
    }
    function hideAll() {
      if (strip) strip.style.opacity = "0";
      if (loading) loading.style.opacity = ""; /* keep interface bright */
      infoEls().forEach(function (el) { el.style.opacity = "0"; });
    }
    function bump() {
      showAll();
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hideAll, 10000);
    }
    /* Tear down any prior arm. */
    try { if (cinemaSt._infoAutoHide) cinemaSt._infoAutoHide(); } catch (_e) {}
    /* Wake-on-activity. Throttled — bump runs at most once per
     * pointermove burst because clearTimeout is cheap. */
    function onMove() { bump(); }
    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("touchstart", onMove, { passive: true });
    document.addEventListener("keydown", onMove);
    /* CSSOS_WAVE_158 — the global font-shuffle cycle (shuffleTokenFonts) fires
     * cssmv:font-shuffle on its auto-rotate cadence. That counts as activity: the
     * central info flashes back, then auto-hides again 10s later. */
    function onFontSwitch() { bump(); }
    globalThis.addEventListener("cssmv:font-shuffle", onFontSwitch);
    cinemaSt._infoAutoHide = function () {
      clearTimeout(hideTimer);
      try { document.removeEventListener("pointermove", onMove); } catch (_e) {}
      try { document.removeEventListener("touchstart", onMove); } catch (_e) {}
      try { document.removeEventListener("keydown", onMove); } catch (_e) {}
      try { globalThis.removeEventListener("cssmv:font-shuffle", onFontSwitch); } catch (_e) {}
      showAll();
      cinemaSt._infoAutoHide = null;
    };
    bump();
  }

  /* CSSOS_WAVE_128 20260514 — cinema-mode price strip. Mirrors
   * app.watch-price-strip.js (Wave 113) but compact, for the
   * .cinema-strip surface inside the MV pipeline panel. Order per Jing:
   *   1. Cost   — total compute cost, OWNER-ONLY (others never see it)
   *   2. Listen — audio-only price
   *   3. View   — audio + video price
   *   4. Buyout — full rights (audio+video+everything) price
   *   5. Tip    — opens the unified picker (international Stripe + NihaoPay)
   * Every actionable chip routes through dispatchMarketWorkPayment so
   * the checkout flow is identical to the marketplace path. */
  function renderCinemaPriceStrip(host, w, wid) {
    if (!host) return;
    w = w || {};
    var workId = String(wid || w.id || w.work_id || "").trim();
    function fmtCents(c) {
      var n = Number(c || 0);
      if (!isFinite(n) || n <= 0) return "—";
      return n >= 100 ? "$" + (n / 100).toFixed(2) : "¢" + n;
    }
    function cssCopy(en, zh) {
      try {
        if (typeof globalThis.loginCopy === "function") return globalThis.loginCopy(en, zh);
      } catch (_e) {}
      var lang = (navigator.language || "en").toLowerCase();
      return (lang.indexOf("zh") === 0 && zh) ? zh : en;
    }
    var isOwn = w.is_own === true || w.owner_is_viewer === true;
    var listenCents = Number(w.current_listen_price_cents || w.listen_price_cents || w.suggested_listen_price_cents || 0);
    var viewCents = Number(w.view_price_cents || w.current_view_price_cents || w.suggested_view_price_cents || 0);
    var buyoutCents = Number(w.current_buyout_price_cents || w.buyout_price_cents || w.suggested_buyout_price_cents || 0);
    var costCents = Number(w.compute_cost_cents_estimate || w.creator_cost_cents || w.cost_cents || 0);
    var buyoutEnabled = w.buyout_enabled !== false;
    var tipsEnabled = w.tips_enabled !== false;
    var canTransact = !isOwn && !!workId;

    host.innerHTML = "";
    function chip(label, opts) {
      opts = opts || {};
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      var bg = opts.kind === "cost" ? "rgba(20,20,20,.6)"
             : opts.kind === "tip"  ? "rgba(150,100,30,.78)"
             :                          "rgba(40,90,70,.8)";
      b.style.cssText = "all:unset;cursor:" + (opts.onClick ? "pointer" : "default") + ";" +
        "padding:3px 10px;border-radius:999px;background:" + bg + ";" +
        "border:1px solid rgba(255,255,255,.22);font:600 11px/1.2 ui-monospace,monospace;" +
        "color:rgba(255,255,255,.96);white-space:nowrap;" + (opts.disabled ? "opacity:.5;" : "");
      if (opts.title) b.title = opts.title;
      if (opts.onClick && !opts.disabled) {
        b.addEventListener("click", function (e) {
          e.stopPropagation();
          try { opts.onClick(); } catch (_e) {}
        });
      }
      host.appendChild(b);
      return b;
    }
    function dispatch(action) {
      var anchor = document.createElement("button");
      anchor.style.display = "none";
      anchor.dataset.marketAction = action;
      document.body.appendChild(anchor);
      try {
        if (typeof globalThis.dispatchMarketWorkPayment === "function") {
          globalThis.dispatchMarketWorkPayment(workId, action, anchor);
        }
      } finally {
        setTimeout(function () { try { anchor.remove(); } catch (_e) {} }, 100);
      }
    }
    // 1. Cost — OWNER ONLY. Total compute cost; itemised detail lives in 作品中心.
    if (isOwn) {
      chip(cssCopy("Cost", "成本") + " · " + fmtCents(costCents), {
        kind: "cost",
        title: cssCopy(
          "Total compute cost for this work — only you can see this. Itemised breakdown in Works Center.",
          "本作品总成本（服务器算力+第三方引擎），仅作者本人可见。明细见作品中心。"
        ),
      });
    }
    // 2. Listen — audio only
    chip(cssCopy("Listen", "聆听") + " · " + (listenCents > 0 ? fmtCents(listenCents) : cssCopy("Free", "免费")), {
      kind: "buy",
      title: cssCopy("Audio-only listening price", "聆听价格（仅音频）"),
      disabled: !canTransact || listenCents <= 0,
      onClick: (canTransact && listenCents > 0) ? function () { dispatch("listen"); } : null,
    });
    // 3. View — audio + video
    chip(cssCopy("View", "欣赏") + " · " + (viewCents > 0 ? fmtCents(viewCents) : cssCopy("Free", "免费")), {
      kind: "buy",
      title: cssCopy("Full audio + video viewing price", "欣赏价格（音频+视频）"),
      disabled: !canTransact || viewCents <= 0,
      onClick: (canTransact && viewCents > 0) ? function () { dispatch("view"); } : null,
    });
    // 4. Buyout — full rights
    var buyoutLabel = !buyoutEnabled
      ? cssCopy("Buyout · Not for sale", "买断 · 版权不出售")
      : buyoutCents > 0
        ? cssCopy("Buyout", "买断") + " · " + fmtCents(buyoutCents)
        : cssCopy("Buyout · Priceless", "买断 · 无价之宝");
    chip(buyoutLabel, {
      kind: "buy",
      title: cssCopy("Buy out everything — audio, video, full rights", "买断价格（音频+视频等全部完整权利）"),
      disabled: !canTransact || !buyoutEnabled || buyoutCents <= 0,
      onClick: (canTransact && buyoutEnabled && buyoutCents > 0) ? function () { dispatch("buyout"); } : null,
    });
    // 5. Tip — unified picker (international Stripe + NihaoPay 微信/支付宝/银联)
    chip("💝 " + cssCopy("Tip", "打赏"), {
      kind: "tip",
      title: cssCopy("Tip the creator — card or WeChat/Alipay/UnionPay", "打赏创作者 — 国外银行卡 / 微信·支付宝·银联"),
      disabled: !canTransact || !tipsEnabled,
      onClick: (canTransact && tipsEnabled) ? function () { dispatch("tip"); } : null,
    });
  }

  // CSSOS_WAVE_1449 — 无视频回退的幻灯轮播器(自包含, 不耦合 watch-ui 的 cover-slideshow)。
  // 后端"音频+幻灯"part 无烧录视频 → video 元素直接播 mp3(音频), 这层提供视觉。
  function _cinemaSlideshowStop() {
    try {
      if (cinemaSt && cinemaSt._slideshowTimer) {
        clearInterval(cinemaSt._slideshowTimer); cinemaSt._slideshowTimer = null;
      }
    } catch (_e) {}
    try {
      var el = cinemaSt && cinemaSt.stage && cinemaSt.stage.querySelector(".cinema-slideshow");
      if (el) { el.hidden = true; el.style.backgroundImage = ""; } // 收起+释放图(OOM 安全)
    } catch (_e) {}
  }
  // 原图是 8K, 手机解一张就要一百多 MB —— 上屏一律用代理缩好的那份。
  function _cinemaDisplayUrl(url) {
    try { return (globalThis.cssosThumb && globalThis.cssosThumb(url, 1024)) || url; } catch (_e) { return url; }
  }

  /* CSSOS_WAVE_2550 20261228 — 边生成边播放(Jing:「第一张封面图生成完毕就开始显示…有两张以上就
   * 轮流幻灯片…音乐生成完毕就开始播放, 暂停背景正在播放的其他音乐…一直重复播放直到真视频完毕」)。
   *
   * 创作画面自己有一份「现场」: 一层图 + 一个 <audio>。歌词/封面/音乐哪样先好就先上哪样,
   * 作品存好之后, 等播放器真的出声了才撤 —— 中间任何一步慢了、失败了, 屏幕上都还有图有歌。 */
  function cinemaLiveActive() {
    return !!(cinemaSt && cinemaSt.live && cinemaSt.stage && cinemaSt.stage.style.display !== "none");
  }
  function cinemaLiveStart(stage) {
    cinemaLiveStop();
    if (!cinemaSt || !stage) return null;
    const layer = document.createElement("div");
    layer.className = "cinema-live is-dim";   // 生成中压暗, 让歌词看得清
    layer.innerHTML = '<div class="cinema-live-img"></div><div class="cinema-live-img"></div>';
    stage.insertBefore(layer, stage.firstChild);
    const audio = document.createElement("audio");
    audio.setAttribute("data-cinema-audio", "");   // runAll 的「单音频裁判」靠这个属性放行
    audio.preload = "auto";
    audio.setAttribute("playsinline", "");
    stage.appendChild(audio);
    const tap = document.createElement("button");
    tap.type = "button";
    tap.className = "cinema-hero-tapplay";
    tap.textContent = "▶";
    tap.hidden = true;
    stage.appendChild(tap);
    const live = { layer: layer, audio: audio, tap: tap, slides: [], seen: [], shown: -1, front: 0, timer: 0, takes: [], ti: 0 };
    tap.addEventListener("click", function () {
      if (typeof live.onTap === "function") { live.onTap(); return; }
      tap.hidden = true;
      cinemaLivePlay(live);
    });
    // ♪1 → ♪2 → ♪1 …(播放顺序铁律: 连胞胎连着放), 直到交接给播放器。
    audio.addEventListener("ended", function () {
      if (!live.takes.length) return;
      live.ti = (live.ti + 1) % live.takes.length;
      if (live.takes.length > 1) audio.src = live.takes[live.ti];
      else { try { audio.currentTime = 0; } catch (_e) {} }
      cinemaLivePlay(live);
    });
    cinemaSt.live = live;
    return live;
  }
  function cinemaLiveStop() {
    const live = cinemaSt && cinemaSt.live;
    if (!live) return;
    cinemaSt.live = null;
    clearInterval(live.timer);
    cinemaSpeaker(null);
    try { live.audio.pause(); live.audio.removeAttribute("src"); live.audio.load(); } catch (_e) {}
    [live.layer, live.audio, live.tap].forEach(function (el) { try { el.remove(); } catch (_e) {} });
  }
  function cinemaLiveShow(live, i) {
    const imgs = live.layer.children;
    const next = live.shown < 0 ? 0 : 1 - live.front;
    imgs[next].style.backgroundImage = "url('" + String(live.slides[i]).replace(/'/g, "%27") + "')";
    imgs[next].classList.add("is-shown");
    if (next !== live.front) imgs[live.front].classList.remove("is-shown");
    live.front = next;
    live.shown = i;
  }
  // 返回 true = 创作画面收下了(正在后台载入, 载好才上屏, 不会闪一下黑)。
  function cinemaLiveAddSlide(url) {
    const src = String(url || "").trim();
    if (!src || !cinemaLiveActive()) return false;
    const live = cinemaSt.live;
    if (live.seen.indexOf(src) !== -1) return true;
    live.seen.push(src);
    const put = function (shownUrl) {
      if (!cinemaSt || cinemaSt.live !== live) return;
      live.slides.push(shownUrl);
      if (live.slides.length === 1) { cinemaLiveShow(live, 0); return; }
      if (!live.timer) {
        live.timer = setInterval(function () {
          if (document.hidden || live.slides.length < 2) return;
          cinemaLiveShow(live, (live.shown + 1) % live.slides.length);
        }, 6000);
      }
    };
    const display = _cinemaDisplayUrl(src);
    const pre = new Image();
    pre.onload = function () { put(display); };
    pre.onerror = function () { if (display !== src) put(src); };
    pre.src = display;
    return true;
  }
  // 告诉「独播器」(app.solo-player.js)现在说话的是谁, 否则它会把这里的 play() 拦成哑的。
  function cinemaSpeaker(el) { globalThis.__cssosStageSpeaker = el || null; }
  function cinemaLivePlay(live) {
    try {
      cinemaSpeaker(live.audio);
      live.audio.muted = false;
      const p = live.audio.play();
      if (p && typeof p.then === "function") {
        p.then(function () {
          if (!cinemaSt || cinemaSt.live !== live) return;
          if (!live.onTap) live.tap.hidden = true;
          cinemaHoldSound();   // 新歌真出声了, 才让背景那首停 —— 中间不留空白
        }).catch(function (err) {
          if (err && err.name === "AbortError") return;
          if (cinemaSt && cinemaSt.live === live) live.tap.hidden = false;
        });
      }
    } catch (_e) { live.tap.hidden = false; }
  }
  function cinemaLiveMusic(urls) {
    const live = cinemaSt && cinemaSt.live;
    const list = (urls || []).map(function (u) { return String(u || "").trim(); })
      .filter(function (u, i, a) { return u && a.indexOf(u) === i; });
    if (!live || live.takes.length || !list.length) return;
    live.takes = list;
    live.ti = 0;
    live.audio.src = list[0];
    cinemaLivePlay(live);
  }

  /* 让背景停下来, 并且【一直】停着。平台有好几条「救活播放」的路, 只 pause 一次会被播回来:
   * 立 W1676 让位契约 + 谁再开口就当场按住。 */
  let _cinemaSound = null;
  function cinemaHoldSound() {
    if (_cinemaSound || !cinemaSt || !cinemaSt.stage) return;
    const stage = cinemaSt.stage;
    const foreign = function (el) {
      return el && typeof el.pause === "function" && !stage.contains(el) && el.id !== "mic-capture-audio";
    };
    const onPlay = function (ev) { if (foreign(ev.target)) { try { ev.target.pause(); } catch (_e) {} } };
    _cinemaSound = { prev: !!globalThis.cssosAudioIntentPaused, onPlay: onPlay };
    globalThis.cssosAudioIntentPaused = true;
    document.addEventListener("play", onPlay, true);
    document.querySelectorAll("audio,video").forEach(function (el) {
      if (foreign(el) && !el.paused) { try { el.pause(); } catch (_e) {} }
    });
  }
  function cinemaReleaseSound() {
    if (!_cinemaSound) return;
    document.removeEventListener("play", _cinemaSound.onPlay, true);
    globalThis.cssosAudioIntentPaused = _cinemaSound.prev;
    _cinemaSound = null;
  }

  function cinemaShowFirstWork(wid) {
    if (!cinemaSt || !cinemaSt.stage || cinemaSt.stage.style.display === "none") return;
    const loading = cinemaSt.stage.querySelector(".cinema-loading");
    if (loading) loading.hidden = true;
    if (cinemaSt.live) cinemaSt.live.layer.classList.remove("is-dim");
    // 单曲: 交给真正的播放器(字幕/右侧栏/胶囊/价格都在那儿)。多部/多风格连播仍在这块画面里放。
    if (cinemaSt.live && !cinemaSt.multipart && !cinemaSt._storm) void cinemaHandOffToPlayer(wid);
    else { cinemaLiveStop(); cinemaPlayCurrent(); }
  }

  async function cinemaHandOffToPlayer(wid) {
    const st = cinemaSt;
    const live = st.live;
    const mine = function () { return cinemaSt === st && st.live === live; };
    const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    const until = async function (fn, ms) {
      const end = Date.now() + ms;
      while (mine() && Date.now() < end) { if (fn()) return true; await wait(100); }
      return false;
    };
    const getJson = function (path) {
      return fetch(path, { credentials: "include" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    };
    /* 作品先建行、素材晚一两秒才存进去。太早打开, 播放器会认定「没有音频」并且不再重试 ——
     * 所以先等到音频和音轨都在。等的时候图照放、歌照唱。 */
    let urls = [];
    for (let n = 0; n < 60 && mine(); n++) {
      const got = await Promise.all([
        getJson("/api/works/public/" + encodeURIComponent(wid)),
        getJson("/api/works/" + encodeURIComponent(wid) + "/language-tracks")
      ]);
      const w = (got[0] && (got[0].data || got[0].work || got[0])) || {};
      const tracks = ((got[1] && got[1].tracks) || []).filter(function (t) { return t && t.status === "ready" && t.audio_url; });
      if (w.audio_track_1_url && tracks.length) {
        urls = tracks.reduce(function (a, t) { return a.concat(t.audio_url, t.alt_audio_url); },
          [w.audio_track_1_url, w.audio_track_2_url]).filter(Boolean);
        break;
      }
      await wait(n < 20 ? 1500 : 10000);
    }
    if (!mine() || !urls.length || typeof globalThis.cssosOpenWorkById !== "function") return;   // 没存好就留在这里接着放

    if (live.takes.length) cinemaHoldSound();
    try { await globalThis.cssosOpenWorkById(wid); } catch (_e) {}
    const a = document.getElementById("watch-audio-preview");
    const onNewSong = function () {
      const cur = String((a && (a.currentSrc || a.src)) || "");
      return a && a.readyState >= 1 && urls.some(function (u) { return cur === u || cur.endsWith(u); });
    };
    const loaded = await until(onNewSong, 20000);

    const leave = function () {
      if (!mine()) return;
      try { live.audio.pause(); } catch (_e) {}
      const stage = st.stage;
      stage.style.transition = "opacity .6s ease";
      stage.style.opacity = "0";
      setTimeout(function () {
        if (mine()) exitCinemaMode();
        stage.style.transition = "";
        stage.style.opacity = "";
      }, 620);
    };
    let pos = 0;
    const start = function () {
      cinemaReleaseSound();
      globalThis.cssosAudioIntentPaused = false;
      if (live.ti === 0) {   // 接着唱, 不从头
        if (!live.audio.paused) pos = live.audio.currentTime;
        if (Math.abs(a.currentTime - pos) > 1) { try { a.currentTime = pos; } catch (_e) {} }
      }
      return Promise.resolve(a.play()).then(function () { return "ok"; },
        function (err) { return err && err.name === "NotAllowedError" ? "blocked" : "retry"; });
    };
    /* W2551 — 播放器刚开门时还会换一次源, 那一下的中断(AbortError / 瞬间 pause)不是
     * 「浏览器不许出声」, 再试就好。只有 NotAllowedError 才是真的不许。 */
    for (let n = 0; loaded && n < 6 && mine(); n++) {
      const got = await start();
      if (got === "blocked") break;
      if (got === "ok") { await wait(300); if (!a.paused) { leave(); return; } }
      else await wait(300);
    }
    if (!mine()) return;
    // 浏览器不许播放器自动出声: 这里继续放, 露出 ▶, 点一下就过去。
    try { a.pause(); } catch (_e) {}
    cinemaLivePlay(live);   // 播放器那次 play() 已经把它顶停了, 接着唱
    live.onTap = function () { live.tap.hidden = true; void start(); leave(); };
    live.tap.hidden = false;
  }
  function _cinemaSlideshowStart(slides) {
    _cinemaSlideshowStop();
    if (!cinemaSt || !cinemaSt.stage) return;
    var el = cinemaSt.stage.querySelector(".cinema-slideshow");
    if (!el) return;
    var list = (slides || []).filter(Boolean).map(_cinemaDisplayUrl);
    if (!list.length) { el.hidden = true; return; }
    // video(z0)<slideshow(z1)<subs(z5): 幻灯在黑底视频之上、字幕之下。
    el.style.cssText = "position:absolute;inset:0;z-index:1;background-position:center;" +
      "background-size:contain;background-repeat:no-repeat;transition:opacity .8s ease;opacity:1;"; // 画幅铁律: 不裁切
    el.hidden = false;
    var i = 0;
    var show = function (idx) {
      try { el.style.backgroundImage = "url('" + String(list[idx]).replace(/'/g, "%27") + "')"; } catch (_e) {}
    };
    show(0);
    if (list.length > 1) {
      cinemaSt._slideshowTimer = setInterval(function () {
        if (!cinemaSt) return;
        i = (i + 1) % list.length;
        show(i);
      }, 6000); // 6s/帧
    }
  }
  /* 静音循环的画面层。它跟着主角(歌)走停; 两者差不多长时顺手对齐时间。 */
  function cinemaPictureStop(stage) {
    globalThis.__cssosStagePicture = null;
    const old = stage && stage.querySelector(".cinema-picture");
    if (!old) return;
    if (typeof old._off === "function") old._off();
    try { old.pause(); old.removeAttribute("src"); old.load(); } catch (_e) {}
    old.remove();
  }
  function cinemaPictureStart(stage, main, url) {
    const pic = document.createElement("video");
    pic.className = "cinema-picture";
    pic.muted = true; pic.loop = true; pic.playsInline = true; pic.preload = "auto";
    pic.setAttribute("muted", ""); pic.setAttribute("playsinline", "");
    globalThis.__cssosStagePicture = pic;   // 平台的「唯一音源」裁判据此放行(它本来就不出声)
    const go = function () { try { const p = pic.play(); if (p && p.catch) p.catch(function () {}); } catch (_e) {} };
    const halt = function () { try { pic.pause(); } catch (_e) {} };
    const sync = function () {
      if (Math.abs((pic.duration || 0) - (main.duration || 0)) > 3) return;   // 短片段循环, 不对齐
      if (Math.abs(pic.currentTime - main.currentTime) > 0.6) { try { pic.currentTime = main.currentTime; } catch (_e) {} }
    };
    pic.addEventListener("playing", function () { if (pic.isConnected) _cinemaSlideshowStop(); }, { once: true });
    pic.addEventListener("error", function () { pic.style.display = "none"; });   // 坏了就露出下面的幻灯
    main.addEventListener("play", go);
    main.addEventListener("pause", halt);
    main.addEventListener("timeupdate", sync);
    pic._off = function () {
      main.removeEventListener("play", go);
      main.removeEventListener("pause", halt);
      main.removeEventListener("timeupdate", sync);
    };
    pic.src = url;
    main.insertAdjacentElement("afterend", pic);
  }

  async function cinemaPlayCurrent() {
    if (!cinemaSt || !cinemaSt.queue.length) return;
    const wid = cinemaSt.queue[cinemaSt.idx];
    if (!wid) return;
    // CSSOS_WAVE_1446k — Jing「播一半又强退(内存又爆)」根治: 多部连播 6 首歌时, 每切一首
    // 先回收上一首的生成残留 + 折叠面板媒体, 防播放期 DOM 累积破 OOM 阈值 → 强制重载。
    // 影院字幕本身是单行(有界), 这里清的是生成 hero/聊天面板等非播放重型 DOM。
    if (cinemaSt.multipart) {
      try { if (typeof _reclaimMultipartDom === "function") _reclaimMultipartDom(); } catch (_eR) {}
    }
    // CSSOS_WAVE_121_STEP_4 20260514 — async-loader ownership self-check.
    // cinemaPlayCurrent does two awaits (work fetch + subtitle fetch +
    // video.play). If the user advances the cinema queue (teaser card,
    // next, exit) while those are in flight, the stale completion would
    // write video.src / strip / subtitles into the NOW-different track —
    // classic 张冠李戴. Capture the work-id this invocation owns; after
    // every await, bail if the queue has moved on.
    const __ownWid = wid;
    const __stillOwner = function () {
      return !!cinemaSt && cinemaSt.queue[cinemaSt.idx] === __ownWid;
    };
    const stage = cinemaSt.stage;
    const video = stage.querySelector(".cinema-video");
    const strip = stage.querySelector(".cinema-strip");
    /* W2550 — w 原来声明在 try{} 里面, 下面取音频/幻灯/价格却在外面用它 → 每次都
     * ReferenceError, 停在黑底上(W1449 起)。 */
    let videoUrl = null, title = "", creator = "", w = {};
    try {
      // CSSOS_PHASE2_CINEMA_RESOLVER 20260507 — Wave 2.6 polish — Jing
      // /api/works/public/:id is the canonical public-readable work fetch.
      // Primary video field is `final_mv_url` (returned at the row top
      // level — see src/index.ts ~line 14323). Fallbacks kept for
      // ad-hoc shapes (e.g. cached/legacy responses or assets nesting).
      const r = await fetch("/api/works/public/" + encodeURIComponent(wid), { credentials: "include" });
      const j = await r.json().catch(function(){ return null; });
      // Ownership guard: queue advanced while this fetch was in flight.
      if (!__stillOwner()) return;
      w = (j && (j.data || j.work || j)) || {};
      videoUrl = w.final_mv_url || w.preview_video_url || w.video_url || w.url ||
        (w.assets && (w.assets.video_url || w.assets.video || (w.assets.video && w.assets.video.url))) || null;
      title = w.title || w.name || "";
      creator = w.owner_name || w.creator || w.user_name || w.created_by || "";
      // CSSOS_WAVE_1465 — 对白模式开关(骨架): 叙事视频(短剧/连续剧/电影)→ 底部走传统电影字幕·白字
      // 不擦色(见 app.watch-ui.js cssosDialogueSubMode); 唱词作品→卡拉OK擦色。四边框情绪爆字两者都留。
      try {
        globalThis.cssosDialogueSubMode = ["shortplay", "short-play", "drama", "series", "film", "movie"]
          .includes(String(w.work_type || "").toLowerCase());
      } catch (_eDlg) {}
      // CSSOS_PERSON_MV_CINEMA_SUBS 20260507 — Jing
      // Resolve emotion-aligned subtitles. Priority: aligned_lyrics
      // array (already parsed) > subtitle_srt_url (fetch + parse).
      cinemaSt._aligned = null;
      try {
        if (Array.isArray(w.aligned_lyrics) && w.aligned_lyrics.length) {
          cinemaSt._aligned = w.aligned_lyrics;
        } else if (Array.isArray(w.karaoke_words) && w.karaoke_words.length) {
          // CSSOS_WAVE_1450 — 后端引擎 part 的情绪字幕源 = whisper_words(公开接口出 karaoke_words,
          // 每字 {text, t_start, t_end(ms), emotion})。映射成影院 _aligned 行(逐字 + 情绪色)。
          cinemaSt._aligned = w.karaoke_words.map(function (k) {
            var s = Number(k && (k.t_start != null ? k.t_start : (k.start_ms != null ? k.start_ms : (k.ts_ms || 0)))) / 1000;
            var e = Number(k && (k.t_end != null ? k.t_end : (k.end_ms != null ? k.end_ms : 0))) / 1000;
            return { start_s: s, end_s: e, text: String((k && (k.text || k.word)) || "").trim(), emotion: (k && k.emotion) || "" };
          }).filter(function (r) { return r.text && r.end_s > r.start_s; });
        } else if (w.subtitle_srt_url && typeof globalThis.parseSrtToAlignedLyricsModule === "function") {
          const sr = await fetch(w.subtitle_srt_url, { credentials: "include" });
          if (sr.ok) {
            const txt = await sr.text();
            if (!__stillOwner()) return; // queue moved on during SRT fetch
            cinemaSt._aligned = globalThis.parseSrtToAlignedLyricsModule(txt) || null;
          }
        }
      } catch (_e) {}
    } catch (_e) {}
    if (!__stillOwner()) return; // final guard before any DOM writes
    // CSSOS_WAVE_1449 — 播放源解析: 优先视频(final_mv); 无视频但有音频 → 音频+幻灯回退
    // (后端"音频+幻灯"part / 任何无烧录视频的作品都能播, 不再黑屏跳过)。video 元素直接
    // 播 mp3(音频), 幻灯层补视觉; ontimeupdate/onended/字幕/计数 全 key 在 video 上, 透明复用。
    const _audioUrl = (w.audio_track_1_url || w.preview_audio_url || w.audio_url ||
      (w.assets && (w.assets.audio_url || w.assets.audio_track_1)) || "") || "";
    const _slides = (Array.isArray(w.cover_slides) && w.cover_slides.length)
      ? w.cover_slides
      : (w.cover_image ? [w.cover_image] : (w.preview_image_url ? [w.preview_image_url] : []));
    /* W2550 — 成片视频按四轨分离【没有音轨】, 只放它就是哑剧。有歌就由歌当主角(计时/字幕/
     * 接下一首都认它), 视频静音当画面。只有老作品没有独立音频时, 才放视频自己的声音。 */
    const _playSrc = _audioUrl || videoUrl;
    if (!_playSrc) {
      // 既无视频也无音频 → 跳到下一首
      _cinemaSlideshowStop();
      if (cinemaSt.idx < cinemaSt.queue.length - 1) { cinemaSt.idx += 1; return cinemaPlayCurrent(); }
      return;
    }
    cinemaPictureStop(stage);
    if (_audioUrl) {
      _cinemaSlideshowStart(_slides);  // 视频真动起来之前(或没有视频)放封面/幻灯, 不留黑
      if (videoUrl) cinemaPictureStart(stage, video, videoUrl);
    } else {
      _cinemaSlideshowStop();
    }
    cinemaHoldSound();
    cinemaSpeaker(video);
    video.src = _playSrc;
    video.muted = false;
    video.autoplay = true;
    try { await video.play(); } catch (_e) {}
    if (!__stillOwner()) return; // queue advanced during play() promise

    /* CSSOS_WAVE_110E2 20260510 — Jing
     * Auto-hide center info (strip title + cinema-loading text)
     * after 10s of playback so the visual breathes. Any user
     * activity (pointermove/touchstart/keydown) reshows them and
     * resets the timer. */
    armCinemaInfoAutoHide();
    if (strip) {
      // CSSOS_WAVE_128 20260514 — Jing: "底部的点赞，我一直反对…而是真金
      // 白银，显示价格条". The cinema strip's old white-heart Like button
      // is replaced with the real price strip: 成本(仅作者本人可见) /
      // 聆听 / 欣赏 / 买断 / 打赏(中外两线). All chips route through the
      // canonical dispatchMarketWorkPayment dispatcher — tip opens the
      // Wave 116 unified picker (inline Stripe + NihaoPay).
      // CSSOS_WAVE_1446k — Jing「底栏应显示 1/3、2/3、3/3(第几部/共几部), 不是 1/1」:
      // 多部影院按【部(乐章)】计数, 而非队列里的歌数。take1/take2 同乐章 = 同一部, 用
      // 标题里 · 后的乐章名识别, 第一次见到就分配部号 → 1/N、2/N、3/N。
      let _counter;
      if (cinemaSt.multipart && cinemaSt.multipartTotal) {
        const _mv = String(title || "").split("·").pop().trim() || String(title || "");
        if (!cinemaSt._seenParts) cinemaSt._seenParts = [];
        let _pi = cinemaSt._seenParts.indexOf(_mv);
        if (_pi < 0) { cinemaSt._seenParts.push(_mv); _pi = cinemaSt._seenParts.length - 1; }
        _counter = (_pi + 1) + "/" + cinemaSt.multipartTotal;
      } else {
        _counter = (cinemaSt.idx + 1) + "/" + cinemaSt.queue.length;
      }
      const titleStr = (title || "untitled") + (creator ? " · " + creator : "") + " · " + _counter;
      strip.innerHTML = '<span class="cinema-strip-title"></span>' +
        '<span class="cinema-price-strip" style="display:inline-flex;flex-wrap:wrap;gap:6px;margin-left:10px;align-items:center;"></span>';
      const titleEl = strip.querySelector(".cinema-strip-title");
      if (titleEl) titleEl.textContent = titleStr;
      cinemaSt._currentWid = wid;
      // Build the price strip from the canonical work payload `w`
      // (already fetched by ID at the top of cinemaPlayCurrent).
      try {
        renderCinemaPriceStrip(strip.querySelector(".cinema-price-strip"), w, wid);
      } catch (_e) {}
    }
    // CSSOS_PERSON_MV_WAVE5 20260507 — record a view as soon as the track plays.
    // Fires once per track-load (clearing old onplay). Toast surfaces position
    // + view_count when the row was newly-counted (not within the 5min dedup window).
    const __viewedKey = "_viewed_" + wid;
    if (!cinemaSt[__viewedKey]) {
      const onPlayOnce = async function () {
        if (!cinemaSt || cinemaSt[__viewedKey]) return;
        cinemaSt[__viewedKey] = true;
        try {
          const vr = await fetch("/api/person-mv/mvs/" + encodeURIComponent(wid) + "/view",
            { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" });
          const vj = await vr.json().catch(function(){ return null; });
          if (vj && vj.ok && vj.was_new_view && vj.viewer_position) {
            try {
              const t = document.createElement("div");
              t.className = "cinema-view-toast";
              t.style.cssText = "position:absolute;top:18px;left:50%;transform:translateX(-50%);padding:8px 16px;border-radius:999px;background:rgba(0,0,0,.7);border:1px solid rgba(0,245,160,.45);color:#daffee;font:600 13px/1.2 ui-monospace,monospace;z-index:9999;backdrop-filter:blur(8px);";
              t.textContent = "👁 第 " + vj.viewer_position + " 位观众 · 已 " + __fmtCinemaCount(vj.view_count) + " 次播放";
              stage.appendChild(t);
              setTimeout(function(){ try { t.remove(); } catch (_e) {} }, 4000);
            } catch (_e) {}
          }
        } catch (_e) {}
      };
      video.addEventListener("play", onPlayOnce, { once: true });
    }
    // Teaser: last 10s
    cinemaSt.teaserOn = false;
    const subsLine = stage.querySelector(".cinema-subs-line");
    if (subsLine) { subsLine.hidden = true; subsLine.textContent = ""; subsLine.className = "cinema-subs-line"; }
    video.ontimeupdate = function () {
      if (!cinemaSt) return;
      const dur = video.duration || 0;
      if (dur > 0 && (dur - video.currentTime) <= 10 && !cinemaSt.teaserOn) {
        cinemaSt.teaserOn = true;
        showCinemaTeaser();
      }
      // CSSOS_PERSON_MV_CINEMA_SUBS 20260507 — emotion karaoke ticker.
      // Iterates aligned_lyrics rows {start_s,end_s,text,emotion?} and
      // surfaces the active line. Emotion class drives color tints in
      // CSS (matches watch-ui's `.is-{emotion}` convention).
      if (subsLine && cinemaSt._aligned) {
        const t = video.currentTime;
        let active = null;
        for (let i = 0; i < cinemaSt._aligned.length; i++) {
          const row = cinemaSt._aligned[i];
          const s = Number(row && (row.start_s || row.start || 0));
          const e = Number(row && (row.end_s || row.end || 0));
          if (t >= s && t <= e) { active = row; break; }
        }
        if (active) {
          const txt = String(active.text || "").trim();
          const emo = String(active.emotion || "").trim().toLowerCase();
          if (txt) {
            if (subsLine.textContent !== txt) subsLine.textContent = txt;
            subsLine.className = "cinema-subs-line" + (emo ? " is-" + emo : "");
            subsLine.hidden = false;
          } else {
            subsLine.hidden = true;
          }
        } else {
          subsLine.hidden = true;
        }
      }
    };
    video.onended = function () {
      const teaser = stage.querySelector(".cinema-teaser");
      if (teaser) teaser.hidden = true;
      // CSSOS_WAVE_1446k — 多部影院: 一首结束【直接接续下一首】(take1→take2→下一部),
      // 不在每首之间弹片尾 CTA(那是单曲用的)。cinemaSkip 已处理: 末尾不回绕、等下一部入队。
      if (cinemaSt && cinemaSt.multipart) { cinemaSkip(+1); return; }
      // CSSOS_PHASE2_MV_WAVE6 20260507 — End-of-MV CTAs overlay (5s).
      try { showEndOfMvCtas(stage); } catch (_e) { cinemaSkip(+1); }
    };
  }
  function cinemaSkip(delta) {
    if (!cinemaSt) return;
    const next = cinemaSt.idx + delta;
    // CSSOS_WAVE_1446k 20260627 — Jing「三部曲播完又从第一部第一首开始重播 / 播一半强退」根治:
    // 多部影院【绝不回绕从头重播】。播到队列末尾且还有部在【后台生成中】→ 停在末尾、标记
    // _waitingAtEnd, 等下一部 take 入队(run-finish 会续播); 全部部都出完了 → 停在最后一首,
    // 不循环(避免无限连播堆 DOM → 播放期 OOM 强退)。前进/后退仍正常, 只是不在末尾回绕。
    if (cinemaSt.multipart && delta > 0 && next >= cinemaSt.queue.length) {
      if (!cinemaSt._allPartsDone) {
        cinemaSt._waitingAtEnd = true; // 等后台下一部入队 → run-finish 续播
      }
      return; // 不回绕、不重播、不前进
    }
    if (next < 0 || next >= cinemaSt.queue.length) {
      // 非多部: 保留无限循环(单人物 MV 画廊用)。
      cinemaSt.idx = (next + cinemaSt.queue.length) % cinemaSt.queue.length;
    } else {
      cinemaSt.idx = next;
    }
    cinemaPlayCurrent();
  }
  function cinemaTogglePause() {
    if (!cinemaSt) return;
    const v = cinemaSt.stage.querySelector(".cinema-video");
    if (!v) return;
    if (v.paused) { try { v.play(); } catch (_e) {} } else { v.pause(); }
  }
  function cinemaToggleMute() {
    if (!cinemaSt) return;
    const v = cinemaSt.stage.querySelector(".cinema-video");
    if (!v) return;
    v.muted = !v.muted;
  }
  async function showCinemaTeaser() {
    if (!cinemaSt) return;
    const teaser = cinemaSt.stage.querySelector(".cinema-teaser");
    if (!teaser) return;
    // CSSOS_WAVE_1446k — Jing「第二首快播完, 第二部已就绪, 弹 Next up 卡片, 自然接, 不打断」:
    // 多部影院: 末 10s 若【下一首已入队】→ 弹"Next up · <下一首标题>"卡片(不抢播, ended 自然接);
    // 没下一首(下一部还在后台生成)→ 弹"下一部生成中…"提示, 让用户知道不是卡死, 在等待。
    if (cinemaSt.multipart) {
      try {
        const nextWid = cinemaSt.queue[cinemaSt.idx + 1];
        if (nextWid) {
          const nw = await __fetchWorkPublic(nextWid).catch(function () { return null; });
          const ntitle = (nw && (nw.title || nw.name)) || "下一首";
          const ncover = nw && (nw.cover_image || nw.preview_image_url || nw.poster_url);
          teaser.innerHTML = '<div class="cinema-teaser-label">⏭ Next up · ' + w6Esc(ntitle) + '</div>' +
            '<div class="cinema-teaser-row"><div class="cinema-teaser-card" data-work-id="' +
            w6Esc(String(nextWid)) + '" style="position:relative;overflow:hidden;background:' +
            (ncover ? "url('" + String(ncover).replace(/'/g, "%27") + "') center/cover," : "") +
            'linear-gradient(135deg,#012019,#003a2c);"></div></div>';
        } else if (!cinemaSt._allPartsDone) {
          teaser.innerHTML = '<div class="cinema-teaser-label">⏳ ' +
            w6Esc(trI18n("Next part is still being created…", "下一部还在创作中…")) + '</div>';
        } else {
          teaser.hidden = true; return;
        }
        teaser.hidden = false;
        return;
      } catch (_eMp) { try { teaser.hidden = true; } catch (_e2) {} return; }
    }
    if (!cinemaSt.personId) return;
    try {
      const r = await fetch("/api/person-mv/persons/" + encodeURIComponent(cinemaSt.personId) + "/codex", { credentials: "include" });
      const j = await r.json().catch(function(){ return null; });
      const mvs = ((j && j.data && j.data.mvs) || []).filter(function(m){
        return m.work_id && m.work_id !== cinemaSt.queue[cinemaSt.idx];
      }).slice(0, 8);
      if (!mvs.length) return;
      // CSSOS_PERSON_MV_WAVE8 20260507 — teaser posters via /api/works/public.
      // Limit to 8 cards (already enforced by .slice(0,8) above) and pull
      // cover_image lazily through __cinemaWorkCache to avoid request storm.
      teaser.innerHTML = '<div class="cinema-teaser-label">同人物 · 其他版本</div>' +
        '<div class="cinema-teaser-row">' +
          mvs.map(function(m){
            const wid = String(m.work_id || "").replace(/"/g,"&quot;");
            const dur = (m.duration_secs || 0) + "s";
            return '<div class="cinema-teaser-card" data-work-id="' + wid + '" style="position:relative;overflow:hidden;background:linear-gradient(135deg,#012019,#003a2c);">' +
              '<span class="cinema-teaser-cap" style="position:relative;z-index:1;background:rgba(0,0,0,.55);padding:1px 5px;border-radius:3px;">' + dur + '</span>' +
            '</div>';
          }).join("") +
        '</div>';
      teaser.hidden = false;
      // Lazy-fetch cover_image per card; capped at 8 by the slice above.
      mvs.forEach(function (m) {
        if (!m.work_id) return;
        const card = teaser.querySelector('.cinema-teaser-card[data-work-id="' + String(m.work_id).replace(/"/g,'&quot;') + '"]');
        if (!card) return;
        // If gallery already gave us cover_image (codex MV row carries it), use directly.
        const direct = m.cover_image || m.preview_image_url || null;
        if (direct) {
          card.style.background = "url('" + String(direct).replace(/'/g,"%27") + "') center/cover, linear-gradient(135deg,#012019,#003a2c)";
          return;
        }
        __fetchWorkPublic(m.work_id).then(function (w) {
          if (!w) return;
          const img = w.cover_image || w.preview_image_url || w.poster_url || null;
          if (img) card.style.background = "url('" + String(img).replace(/'/g,"%27") + "') center/cover, linear-gradient(135deg,#012019,#003a2c)";
        });
      });
      // CSSOS_PHASE2_TEASER_CLICK 20260507 — Wave 2.6 polish — Jing
      // Click a teaser card → jump the queue to that work_id. If the
      // target is already in the queue, just seek to its index; otherwise
      // splice it in right after the current track and advance.
      teaser.querySelectorAll(".cinema-teaser-card").forEach(function (card) {
        card.addEventListener("click", function () {
          if (!cinemaSt) return;
          const wid = card.getAttribute("data-work-id");
          if (!wid) return;
          const existing = cinemaSt.queue.indexOf(wid);
          if (existing >= 0) {
            cinemaSt.idx = existing;
          } else {
            cinemaSt.queue.splice(cinemaSt.idx + 1, 0, wid);
            cinemaSt.idx += 1;
          }
          teaser.hidden = true;
          cinemaPlayCurrent();
        });
      });
    } catch (_e) {}
  }
  /* CSSOS_PERSON_MV_CINEMA_FIRST 20260507 — Jing
   * Full-bleed hero loading state shown whenever the cinema queue is
   * empty or before the first track has started. Person name is the
   * focal point; portrait (if any) lives behind it at low opacity.
   */
  function renderCinemaHeroLoading(stage, person) {
    if (!stage || !person) return;
    const loading = stage.querySelector(".cinema-loading");
    if (!loading) return;
    const esc = function (s) {
      return String(s == null ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    };
    /* CSSOS_WAVE_110E2 20260510 — Jing
     * Strip ANSI/VT100 escape sequences that occasionally leak in
     * from LLM-generated bios, server log copy-paste, or upstream
     * tooling. Pattern covers CSI (\x1b[…m), OSC, and the bare
     * remnants we've seen rendered ("0[34m", "0[4m", etc — where
     * the leading \x1b got dropped by JSON transport).
     *
     * Also strip C0 control chars (\x00-\x1f except \t \n \r) and
     * the escape itself, then collapse leftover empty `[…m]` chunks. */
    const stripAnsi = function (s) {
      return String(s == null ? "" : s)
        .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "")  // CSI sequences
        .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, "") // OSC sequences
        .replace(/\x1b/g, "")                         // bare ESC
        .replace(/\x00\[[0-9;]*m/g, "")               // \0[34m leftovers
        .replace(/\bm?\[?[0-9]{1,3}(?:;[0-9]{1,3})*[A-Za-z]/g, "") // bare [34m / 0[34m
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "") // C0 ctrls (keep \t \n \r)
        .replace(/\s{2,}/g, " ")
        .trim();
    };
    const name = person.name || "";
    const sub = [person.nameEn, person.nameNative].filter(Boolean).join(" · ");
    // CSSOS_WAVE_158 20260514 — Jing: the civilization chip must respect
    // i18n. cssOS users are global (every language), so we route the civ
    // value through the canonical CSSOS_I18N.tr() helper — the same
    // translation catalog every other string uses — instead of a
    // hardcoded zh→en map. The Chinese civ value is the translation key;
    // tr() resolves it to whatever locale the user is in (and returns the
    // key itself on zh / when no translation exists — graceful fallback).
    const civLabel = function (civ) {
      if (!civ) return civ;
      try {
        const i18n = globalThis.CSSOS_I18N;
        if (i18n && typeof i18n.tr === "function") {
          const out = i18n.tr(civ);
          if (out) return String(out);
        }
        if (typeof globalThis.t === "function") {
          const out = globalThis.t(civ, civ);
          if (out) return String(out);
        }
      } catch (_e) {}
      return civ;
    };
    // W356 — also route person.era through civLabel() so e.g. "启蒙" gets
    // translated when the UI locale is non-Chinese, consistent with civ.
    const chips = [civLabel(person.era), civLabel(person.civ)].filter(Boolean);
    const bgImg = person.portrait
      ? '<div class="cinema-hero-bg" style="background-image:url(\'' + String(person.portrait).replace(/'/g, "%27") + '\');"></div>'
      : '';
    // CSSOS_PERSON_MV_CINEMA_I18N 20260507 — Jing
    // Route the spinner copy through CSSOS_I18N.tr() (the canonical
    // helper). Fall back to globalThis.t() and finally to the zh
    // literal if neither is available. {name} is interpolated locally.
    /* CSSOS_WAVE_110B 20260510 — Jing
     * Was hardcoded "first MV" — misleading when the user already
     * has Confucius MVs but clicked Create New Version. Use a
     * neutral "a new MV" so the copy is accurate on call N. */
    let subtitleTpl = "Generating a new MV for {name}…";
    try {
      const i18n = globalThis.CSSOS_I18N;
      if (i18n && typeof i18n.tr === "function") {
        subtitleTpl = String(i18n.tr("Generating a new MV for {name}…"));
      } else if (typeof globalThis.t === "function") {
        subtitleTpl = String(globalThis.t("Generating a new MV for {name}…", "正在为 {name} 生成新 MV…"));
      } else {
        subtitleTpl = "正在为 {name} 生成新 MV…";
      }
    } catch (_e) {
      subtitleTpl = "正在为 {name} 生成新 MV…";
    }
    const subtitle = String(subtitleTpl).replace("{name}", name || "—");
    // CSSOS_PERSON_MV_CINEMA_INTRO 20260507 — Jing
    // Person intro line (lore.bio first sentence > core_theme > roles).
    // Already truncated to ~80 chars upstream; clamp to 2 lines via CSS.
    const intro = person.intro ? esc(person.intro) : "";
    // CSSOS_PERSON_MV_CINEMA_PROGRESS 20260507 — Jing
    // Live pipeline progress block. Subscribes to `cssos:run_progress`
    // (per-stage 0..100 broadcast from the pipeline panel) and
    // `cssmv:stage-error` (failure surface). The listener is stashed on
    // cinemaSt._cleanup so exitCinemaMode can detach it.
    const trI18n = function (en, zh) {
      try {
        const i18n = globalThis.CSSOS_I18N;
        if (i18n && typeof i18n.tr === "function") return String(i18n.tr(en));
        if (typeof globalThis.t === "function") return String(globalThis.t(en, zh));
      } catch (_e) {}
      return zh;
    };
    // CSSOS_WAVE_2021 20260828 — 【5 个胶囊】。见本文件另一处同名 STAGE_META 的完整说明。
    // ⚠️ 本文件里有【两份】STAGE_META, 这一份才是截图里那条 —— 它用 en/zh 而不是 label,
    //    所以按 `label: "Compose"` 去搜是搜不到的。改一份等于没改。
    const STAGE_META = [
      { id: "lyrics",    weight: 6,  icon: "✍️", en: "Lyrics",    zh: "歌词" },
      { id: "cover",     weight: 11, icon: "🖼️", en: "Cover",     zh: "封面图" },
      { id: "music",     weight: 33, icon: "🎵", en: "Music",     zh: "音乐" },
      { id: "video",     weight: 44, icon: "🎬", en: "Video",     zh: "视频" },
      { id: "subtitles", weight: 6,  icon: "💬", en: "Subtitles", zh: "字幕" }
    ];
    loading.innerHTML =
      bgImg +
      '<div class="cinema-hero-block">' +
        '<div class="cinema-hero-name">' + esc(name) + '</div>' +
        (sub ? '<div class="cinema-hero-sub">' + esc(sub) + '</div>' : '') +
        (chips.length
          ? '<div class="cinema-hero-chips">' +
              chips.map(function (c) { return '<span class="cinema-hero-chip">' + esc(c) + '</span>'; }).join("") +
            '</div>'
          : '') +
        '<div class="cinema-hero-status-line">' + esc(subtitle) + '</div>' +
        '<div class="cinema-hero-progress" data-cinema-progress>' +
          '<div class="cinema-hero-progress-stages" data-cinema-progress-stages data-pill-bar data-pill-equal data-pill-compact></div>' +
          '<div class="cinema-hero-progress-bar"><div class="cinema-hero-progress-fill" data-cinema-progress-fill></div></div>' +
          '<div class="cinema-hero-progress-pct" data-cinema-progress-pct>0%</div>' +
        '</div>' +
        /* CSSOS_WAVE_110E2 20260510 — Jing — "乱码" fix.
         * intro was inserted RAW (every other field used esc()). When
         * the LLM-generated bio contained ANSI escape sequences from
         * a stray prompt-injection or copy-paste, the codes rendered
         * as gibberish like "0m0[34m0[4m...". Now we (1) strip ANSI,
         * (2) HTML-escape, (3) clamp to 2 lines via existing CSS. */
        (intro ? '<div class="cinema-hero-intro">' + esc(stripAnsi(intro)) + '</div>' : '') +
      '</div>' +
      // CSSOS_WAVE_349 20260522 — Jing「边出边播」逐阶段揭示层:
      //  • cinema-hero-cover: 真封面图淡入的"若隐若现/缓慢闪动"幻灯层(覆盖
      //    在 portrait bg 之上), cover stage 一完成就 crossfade 进来.
      //  • cinema-hero-lyrics: 左下角歌词打字机, lyrics stage 一出就开始走字.
      //  • cinema-hero-audio: 音乐 stage 一完成就 src+play (同手势链路自动播放),
      //    play() 被拦截则露出 tap-to-play 兜底按钮.
      // W2550 — 图和声音搬到 .cinema-live(见 cinemaLiveStart), 这里只留歌词:
      // 它们若长在加载层里, 加载层一收起就一起没了, 剩下的正是那块黑屏。
      '<div class="cinema-hero-lyrics" data-cinema-lyrics aria-hidden="true"></div>';
    loading.hidden = false;

    // Wire listeners (idempotent — detach any prior listeners first).
    if (cinemaSt && typeof cinemaSt._cleanup === "function") {
      try { cinemaSt._cleanup(); } catch (_e) {}
      cinemaSt._cleanup = null;
    }
    const stagesEl = loading.querySelector("[data-cinema-progress-stages]");
    const fillEl = loading.querySelector("[data-cinema-progress-fill]");
    const pctEl = loading.querySelector("[data-cinema-progress-pct]");
    const statusEl = loading.querySelector(".cinema-hero-status-line");
    let lastPcts = { lyrics: 0, cover: 0, music: 0, video: 0, subtitles: 0 };
    let lastActiveStageId = ""; // W356 — tracks which stage is active for detail text
    // CSSOS_WAVE_158 — dual-track durations, captured from the music
    // stage; rendered into the pct readout once overall hits 100%.
    let heroDurations = { d1: "", d2: "" };
    const _chipHues2 = {};
    const _hueFor2 = function (id) {
      if (_chipHues2[id] == null) _chipHues2[id] = Math.floor(Math.random() * 360);
      return _chipHues2[id];
    };
    // CSSOS_WAVE_350 20260522 — Jing「幻灯/进度不闪」: 旧实现每来一个
    // run_progress 事件就 stagesEl.innerHTML 全量重建, 把所有胶囊 DOM 拆了
    // 重画 —— active 胶囊的 breathe 呼吸动画因此每帧从头重启, 永远跑不完一个
    // 周期, 看着就是"闪来闪去/抖动". 现在改成: 胶囊只创建一次, 之后只就地
    // 更新 class / 文本 / --chip-hue, DOM 节点稳定不动 → 动画连续, 不再闪.
    const _chipEls = {};
    const buildChipsOnce = function () {
      if (!stagesEl || stagesEl.childElementCount) return;
      STAGE_META.forEach(function (s) {
        const el = document.createElement("span");
        el.className = "cinema-hero-progress-chip pending";
        el.setAttribute("data-stage", s.id);
        el.textContent = s.icon + " " + trI18n(s.en, s.zh) + " …";
        stagesEl.appendChild(el);
        _chipEls[s.id] = el;
      });
    };
    const renderStages = function (pcts) {
      if (!stagesEl) return;
      buildChipsOnce();
      STAGE_META.forEach(function (s) {
        const el = _chipEls[s.id];
        if (!el) return;
        const p = Math.max(0, Math.min(100, Math.round(pcts[s.id] || 0)));
        const tag = p >= 100 ? "✓" : (p > 0 ? (p + "%") : "…");
        const cls = p >= 100 ? "done" : (p > 0 ? "active" : "pending");
        // Only touch the DOM when something actually changed — avoids
        // resetting the breathe animation on no-op progress ticks.
        const wantText = s.icon + " " + trI18n(s.en, s.zh) + " " + tag;
        if (el.textContent !== wantText) el.textContent = wantText;
        if (!el.classList.contains(cls)) {
          el.classList.remove("pending", "active", "done");
          el.classList.add(cls);
        }
        if (cls === "active") {
          const hue = String(_hueFor2(s.id));
          if (el.style.getPropertyValue("--chip-hue") !== hue) el.style.setProperty("--chip-hue", hue);
          /* bridge to pill-bar constitution so --ph-driven borders/glow match */
          if (el.style.getPropertyValue("--ph") !== hue) el.style.setProperty("--ph", hue);
        } else if (el.style.getPropertyValue("--chip-hue")) {
          el.style.removeProperty("--chip-hue");
          el.style.removeProperty("--ph");
        }
      });
      /* CSSOS_WAVE_223 — active 居中: 直接计算 scrollLeft. 只在 active 真的
       * 换了个 stage 时才滚, 避免每帧都写 scrollLeft 造成视觉抖动. */
      try {
        const a = stagesEl.querySelector(".cinema-hero-progress-chip.active");
        if (a && a.getAttribute("data-stage") !== stagesEl._lastActiveStage) {
          stagesEl._lastActiveStage = a.getAttribute("data-stage");
          const target = a.offsetLeft - (stagesEl.clientWidth / 2 - a.offsetWidth / 2);
          stagesEl.scrollLeft = Math.max(0, target);
        }
      } catch (_e) {}
    };
    const computeOverall = function (pcts) {
      let total = 0, denom = 0;
      for (let i = 0; i < STAGE_META.length; i++) {
        const s = STAGE_META[i];
        const p = Math.max(0, Math.min(100, Number(pcts[s.id] || 0)));
        total += (p / 100) * s.weight;
        denom += s.weight;
      }
      return denom ? Math.round((total / denom) * 100) : 0;
    };
    const onProgress = function (ev) {
      try {
        const pr = ev && ev.detail && ev.detail.progress;
        if (!pr) return;
        // CSSOS_WAVE_158 — subtitles is its own capsule now; compose
        // only falls back to the legacy merged `kara` key.
        const composePct = (pr.compose != null) ? pr.compose : (pr.kara || 0);
        lastPcts = {
          lyrics: Number(pr.lyrics || 0),
          cover: Number(pr.cover || 0),
          music: Number(pr.music || 0),
          video: Number(pr.video || 0),
          subtitles: Number(pr.subtitles != null ? pr.subtitles : 0),
          compose: Number(composePct || 0),
        };
        // W356 — track which stage is currently active for overallText detail
        const stageOrder = ["lyrics", "cover", "music", "video", "subtitles", "compose"];
        for (var _si = stageOrder.length - 1; _si >= 0; _si--) {
          var _sid = stageOrder[_si];
          var _sp = lastPcts[_sid] || 0;
          if (_sp > 0 && _sp < 100) { lastActiveStageId = _sid; break; }
          if (_si === 0) lastActiveStageId = "";
        }
        const overall = computeOverall(lastPcts);
        if (fillEl) fillEl.style.width = overall + "%";
        if (pctEl) pctEl.textContent = overallText(overall);
        renderStages(lastPcts);
      } catch (_e) {}
    };
    // CSSOS_WAVE_158 — at 100% the pct readout shows 歌1/歌2 total
    // durations (♪1 m:ss · ♪2 m:ss), mirroring the MV PIPELINE panel.
    // CSSOS_WAVE_209 20260516 — Jing: 音乐引擎输出完毕, 马上在百分比
    // 后面显示作品时长 (不必等到 overall 100%). heroDurations 是音乐
    // stage 完成时 cssmv:music-durations 事件就触发的, 那一刻 overall
    // 可能还在 70-80%, 但用户已经知道歌曲多长. 把它附在 overall 后即可.
    // W356 20260523 — 百分比后加当前阶段提示 e.g. "24% · Composing music…"
    const _stageVerbEn = { lyrics: "Writing lyrics", cover: "Drawing cover", music: "Composing music", video: "Rendering video", subtitles: "Timing subtitles", compose: "Composing MV" };
    const _stageVerbZh = { lyrics: "正在生成歌词", cover: "正在绘制封面", music: "正在生成音乐", video: "正在渲染视频", subtitles: "正在对轴字幕", compose: "正在合成MV" };
    const overallText = function (overall) {
      const hasD = !!(heroDurations.d1 || heroDurations.d2);
      const pctStr = overall + "%";
      let stageDetail = "";
      if (lastActiveStageId && overall < 100) {
        stageDetail = trI18n(_stageVerbEn[lastActiveStageId] || lastActiveStageId, _stageVerbZh[lastActiveStageId] || lastActiveStageId) + "…";
      }
      if (hasD) {
        const dur = heroDurations.d1 && heroDurations.d2
          ? "♪1 " + heroDurations.d1 + " · ♪2 " + heroDurations.d2
          : (heroDurations.d1 || heroDurations.d2);
        return pctStr + " · " + dur + (stageDetail ? " · " + stageDetail : "");
      }
      return stageDetail ? pctStr + " · " + stageDetail : pctStr;
    };
    const onMusicDurations = function (ev) {
      try {
        const d = (ev && ev.detail) || {};
        heroDurations = { d1: String(d.d1 || ""), d2: String(d.d2 || "") };
        // CSSOS_WAVE_209 — refresh the readout in place the moment the
        // music stage finishes, regardless of overall progress. The
        // user wants to see the song duration as soon as the music
        // engine commits — at that point overall is typically 70–80%
        // (video / subs / compose still pending).
        if (pctEl) pctEl.textContent = overallText(computeOverall(lastPcts));
      } catch (_e) {}
    };
    const onError = function (ev) {
      try {
        const det = (ev && ev.detail) || {};
        const stageId = det.stage || "";
        const meta = STAGE_META.find(function (m) { return m.id === stageId; });
        const stageLabel = meta ? trI18n(meta.en, meta.zh) : stageId;
        const failTpl = trI18n("Generation failed: {stage} ({msg})", "生成失败：{stage}（{msg}）");
        const retryLbl = trI18n("Retry", "重试");
        const msg = String(det.message || "").slice(0, 120);
        const txt = failTpl.replace("{stage}", stageLabel).replace("{msg}", msg);
        // CSSOS_WAVE_220A 20260517 — Jing: detect insufficient_balance
        // errors and switch to the guided dialog with auto-navigation to
        // Subscription. Without this, the cinema hero just showed the
        // raw red error string and a Retry button — retry was hopeless
        // until the user topped up, but there was no path to top up.
        const isInsufficient =
          (det && det.error === "insufficient_balance") ||
          /balance|top up/i.test(msg);
        if (isInsufficient && typeof globalThis.cssmvShowGuidedAction === "function") {
          globalThis.cssmvShowGuidedAction({
            icon: "💰",
            title: trI18n("Out of balance", "余额不足"),
            message: msg || trI18n(
              "You need to top up to keep generating. Opening Subscription in 10 seconds…",
              "需要充值才能继续生成。10 秒后自动打开订阅面板…"
            ),
            primaryLabel: trI18n("Top up now", "立即充值"),
            primaryFn: function () {
              try { globalThis.openSubscriptionPanelModule?.(); } catch (_) {}
            },
            secondaryLabel: trI18n("Not now", "稍后"),
            countdownSec: 10,
          });
        }
        loading.innerHTML =
          bgImg +
          '<div class="cinema-hero-block">' +
            '<div class="cinema-hero-name">' + esc(name) + '</div>' +
            (sub ? '<div class="cinema-hero-sub">' + esc(sub) + '</div>' : '') +
            '<div class="cinema-hero-error">❌ ' + esc(txt) + '</div>' +
            '<div class="cinema-hero-error-actions">' +
              '<button type="button" class="cinema-hero-retry" data-cinema-retry>' + esc(retryLbl) + '</button>' +
            '</div>' +
          '</div>';
        const btn = loading.querySelector("[data-cinema-retry]");
        if (btn) {
          btn.addEventListener("click", function () {
            try {
              renderCinemaHeroLoading(stage, person);
              if (typeof globalThis.cssmvRunPipeline === "function" && cinemaSt) {
                globalThis.cssmvRunPipeline({ seed: cinemaSt.seed });
              }
            } catch (_e) {}
          });
        }
      } catch (_e) {}
    };
    // CSSOS_WAVE_349 20260522 — Jing「边出边播」逐阶段揭示 wiring.
    const lyricsEl = loading.querySelector("[data-cinema-lyrics]");
    cinemaLiveStart(stage);
    const onCoverReady = function (ev) {
      cinemaLiveAddSlide(ev && ev.detail && ev.detail.coverUrl);
    };
    // ---- 左下角歌词打字机: lyrics-updated → 逐字走字 ----
    let _typeTimer = null;
    const onLyrics = function (ev) {
      try {
        if (!lyricsEl) return;
        const full = ev && ev.detail && String(ev.detail.lyrics || "");
        if (full == null) return;
        if (!full.trim()) { lyricsEl.textContent = ""; lyricsEl.classList.remove("is-shown"); return; }
        // 去掉 [Verse]/[Chorus] 之类的结构标记, 只走可唱的词. 截断到合理长度,
        // 影院 hero 不是完整歌词板, 给"正在写词"的临场感即可.
        const lines = full.split(/\r?\n/)
          .map(function (l) { return l.replace(/^\s*\[[^\]]*\]\s*$/, "").trim(); })
          .filter(Boolean);
        const text = lines.join("\n").slice(0, 600);
        if (!text) return;
        lyricsEl.classList.add("is-shown");
        clearTimeout(_typeTimer);
        let i = 0;
        const speed = 26;
        const tick = function () {
          // 只显示尾部窗口, 像走字幕一样向上滚动.
          lyricsEl.textContent = text.slice(0, i);
          lyricsEl.scrollTop = lyricsEl.scrollHeight;
          i += 1;
          if (i <= text.length) _typeTimer = setTimeout(tick, speed);
        };
        tick();
      } catch (_e) {}
    };
    // ---- 音乐一好就响: music-durations 带两首的地址 ----
    const onMusicReady = function (ev) {
      const d = (ev && ev.detail) || {};
      cinemaLiveMusic([d.audioUrl, d.altAudioUrl]);
    };

    try { window.addEventListener("cssos:run_progress", onProgress); } catch (_e) {}
    try { globalThis.addEventListener("cssmv:stage-error", onError); } catch (_e) {}
    try { globalThis.addEventListener("cssmv:music-durations", onMusicDurations); } catch (_e) {}
    try { globalThis.addEventListener("cssmv:cover-ready", onCoverReady); } catch (_e) {}
    try { document.addEventListener("cssmv:lyrics-updated", onLyrics); } catch (_e) {}
    try { globalThis.addEventListener("cssmv:music-durations", onMusicReady); } catch (_e) {}
    if (cinemaSt) {
      cinemaSt._cleanup = function () {
        try { window.removeEventListener("cssos:run_progress", onProgress); } catch (_e) {}
        try { globalThis.removeEventListener("cssmv:stage-error", onError); } catch (_e) {}
        try { globalThis.removeEventListener("cssmv:music-durations", onMusicDurations); } catch (_e) {}
        try { globalThis.removeEventListener("cssmv:cover-ready", onCoverReady); } catch (_e) {}
        try { document.removeEventListener("cssmv:lyrics-updated", onLyrics); } catch (_e) {}
        try { globalThis.removeEventListener("cssmv:music-durations", onMusicReady); } catch (_e) {}
        try { clearTimeout(_typeTimer); } catch (_e) {}
      };
    }
    // Initial paint of stage chips at 0%.
    renderStages(lastPcts);
  }

  /* CSSOS_WAVE_2457 20261208 — 【警告：本函数在线上从来没注入过】
   * 下一行的 id 守卫认的 "cssos-cinema-style" 已经被
   * `app.watch-ui.js` (STYLE_ID 同名, 约 7599 行) 占了 —— 而它是 eager 加载,
   * 本文件是按需懒加载。所以等本模块跑到这里时 id 已存在,
   * 这 10KB 影院 CSS 全部被 early-return 掉。线上实测过:
   *   #cssos-cinema-style 只有 5206 字符, 内置 .cinema-hero-progress 规则 0 条;
   *   .cinema-hero-block 的 computed padding = 0, max-width = none。
   * → 生成界面的胶囊/进度条实际只由 `style.mv-pipeline.css` +
   *   胶囊宫法 `#cssos-pill-bar-constitution` 管着。
   * 【要改生成界面的样式, 改 style.mv-pipeline.css, 不要改下面这堆字符串】
   * —— 改了屏幕上纹丝不动(W1983 那整晩就是这么消耗掉的)。
   * 换 id 能让它生效, 但会让 10KB 样式突然全部上纳 —— 影响面大,
   * 已报 Jing, 未经他同意不动。 */
  function ensureCinemaStyles() {
    /* CSSOS_WAVE_2461 20261208 — Jing「剩下的按你建议的做」: 本函数【显式停用】。
     *
     * 它在线上本来就一次也没注入过(见上面 W2457 那段的实测数据), 但那是靠
     * 【id 恰好被 app.watch-ui.js 占了】—— 那叫"碰巧不生效", 不叫"写明了不注入"。
     * 哪天有人动了 app.watch-ui.js 的 STYLE_ID, 这 10KB 影院 CSS 就会毫无预告地
     * 整体上身, 把 style.mv-pipeline.css 现在管着的胶囊/进度条样式全冲掉。
     *
     * 照平台既有做法办: 整段 early-return 停用、字符串保留不删 ——
     * 与 app.panel-swipe-nav.js 同一个模式(宪法第 4 条:「整模块 early-return
     * 停用(文件保留, 不删)…留着一半逻辑等于留一个随时会复活的坑」)。
     * 保留字符串是因为删掉 = 不可逆地丢掉一份历史样式, 而留着它零代价(永不执行)。
     *
     * 【生成界面的真源是 style.mv-pipeline.css + 胶囊宫法 #cssos-pill-bar-constitution。】
     * 要让下面这些规则生效, 必须先想清楚它们会冲掉什么, 并且先问 Jing。 */
    return;
    /* eslint-disable no-unreachable */
    if (document.getElementById("cssos-cinema-style")) return;
    const s = document.createElement("style");
    s.id = "cssos-cinema-style";
    s.textContent =
      /* CSSOS_PERSON_MV_CINEMA_FIRST_BUG1 20260507 — body-level overlay.
       * The pipeline panel itself is set to display:none during cinema,
       * so cinema cannot leak any chrome regardless of stale caches or
       * wrapper elements. The overlay is positioned over everything. */
      /* CSSOS_WAVE_351 — z-index 收敛: 99999 → 10060 (just above watch-panel 10050). */
      '#cssos-cinema-stage.cinema-fullscreen { position:fixed; inset:0; z-index:10060; background:#000; display:flex; align-items:center; justify-content:center; }' +
      /* CSSOS_WAVE_110B3 20260510 — top-right cinema controls. */
      '#cssos-cinema-stage .cinema-topbar { position:absolute; top:env(safe-area-inset-top, 12px); right:env(safe-area-inset-right, 12px); z-index:100; display:flex; gap:8px; pointer-events:none; }' +
      '#cssos-cinema-stage .cinema-topbtn { pointer-events:auto; width:36px; height:36px; border-radius:50%; background:rgba(255,255,255,0.10); border:1px solid rgba(255,255,255,0.22); color:#fff; font:600 16px/1 -apple-system,system-ui,sans-serif; cursor:pointer; backdrop-filter:blur(14px) saturate(140%); -webkit-backdrop-filter:blur(14px) saturate(140%); transition:background 160ms ease, border-color 160ms ease, transform 160ms ease; user-select:none; }' +
      '#cssos-cinema-stage .cinema-topbtn:hover { background:rgba(255,255,255,0.20); border-color:rgba(255,255,255,0.55); transform:scale(1.05); }' +
      '#cssos-cinema-stage .cinema-topbtn.cinema-exit:hover { background:rgba(220,40,60,0.45); border-color:rgba(220,40,60,0.85); }' +
      '.panel[data-cinema="true"] { display:none !important; }' +
      /* Legacy panel-scoped rules kept as a defensive belt-and-braces
       * in case some build caches an older enterCinemaMode that mounts
       * the stage inside the panel-body. */
      '.panel[data-cinema="true"] .panel-bar,' +
      '.panel[data-cinema="true"] .mvp-action-bar,' +
      '.panel[data-cinema="true"] .mvp-settings,' +
      '.panel[data-cinema="true"] .mvp-stages,' +
      '.panel[data-cinema="true"] .mvp-cost,' +
      '.panel[data-cinema="true"] .mvp-inputs { display:none !important; }' +
      '.panel[data-cinema="true"] .panel-body { background:#000; padding:0; }' +
      '.panel[data-cinema="true"] .panel-body > *:not(.cinema-stage) { display:none !important; }' +
      '#cssos-cinema-stage, .panel[data-cinema="true"] .cinema-stage { position:fixed; inset:0; background:#000; display:flex; align-items:center; justify-content:center; }' +
      /* CSSOS_WAVE_997 20260619 — Jing「桌面/横屏超宽屏、App/竖屏满屏, 不要信箱黑边」:
       * object-fit:contain 会留黑边(信箱化)。改 cover → 媒体【铺满整屏】, 真影院/沉浸感。
       * 注: 这是【显示层】填满; 要真正做到桌面超宽构图/竖屏全幅【不裁切】, 需生成层按视口
       * 出对应画幅(见下方 W997 备注 / 待办)。 */
      '#cssos-cinema-stage .cinema-video, .panel[data-cinema="true"] .cinema-video { width:100%; height:100%; object-fit:cover; background:#000; }' +
      '#cssos-cinema-stage .cinema-strip, .panel[data-cinema="true"] .cinema-strip { position:absolute; left:0; right:0; bottom:0; padding:8px 14px; color:#daffee; font:600 12px/1.3 ui-monospace,monospace; background:linear-gradient(transparent,rgba(0,0,0,.7)); text-align:center; transition: opacity 600ms ease; }' +
      '#cssos-cinema-stage .cinema-loading { transition: opacity 600ms ease; }' +
      /* CSSOS_WAVE_158 — only the central output info fades on idle;
       * the hero background / video / progress stay fully bright. */
      '#cssos-cinema-stage .cinema-hero-name, #cssos-cinema-stage .cinema-hero-sub,' +
      ' #cssos-cinema-stage .cinema-hero-chips, #cssos-cinema-stage .cinema-hero-status-line,' +
      ' #cssos-cinema-stage .cinema-hero-intro, #cssos-cinema-stage .cinema-hero-progress,' +
      ' #cssos-cinema-stage .cinema-hero-lyrics,' +
      ' .panel[data-cinema="true"] .cinema-hero-name, .panel[data-cinema="true"] .cinema-hero-sub,' +
      ' .panel[data-cinema="true"] .cinema-hero-chips, .panel[data-cinema="true"] .cinema-hero-status-line,' +
      ' .panel[data-cinema="true"] .cinema-hero-intro, .panel[data-cinema="true"] .cinema-hero-progress,' +
      ' .panel[data-cinema="true"] .cinema-hero-lyrics { transition: opacity 600ms ease; }' +
      '#cssos-cinema-stage .cinema-loading, .panel[data-cinema="true"] .cinema-loading { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:#daffee; }' +
      '#cssos-cinema-stage .cinema-hero-bg, .panel[data-cinema="true"] .cinema-hero-bg { position:absolute; inset:0; background-size:cover; background-position:center; opacity:.18; filter:blur(6px) saturate(1.05); }' +
      '#cssos-cinema-stage .cinema-hero-block, .panel[data-cinema="true"] .cinema-hero-block { position:relative; z-index:5; text-align:center; padding:0 24px; max-width:min(900px,92vw); }' +
      '#cssos-cinema-stage .cinema-hero-name, .panel[data-cinema="true"] .cinema-hero-name { font-weight:800; letter-spacing:.02em; font-size:clamp(40px,6vw,96px); line-height:1.05; color:#daffee; text-shadow:0 4px 30px rgba(0,245,160,.25); }' +
      '#cssos-cinema-stage .cinema-hero-sub, .panel[data-cinema="true"] .cinema-hero-sub { margin-top:14px; font-size:clamp(14px,1.4vw,20px); color:rgba(218,255,238,.62); letter-spacing:.04em; }' +
      '#cssos-cinema-stage .cinema-hero-chips, .panel[data-cinema="true"] .cinema-hero-chips { margin-top:18px; display:flex; gap:8px; justify-content:center; flex-wrap:wrap; }' +
      '#cssos-cinema-stage .cinema-hero-chip, .panel[data-cinema="true"] .cinema-hero-chip { font:600 12px/1 ui-monospace,monospace; padding:6px 10px; border-radius:999px; background:rgba(0,245,160,.10); border:1px solid rgba(0,245,160,.32); color:#9ff5cd; letter-spacing:.06em; }' +
      '#cssos-cinema-stage .cinema-hero-spinner, .panel[data-cinema="true"] .cinema-hero-spinner { margin-top:32px; display:flex; gap:12px; align-items:center; justify-content:center; color:rgba(218,255,238,.78); font:600 13px/1.3 ui-monospace,monospace; }' +
      '#cssos-cinema-stage .cinema-spin-ring, .panel[data-cinema="true"] .cinema-spin-ring { width:18px; height:18px; border-radius:50%; border:2px solid rgba(0,245,160,.25); border-top-color:#00f5a0; animation:cssos-cinema-spin 0.9s linear infinite; }' +
      '@keyframes cssos-cinema-spin { to { transform: rotate(360deg); } }' +
      '#cssos-cinema-stage .cinema-teaser, .panel[data-cinema="true"] .cinema-teaser { position:absolute; left:0; right:0; bottom:36px; padding:8px 14px; color:#daffee; }' +
      '#cssos-cinema-stage .cinema-teaser-label, .panel[data-cinema="true"] .cinema-teaser-label { font:700 11px/1 ui-monospace,monospace; color:#00f5a0; margin-bottom:6px; letter-spacing:.08em; }' +
      '#cssos-cinema-stage .cinema-teaser-row, .panel[data-cinema="true"] .cinema-teaser-row { display:flex; gap:8px; overflow-x:auto; }' +
      '#cssos-cinema-stage .cinema-teaser-card, .panel[data-cinema="true"] .cinema-teaser-card { flex:0 0 120px; aspect-ratio:16/9; background:rgba(255,255,255,.08); border:1px solid rgba(0,245,160,.3); border-radius:6px; display:flex; align-items:flex-end; justify-content:center; padding:4px; font:600 11px/1 ui-monospace,monospace; }' +
      'body[data-cinema="true"] #cssos-help-bubble,' +
      'body[data-cinema="true"] .cssos-help-bubble,' +
      'body[data-cinema="true"] .floating-help,' +
      'body[data-cinema="true"] .dock { opacity:0; pointer-events:none; transition:opacity .3s; }' +
      /* CSSOS_PERSON_MV_CINEMA_KARAOKE_CTRLS 20260507 — Jing
       * Keep the random-font / karaoke fancy-effect controls visible
       * during cinema. They control emotion karaoke subtitles and the
       * user explicitly wants to tweak them while watching. Lift just
       * above the cinema overlay. CSSOS_WAVE_351 — 100000 → 10070. */
      'body[data-cinema="true"] #cssos-karaoke-settings { opacity:1 !important; pointer-events:auto !important; z-index:10070 !important; }' +
      /* Person-intro line under the spinner: small, fades, max 2 lines. */
      '.cinema-hero-intro { margin:14px auto 0; max-width:min(640px,82vw); font:400 13px/1.5 ui-serif,serif; color:rgba(218,255,238,.7); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; text-align:center; }' +
      /* CSSOS_PERSON_MV_CINEMA_PROGRESS 20260507 — Jing
       * Live pipeline progress block: per-stage chips + thin rainbow bar
       * + overall percent. Mounted inside .cinema-hero-block. */
      '.cinema-hero-status-line { margin-top:28px; font:600 13px/1.4 ui-monospace,monospace; color:rgba(218,255,238,.85); letter-spacing:.04em; text-align:center; }' +
      '.cinema-hero-progress { margin:14px auto 0; max-width:680px; width:min(680px,94vw); display:flex; flex-direction:column; align-items:stretch; gap:8px; }' +
      /* CSSOS_MV_DAG_WAVE_2_7B 20260507 — Jing
       * Chip polish: pending=neutral gray (was faint green), labels never
       * overflow (min-width:max-content + flex:0 0 auto), container
       * scrolls horizontally with hidden scrollbar, active chip auto-
       * scrolls into view via JS scrollIntoView. */
      /* CSSOS_WAVE_209 20260516 — Jing: 6 胶囊条改成横向 scroll-snap
         "active 居中". Strip viewport 永远等于下方进度条的宽度. 单个
         胶囊用自然宽度 (flex:0 0 auto), 6 个并排的总宽度通常超过
         strip viewport, 所以条带可以左右滑动. 左右 padding-inline:50%
         让首尾胶囊也能滚到正中. scrollIntoView({inline:"center"}) 在
         renderStages 里早就调了 — 现在配上 scroll-snap-align:center,
         active 胶囊会平滑 snap 到正中, 左右两侧的胶囊溢出 strip
         viewport. 手机端原生触摸滑动直接可用; 桌面也能拖. */
      /* CSSOS_WAVE_218 20260517 — Jing: 撤回 W215/W216, 恢复 W209 的
       * "active 滚到正中" 体验. 胶囊自然宽度, strip 横向 scroll-snap,
       * 活跃胶囊 snap 到中央, 左右两侧的胶囊溢出 viewport. 体验上
       * 永远是"谁在工作谁在中间", 强烈的动感. */
      /* CSSOS_WAVE_225 — strip 加垂直 padding + overflow-y:visible,
       * 让 active 胶囊的 translateY(-2px) scale(1.06) 呼吸动画
       * 不被裁切. */
      /* CSSOS_WAVE_354 20260522 — Jing「严格实行胶囊宪法」: 删除这里内联的
       * .cinema-hero-progress-stages / -chip / .active / .done + breathe 关键帧.
       * 同 W352 的总进度条问题 —— 这份运行时注入的样式晚于静态 style.mv-pipeline.css,
       * 用 flex:0 0 auto + 每个 chip 各自的药丸边框, 把 W322「胶囊宪法」(一条无缝
       * 分段药丸轨道, flex:1 1 auto, active 段鼓起、相邻段凹陷) 压成了 6 个独立方块.
       * 现删除重复定义, 让 W322 单一来源统一治理影院/面板. */
      /* CSSOS_WAVE_352 20260522 — Jing「总进度条又不见了」: 这里曾内联一份
       * .cinema-hero-progress-bar / -fill / -pct (6px、track 仅 .08、彩虹填充),
       * 因为是运行时 appendChild 注入 <head>, 会【晚于】静态 style.mv-pipeline.css
       * 加载 → 同特异性下后者被覆盖, W346 那条好看的青绿发光 8px 总进度条在
       * 影院里被这份暗淡的 6px 彩虹条压掉(14% 时几乎看不见). 现已删除这份重复
       * 定义, 让 W346 的单一定义在影院/面板里统一生效. */
      /* CSSOS_WAVE_349 20260522 — Jing「边出边播」逐阶段揭示样式. */
      /* 封面"若隐若现"幻灯层: 真封面淡入 + 缓慢 ken-burns 呼吸缩放. */
      '#cssos-cinema-stage .cinema-hero-cover, .panel[data-cinema="true"] .cinema-hero-cover { position:absolute; inset:0; background-size:cover; background-position:center; opacity:0; transition:opacity 1.6s ease; pointer-events:none; z-index:0; }' +
      '#cssos-cinema-stage .cinema-hero-cover.is-shown, .panel[data-cinema="true"] .cinema-hero-cover.is-shown { opacity:.34; animation:cssos-cinema-kenburns 24s ease-in-out infinite alternate; }' +
      '@keyframes cssos-cinema-kenburns { 0% { transform:scale(1.04) translate(0,0); } 100% { transform:scale(1.12) translate(-1.5%, -1.5%); } }' +
      /* 左下角歌词打字机: 单声道字体, 向上滚动, 渐隐顶部. */
      /* W356 20260523 — 歌词区可上下滑动 (不触发切歌手势):
       * pointer-events:auto / overflow-y:scroll / touch-action:pan-y /
       * overscroll-behavior:contain. mask 保留: 向上滚时旧歌词淡入. */
      '#cssos-cinema-stage .cinema-hero-lyrics, .panel[data-cinema="true"] .cinema-hero-lyrics { position:absolute; left:max(18px,env(safe-area-inset-left,0px)); bottom:max(96px,calc(env(safe-area-inset-bottom,0px) + 96px)); width:min(46ch,52vw); max-height:32vh; overflow-y:scroll; overflow-x:hidden; overscroll-behavior:contain; touch-action:pan-y; white-space:pre-wrap; text-align:left; color:rgba(230,255,244,.92); font:600 clamp(13px,1.5vw,18px)/1.55 ui-monospace,SFMono-Regular,monospace; text-shadow:0 2px 12px rgba(0,0,0,.85); opacity:0; transition:opacity .8s ease; z-index:6; pointer-events:auto; -webkit-mask-image:linear-gradient(transparent, #000 22%); mask-image:linear-gradient(transparent, #000 22%); scrollbar-width:none; -ms-overflow-style:none; }' +
      '#cssos-cinema-stage .cinema-hero-lyrics::-webkit-scrollbar, .panel[data-cinema="true"] .cinema-hero-lyrics::-webkit-scrollbar { display:none; }' +
      '#cssos-cinema-stage .cinema-hero-lyrics.is-shown, .panel[data-cinema="true"] .cinema-hero-lyrics.is-shown { opacity:1; }' +
      /* 自动播放被拦截时的一键播放兜底. */
      '#cssos-cinema-stage .cinema-hero-tapplay, .panel[data-cinema="true"] .cinema-hero-tapplay { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:84px; height:84px; border-radius:50%; border:1px solid rgba(0,245,160,.6); background:rgba(0,20,14,.55); color:#00f5a0; font:700 30px/1 -apple-system,system-ui,sans-serif; cursor:pointer; backdrop-filter:blur(14px); -webkit-backdrop-filter:blur(14px); z-index:30; box-shadow:0 0 30px rgba(0,245,160,.4); }' +
      '#cssos-cinema-stage .cinema-hero-tapplay[hidden], .panel[data-cinema="true"] .cinema-hero-tapplay[hidden] { display:none; }' +
      '.cinema-hero-error { margin-top:24px; font:600 14px/1.5 ui-monospace,monospace; color:#ff8585; max-width:min(560px,86vw); margin-left:auto; margin-right:auto; }' +
      '.cinema-hero-error-actions { margin-top:14px; display:flex; justify-content:center; }' +
      '.cinema-hero-retry { background:rgba(255,133,133,.12); border:1px solid rgba(255,133,133,.6); color:#ffb3b3; padding:8px 18px; border-radius:999px; font:700 12px/1 ui-monospace,monospace; letter-spacing:.06em; cursor:pointer; }' +
      '.cinema-hero-retry:hover { background:rgba(255,133,133,.22); color:#fff; }' +
      /* CSSOS_PERSON_MV_CINEMA_SUBS 20260507 — Jing
       * Emotion karaoke subtitle ticker overlay for cinema video. */
      '#cssos-cinema-stage .cinema-subs { position:absolute; left:0; right:0; bottom:64px; padding:0 24px; text-align:center; pointer-events:none; z-index:5; }' +
      '#cssos-cinema-stage .cinema-subs-line { display:inline-block; padding:8px 16px; border-radius:8px; background:rgba(0,0,0,.55); color:#fff; font:600 22px/1.4 ui-sans-serif,system-ui,sans-serif; text-shadow:0 2px 12px rgba(0,0,0,.7); max-width:min(960px,90vw); }' +
      /* CSSOS_WAVE_128B 20260514 — Jing: "信息条上面有一个黑色小块块,
       * 看来只做到一半就丢弃了". That black pill is .cinema-subs-line with
       * no text — an empty subtitle line still painting its black
       * background + padding + border-radius. When the line has no
       * content it must not render at all. :empty covers every code
       * path (hidden flag missed, karaoke gap, loading hero state). */
      '#cssos-cinema-stage .cinema-subs-line:empty { display:none !important; }';
    document.head.appendChild(s);
  }

  // Unified opener used by the dock, logo taps, right-click 一键MV, the Watch
  // MV/Music tab play button, etc. All universal entry points call this with
  // `{autoStart: true, seed}` so the 6-stage pipeline fires with zero clicks.
  //
  // Options (all optional):
  //   autoStart: boolean — immediately invoke runAll() after mounting.
  //   seed: { prompt?, style?, lyrics? } — pre-filled creative inputs. When
  //     any field is empty, runAll() will synthesise from the local seed bank.
  //   focus: boolean — default true; set false when the caller doesn't want
  //     the panel to steal focus (e.g. background retrigger).
  //   hidden: boolean — when true, mount + pre-fill + optionally autoStart but
  //     leave the panel invisible. Used by universal entries that want the
  //     pipeline to run in the background without the panel popping open.
  globalThis.openMvPipelinePanel = function (options) {
    const opts = options || {};
    // CSSOS_PHASE2_MV_CINEMA 20260507 — Wave 2.5
    // Cinema mode: maximize panel, hide chrome, autoplay queue of MVs.
    if (opts.cinema === true) {
      try { return enterCinemaMode(opts); } catch (err) {
        console.warn("[cinema] enter failed:", err);
      }
    }
    // CSSOS_PHASE2_MV_GUEST_GATE — guests may not mount, view, or run the
    // pipeline. Universal entry points (Watch play, logo tap, right-click
    // 一键MV) all funnel through this opener, so this is the single choke
    // point that enforces the login requirement.
    if (!isMvPipelineAllowedForCurrentUser()) {
      // If the caller wanted a silent background run (hidden:true) we just
      // no-op — don't pop up a toast the user didn't trigger. If the caller
      // wanted a visible panel (dock click, explicit open), route to login.
      if (opts.hidden !== true) {
        routeGuestToLogin();
      }
      // Make sure any stale panel is hidden as well.
      const stale = document.getElementById(PANEL_ID);
      if (stale) stale.classList.add("hidden");
      return null;
    }
    const panel = ensurePanel();
    if (opts.hidden !== true) {
      panel.classList.remove("hidden");
      // CSSOS_PHASE2_OPEN_MAXIMIZED 20260505 — Jing
      // "MV PIPELINE面板还没有以最大化状态启动，请改进上下左右都
      //  撑满屏幕". Route through togglePanelMaximize so the panel
      // gets data-maximize-mode="fullscreen" + cleared inline styles
      // — without that, the CSS fullscreen rule doesn't match and
      // the panel stays in its prior floating size.
      try {
        if (panel.dataset.firstOpenMaximized !== "1" &&
            panel.dataset.userUnmaximized !== "1" &&
            panel.dataset.maximized !== "true" &&
            !panel.classList.contains("panel-collapsed") &&
            typeof globalThis.togglePanelMaximize === "function") {
          globalThis.togglePanelMaximize(panel);
          panel.dataset.firstOpenMaximized = "1";
        }
      } catch (_e) { /* non-fatal */ }
      if (opts.focus !== false && typeof globalThis.focusPanel === "function") {
        globalThis.focusPanel(panel);
      }
      // CSSOS_PHASE2_MV_TIER_PICKER_MODAL 20260419 — first-time modal. The
      // modal module itself gates on MODAL_SEEN_KEY and cssmvTiers'
      // hasExplicitSelection() so subsequent opens (and background silent
      // runs via hidden:true) are no-ops. Deferred a tick so the panel
      // frame paints before the overlay slides in.
      setTimeout(function () {
        try {
          const api = globalThis.cssmvTiers;
          const picker = globalThis.cssmvTierPickerModal;
          if (!api || !picker) return;
          if (typeof api.hasExplicitSelection === "function" && api.hasExplicitSelection()) return;
          if (typeof picker.hasSeenFirstTime === "function" && picker.hasSeenFirstTime()) return;
          globalThis.dispatchEvent(new CustomEvent("cssmv:request-tier-picker"));
        } catch (_err) { /* non-fatal */ }
      }, 0);
    }
    refreshStageBadges();
    /* CSSOS_WAVE_110C 20260510 — Jing
     * Stash personId + coverPool on the pipeline state so downstream
     * stages (lyrics language resolver, lite-tier slideshow planner)
     * can find them. coverPool is the codex's accumulated cover
     * gallery — passed through from enterCinemaForPerson. */
    if (opts.personId) state.personId = opts.personId;
    if (Array.isArray(opts.coverPool)) state.coverPool = opts.coverPool;
    // Pre-fill inputs from seed so the user can see (and edit) the values
    // that are about to be rendered. Empty fields stay empty — runAll()
    // synthesises from the seed bank when still blank.
    if (opts.seed) {
      const promptEl = panel.querySelector("#mvp-prompt");
      const styleEl = panel.querySelector("#mvp-style");
      const lyricsEl = panel.querySelector("#mvp-lyrics");
      // CSSOS_PERSON_MV_CINEMA_FIRST 20260507 — person seeds (those carrying
      // __personId) force-overwrite so the new "{name}\n[{intro}]" multiline
      // format always lands, even if the textarea has stale content.
      const isPersonSeed = !!opts.seed.__personId;
      if (promptEl && opts.seed.prompt && (isPersonSeed || !promptEl.value)) {
        promptEl.value = String(opts.seed.prompt);
        try { promptEl.dispatchEvent(new Event("input", { bubbles: true })); } catch (_e) {}
      }
      if (styleEl && opts.seed.style && (isPersonSeed || !styleEl.value)) {
        styleEl.value = String(opts.seed.style);
        try { styleEl.dispatchEvent(new Event("input", { bubbles: true })); } catch (_e) {}
      }
      if (lyricsEl && opts.seed.lyrics && !lyricsEl.value) {
        lyricsEl.value = String(opts.seed.lyrics);
      } else if (lyricsEl && isPersonSeed) {
        // Person flow: always start blank — let LLM write fresh lyrics.
        lyricsEl.value = "";
      }
    }
    if (opts.autoStart) {
      // Defer a tick so the DOM updates (and any engine-catalog fetch kicked
      // off by refreshStageBadges) can settle before the first request.
      setTimeout(function () { runAll({ seed: opts.seed || null }); }, 0);
    }
    return panel;
  };

  // Exposed so callers that have already mounted the panel (e.g. advanced
  // settings "apply render" button) can start the pipeline without re-opening.
  globalThis.cssmvRunPipeline = function (opts) { return runAll(opts || {}); };

  /* CSSOS_WAVE_1446i 20260627 — Jing 真机暴露「音乐中断强退」= OOM 自愈强制重载
   * (遥测 oom_selfheal: DOM 6173→7123, +3879/min)。多部串行跑 3 条管线时, 生成残留
   * (hero 封面/歌词打字机)+ 折叠聊天面板的媒体 + 平台杂项节点层层堆积 → 破 OOM 阈值
   * → 整页重载 → 杀死编排器 JS(于是第三部永不跑)+ 打断正在播的音乐。逐部之间 + 收尾
   * 主动回收这些【非播放、非招牌字幕】的重型 DOM, 把多部会话的内存压回单曲水平。
   * 绝不碰正在播放的影院 video / 情绪字幕核心(招牌)。 */
  function _reclaimMultipartDom() {
    try {
      // 生成 hero 残留: 歌词打字机文本 + 封面底图。
      document.querySelectorAll("[data-cinema-lyrics]").forEach(function (el) {
        try { el.textContent = ""; } catch (_e) {}
      });
      document.querySelectorAll("[data-cinema-cover]").forEach(function (el) {
        try { el.style.backgroundImage = ""; el.classList.remove("is-shown"); } catch (_e) {}
      });
      // 折叠的 AI 助理面板: 释放其媒体(图/视频/音频)+ 平台回收扫(不碰影院面板)。
      var msgs = document.getElementById("cssos-agent-messages");
      if (msgs) {
        try {
          msgs.querySelectorAll("img,video,audio").forEach(function (el) {
            try { el.removeAttribute("src"); if (el.load) el.load(); } catch (_e) {}
          });
        } catch (_e) {}
      }
      if (typeof globalThis.cssosReclaimPanel === "function") {
        try { globalThis.cssosReclaimPanel("cssos-agent-panel"); } catch (_e) {}
      }
    } catch (_e) {}
  }

  /* CSSOS_WAVE_1446j — 等影院真的开始播放当前部(cinema-video 未暂停且已起播), 或超时。
   * 让"播放优先"保护在下一部 runAll 启动前已经生效。 */
  function _waitUntilCinemaPlaying(timeoutMs) {
    return new Promise(function (resolve) {
      var t0 = (globalThis.performance && performance.now) ? performance.now() : 0;
      var deadline = timeoutMs || 9000;
      var iv = setInterval(function () {
        var done = false;
        try {
          var v = cinemaSt && cinemaSt.stage && cinemaSt.stage.querySelector(".cinema-video");
          var au = document.getElementById("watch-audio-preview");
          var playing = (v && !v.paused && !v.ended && Number(v.currentTime || 0) > 0) ||
                        (au && !au.paused && !au.ended && Number(au.currentTime || 0) > 0);
          var elapsed = ((globalThis.performance && performance.now) ? performance.now() : (t0 + deadline)) - t0;
          if (playing || elapsed >= deadline) done = true;
        } catch (_e) { done = true; }
        if (done) { try { clearInterval(iv); } catch (_e2) {} resolve(); }
      }, 250);
    });
  }

  /* CSSOS_WAVE_1446 20260627 — Jing「多部也进影院 6 胶囊边出边播」。
   * Drive a flat multi-part work (triptych/series/shortplay/film) through the
   * cinema by running the FULL 6-capsule runAll() ONCE PER PART, serialized.
   * Each part:
   *   - pre-fills #mvp-lyrics with that part's curated lyrics (自带词 → lyrics
   *     capsule is skipped, AI never rewrites hand/curated lyrics — iron rule),
   *   - sets state.structureContext so commit links the freshly-made part work
   *     under the shared root (parent/root/role/sequence),
   *   - awaits runAll() (singleton-safe: state.running is false again before the
   *     next part starts).
   * Each commit fires `cssmv:run-finish` → the cinema finish-handler pushes the
   * new work_id into cinemaSt.queue and plays it; whoever finishes first plays
   * first (边出边播). No placeholder rows are pre-created (backend shell-only),
   * so there are ZERO duplicate works. Take2 is captured per part automatically
   * by the existing single-path commit (alt_audio_url).
   * (W2466 20261209 — 原文还写着 "+ take2 sibling"。那条路(spawnTake2Mv)已删,
   *  ♪2 现在只靠 commit 的 alt_audio_url 入库, 没有第二条路。)
   * `plan` = { root_work_id, root_title, style, language, civilization,
   *            work_type, parts_plan:[{title, lyrics, role, sequence_index}] }. */
  globalThis.cssmvRunMultipartCinema = async function (plan) {
    // CSSOS_WAVE_1449 20260628 — 宪法落地: 前端是【纯 TV】。
    // 不再前端逐部 runAll 驱动生成(旧 W1446 = 违宪: 浏览器一重载/关标签/OOM 就断, 剩余部永不出)。
    // 后端 create_work(shell-only)已建好 part 行 + 点火引擎 enqueueMultipartPartsGeneration
    // (三部音频+幻灯帧池+情绪字幕全在 cssOS.service 跑)。前端只做三件事:
    //   ① 进影院  ② 轮询 generation-progress  ③ 哪部 has_audio 就 dispatch cssmv:run-finish 入队播放。
    // 复用现成 finishHandler(@~8735: push 队列 + 首部起播 / 末尾续播)。
    // 浏览器刷新/关标签/OOM 都不影响后端生成; 刷新后重开订阅、续播未播的 ready 部。
    try {
      if (!plan || !Array.isArray(plan.parts_plan) || !plan.parts_plan.length) return;
      var rootId = plan.root_work_id;
      if (!rootId) return;
      var total = plan.parts_plan.length;
      // 1) 进影院(空队列)+ 多部模式 → finishHandler 上线, 用户立刻落地 MV 面板。
      try {
        if (typeof globalThis.openMvPipelinePanel === "function") {
          globalThis.openMvPipelinePanel({
            cinema: true, queue: [], forceNew: true, noAutoRun: true,
            multipart: true, multipartTotal: total,
            personName: plan.root_title || "",
            personMusicStyleHint: plan.style || "",
          });
        }
      } catch (_eOpen) {}
      // CSSOS_WAVE_1451 — 记录本影院的多部 root, 供退出时标记"本会话已退出"(刷新不再自动开)。
      try { if (cinemaSt) cinemaSt._mpRootId = rootId; } catch (_eR) {}
      // 2) 纯订阅: 轮询后端进度, 哪部 has_audio 就入队播放(谁先完先播)。
      //    只需 rootId + total; part id 从后端 generation-progress 取(不依赖 plan 里的 id)。
      var ownSt = cinemaSt;               // 认领本次影院实例, 影院被换/关就停轮询
      var seen = Object.create(null);     // 已入队 part id, 防重
      var stopped = false;
      var firePart = function (wid) {
        if (!wid || seen[wid]) return;
        seen[wid] = true;
        try {
          globalThis.dispatchEvent(new CustomEvent("cssmv:run-finish", { detail: { work_id: String(wid) } }));
        } catch (_eF) {}
      };
      var poll = async function () {
        if (stopped || cinemaSt !== ownSt) return; // 影院已换/关 → 停
        try {
          var r = await fetch("/api/works/" + encodeURIComponent(rootId) + "/generation-progress",
            { credentials: "include" });
          var j = await r.json().catch(function () { return null; });
          if (cinemaSt !== ownSt) return;
          if (j && j.ok && Array.isArray(j.parts)) {
            // 按后端返回顺序入队(已 ORDER BY sequence_index, take1 先于 take2) —— 不在前端重排,
            // 否则会打乱 part1·take1 → part1·take2 → part2… 的播放顺序。
            j.parts.forEach(function (p) {
              if (p && (p.has_audio || p.has_video) && p.id) firePart(p.id); // CSSOS_WAVE_1459 — 音频或视频(叙事片)好了就入队播
            });
            if (j.generating === false) {
              // 所有部 + take2 都出音频 → 标记完成(cinemaSkip 末尾停住不回绕)+ 停轮询。
              try { if (cinemaSt) cinemaSt._allPartsDone = true; } catch (_eD) {}
              stopped = true;
              return;
            }
          }
        } catch (_ePoll) {}
        if (!stopped && cinemaSt === ownSt) {
          ownSt._mpPollTimer = setTimeout(poll, 4000);
        }
      };
      poll(); // 立即一次, 之后每 4s
    } catch (_eAll) {
      try { console.warn("[multipart-cinema] subscribe error", _eAll); } catch (_e) {}
    }
  };

  /* CSSOS_WAVE_1446k — 零成本重播入口: 用已有的多部作品 work_id 队列, 直接进【W1446k 影院
   * 纯播放器】重播, 验证播放期修复(不打断/不回绕重播/底栏 i/N/Next up/切歌回收/零 OOM),
   * 无需重新生成(不烧钱)。opts = { title, total, workIds:[...] }(每部 take1+take2 依序排)。 */
  globalThis.cssmvReplayMultipartCinema = function (opts) {
    opts = opts || {};
    var ids = (opts.workIds || []).filter(Boolean);
    if (!ids.length || typeof globalThis.openMvPipelinePanel !== "function") return;
    globalThis.openMvPipelinePanel({
      cinema: true, queue: ids, forceNew: false,
      multipart: true, multipartTotal: opts.total || ids.length,
      personName: opts.title || "",
    });
    // 重播 = 所有部都已就绪, 不在生成 → 末尾停住不循环。
    try { if (cinemaSt) cinemaSt._allPartsDone = true; } catch (_e) {}
    return true;
  };

  /* CSSOS_PHASE2_MV_WAVE6 20260507 — End-of-MV replay CTAs + style picker + Storm fan-out
   *
   * Three features layered on top of cinema mode:
   *  A. End-of-MV CTAs — 5s overlay shown when <video> finishes. Default
   *     highlight 再来一首; keys Space/S/F/Esc; auto-dismiss to next track.
   *  B. Style picker — 4×2 grid of preset style hints, click reruns the
   *     current seed with styleHint merged into seed.style.
   *  C. Storm mode — fans out 5 sequential fire-and-forget runs (each with
   *     a different style preset). True parallel was deferred — the existing
   *     runAll() pipeline guards against re-entry via state.running and shares
   *     panel-level inputs, so isolating per-run state slices was deemed too
   *     invasive for one wave. Sequential fan-out still gives the user the
   *     "5 versions to pick from" UX; ETA is ~5× a single run rather than 1×.
   */
  const WAVE6_STYLE_PRESETS = [
    { key: "tang",      icon: "🏯", label_zh: "唐风",     hint: "tang dynasty, guzheng, pipa, painterly" },
    { key: "cyber",     icon: "🌃", label_zh: "赛博朋克", hint: "cyberpunk neon, synthwave, neo-tokyo" },
    { key: "lofi",      icon: "🎷", label_zh: "Lo-fi",    hint: "lofi hip-hop, jazz piano, mellow" },
    { key: "rock",      icon: "🎸", label_zh: "摇滚",     hint: "indie rock, electric guitar, punchy drums" },
    { key: "cinematic", icon: "🎬", label_zh: "电影感",   hint: "cinematic orchestral, hans zimmer, dramatic" },
    { key: "jpop",      icon: "🌸", label_zh: "J-Pop",    hint: "j-pop, sparkling synth, anime vibes" },
    { key: "epic",      icon: "🔥", label_zh: "史诗",     hint: "epic orchestral, choir, taiko drums" },
    { key: "ambient",   icon: "🌊", label_zh: "氛围",     hint: "ambient, sparse pads, minimal" },
  ];

  function ensureWave6Styles() {
    if (document.getElementById("cssos-mv-wave6-style")) return;
    const s = document.createElement("style");
    s.id = "cssos-mv-wave6-style";
    s.textContent =
      ".w6-overlay{position:absolute;inset:0;background:rgba(0,0,0,.78);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:5;color:#daffee;padding:24px;}" +
      /* CSSOS_WAVE_110B4 20260510 — person navigator cards. */
      /* CSSOS_WAVE_110E2 20260510 — Jing
       * Person navigator now lives in a BOTTOM STRIP (like normal MV
       * up-next), not a center modal that takes over the screen. The
       * card art + countdown sit at the bottom; the cinema video /
       * portrait stays visible behind so the user keeps the visual
       * context of the MV they just finished. */
      ".w6-person-overlay{justify-content:flex-end !important;padding:0 !important;background:linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.65) 60%, rgba(0,0,0,0) 100%) !important;z-index:50 !important;pointer-events:auto !important;}" +
      /* CSSOS_WAVE_110E3 20260510 — defensive: cards must be clickable
       * regardless of cinema-strip / cinema-loading stacking. */
      ".w6-person-overlay .w6-pp-card,.w6-person-overlay .w6-btn{pointer-events:auto !important;cursor:pointer;position:relative;z-index:51;}" +
      ".w6-person-overlay .w6-countdown{position:absolute;top:24px;right:24px;font-size:32px;}" +
      ".w6-person-overlay .w6-pp-grid-wrap{width:100%;padding:14px 24px 18px;}" +
      ".w6-person-overlay .w6-pp-grid{display:flex;flex-wrap:nowrap;overflow-x:auto;gap:10px;max-width:100%;padding:4px 0;scroll-snap-type:x proximity;-webkit-overflow-scrolling:touch;scrollbar-width:none;}" +
      ".w6-person-overlay .w6-pp-grid::-webkit-scrollbar{display:none;}" +
      ".w6-person-overlay .w6-pp-card{flex:0 0 150px;height:200px;scroll-snap-align:start;}" +
      ".w6-person-overlay .w6-cta-row{padding-bottom:16px;margin-top:0 !important;}" +
      ".w6-person-overlay .w6-hint{padding-bottom:8px;}" +
      ".w6-pp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px;max-width:min(900px,92vw);width:100%;}" +
      ".w6-pp-card{all:unset;cursor:pointer;position:relative;display:flex;flex-direction:column;height:220px;border-radius:12px;overflow:hidden;background:rgba(8,18,14,0.65);border:1px solid rgba(0,245,160,0.25);transition:transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease;}" +
      ".w6-pp-card:hover{transform:translateY(-3px);border-color:rgba(0,245,160,0.7);box-shadow:0 6px 24px rgba(0,245,160,0.22);}" +
      ".w6-pp-cover{flex:1;background-size:cover;background-position:center 28%;background-repeat:no-repeat;background-color:#012019;}" +
      ".w6-pp-cover-fallback{display:flex;align-items:center;justify-content:center;font:800 48px/1 ui-serif,serif;color:rgba(0,245,160,0.55);background:linear-gradient(135deg,#012019,#003a2c);}" +
      ".w6-pp-info{padding:8px 10px 6px;background:linear-gradient(rgba(0,0,0,0) 0%,rgba(0,0,0,0.55) 60%,rgba(0,0,0,0.85) 100%);position:absolute;left:0;right:0;bottom:0;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,0.85);}" +
      ".w6-pp-name{font:700 13.5px/1.2 -apple-system,system-ui,sans-serif;}" +
      ".w6-pp-native{font:500 10.5px/1.2 ui-monospace,monospace;color:rgba(218,255,238,0.78);margin-top:2px;}" +
      ".w6-pp-meta{font:500 10px/1.2 ui-monospace,monospace;color:rgba(0,245,160,0.85);margin-top:3px;letter-spacing:.04em;}" +
      ".w6-pp-tag{position:absolute;top:6px;left:6px;padding:2px 7px;border-radius:999px;font:600 9.5px/1.2 ui-monospace,monospace;background:rgba(0,0,0,0.55);color:#daffee;backdrop-filter:blur(8px);}" +
      ".w6-person-overlay{justify-content:flex-start;padding-top:48px;overflow-y:auto;}" +
      ".w6-cta-row{display:flex;gap:14px;flex-wrap:wrap;justify-content:center;margin-top:18px;}" +
      ".w6-btn{all:unset;cursor:pointer;padding:12px 22px;border-radius:10px;border:1px solid rgba(0,245,160,.35);background:rgba(0,245,160,.08);font:700 14px/1 ui-monospace,monospace;color:#daffee;letter-spacing:.04em;}" +
      ".w6-btn.is-default{background:rgba(0,245,160,.22);border-color:#00f5a0;box-shadow:0 0 22px rgba(0,245,160,.35);}" +
      ".w6-btn:hover{background:rgba(0,245,160,.18);}" +
      ".w6-hint{margin-top:14px;font:500 11px/1.4 ui-monospace,monospace;color:rgba(218,255,238,.55);letter-spacing:.06em;}" +
      ".w6-countdown{font:800 48px/1 ui-monospace,monospace;color:#00f5a0;text-shadow:0 0 24px rgba(0,245,160,.5);margin-bottom:8px;}" +
      ".w6-style-grid{display:grid;grid-template-columns:repeat(4,minmax(120px,1fr));gap:12px;max-width:min(720px,92vw);}" +
      ".w6-style-chip{all:unset;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:6px;padding:16px 8px;border-radius:10px;background:rgba(0,245,160,.08);border:1px solid rgba(0,245,160,.32);font:700 13px/1.2 ui-monospace,monospace;color:#daffee;text-align:center;}" +
      /* CSSOS_WAVE_110E 20260510 — Jing — era-aware chips glow gold to
       * signal "this style fits this person's era better than the
       * generic pool below." */
      ".w6-style-chip.is-era-aware{background:linear-gradient(135deg,rgba(255,215,0,0.15),rgba(255,170,0,0.10));border-color:rgba(255,215,0,0.55);box-shadow:0 0 14px rgba(255,215,0,0.25);}" +
      ".w6-style-chip.is-era-aware:hover{box-shadow:0 0 22px rgba(255,215,0,0.45);}" +
      ".w6-style-chip:hover{background:rgba(0,245,160,.2);transform:translateY(-1px);}" +
      ".w6-style-icon{font-size:28px;line-height:1;}" +
      ".cinema-storm-grid{position:absolute;inset:0;display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,1fr);gap:8px;padding:12px;background:#000;z-index:4;}" +
      ".cinema-storm-cell{position:relative;background:rgba(0,40,30,.7);border:1px solid rgba(0,245,160,.28);border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:14px;color:#daffee;font:600 12px/1.3 ui-monospace,monospace;overflow:hidden;}" +
      ".cinema-storm-cell.is-done{cursor:pointer;border-color:#00f5a0;background:rgba(0,80,55,.85);}" +
      ".cinema-storm-cell.is-done:hover{box-shadow:0 0 18px rgba(0,245,160,.45);}" +
      ".cinema-storm-cell.is-fail{border-color:#ff6464;color:#ffa8a8;}" +
      ".cinema-storm-cell.cinema-storm-info{grid-column:span 1;justify-content:flex-start;text-align:center;background:rgba(0,0,0,.55);}" +
      ".cinema-storm-cell-title{font-weight:800;font-size:14px;margin-bottom:6px;}" +
      ".cinema-storm-cell-status{font-size:11px;color:rgba(218,255,238,.7);}";
    document.head.appendChild(s);
  }

  function w6Esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function clearW6Overlay(stage) {
    if (!stage) return;
    const ex = stage.querySelector(".w6-overlay");
    if (ex && ex.parentNode) ex.parentNode.removeChild(ex);
    if (cinemaSt && cinemaSt._w6KeyHandler) {
      document.removeEventListener("keydown", cinemaSt._w6KeyHandler, true);
      cinemaSt._w6KeyHandler = null;
    }
    if (cinemaSt && cinemaSt._w6Timer) { clearInterval(cinemaSt._w6Timer); cinemaSt._w6Timer = null; }
  }

  /* CSSOS_WAVE_110B4 20260510 — Jing
   * Person-MV end-of-playback navigator. When the cinema is in
   * person-MV mode (cinemaSt.personId set), instead of "再来一首"
   * CTAs we surface the person's CONTEMPORARIES (other-civilization
   * peers from the same era) and LINEAGE (same-civilization
   * teachers/students/successors) as clickable cards. User picks
   * one within the countdown → that person's cinema starts. No
   * pick → fall through to the regular replay overlay so behaviour
   * is preserved when contemporaries data is missing.
   *
   * Wikidata-style multi-language naming will land in 110E. */
  function showEndOfMvCtas(stage) {
    if (!cinemaSt || !stage) { return; }
    ensureWave6Styles();
    clearW6Overlay(stage);
    if (cinemaSt.personId) {
      // Try the person navigator; on failure fall through to the
      // generic CTAs.
      showPersonEndOfMvCtas(stage).catch(function () {
        showGenericEndOfMvCtas(stage);
      });
      return;
    }
    showGenericEndOfMvCtas(stage);
  }

  async function showPersonEndOfMvCtas(stage) {
    if (!cinemaSt || !cinemaSt.personId) throw new Error("no-person");
    let codex = null;
    try {
      const r = await fetch(
        "/api/person-mv/persons/" + encodeURIComponent(cinemaSt.personId) + "/codex",
        { credentials: "same-origin" },
      );
      if (r.ok) {
        const j = await r.json();
        codex = (j && (j.data || j)) || null;
      }
    } catch (_e) {}
    const contemporaries = (codex && Array.isArray(codex.contemporaries)) ? codex.contemporaries : [];
    const lineage = (codex && Array.isArray(codex.lineage)) ? codex.lineage : [];
    if (!contemporaries.length && !lineage.length) {
      // No data → fall back to generic CTAs.
      showGenericEndOfMvCtas(stage);
      return;
    }
    /* Trim each list — TODO 110E: read from panelBehavior.cinema.peer_count.
     * Until then default 4 contemporaries + 4 lineage = 8 cards total. */
    const PEERS_PER_GROUP = 4;
    const COUNTDOWN_SECS = 10;
    const peers = [];
    contemporaries.slice(0, PEERS_PER_GROUP).forEach(function (p) {
      if (p && p.person_id) peers.push({ ...p, _group: "contemporary" });
    });
    lineage.slice(0, PEERS_PER_GROUP).forEach(function (p) {
      if (p && p.person_id) peers.push({ ...p, _group: "lineage" });
    });
    if (!peers.length) { showGenericEndOfMvCtas(stage); return; }

    /* CSSOS_WAVE_110E 20260510 — i18n via tr(). */
    function trI18n(en) {
      try {
        const fn = globalThis.CSSOS_I18N && globalThis.CSSOS_I18N.tr;
        if (typeof fn === "function") {
          const t = fn(en);
          if (typeof t === "string" && t) return t;
        }
      } catch (_e) {}
      return en;
    }
    const isZh = (function () {
      try {
        const loc = (globalThis.CSSOS_I18N && globalThis.CSSOS_I18N.getCurrentLocale && globalThis.CSSOS_I18N.getCurrentLocale()) || "en";
        return /^zh/i.test(String(loc));
      } catch (_e) { return false; }
    })();
    function localizedNm(p) {
      if (isZh) return p.name_zh || p.name_en || p.person_id;
      return p.name_en || p.name_zh || p.person_id;
    }
    function nativeNm(p) {
      const primary = localizedNm(p);
      const alt = isZh ? (p.name_en || "") : (p.name_zh || "");
      return alt && alt !== primary ? alt : "";
    }

    const overlay = document.createElement("div");
    overlay.className = "w6-overlay w6-person-overlay";
    const title = trI18n("This MV finished · pick another person");
    const groupLabel = function (g) {
      if (g === "contemporary") return trI18n("🌐 Contemporaries (other civs)");
      return trI18n("🌳 Same-civilization lineage");
    };
    const cardHtml = peers.map(function (p, i) {
      const portrait = p.portrait_url || "";
      const cover = portrait
        ? '<div class="w6-pp-cover" style="background-image:url(\'' + String(portrait).replace(/'/g, "%27") + '\');"></div>'
        : '<div class="w6-pp-cover w6-pp-cover-fallback">' + w6Esc((localizedNm(p) || "?").charAt(0)) + '</div>';
      return '<button class="w6-pp-card" data-w6-peer="' + w6Esc(p.person_id) + '" data-w6-group="' + p._group + '">' +
        cover +
        '<div class="w6-pp-info">' +
          '<div class="w6-pp-name">' + w6Esc(localizedNm(p)) + '</div>' +
          (nativeNm(p) ? '<div class="w6-pp-native">' + w6Esc(nativeNm(p)) + '</div>' : '') +
          '<div class="w6-pp-meta">' + w6Esc([p.civilization, p.era].filter(Boolean).join(" · ")) + '</div>' +
        '</div>' +
        '<div class="w6-pp-tag">' + groupLabel(p._group) + '</div>' +
      '</button>';
    }).join("");
    /* CSSOS_WAVE_110E2 20260510 — Jing — bottom-strip layout.
     * Cards now occupy a horizontal scrolling strip pinned to the
     * bottom of the cinema, leaving the previous MV's visual
     * context visible above. Countdown floats top-right. */
    overlay.innerHTML =
      '<div class="w6-countdown" data-w6-count>' + COUNTDOWN_SECS + '</div>' +
      '<div class="w6-pp-grid-wrap">' +
        '<div style="font:600 13px/1.3 ui-monospace,monospace;color:rgba(218,255,238,.85);margin-bottom:8px;padding:0 4px;">' + w6Esc(title) + '</div>' +
        '<div class="w6-pp-grid">' + cardHtml + '</div>' +
        '<div class="w6-cta-row">' +
          '<button class="w6-btn" data-w6-act="replay">🔄 ' + trI18n("Play again") + '</button>' +
          '<button class="w6-btn" data-w6-act="exit">← ' + trI18n("Exit") + '</button>' +
        '</div>' +
        '<div class="w6-hint">' + trI18n("Click a card to switch · Esc to exit · timeout = replay") + '</div>' +
      '</div>';
    stage.appendChild(overlay);

    let userInteracted = false;
    let secs = COUNTDOWN_SECS;
    const countEl = overlay.querySelector("[data-w6-count]");
    const start = Date.now();
    cinemaSt._w6Timer = setInterval(function () {
      if (userInteracted) return;
      const elapsed = (Date.now() - start) / 1000;
      const remaining = Math.max(0, COUNTDOWN_SECS - Math.floor(elapsed));
      if (countEl) countEl.textContent = String(remaining);
      if (remaining <= 0) {
        clearW6Overlay(stage);
        wave6ReplayCurrent({ randomStyle: true });
      }
    }, 200);

    overlay.querySelectorAll("[data-w6-peer]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        userInteracted = true;
        const pid = btn.getAttribute("data-w6-peer");
        clearW6Overlay(stage);
        /* CSSOS_WAVE_110E3 20260510 — Jing
         * Card click → directly create a NEW MV for that person,
         * not land on the codex bio page. openCodex receives
         * autoCinemaCreate which fires enterCinemaForPerson(
         * forceNew:true) right after codex render lands. */
        try {
          if (typeof globalThis.openPersonMvCodex === "function") {
            globalThis.openPersonMvCodex(pid, { autoCinemaCreate: true });
            try { exitCinemaMode(); } catch (_e) {}
            return;
          }
        } catch (_e) {}
        // Fallback: dispatch event for any other listener.
        try {
          document.dispatchEvent(new CustomEvent("cssos:open-person-codex", {
            detail: { person_id: pid, autoCinemaCreate: true },
          }));
        } catch (_e) {}
      });
    });
    overlay.querySelectorAll("[data-w6-act]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        userInteracted = true;
        const act = btn.getAttribute("data-w6-act");
        clearW6Overlay(stage);
        if (act === "exit") exitCinemaMode();
        else wave6ReplayCurrent({ randomStyle: true });
      });
    });
    cinemaSt._w6KeyHandler = function (e) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); userInteracted = true; clearW6Overlay(stage); exitCinemaMode(); }
      else if (e.key === " ") { e.preventDefault(); e.stopPropagation(); userInteracted = true; clearW6Overlay(stage); wave6ReplayCurrent({ randomStyle: true }); }
    };
    document.addEventListener("keydown", cinemaSt._w6KeyHandler, true);
  }

  function showGenericEndOfMvCtas(stage) {
    const overlay = document.createElement("div");
    /* CSSOS_WAVE_110E 20260510 — Jing
     * All visible strings now route through CSSOS_I18N.tr() so a
     * Japanese / Korean / Spanish user sees their own language
     * instead of zh/en mix. Defaults preserve original meaning. */
    function i18nTr(en) {
      try {
        var fn = globalThis.CSSOS_I18N && globalThis.CSSOS_I18N.tr;
        if (typeof fn === "function") {
          var t = fn(en);
          if (typeof t === "string" && t) return t;
        }
      } catch (_e) {}
      return en;
    }
    overlay.className = "w6-overlay";
    overlay.innerHTML =
      '<div class="w6-countdown" data-w6-count>5</div>' +
      '<div style="font:600 14px/1.3 ui-monospace,monospace;color:rgba(218,255,238,.85);">' +
        i18nTr("This MV finished") +
      '</div>' +
      '<div class="w6-cta-row">' +
        '<button class="w6-btn is-default" data-w6-act="replay">🔄 ' + i18nTr("Play again") + '</button>' +
        '<button class="w6-btn" data-w6-act="style">🎲 ' + i18nTr("Change style") + '</button>' +
        '<button class="w6-btn" data-w6-act="storm">🔥 ' + i18nTr("Storm mode") + '</button>' +
        '<button class="w6-btn" data-w6-act="exit">← ' + i18nTr("Exit") + '</button>' +
      '</div>' +
      '<div class="w6-hint">' + i18nTr("Space = play again · S = style · F = storm · Esc = exit") + '</div>';
    stage.appendChild(overlay);

    let userInteracted = false;
    let secs = 5;
    const countEl = overlay.querySelector("[data-w6-count]");
    const start = Date.now();
    cinemaSt._w6Timer = setInterval(function () {
      if (userInteracted) return;
      const elapsed = (Date.now() - start) / 1000;
      const remaining = Math.max(0, 5 - Math.floor(elapsed));
      if (countEl) countEl.textContent = String(remaining);
      if (remaining <= 0) {
        clearW6Overlay(stage);
        doW6Action("replay");
      }
    }, 200);

    function doW6Action(act) {
      clearW6Overlay(stage);
      if (act === "replay") {
        wave6ReplayCurrent({ randomStyle: true });
      } else if (act === "style") {
        showStylePicker(stage);
      } else if (act === "storm") {
        /* CSSOS_WAVE_110B3 20260510 — Jing
         * Storm mode is expensive (~$0.50 per session). Gated to
         * Pro+ subscribers only — free users see a paywall toast
         * with a CTA to upgrade. */
        gateStormForPremium();
      } else if (act === "exit") {
        exitCinemaMode();
      }
    }

    overlay.querySelectorAll("[data-w6-act]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        userInteracted = true;
        doW6Action(btn.getAttribute("data-w6-act"));
      });
    });

    cinemaSt._w6KeyHandler = function (e) {
      if (e.key === " ") { userInteracted = true; e.preventDefault(); e.stopPropagation(); doW6Action("replay"); }
      else if (e.key === "s" || e.key === "S") { userInteracted = true; e.preventDefault(); e.stopPropagation(); doW6Action("style"); }
      else if (e.key === "f" || e.key === "F") { userInteracted = true; e.preventDefault(); e.stopPropagation(); doW6Action("storm"); }
      else if (e.key === "Escape") { userInteracted = true; e.preventDefault(); e.stopPropagation(); doW6Action("exit"); }
    };
    document.addEventListener("keydown", cinemaSt._w6KeyHandler, true);

    // Auto-dismiss within 1s of any keypress/click on the page.
    const dismissOnAct = function () {
      if (Date.now() - start < 1000) {
        userInteracted = true;
        clearW6Overlay(stage);
        cinemaSkip(+1);
      }
    };
    setTimeout(function () {
      document.removeEventListener("keydown", dismissOnAct, true);
      document.removeEventListener("click", dismissOnAct, true);
    }, 1000);
    document.addEventListener("keydown", dismissOnAct, true);
    document.addEventListener("click", dismissOnAct, true);
  }

  function pickRandomStyleHint() {
    const i = Math.floor(Math.random() * WAVE6_STYLE_PRESETS.length);
    return WAVE6_STYLE_PRESETS[i];
  }

  function wave6ReplayCurrent(opts) {
    if (!cinemaSt) return;
    opts = opts || {};
    const baseSeed = cinemaSt.seed || {};
    let styleHint = opts.styleHint || (opts.randomStyle ? pickRandomStyleHint().hint : "");
    const newSeed = Object.assign({}, baseSeed, {
      style: styleHint || baseSeed.style || "",
      styleHint: styleHint || null,
    });
    cinemaSt.seed = newSeed;
    cinemaSt.forceNew = true;
    // Clear queue and show hero loading; the existing run-finish listener
    // will push the new work_id and play.
    cinemaSt.queue = [];
    cinemaSt.idx = 0;
    const stage = cinemaSt.stage;
    if (stage) {
      const v = stage.querySelector(".cinema-video");
      if (v) { try { v.pause(); v.removeAttribute("src"); v.load(); } catch (_e) {} }
      const loading = stage.querySelector(".cinema-loading");
      if (loading) loading.hidden = false;
      try { renderCinemaHeroLoading(stage, cinemaSt.person); } catch (_e) {}
      // Show style chip on hero for instant feedback.
      try {
        const chips = stage.querySelector(".cinema-hero-chips");
        if (chips && styleHint) {
          chips.insertAdjacentHTML("beforeend", '<span class="cinema-hero-chip">🎨 ' + w6Esc(styleHint.split(",")[0]) + '</span>');
        }
      } catch (_e) {}
    }
    try {
      if (typeof globalThis.cssmvRunPipeline === "function") {
        globalThis.cssmvRunPipeline({ seed: newSeed, fresh: true });
      }
    } catch (_e) {}
    // CSSOS_WAVE_159b — idempotent, not { once }: capture BOTH Take 1
    // and the Take 2 sibling so the replay also plays both songs.
    if (cinemaSt && cinemaSt._finishHandler) {
      try { globalThis.removeEventListener("cssmv:run-finish", cinemaSt._finishHandler); } catch (_e) {}
      cinemaSt._finishHandler = null;
    }
    const finishHandler = function (ev) {
      try {
        const wid = ev && ev.detail && (ev.detail.work_id || ev.detail.workId);
        if (!wid || !cinemaSt) return;
        if (cinemaSt.queue.indexOf(wid) !== -1) return; // dedup
        const wasEmpty = cinemaSt.queue.length === 0;
        cinemaSt.queue.push(wid);
        if (wasEmpty) {
          cinemaShowFirstWork(wid);
        }
      } catch (_e) {}
    };
    globalThis.addEventListener("cssmv:run-finish", finishHandler);
    if (cinemaSt) cinemaSt._finishHandler = finishHandler;
  }

  /* CSSOS_WAVE_110E 20260510 — Jing
   * Era-aware style picker. When the cinema is in person-MV mode,
   * the picker FIRST surfaces styles drawn from the person's own
   * music_style_hint field (which the LLM populated at seed/adhoc
   * time with era-appropriate genres like "古风史诗 / 编钟与弦乐"
   * for Confucius). The fixed 8-genre pool follows below as a
   * fallback so the user can still pick anything. */
  function buildEraAwareStyles() {
    const personHint = (cinemaSt && cinemaSt.person && (
      cinemaSt.seed && cinemaSt.seed.style ||
      cinemaSt.person.musicStyleHint ||
      ""
    )) || "";
    const hintParts = String(personHint || "")
      .split(/[\/／·,，;；\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!hintParts.length) return [];
    /* Each part becomes a chip with a synthesized icon. We don't
     * have a curated icon-per-genre map for arbitrary LLM output,
     * so use a generic 🎼 musical-score glyph for era-aware chips. */
    return hintParts.slice(0, 5).map((p, i) => ({
      key: "era-" + i + "-" + p.replace(/\s+/g, "_"),
      icon: "🎼",
      label_zh: p,
      hint: p,
      __eraAware: true,
    }));
  }

  function showStylePicker(stage) {
    if (!cinemaSt || !stage) return;
    ensureWave6Styles();
    clearW6Overlay(stage);
    const eraStyles = buildEraAwareStyles();
    const allChips = eraStyles.concat(WAVE6_STYLE_PRESETS);
    const overlay = document.createElement("div");
    overlay.className = "w6-overlay";
    function tr(en) {
      try {
        const fn = globalThis.CSSOS_I18N && globalThis.CSSOS_I18N.tr;
        if (typeof fn === "function") {
          const t = fn(en);
          if (typeof t === "string" && t) return t;
        }
      } catch (_e) {}
      return en;
    }
    const headerLabel = eraStyles.length
      ? tr("🎲 Pick a style · era-aware first")
      : tr("🎲 Pick a style");
    overlay.innerHTML =
      '<div style="font:800 22px/1.2 ui-monospace,monospace;color:#daffee;margin-bottom:18px;">' + headerLabel + '</div>' +
      '<div class="w6-style-grid">' +
        allChips.map(function (p) {
          return '<button class="w6-style-chip' + (p.__eraAware ? ' is-era-aware' : '') + '" data-w6-style="' + w6Esc(p.key) + '">' +
            '<span class="w6-style-icon">' + p.icon + '</span>' +
            '<span>' + w6Esc(p.label_zh) + '</span>' +
          '</button>';
        }).join("") +
      '</div>' +
      '<div class="w6-hint" style="margin-top:18px;">Esc ' + tr("back") + '</div>';
    stage.appendChild(overlay);
    overlay.querySelectorAll("[data-w6-style]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const k = btn.getAttribute("data-w6-style");
        const preset = allChips.find(function (p) { return p.key === k; });
        clearW6Overlay(stage);
        if (preset) wave6ReplayCurrent({ styleHint: preset.hint });
      });
    });
    cinemaSt._w6KeyHandler = function (e) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); clearW6Overlay(stage); cinemaSkip(+1); }
    };
    document.addEventListener("keydown", cinemaSt._w6KeyHandler, true);
  }

  /* CSSOS_WAVE_110B3 20260510 — Jing
   * Pro+ gate for Storm Mode. Each storm session costs ~$0.50 in
   * music-engine spend (5 × Suno @ $0.08 + 5 × Lyrics LLM @ $0.02).
   * Free / trial users see a one-line toast that opens the premium
   * modal so they can upgrade. Caches the result for 30s so the
   * end-of-MV overlay doesn't roundtrip every time. */
  let _stormPremiumCache = { at: 0, isPremium: false };
  async function gateStormForPremium() {
    const now = Date.now();
    let isPremium = _stormPremiumCache.isPremium;
    if (now - _stormPremiumCache.at > 30000) {
      try {
        const r = await fetch("/api/premium/status", { credentials: "include" });
        if (r.ok) {
          const j = await r.json().catch(function () { return null; });
          isPremium = !!(j && j.ok && j.data && j.data.is_premium);
        }
      } catch (_e) { /* network blip → assume not premium so we don't expose feature */ }
      _stormPremiumCache = { at: now, isPremium: isPremium };
    }
    if (!isPremium) {
      try {
        if (typeof globalThis.showToast === "function") {
          globalThis.showToast(
            "🔥 Storm mode is a Pro+ feature · ~$0.50 per session / 风暴模式仅限 Pro+ · 单次约 $0.50"
          );
        }
        if (typeof globalThis.openPremiumModal === "function") {
          globalThis.openPremiumModal();
        } else {
          location.hash = "#premium";
        }
      } catch (_e) {}
      return;
    }
    enterStormMode();
  }

  /* Storm mode — fan-out 5 runs with different style presets.
   * Sequential fire-and-forget through the existing pipeline (state.running
   * gates re-entry, so we serialize). Each completed run is captured via the
   * canonical cssmv:run-finish event and rendered in its grid cell. */
  function enterStormMode() {
    if (!cinemaSt) return;
    ensureWave6Styles();
    const stage = cinemaSt.stage;
    if (!stage) return;
    clearW6Overlay(stage);
    // Drop existing queue.
    const v = stage.querySelector(".cinema-video");
    if (v) { try { v.pause(); v.removeAttribute("src"); v.load(); } catch (_e) {} }
    cinemaSt.queue = [];
    cinemaSt.idx = 0;
    // Pick 5 unique random presets.
    const pool = WAVE6_STYLE_PRESETS.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    const picks = pool.slice(0, 5);
    // Build grid (3 cols × 2 rows; cell #6 = info/hint).
    let grid = stage.querySelector(".cinema-storm-grid");
    if (grid && grid.parentNode) grid.parentNode.removeChild(grid);
    grid = document.createElement("div");
    grid.className = "cinema-storm-grid";
    grid.innerHTML =
      picks.map(function (p, i) {
        return '<div class="cinema-storm-cell" data-storm-cell="' + i + '">' +
          '<div class="cinema-storm-cell-title">' + p.icon + ' ' + w6Esc(p.label_zh) + '</div>' +
          '<div class="cinema-storm-cell-status" data-storm-status>排队中…</div>' +
        '</div>';
      }).join("") +
      '<div class="cinema-storm-cell cinema-storm-info">' +
        '<div class="cinema-storm-cell-title">🔥 风暴模式</div>' +
        '<div class="cinema-storm-cell-status">5 个版本顺序生成中<br>完成后点击任意版本播放<br><br>Esc 取消风暴</div>' +
      '</div>';
    stage.appendChild(grid);
    // Hide hero loading if visible.
    const loading = stage.querySelector(".cinema-loading");
    if (loading) loading.hidden = true;

    const stormState = {
      picks: picks,
      results: new Array(5).fill(null), // { wid, status: 'pending'|'running'|'done'|'fail' }
      currentIdx: -1,
      cancelled: false,
      runFinishHandler: null,
    };
    cinemaSt._storm = stormState;

    function setCellStatus(i, text, klass) {
      const cell = grid.querySelector('[data-storm-cell="' + i + '"]');
      if (!cell) return;
      const st = cell.querySelector("[data-storm-status]");
      if (st) st.innerHTML = text;
      if (klass) cell.classList.add(klass);
    }

    function runNext() {
      if (stormState.cancelled) return;
      stormState.currentIdx += 1;
      if (stormState.currentIdx >= stormState.picks.length) {
        // All done.
        return;
      }
      const i = stormState.currentIdx;
      const preset = stormState.picks[i];
      setCellStatus(i, "生成中…");
      const seed = Object.assign({}, cinemaSt.seed || {}, { style: preset.hint, styleHint: preset.hint });
      const handler = function (ev) {
        if (stormState.cancelled) return;
        const wid = ev && ev.detail && (ev.detail.work_id || ev.detail.workId);
        if (wid) {
          stormState.results[i] = { wid: wid, status: "done" };
          setCellStatus(i, "✓ 完成 · 点击播放", "is-done");
          const cell = grid.querySelector('[data-storm-cell="' + i + '"]');
          if (cell) {
            cell.addEventListener("click", function () {
              if (stormState.cancelled) return;
              // Tear down storm grid; play this work in cinema.
              tearDownStorm();
              cinemaSt.queue = [wid];
              cinemaSt.idx = 0;
              cinemaPlayCurrent();
            });
            // Try to fetch cover for thumbnail.
            try {
              __fetchWorkPublic(wid).then(function (w) {
                if (!w) return;
                const img = w.cover_image || w.preview_image_url || w.poster_url;
                if (img) cell.style.background = "linear-gradient(rgba(0,80,55,.6),rgba(0,80,55,.6)), url('" + String(img).replace(/'/g, "%27") + "') center/cover";
              });
            } catch (_e) {}
          }
        } else {
          stormState.results[i] = { wid: null, status: "fail" };
          setCellStatus(i, "✗ 失败", "is-fail");
        }
        runNext();
      };
      stormState.runFinishHandler = handler;
      globalThis.addEventListener("cssmv:run-finish", handler, { once: true });
      try {
        if (typeof globalThis.cssmvRunPipeline === "function") {
          globalThis.cssmvRunPipeline({ seed: seed, fresh: true });
        }
      } catch (_e) {
        setCellStatus(i, "✗ 启动失败", "is-fail");
        runNext();
      }
    }

    function tearDownStorm() {
      stormState.cancelled = true;
      if (stormState.runFinishHandler) {
        try { globalThis.removeEventListener("cssmv:run-finish", stormState.runFinishHandler); } catch (_e) {}
      }
      const g = stage.querySelector(".cinema-storm-grid");
      if (g && g.parentNode) g.parentNode.removeChild(g);
      if (cinemaSt) cinemaSt._storm = null;
      if (cinemaSt && cinemaSt._stormKeyHandler) {
        document.removeEventListener("keydown", cinemaSt._stormKeyHandler, true);
        cinemaSt._stormKeyHandler = null;
      }
    }

    cinemaSt._stormKeyHandler = function (e) {
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation();
        tearDownStorm();
        // Fall back to hero loading if no queue.
        if (cinemaSt && cinemaSt.queue.length) cinemaPlayCurrent();
        else if (cinemaSt) renderCinemaHeroLoading(stage, cinemaSt.person);
      }
    };
    document.addEventListener("keydown", cinemaSt._stormKeyHandler, true);

    runNext();
  }

  // Expose for tests / external callers.
  globalThis.cssmvWave6 = {
    presets: WAVE6_STYLE_PRESETS,
    showEndOfMvCtas: showEndOfMvCtas,
    showStylePicker: showStylePicker,
    enterStormMode: enterStormMode,
    replayCurrent: wave6ReplayCurrent,
  };

  // Listen for engine-selection changes (fired by the advanced-settings panel
  // when a user picks a different engine). Refreshes the badge column so the
  // user sees the new engine immediately.
  globalThis.addEventListener("cssmv:engine-selection-changed", function () {
    refreshStageBadges();
  });
  // CSSOS_PHASE2_MV_TIER_LABEL 20260419 — refresh the cost label whenever
  // the user picks a different tier or when the /api/mv/tiers catalog
  // finishes loading for the first time.
  globalThis.addEventListener("cssmv:tier-changed", refreshTierCostLabel);
  globalThis.addEventListener("cssmv:tiers-ready", refreshTierCostLabel);
})();
