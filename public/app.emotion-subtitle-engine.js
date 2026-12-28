/* CSSOS_WAVE_442 20260525 — Jing「情绪字幕引擎」
 *
 * Bridges the subtitle JSON (熟字幕, from WAVE_440/441) to the two
 * existing karaoke/subtitle systems:
 *
 *   1. watchKaraokeTimelineCache.data  — LINE-level cues
 *      [{start_s, end_s, text, emotion, words:[{text,start_s,end_s,emotion,emphasis}]}]
 *      Consumed by renderWatchKaraokeOverlayModule() in app.watch-ui.js.
 *      Drives prev/current/next line display + per-word span generation.
 *
 *   2. globalThis.cssosKaraokeWords    — WORD/CHAR-level array
 *      [{text, t_start, t_end, emotion, weight}]  (t_* in SECONDS)
 *      Consumed by app.karaoke-active-word.js.
 *      Drives the .cssmv-word-hot cursor + emotion glow palette.
 *
 * When subtitle JSON is not yet generated (new work, Python service down,
 * etc.) → falls back to the existing Whisper timeline from track.timeline
 * so the karaoke line display still works (just without emotion data).
 *
 * Public API:
 *   globalThis.cssosEmotionSubtitle.load(track, take)
 *     Async. Fetches subtitle JSON for track.lang at the given take,
 *     populates both caches, triggers renderWatchKaraokeOverlayModule().
 *
 *   globalThis.cssosEmotionSubtitle.reset()
 *     Clear cached data (call on work change).
 */
(function () {
  "use strict";

  // ── Emotion name mapping ──────────────────────────────────────────────────
  // subtitle JSON emotions → CSS karaoke emotion palette classes
  var EMO_MAP = {
    joy:        "joy",
    melancholy: "calm",
    intense:    "ignite",
    tender:     "intimate",
    ecstatic:   "ignite",
    longing:    "resolve",
    triumphant: "ignite",
    haunting:   "grief",
    serene:     "calm",
    grief:      "grief",
    rage:       "ignite",
    hope:       "resolve",
    neutral:    "",
    calm:       "calm",
    intimate:   "intimate",
    ignite:     "ignite",
    resolve:    "resolve",
  };

  function mapEmotion(raw) {
    if (!raw) return "";
    return EMO_MAP[String(raw).toLowerCase().trim()] || "";
  }

  // emotion_intensity 0–1 → karaoke weight 1–5
  function intensityToWeight(intensity) {
    var n = Number(intensity) || 0;
    if (n >= 0.90) return 5;
    if (n >= 0.75) return 4;
    if (n >= 0.58) return 3;
    if (n >= 0.38) return 2;
    return 1;
  }

  // ── Cache ─────────────────────────────────────────────────────────────────
  // Key: subtitle JSON URL. Value: parsed JSON or null (failed).
  var _cache = new Map();   // url → parsed SubtitleJson
  var _fetching = new Map();// url → Promise<SubtitleJson|null>

  function fetchSubtitleJson(url) {
    if (_cache.has(url)) return Promise.resolve(_cache.get(url));
    if (_fetching.has(url)) return _fetching.get(url);
    var p = fetch(url + "?t=" + Date.now())
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        _cache.set(url, data);
        _fetching.delete(url);
        return data;
      })
      .catch(function () {
        _fetching.delete(url);
        return null;
      });
    _fetching.set(url, p);
    return p;
  }

  /* CSSOS_WAVE_2547 20261228 — Jing:「片头/片尾/间奏/无歌声/无字幕的段落, 传统字幕显示的音符,
   * 请使用随机音符/随机颜色。」
   * 每段一簇 3–6 个: 字形逐个随机(相邻不重样), 颜色逐个随机(色相错开, 保证一眼看出是不同颜色)。
   * 颜色由渲染器写成 --note-c, style.watch.css 的 .is-note 上色 —— 以前是灰的, 因为
   * W708 那条 .is-adlib 灰白 !important 把情绪色全压掉了。 */
  var NOTE_GLYPHS = ["♪", "♫", "♬", "♩", "🎵", "🎶"];
  function makeMusicCue(ms, me, emotion) {
    var span = Math.max(0.001, me - ms);
    var count = Math.min(6, Math.max(3, Math.round(span / 2)));
    var hue0 = Math.random() * 360, last = -1, words = [];
    for (var i = 0; i < count; i++) {
      var g;
      do { g = Math.floor(Math.random() * NOTE_GLYPHS.length); } while (g === last);
      last = g;
      var hue = Math.round(hue0 + (i * 360) / count + (Math.random() - 0.5) * 24 + 360) % 360;
      words.push({
        text: NOTE_GLYPHS[g],
        start_s: ms + span * 0.5 * (i / count),   // 前半段依次点亮
        end_s: me,                                // 全段留存 → 同时可见
        emotion: "", emphasis: 0.5, adlib: true,
        note_color: "hsl(" + hue + ",95%,68%)",
      });
    }
    return { start_s: ms, end_s: me, text: "[Music...]", emotion: emotion || "", words: words,
             _hasRealTiming: ms > 0 || me > 0, _cooked: true };
  }

  /* W2547 — 字幕文件没标出来的无歌声空档也要有音符。实测 60 份: 片尾几乎全没标,
   * 中段 9–32s 的空档有 10 份, 都会一直停在上一句歌词上。
   * 短于 MIN 的是换气, 照旧停在上一句(W711)。只补真时间轴: 占位假时间补了会让渲染器
   * 误以为是熟字幕。songEnd 取音量曲线长度; 没有就给 30s, 之后画面会停在音符上。 */
  function fillMusicGaps(cues, songEnd) {
    if (!cues || !cues.length || !cues.some(function (c) { return c._cooked || c._hasRealTiming; })) return cues;
    var MIN = 3, out = [], at = 0;
    cues.slice().sort(function (a, b) { return a.start_s - b.start_s; }).forEach(function (c) {
      if (c.start_s - at >= MIN) out.push(makeMusicCue(at, c.start_s - 0.05, c.emotion));
      out.push(c);
      at = Math.max(at, Number(c.end_s) || 0);
    });
    var end = songEnd > 0 ? songEnd : at + 30;
    if (end - at >= MIN) out.push(makeMusicCue(at + 0.05, end, cues[cues.length - 1].emotion));
    return out;
  }

  // ── Convert subtitle JSON → karaoke cues array ────────────────────────────
  // Output format for watchKaraokeTimelineCache.data:
  //   [{start_s, end_s, text, emotion, words:[{text,start_s,end_s,emotion,emphasis}]}]
  function subtitleJsonToCues(subtitleJson, lang) {
    if (!subtitleJson || !Array.isArray(subtitleJson.languages)) return null;
    // CSSOS_WAVE_721 — 内容联动 emoji: 字幕 JSON 顶层 theme_emoji = 本曲内容相关 emoji 池(后端 AI 生成)。
    // 设为全局, emotion-fx 的 confetti/器乐 emoji 用它替代千篇一律的花。无则回退默认。
    try {
      if (Array.isArray(subtitleJson.theme_emoji) && subtitleJson.theme_emoji.length) {
        globalThis.cssosWorkThemeEmoji = subtitleJson.theme_emoji.slice(0, 24);
      }
    } catch (_e) {}
    // CSSOS_WAVE_724 — 整曲音量包络(顶层 vol_curve)→ 全局, 供器乐段 emoji"音量大→多"。
    try {
      var _vc = subtitleJson.vol_curve;
      if (_vc && Array.isArray(_vc.values) && _vc.values.length && _vc.step_ms > 0) {
        globalThis.cssosSongVolumeCurve = _vc;
      } else {
        globalThis.cssosSongVolumeCurve = null;
      }
    } catch (_e) {}
    /* CSSOS_WAVE_1961 20260825 — Jing:「一首歌一个作品可以有多种语言/字幕/声线/画面,
     * 但一定要一致。中文版音乐必须显示中文版歌词, 不能显示为其他语言歌词。」
     *
     * 原 W641 在 lang 对不上时会退到 zh → en → languages[0]。那条兜底的动机是
     *「保证有字幕可显示」, 代价却是【拿另一种语言顶上】—— 只要某作品字幕 JSON 的
     * 第一条恰好是 ja, 中文音频就会配上日文字幕。这正是 Jing 看到的「中文歌配日文字幕」。
     *
     * 新规矩: 严格按当前在播轨的 lang 取;取不到就返回 null(不显示)。
     * 宁可空白, 绝不错配 —— 错的语言比没有字幕更糟。
     * 唯一保留的宽松是【同语族标签归一】(zh-CN/zh-Hans → zh, en-US → en),
     * 那不是换语言, 只是同一种语言的不同写法。 */
    var _norm = function (x) {
      var v = String(x || "").toLowerCase().replace("_", "-");
      var base = v.split("-")[0];
      return base || v;
    };
    var _want = _norm(lang);
    /* CSSOS_WAVE_1965 20260825 — 占位符标签兼容(不放松 W1961 的严格匹配)。
     *
     * 历史字幕 JSON 里有一批标签是 "orig" / "auto" / 空 —— 那是【单轨作品伪轨的占位符】,
     * 不是语言(生成侧本波已改为写真语言, 但存量文件仍是占位符)。
     * 实测: 李清照·寻寻觅觅 字幕内容 53 行全中文、完全正确, 却因标签是 "orig" 被严格匹配
     * 挡掉, 整首哑掉 —— 这是【假阴性】, 不是 Jing 要防的「拿别的语言顶替」。
     *
     * 放行判据必须同时满足两条, 缺一不可:
     *   ① 该条目标签是占位符, 且【全文件只有这一条】—— 没有第二种语言可选, 谈不上"顶替";
     *   ② 正文字形与请求语言【实测一致】(汉字→zh / 假名→ja / 谚文→ko / 其余→拉丁系)。
     * 两条都过, 才认为"这就是本作品自己那条轨, 只是没贴标签"。
     * 任何一条不过 → 仍旧返回 null, 宁可空白。 */
    var langEntry = subtitleJson.languages.find(function (l) { return l.lang === lang; })
      || (_want ? subtitleJson.languages.find(function (l) { return _norm(l.lang) === _want; }) : null)
      || null;
    if (!langEntry && subtitleJson.languages.length === 1) {
      var _only = subtitleJson.languages[0];
      var _tag = String(_only && _only.lang || "").toLowerCase();
      if (_tag === "" || _tag === "orig" || _tag === "auto" || _tag === "und") {
        var _txt = "";
        try {
          (_only.sections || []).slice(0, 6).forEach(function (sec) {
            (sec.lines || []).slice(0, 8).forEach(function (ln) { _txt += " " + String(ln && ln.text || ""); });
          });
        } catch (_e) {}
        var _script = /[\uAC00-\uD7AF]/.test(_txt) ? "ko"
                    : /[\u3040-\u30FF]/.test(_txt) ? "ja"
                    : /[\u4E00-\u9FFF]/.test(_txt) ? "zh"
                    : /[A-Za-z]/.test(_txt)          ? "latin" : "";
        var _ok = (_script === _want) || (_script === "latin" && _want && "zh ja ko".indexOf(_want) < 0);
        if (_ok) {
          langEntry = _only;
          try { console.info("[emo-sub] 占位标签 \"" + _tag + "\" 且字形实测为 " + _script + " → 认作本作品自己的 " + _want + " 轨"); } catch (_e2) {}
        }
      }
    }
    if (!langEntry) {
      try {
        console.warn("[emo-sub] 无 " + lang + " 字幕, 按 W1961 不显示(绝不用别的语言顶替)。可用: "
          + subtitleJson.languages.map(function (l) { return l.lang; }).join(","));
      } catch (_e) {}
      return null;
    }
    if (!langEntry || !Array.isArray(langEntry.sections)) return null;

    var cues = [];
    langEntry.sections.forEach(function (section) {
      var sectionEmo = mapEmotion(section.emotion);
      if (!Array.isArray(section.lines)) return;
      section.lines.forEach(function (line) {
        if (!line.text || !line.text.trim()) return;
        // CSSOS_WAVE_644 — 跳过段落结构标签行(【主歌一 Verse 1】/[Chorus]/[Verse]/[Bridge] 等)。
        // 这些是"生歌词"的结构标记, 不是演唱内容, 绝不该进情绪字幕。任何【整行被 [] 或 【】包裹】
        // 的行一律视为标签丢弃(真实演唱句不会整句被括号包住)。
        var _lt = line.text.trim();
        // CSSOS_WAVE_731p 20260612 — Jing「前奏/间奏/尾声没有 emoji」根因: tag=music 的间奏段
        // 那行文本是 [Music...], 正好被下面"整行被[]包裹=结构标签"的过滤丢掉 → 间奏段从不生成
        // cue → 前端 _isMusicCue 永远 false → 器乐段 emoji 不触发。修: 在过滤【之前】截住间奏行,
        // 发一条【全 adlib 的 music cue】(文本 [Music...]), 让 cssosMusicGapPulse 跟着音量飘 emoji。
        var _secTag = String(section.tag || "").toLowerCase();
        var _bracketOnly = /^[\[【][^\]】]*[\]】]$/.test(_lt);
        // CSSOS_WAVE_745 — Jing「我喜欢这个小音符♪, 前奏/间奏/尾声就用它当歌词」: 整行只是
        // [Intro]/[Interlude]/[Outro]/[前奏]… 等器乐段标签(无唱词)也发 ♪ music cue。仅 bracket-only
        // 行触发(真唱的 intro 有词 → 不是 bracket-only → 不受影响)。
        var _instrKw = /(music|intro|outro|interlude|instrumental|前奏|间奏|尾奏|尾声|序曲|过门)/i;
        var _isMusicLine = _secTag === "music"
          || /^\[?\s*music\b/i.test(_lt) || _lt === "[Music...]"
          || (_bracketOnly && (_instrKw.test(_lt) || _instrKw.test(_secTag)));
        if (_isMusicLine) {
          var _ms = Number(line.t_start || 0) / 1000;
          var _me = Number(line.t_end || 0) / 1000;
          if (!(_me > _ms)) _me = _ms + 4;
          // CSSOS_WAVE_1109 — Jing「前奏/间奏/尾声那个小音符太孤单太小, 几乎看不见」: 换成一簇【各不
          // 相同 + 随机色】的音符。不同字形(♪♫♬♩🎵🎶)+ 循环 6 情绪色(各有独立 kara-c-* 颜色)+ 每段
          // 随机错位起点 → 段段不一样; 前半段依次淡入、全段留存 → 同时可见、更醒目。仍全 adlib(器乐
          // emoji cssosMusicGapPulse 照常)。用户仍可在 ✎微调里往里加真正的拟声词。
          cues.push(makeMusicCue(_ms, _me, sectionEmo));
          return;
        }
        if (/^[\[【][^\]】]*[\]】]$/.test(_lt)) return;
        // CSSOS_WAVE_688 — 同样丢弃漏网的 markdown 结构标记行: # 标题行(# The Holy City)、
        // 整行加粗的段落名(**PHO SI-ÔN** / **Đoạn Một** / **Final Chorus**)。真实演唱句不会
        // 整句被 ** 包住, 也不会以 # 开头 → 安全过滤。
        if (/^#{1,6}\s/.test(_lt) || /^[*_]{2}[^*_].*[*_]{2}$/.test(_lt)) return;
        var lineT0 = Number(line.t_start || 0) / 1000; // ms → s
        var lineT1 = Number(line.t_end || 0) / 1000;

        // Build per-char/word array for this line
        var words = [];
        if (Array.isArray(line.tokens) && line.tokens.length) {
          line.tokens.forEach(function (tok) {
            if (!tok.char && !tok.text) return;
            var charText = String(tok.char || tok.text || "");
            var t0 = Number(tok.t_start || 0) / 1000;
            var t1 = Number(tok.t_end || 0) / 1000;
            var emo = mapEmotion(tok.emotion) || sectionEmo;
            var emph = Number(tok.emotion_intensity || 0);
            words.push({
              text:    charText,
              start_s: t0,
              end_s:   t1,
              emotion: emo,
              emphasis: emph,
              pitch:   Number(tok.pitch_hz || 0),   // CSSOS_WAVE_671 ③ 音高旋律线: 透传逐字音高
              adlib:   !!(tok.adlib || line.adlib),  // CSSOS_WAVE_679 — Suno 即兴拟声(呀咦哟), 前端可特殊呈现
            });
          });
        }

        // Check if timing is meaningful (Phase 1 placeholder = all zeros)
        var hasTiming = lineT0 > 0 || lineT1 > 0 ||
          words.some(function (w) { return w.start_s > 0 || w.end_s > 0; });

        var cueEnd = lineT1 > lineT0 ? lineT1 : lineT0 + 3.5;

        // CSSOS_WAVE_648 — 字级(token)时间戳是【占位假数据】(整行所有字都 0.0→0.3s, 见 take1
        // 实测), 不能拿来做逐字咬字 —— 否则 active-word 永远卡在第一个字。检测: 若 token 时间
        // 没有【落在本行 [lineT0,lineT1] 窗口内】(占位的都贴在 0 附近), 判定为假 → 在行内把字
        // 【按字数均匀重分布】到 [lineT0,cueEnd], 但【保留每字的 emotion/emphasis】(招牌情绪)。
        // 行级时间是真的(由上层 forced-align 行对齐), 字级先匀速顶着, 待 B(whisperX)给真字级时间。
        var tokenTimingReal = words.length > 1 &&
          words[words.length - 1].start_s > words[0].start_s + 0.05 &&
          words[0].start_s >= lineT0 - 1;
        if (words.length && !tokenTimingReal) {
          var _span = Math.max(0.4, cueEnd - lineT0);
          var _step = _span / words.length;
          words = words.map(function (w, i) {
            return {
              text:     w.text,
              start_s:  Number((lineT0 + i * _step).toFixed(3)),
              end_s:    Number((lineT0 + (i + 1) * _step).toFixed(3)),
              emotion:  w.emotion,
              emphasis: w.emphasis,
              pitch:    w.pitch,
            };
          });
        }

        cues.push({
          start_s: lineT0,
          end_s:   cueEnd, // 3.5s default if no timing
          text:    line.text.trim(),
          emotion: sectionEmo,
          words:   words.length ? words : undefined,
          _hasRealTiming: hasTiming,
          // CSSOS_WAVE_688 — 熟歌词标记: 来自 subtitle-take.json(whisperX 真对齐)→ 渲染器
          // 据此 1:1 直用时间戳, 不做线性拉伸(见 app.watch-ui.js timelineIsCooked)。
          _cooked: true,
        });
      });
    });

    // W1745 — Jing「每句最后一个拖腔字显示长一些, 直到下一句」: 把每句最后一个字(及句尾)的 end
    //   延到下一句开始(留 80ms 缝), 让持续尾音的字幕不早退。跨长间奏封顶 MAX_HOLD 秒(免得一个字亮穿
    //   整段间奏); 只延长不缩短; 下一句已重叠则不动; 末句延一个上限。逐字 onset(start)不变, 只动 end。
    (function extendHeldTails() {
      var GAP = 0.08, MAX_HOLD = 6;
      for (var ci = 0; ci < cues.length; ci++) {
        var cu = cues[ci];
        if (!cu) continue;
        var lw = (cu.words && cu.words.length) ? cu.words[cu.words.length - 1] : null;
        var naturalEnd = lw ? Number(lw.end_s) : Number(cu.end_s);
        if (!(naturalEnd >= 0)) continue;
        var nextStart = (ci + 1 < cues.length) ? Number(cues[ci + 1].start_s) : null;
        var target = naturalEnd;
        if (nextStart != null && nextStart > naturalEnd) target = Math.min(nextStart - GAP, naturalEnd + MAX_HOLD);
        else if (nextStart == null) target = naturalEnd + MAX_HOLD;   // 末句: 延一个上限
        if (target > naturalEnd) {
          if (lw) lw.end_s = Number(target.toFixed(3));
          if (Number(cu.end_s) < target) cu.end_s = Number(target.toFixed(3));
        }
      }
    })();

    var _vc = subtitleJson.vol_curve;
    var _songEnd = _vc && Array.isArray(_vc.values) ? _vc.values.length * Number(_vc.step_ms || 0) / 1000 : 0;
    return cues.length ? fillMusicGaps(cues, _songEnd) : null;
  }

  // ── Convert subtitle JSON → cssosKaraokeWords flat array ─────────────────
  // Output: [{text, t_start (s), t_end (s), emotion, weight}]
  function subtitleJsonToWordArray(subtitleJson, lang) {
    if (!subtitleJson || !Array.isArray(subtitleJson.languages)) return null;
    var langEntry = subtitleJson.languages.find(function (l) { return l.lang === lang; });
    if (!langEntry || !Array.isArray(langEntry.sections)) return null;

    var words = [];
    langEntry.sections.forEach(function (section) {
      var sectionEmo = mapEmotion(section.emotion);
      if (!Array.isArray(section.lines)) return;
      section.lines.forEach(function (line) {
        if (!Array.isArray(line.tokens)) return;
        line.tokens.forEach(function (tok) {
          var charText = String(tok.char || tok.text || "").trim();
          if (!charText) return;
          words.push({
            text:    charText,
            t_start: Number(tok.t_start || 0) / 1000,  // ms → s
            t_end:   Number(tok.t_end   || 0) / 1000,
            emotion: mapEmotion(tok.emotion) || sectionEmo,
            weight:  intensityToWeight(tok.emotion_intensity),
          });
        });
      });
    });

    return words.length ? words : null;
  }

  // ── Whisper timeline fallback ─────────────────────────────────────────────
  // When no subtitle JSON is available, convert the raw Whisper word array
  // (from track.timeline = [{word, start, end}]) to proper cue format.
  // Previously the pill fed these directly, but {word,start,end} ≠ {text,start_s,end_s}.
  function whisperToCues(timeline) {
    if (!Array.isArray(timeline) || !timeline.length) return null;
    // Each Whisper token = one cue (single-word lines for now).
    // Better: group into lines of ~8-12 words.
    var lines = [];
    var lineWords = [];
    var lineStart = 0;

    timeline.forEach(function (tok, i) {
      var word = String(tok.word || tok.text || "").trim();
      if (!word) return;
      var t0 = Number(tok.start || tok.t_start || 0);
      var t1 = Number(tok.end   || tok.t_end   || t0 + 0.3);
      if (!lineWords.length) lineStart = t0;
      lineWords.push({ text: word, start_s: t0, end_s: t1, emotion: "", emphasis: 0.3 });

      var isLast = (i === timeline.length - 1);
      var lineFull = lineWords.length >= 10;
      var isPunctEnd = /[.!?。！？,，;；]$/.test(word);

      if (lineFull || isPunctEnd || isLast) {
        lines.push({
          start_s: lineStart,
          end_s: t1,
          text: lineWords.map(function (w) { return w.text; }).join(" "),
          emotion: "",
          words: lineWords.slice(),
          _cooked: true, // CSSOS_WAVE_688 — whisper 词时间也是绝对真时间, 1:1 不拉伸
        });
        lineWords = [];
      }
    });
    return lines.length ? lines : null;
  }

  // ── Feed caches + trigger re-render ──────────────────────────────────────
  function applyToKaraoke(cues, wordArray) {
    // Feed LINE-level cues
    // CSSOS_WAVE_642 — 根因: applyToKaraoke 跑在 watch-ui 懒创建 watchKaraokeTimelineCache 之前时,
    // 旧守卫 `&& globalThis.watchKaraokeTimelineCache` 为假 → cues 被静默丢弃(cache.data 永远 undefined)。
    // 改为【缺则自建】, 保证情绪字幕数据无论时机先后都落进缓存, 渲染器一定有米下锅。
    if (cues) {
      if (!globalThis.watchKaraokeTimelineCache || typeof globalThis.watchKaraokeTimelineCache !== "object") {
        globalThis.watchKaraokeTimelineCache = {};
      }
      globalThis.watchKaraokeTimelineCache.data = cues;
      globalThis.watchKaraokeTimelineCache.pending = false;
      globalThis.watchKaraokeTimelineCache.error = "";
      // CSSOS_WAVE_1108 — 给缓存打上【它属于哪部作品】的戳, 供切歌即清 + 防串台判定使用。
      globalThis.watchKaraokeTimelineCache.workId = _offsetWorkId || "";
    }
    // Feed WORD/CHAR-level array
    if (wordArray) {
      globalThis.cssosKaraokeWords = wordArray;
      // Hand off to karaoke-active-word module if present
      if (typeof globalThis.cssosKaraokeWord?.setWordTimings === "function") {
        globalThis.cssosKaraokeWord.setWordTimings(wordArray);
      }
    }
    // Trigger re-render
    try {
      if (typeof globalThis.renderWatchKaraokeOverlayModule === "function") {
        globalThis.renderWatchKaraokeOverlayModule();
      }
    } catch (_e) {}
  }

  // ── Public load function ─────────────────────────────────────────────────
  async function load(track, take, ownerWorkId) {
    if (!track) return;
    var lang = String(track.lang || "");
    /* CSSOS_WAVE_2116 第4步「字幕跟版本走」20260919
     *
     * Jing:「用户播放旧版本就显示旧版本字幕, 新版本就显示新版本字幕。」
     *
     * 改前: takeN = (take===2)?2:1, 然后在 subtitle_take1/take2 两列里二选一 ——
     *       这是钉死的「2」的第七处, 而且 ♪3 会被静默当成 ♪1, 唱的是第三版、
     *       字幕是第一版, 对不上还不报错。
     *
     * 改后: 问 cssosTakes(全平台唯一判据)要【这一版自己的】字幕 URL。
     *       它内部的回退顺序是: 版本表 subtitle_url → take2 列(N>=2) → take1 列。
     *       所以 N=2 时取到的 URL 与改前【完全相同】, 屏幕上一个像素都不动;
     *       ♪3+ 暂时回退到 take2 列(总比给第一版的字幕强), 等版本表写了
     *       subtitle_url 就自动跟上 —— 通道已经通了, 不必再回来改这里。
     *
     * 兜底: app.takes.js 缺席 → 原样退回旧的两列二选一。 */
    var takeN = Math.floor(Number(take) || 1);
    if (!(takeN >= 1)) takeN = 1;
    var subUrl;
    if (globalThis.cssosTakes && typeof globalThis.cssosTakes.subtitleUrl === "function") {
      subUrl = globalThis.cssosTakes.subtitleUrl(track, takeN);
      var _t = globalThis.cssosTakes.at(track, takeN);
      if (_t) takeN = _t.take;            // 越界被钳回时, 字幕跟着钳后的那一版走
    } else {
      takeN = (takeN === 2) ? 2 : 1;
      subUrl = takeN === 2
        ? (track.subtitle_take2_json_url || track.subtitle_take1_json_url)
        : track.subtitle_take1_json_url;
    }

    if (subUrl) {
      try {
        var data = await fetchSubtitleJson(subUrl);
        try { console.info("[emo-sub] fetched", subUrl, "ok=" + !!data, "langs=" + (data && data.languages ? data.languages.map(function (l) { return l.lang; }).join(",") : "?")); } catch (_e) {}
        if (data) {
          var cues = subtitleJsonToCues(data, lang);
          var wordArr = subtitleJsonToWordArray(data, lang);
          try { console.info("[emo-sub] cues=" + (cues ? cues.length : 0) + " for lang=" + lang); } catch (_e) {}
          if (cues && cues.length) {
            // CSSOS_WAVE_1108 — 防串台守卫: 这次 load 是为 ownerWorkId 发起的。若在 await 期间
            // 用户已切到别的作品(_offsetWorkId 被新 loadForWork 改写), 丢弃这条【迟到的旧结果】,
            // 绝不用上一首的字幕覆盖当前作品(就是"切歌后字幕显示别首歌/残留"的真凶)。
            // 注: 语言胶囊直接调 load(track,take) 不传 ownerWorkId → 守卫自动跳过, 切语言照常。
            if (ownerWorkId && _offsetWorkId && ownerWorkId !== _offsetWorkId) return;
            // CSSOS_WAVE_994 — stash raw cues so the global offset slider can
            // re-shift live without refetching, then feed with offset applied.
            // W1048 — keep pristine + overlay non-destructive token add/delete.
            _pristineCues = cues;
            _pristineWords = wordArr;
            var _merged = _applyTokenEdits(cues, wordArr);
            _rawCues = _merged.cues;
            _rawWords = _merged.words;
            applyWithOffset();
            return; // subtitle JSON applied — done
          }
        }
      } catch (_e) { /* fall through to Whisper fallback */ }
    }

    // Fallback: Whisper timeline from track (convert to proper cue format)
    if (Array.isArray(track.timeline) && track.timeline.length) {
      var fallbackCues = whisperToCues(track.timeline);
      if (fallbackCues) {
        applyToKaraoke(fallbackCues, null);
        return;
      }
    }
    // W2538 — 手选的旧版没有自己的字幕: 清掉上一版留在屏幕上的 cue, 不配别版的词。
    if (!subUrl && _t && _t.manual && !(ownerWorkId && _offsetWorkId && ownerWorkId !== _offsetWorkId)) {
      _pristineCues = null; _pristineWords = null; _rawCues = []; _rawWords = [];
      applyToKaraoke([], []);
    }
  }

  function reset() {
    _cache.clear();
    _fetching.clear();
  }

  // CSSOS_WAVE_641 — 自触发: 不再仅依赖语言胶囊的 switchToLanguage(它可能因挂载/时机没跑)。
  // 切作品(cssos:work-id-changed)时, 主动拉该作品的轨道、取默认轨、加载情绪字幕。带日志便于诊断。
  var _lfwGen = 0;          // W2138 — loadForWork 的代数: 连切多首时只让最新的那次赢
  var _lfwRetry = {};       // W2138 — 每个作品的重试次数, 防抖动导致的永久空白

  async function loadForWork(workId) {
    /* CSSOS_WAVE_2138 20260922 — 字幕这条道的【硬串台】根治。
     *
     * 原来的写法把身份放在 fetch 【之后】才认:
     *     var r = await fetch(...);
     *     if (!r.ok) { console.warn(...); return; }   // ← 失败直接走人
     *     _offsetWorkId = workId;                      // ← 成功了才设
     *
     * 于是 fetch 一失败(或抛异常), _offsetWorkId 就【停在上一个作品】,
     * 屏幕上那套旧 cue 原样留着, 而且【没有任何重试】—— 探测器报出来的
     * `subtitle:<旧 id>` 就是这个。与音频权威 W2138 那个洞是同一个形状:
     * 一次网络抖动 = 永久串台。
     *
     * 三条改动:
     *   ① 身份【立刻】认下来, 并先把旧 cue 清掉 —— 宁可空白, 绝不拿上一首的字幕顶上
     *      (这正是本引擎 :141 那条「严格匹配, 宁可空白绝不错配」的同一原则)。
     *   ② 代数守卫: 连切多首时, 慢的那次回来也不许覆盖新的。
     *      原来只有 load() 里有守卫, 而 loadForWork 自己没有 —— 两次切换比谁先 await 完, 后到的赢。
     *   ③ fetch 失败 → 退避重试(最多 3 次)。不重试的话, 抖动一次这首就永远没字幕。 */
    try {
      if (!workId) return;
      var myGen = ++_lfwGen;
      // ① 先认身份 + 清屏(别等 fetch)
      _offsetWorkId = workId;
      _rawCues = null; _rawWords = null;
      _pristineCues = null; _pristineWords = null;
      try {
        var _kc = globalThis.watchKaraokeTimelineCache;
        if (_kc) { _kc.data = null; _kc.pending = true; _kc.workId = workId; }
      } catch (_e) {}
      var r;
      try {
        r = await fetch("/api/works/" + encodeURIComponent(workId) + "/language-tracks?all_takes=1");
      } catch (_netErr) { r = null; }
      if (myGen !== _lfwGen) return;                       // ② 期间又切歌 → 让最新的赢
      if (!r || !r.ok) {
        try { console.warn("[emo-sub] tracks fetch 失败", r && r.status, "→ 保持空白并重试", String(workId).slice(0, 8)); } catch (_e) {}
        // ③ 退避重试: 别让一次抖动把这首的字幕永久判死
        var n = (_lfwRetry[workId] = (_lfwRetry[workId] || 0) + 1);
        if (n <= 3) setTimeout(function () { if (_lfwGen === myGen) loadForWork(workId); }, 900 * n);
        return;
      }
      _lfwRetry[workId] = 0;
      var j = await r.json();
      if (myGen !== _lfwGen) return;                       // ② json 解析也可能跨过一次切歌
      // CSSOS_WAVE_994 — adopt this work's saved subtitle offset (ms→s) so the
      // stored nudge is applied on load, and the slider edits the right work.
      try { clearUndoHistory(); } catch (_e) {}   // W1739 — 换作品 → 撤销历史归零
      _offsetSec = (Number(j && j.subtitle_offset_ms) || 0) / 1000;
      // W995 — adopt saved per-line offsets (keys are line indices, values ms).
      _lineOffsets = {};
      try {
        var lo = (j && j.subtitle_line_offsets) || {};
        for (var lk in lo) { if (Object.prototype.hasOwnProperty.call(lo, lk)) _lineOffsets[lk] = Number(lo[lk]) || 0; }
      } catch (_e) { _lineOffsets = {}; }
      // W996 — adopt saved per-token offsets {rawStartMs: ms}.
      _tokenOffsets = {};
      try {
        var to = (j && j.subtitle_token_offsets) || {};
        for (var tk in to) { if (Object.prototype.hasOwnProperty.call(to, tk)) _tokenOffsets[tk] = Number(to[tk]) || 0; }
      } catch (_e) { _tokenOffsets = {}; }
      // W1048 — adopt saved token add/delete edits (non-destructive overlay).
      // W1741 — + renamed{原始字起始ms: 新文字}: 直接改已有字的文字(非破坏, 原字幕 JSON 永不改)。
      _tokenEdits = { added: [], deleted: {}, renamed: {} };
      _pristineCues = null; _pristineWords = null;
      try {
        var te = (j && j.subtitle_token_edits) || {};
        if (Array.isArray(te.added)) {
          te.added.forEach(function (a) {
            if (!a || typeof a !== "object") return;
            var txt = String(a.text == null ? "" : a.text).trim();
            if (!txt) return;
            var t = Number(a.t); if (!isFinite(t) || t < 0) t = 0;
            var ln = (a.line != null && isFinite(Number(a.line)) && Number(a.line) >= 0) ? Math.trunc(Number(a.line)) : null;
            _tokenEdits.added.push({ id: String(a.id || ("u" + Math.round(t * 1000))), text: txt.slice(0, 40), t: t, line: ln, emo: (a.emo == null ? null : String(a.emo).slice(0, 20)) });
          });
        }
        if (Array.isArray(te.deleted)) { te.deleted.forEach(function (k) { var s = String(k == null ? "" : k).trim(); if (s) _tokenEdits.deleted[s] = true; }); }
        if (te.renamed && typeof te.renamed === "object") {
          for (var _rk in te.renamed) {
            if (!Object.prototype.hasOwnProperty.call(te.renamed, _rk)) continue;
            if (!/^\d{1,8}$/.test(_rk)) continue;
            var _rv = String(te.renamed[_rk] == null ? "" : te.renamed[_rk]).trim();
            if (_rv) _tokenEdits.renamed[_rk] = _rv.slice(0, 40);
          }
        }
      } catch (_e) { _tokenEdits = { added: [], deleted: {}, renamed: {} }; }
      var tracks = (j && j.tracks) || [];
      /* CSSOS_WAVE_1961 20260825 — 字幕必须跟着【当前正在播的那条轨】走, 不是跟着 is_default。
       *
       * 原来第一顺位是 tracks.find(t => t.is_default) —— 它根本不知道用户切到了哪条轨。
       * 换语言时 workId 不变, 于是「歌声已经是英文, 字幕还是默认的中文」。
       *
       * 当前在播轨的坐标有现成真源: app.mv-language-pill.js 在挂音频的那一刻调
       * cssosRegisterAsset('audio', url, {lang, voice, take}), 读取端是
       * cssosAssetCoord('audio', url)(app.work-id-binding.js)。直接用, 不另造。
       * 取不到坐标(极早期/异常路径)才退回原来的 is_default 顺位。 */
      var _coord = null;
      try {
        var _aEl = document.getElementById("watch-audio-preview")
                || document.querySelector("#watch-panel audio");
        var _aSrc = _aEl && _aEl.currentSrc ? _aEl.currentSrc : (_aEl && _aEl.src) || "";
        if (_aSrc && typeof globalThis.cssosAssetCoord === "function") {
          _coord = globalThis.cssosAssetCoord("audio", _aSrc);
        }
      } catch (_e) {}
      var _playing = null;
      if (_coord && _coord.lang) {
        var _cv = String(_coord.voice || "auto");
        _playing = tracks.find(function (t) {
          return t.lang === _coord.lang && String(t.voice || "auto") === _cv;
        }) || tracks.find(function (t) { return t.lang === _coord.lang; }) || null;
        try {
          console.info("[emo-sub] 跟随在播轨 lang=" + _coord.lang + " voice=" + _cv
            + (_playing ? "" : " (作品里没有这条轨, 退回默认)"));
        } catch (_e) {}
      }
      var def = _playing
        || tracks.find(function (t) { return t.is_default; })
        || tracks.find(function (t) { return t.status === "ready" && t.subtitle_take1_json_url; })
        || tracks.find(function (t) { return t.subtitle_take1_json_url; })
        || tracks[0];
      if (!def) { try { console.info("[emo-sub] no track", workId); } catch (_e) {} return; }
      try { console.info("[emo-sub] loadForWork", workId, "lang=" + def.lang, "hasSubUrl=" + !!def.subtitle_take1_json_url); } catch (_e) {}
      await load(def, 1, workId);
    } catch (e) { try { console.warn("[emo-sub] loadForWork err", e); } catch (_x) {} }
  }

  // CSSOS_WAVE_994 20260618 — Jing「字幕整体偏移微调(第一期)」: a per-work global
  // time offset (seconds, signed). Playback shifts ALL cue/word times by it so
  // the user can nudge the whole subtitle track earlier/later until it hugs the
  // vocal. Non-destructive: the subtitle JSON is never touched; we re-shift the
  // stashed raw cues live. Persisted via POST /api/works/:id/subtitle-offset.
  var _rawCues = null;
  var _rawWords = null;
  var _offsetSec = 0;
  var _offsetWorkId = "";
  // CSSOS_WAVE_1048 20260620 — Jing「波形精修 v2 · 加/删 token」: 非破坏性字幕 token 增删。
  //   _tokenEdits = { added:[{id,text,t(秒),line,emo}], deleted:{ "<原始字起始ms>": true } }。
  //   _pristineCues/_pristineWords = 未施加增删的原始解析结果(单一真相源)。每次增删都从 pristine
  //   重新合并, 绝不二次叠加。空集(added=[] && deleted={}) → _applyTokenEdits 直接返回原对象,
  //   渲染/编辑器行为与旧版【逐字节完全一致】。
  var _pristineCues = null;
  var _pristineWords = null;
  // W1741 — + renamed{原始字起始ms: 新文字}: 直接改已有字的文字(非破坏覆写)。
  var _tokenEdits = { added: [], deleted: {}, renamed: {} };
  // CSSOS_WAVE_995 — per-line offsets {lineIndex: ms}. Applied on top of the
  // global offset so the user can fine-tune one line that leads/lags the vocal.
  var _lineOffsets = {};
  var _TIME_KEYS = { start_s: 1, end_s: 1, t_start: 1, t_end: 1, start: 1, end: 1 };
  function _cueStart(c) {
    if (typeof c.start_s === "number") return c.start_s;
    if (typeof c.t_start === "number") return c.t_start;
    return 0;
  }
  function _cueEnd(c) {
    if (typeof c.end_s === "number") return c.end_s;
    if (typeof c.t_end === "number") return c.t_end;
    return _cueStart(c) + 3;
  }
  function _wordTime(w) {
    if (typeof w.t_start === "number") return w.t_start;
    if (typeof w.start_s === "number") return w.start_s;
    if (typeof w.start === "number") return w.start;
    return 0;
  }
  // Which raw line (by index) does a raw time fall in? -1 if none.
  function _lineIndexForTime(ranges, t) {
    for (var i = 0; i < ranges.length; i++) {
      if (t >= ranges[i].s - 0.001 && t <= ranges[i].e + 0.001) return i;
    }
    return -1;
  }
  function _hasLineOffsets() {
    for (var k in _lineOffsets) { if (_lineOffsets[k]) return true; }
    return false;
  }
  function _shiftDeep(node, sec) {
    if (Array.isArray(node)) return node.map(function (n) { return _shiftDeep(n, sec); });
    if (node && typeof node === "object") {
      var out = {};
      for (var k in node) {
        if (!Object.prototype.hasOwnProperty.call(node, k)) continue;
        var v = node[k];
        if (_TIME_KEYS[k] && typeof v === "number") {
          out[k] = Math.max(0, v + sec); // never go negative — clamp at song start
        } else if (v && typeof v === "object") {
          out[k] = _shiftDeep(v, sec);
        } else {
          out[k] = v;
        }
      }
      return out;
    }
    return node;
  }
  // CSSOS_WAVE_996 — per-token offsets keyed by raw start ms (rounded). Applied
  // on top of global + line so the waveform editor can pin one word to its onset.
  var _tokenOffsets = {};
  function _tokKey(rawStartSec) { return String(Math.round(rawStartSec * 1000)); }
  function _tokDeltaSec(rawStartSec) {
    var v = _tokenOffsets[_tokKey(rawStartSec)];
    return v ? (v / 1000) : 0;
  }
  function _hasTokenOffsets() { for (var k in _tokenOffsets) { if (_tokenOffsets[k]) return true; } return false; }
  // Shallow-clone an object shifting only known time keys by sec (clamp ≥ 0).
  function _shiftShallow(o, sec) {
    var out = {};
    for (var k in o) {
      if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
      var v = o[k];
      out[k] = (_TIME_KEYS[k] && typeof v === "number") ? Math.max(0, v + sec) : v;
    }
    return out;
  }
  function applyWithOffset() {
    if (!_rawCues) return;
    if (!_offsetSec && !_hasLineOffsets() && !_hasTokenOffsets()) { applyToKaraoke(_rawCues, _rawWords); return; }
    var ranges = _rawCues.map(function (c) { return { s: _cueStart(c), e: _cueEnd(c) }; });
    // Cues: shift the line shell by global+line; shift each word by +token too.
    var cues = _rawCues.map(function (c, i) {
      var lineD = _offsetSec + ((_lineOffsets[i] || 0) / 1000);
      var nc = _shiftShallow(c, lineD);
      if (Array.isArray(c.words)) {
        nc.words = c.words.map(function (w) {
          return _shiftShallow(w, lineD + _tokDeltaSec(_wordTime(w)));
        });
      }
      return nc;
    });
    // Flat words: each by global + its line delta + its own token delta.
    var words = null;
    if (_rawWords) {
      words = _rawWords.map(function (w) {
        var li = _lineIndexForTime(ranges, _wordTime(w));
        var lineD = _offsetSec + ((li >= 0 ? (_lineOffsets[li] || 0) : 0) / 1000);
        return _shiftShallow(w, lineD + _tokDeltaSec(_wordTime(w)));
      });
    }
    applyToKaraoke(cues, words);
  }
  // Index of the line currently on screen at the given (or live) audio time,
  // computed against the SHIFTED ranges (what the user actually sees). Returns
  // the nearest line if between lines, -1 if no cues.
  function currentLineIndex(atTime) {
    if (!_rawCues || !_rawCues.length) return -1;
    var t = atTime;
    if (typeof t !== "number") {
      try { var au = document.getElementById("watch-audio-preview"); t = au ? au.currentTime : 0; } catch (_e) { t = 0; }
    }
    var best = -1, bestDist = Infinity;
    for (var i = 0; i < _rawCues.length; i++) {
      var d = _offsetSec + ((_lineOffsets[i] || 0) / 1000);
      var s = _cueStart(_rawCues[i]) + d, e = _cueEnd(_rawCues[i]) + d;
      if (t >= s && t <= e) return i;        // inside a line → that line
      var dist = (t < s) ? (s - t) : (t - e);
      if (dist < bestDist) { bestDist = dist; best = i; }
    }
    return best;
  }
  function _persistLine(idx) {
    if (!_offsetWorkId) return;
    try {
      fetch("/api/works/" + encodeURIComponent(_offsetWorkId) + "/subtitle-line-offset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: String(idx), offset_ms: Math.trunc(_lineOffsets[idx] || 0) }),
      }).catch(function () {});
    } catch (_e) {}
  }
  // Set an absolute per-line offset (ms). opts.persist (default true) saves.
  function setLineOffset(idx, ms, opts) {
    if (idx == null || idx < 0) return;
    var o = opts || {};
    _lineOffsets[idx] = Math.trunc(Number(ms) || 0);
    applyWithOffset();
    if (o.persist !== false) _persistLine(idx);
  }
  function getLineOffset(idx) { return Math.trunc(_lineOffsets[idx] || 0); }
  // Nudge the line currently on screen by deltaMs. Returns the line index.
  function nudgeCurrentLine(deltaMs, opts) {
    var i = currentLineIndex();
    if (i < 0) return -1;
    setLineOffset(i, (_lineOffsets[i] || 0) + (Number(deltaMs) || 0), opts);
    return i;
  }
  // CSSOS_WAVE_1738 — Jing「整体平移(从这句起全体平移)」: add the SAME deltaMs to line
  // `fromIdx` AND every subsequent line (additive on each line's existing offset, clamp
  // ±30s). Fixes the most common drift — "from here on, everything is late" — in one
  // gesture instead of dragging each line. Saves the WHOLE map once via the batched
  // /subtitle-line-offsets endpoint (opts.persist:false to defer). Returns lines touched.
  function rippleLineOffset(fromIdx, deltaMs, opts) {
    if (!_rawCues) return 0;
    fromIdx = Math.max(0, Math.trunc(Number(fromIdx) || 0));
    var delta = Math.trunc(Number(deltaMs) || 0);
    if (!delta) return 0;
    var o = opts || {};
    var n = 0;
    for (var i = fromIdx; i < _rawCues.length; i++) {
      var v = Math.max(-30000, Math.min(30000, (_lineOffsets[i] || 0) + delta));
      if (v === 0) delete _lineOffsets[i]; else _lineOffsets[i] = v;
      n++;
    }
    applyWithOffset();
    if (o.persist !== false) _persistAllLines();
    return n;
  }
  // Batch-save the entire per-line offset map in one POST (used by ripple).
  function _persistAllLines() {
    if (!_offsetWorkId) return;
    try {
      fetch("/api/works/" + encodeURIComponent(_offsetWorkId) + "/subtitle-line-offsets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offsets: _lineOffsets }),
      }).catch(function () {});
    } catch (_e) {}
  }

  // ── CSSOS_WAVE_996 — per-token API for the waveform editor ──────────────────
  // Set a token's absolute offset (ms) keyed by its RAW start ms. Live; the
  // editor batches drags and calls saveTokenOffsets() once on 保存.
  function setTokenOffset(rawStartMs, ms, opts) {
    var key = String(Math.round(Number(rawStartMs) || 0));
    var v = Math.trunc(Number(ms) || 0);
    if (v === 0) delete _tokenOffsets[key]; else _tokenOffsets[key] = v;
    applyWithOffset();
    if (opts && opts.persist === true) saveTokenOffsets();
  }
  function saveTokenOffsets() {
    if (!_offsetWorkId) return Promise.resolve();
    try {
      return fetch("/api/works/" + encodeURIComponent(_offsetWorkId) + "/subtitle-token-offsets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offsets: _tokenOffsets }),
      }).catch(function () {});
    } catch (_e) { return Promise.resolve(); }
  }
  // ── CSSOS_WAVE_1048 — non-destructive token add/delete overlay ─────────────
  // 是否有生效的增删(无 → 合并函数恒等返回, 老作品零行为变化)。
  function _editsActive() {
    if (_tokenEdits && _tokenEdits.added && _tokenEdits.added.length) return true;
    if (_tokenEdits && _tokenEdits.deleted) { for (var k in _tokenEdits.deleted) { if (_tokenEdits.deleted[k]) return true; } }
    if (_tokenEdits && _tokenEdits.renamed) { for (var rk in _tokenEdits.renamed) { if (_tokenEdits.renamed[rk] != null) return true; } }  // W1741
    return false;
  }
  // 给定时间 t(秒)定位最合适的 cue 索引: 命中区间优先, 否则 t 之前最近的一行, 否则第 0 行。
  function _cueIndexForTime(cues, t) {
    var best = -1;
    for (var i = 0; i < cues.length; i++) {
      var s = _cueStart(cues[i]), e = _cueEnd(cues[i]);
      if (t >= s && t <= e) return i;
      if (s <= t) best = i;
    }
    return best >= 0 ? best : 0;
  }
  // 把增删施加到 (cues, words), 返回新结构。pristine 永不被改(delete 用 filter 出新数组,
  // add 克隆目标 cue)。空集 → 原样返回(恒等)。
  function _applyTokenEdits(cues, words) {
    if (!cues || !_editsActive()) return { cues: cues, words: words };
    var del = (_tokenEdits && _tokenEdits.deleted) || {};
    var ren = (_tokenEdits && _tokenEdits.renamed) || {};
    var _hasRen = false; for (var _rrk in ren) { if (ren[_rrk] != null) { _hasRen = true; break; } }
    // W1741 — 改字: 克隆该 word, 覆写 text/char(原字幕永不改)。key 与删除同用【原始字起始 ms】。
    function _renWord(w, key) {
      if (!_hasRen || ren[key] == null) return w;
      var w2 = {}; for (var wk in w) { if (Object.prototype.hasOwnProperty.call(w, wk)) w2[wk] = w[wk]; }
      var nt = String(ren[key]);
      if ("text" in w2) w2.text = nt;
      if ("char" in w2) w2.char = nt;
      if (!("text" in w) && !("char" in w)) w2.text = nt;   // 原字段都没有 → 兜底 text
      return w2;
    }
    // 1) 删除 + 改字: 按【原始字起始 ms】key 处理每个 cue 的 words + 扁平 wordArray。
    var outCues = cues.map(function (c) {
      if (!Array.isArray(c.words)) return c;
      var changed = false;
      var nw = [];
      c.words.forEach(function (w) {
        var key = String(Math.round(_wordTime(w) * 1000));
        if (del[key]) { changed = true; return; }        // 删
        var rw = _renWord(w, key);
        if (rw !== w) changed = true;                    // 改字
        nw.push(rw);
      });
      if (!changed) return c; // 本行无删除/改字 → 复用原对象
      var nc = {}; for (var k in c) { if (Object.prototype.hasOwnProperty.call(c, k)) nc[k] = c[k]; }
      nc.words = nw; return nc;
    });
    var outWords = Array.isArray(words)
      ? words.filter(function (w) { return !del[String(Math.round(_wordTime(w) * 1000))]; })
             .map(function (w) { return _renWord(w, String(Math.round(_wordTime(w) * 1000))); })
      : words;
    // 2) 新增: 每个 added token 插入目标 cue(按 line 或时间)+ 扁平数组, 各自重排。
    var added = (_tokenEdits && _tokenEdits.added) || [];
    added.forEach(function (a) {
      var t = Number(a.t) || 0;
      var txt = String(a.text || "").trim();
      if (!txt) return;
      var dur = 0.5;
      var cw = { text: txt, start_s: t, end_s: t + dur, emotion: a.emo || "", emphasis: 0.6, pitch: 0, adlib: true, _added: true, _addId: a.id };
      var idx = (a.line != null && a.line >= 0 && a.line < outCues.length) ? a.line : _cueIndexForTime(outCues, t);
      var tc = outCues[idx];
      if (tc) {
        var nc2 = {}; for (var k2 in tc) { if (Object.prototype.hasOwnProperty.call(tc, k2)) nc2[k2] = tc[k2]; }
        var ws = Array.isArray(tc.words) ? tc.words.slice() : [];
        ws.push(cw);
        ws.sort(function (p, q) { return _wordTime(p) - _wordTime(q); });
        nc2.words = ws;
        if (t + dur > _cueEnd(nc2)) nc2.end_s = t + dur;
        if (t < _cueStart(nc2)) nc2.start_s = t;
        outCues[idx] = nc2;
      }
      if (Array.isArray(outWords)) outWords.push({ text: txt, t_start: t, t_end: t + dur, emotion: a.emo || "", weight: 1 });
    });
    if (Array.isArray(outWords)) outWords.sort(function (p, q) { return (Number(p.t_start) || 0) - (Number(q.t_start) || 0); });
    return { cues: outCues, words: outWords };
  }
  // 从 pristine 重新合并(增删变更后调用)→ 刷新渲染。
  function _remergeEdits() {
    if (!_pristineCues) return;
    var m = _applyTokenEdits(_pristineCues, _pristineWords);
    _rawCues = m.cues; _rawWords = m.words;
    applyWithOffset();
  }
  // 加一个 token(拟声词/间奏字)。spec = {text, t(秒), line(可空), emo(可空)}。返回该记录。
  function addToken(spec) {
    var t = Number(spec && spec.t); if (!isFinite(t) || t < 0) t = 0;
    var txt = String((spec && spec.text) || "").trim(); if (!txt) return null;
    var id = "u" + Math.round(t * 1000) + "_" + (_tokenEdits.added.length + 1);
    var rec = {
      id: id, text: txt.slice(0, 40), t: Math.round(t * 1000) / 1000,
      line: (spec && spec.line != null && Number(spec.line) >= 0) ? Math.trunc(Number(spec.line)) : null,
      emo: (spec && spec.emo) ? String(spec.emo).slice(0, 20) : null,
    };
    _tokenEdits.added.push(rec);
    _remergeEdits();
    return rec;
  }
  // 删除一个【原始】token(按 rawStartMs)。已加的 token 用 removeAddedToken(id)。
  function deleteToken(rawStartMs) {
    var key = String(Math.round(Number(rawStartMs) || 0));
    _tokenEdits.deleted[key] = true;
    _remergeEdits();
  }
  function undeleteToken(rawStartMs) { delete _tokenEdits.deleted[String(Math.round(Number(rawStartMs) || 0))]; _remergeEdits(); }
  function removeAddedToken(id) {
    if (!id) return;
    _tokenEdits.added = _tokenEdits.added.filter(function (a) { return a.id !== id; });
    _remergeEdits();
  }
  // W1741 — 直接改一个字的文字(非破坏)。原始字 → renamed[rawStartMs] 覆写; 用户加的字 → 改 added 记录。
  //   空文字: 原始字 = 撤销覆写(还原原文); 加的字 = 忽略(要删请走 removeAddedToken)。
  function setTokenText(rawStartMs, text, addId) {
    var txt = String(text == null ? "" : text).trim().slice(0, 40);
    if (addId) {
      for (var i = 0; i < _tokenEdits.added.length; i++) {
        if (_tokenEdits.added[i].id === addId) { if (txt) _tokenEdits.added[i].text = txt; break; }
      }
    } else {
      if (!_tokenEdits.renamed) _tokenEdits.renamed = {};
      var key = String(Math.round(Number(rawStartMs) || 0));
      if (txt) _tokenEdits.renamed[key] = txt; else delete _tokenEdits.renamed[key];
    }
    _remergeEdits();
  }
  function saveTokenEdits() {
    if (!_offsetWorkId) return Promise.resolve();
    var deletedArr = []; for (var k in _tokenEdits.deleted) { if (_tokenEdits.deleted[k]) deletedArr.push(k); }
    try {
      return fetch("/api/works/" + encodeURIComponent(_offsetWorkId) + "/subtitle-token-edits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ added: _tokenEdits.added, deleted: deletedArr, renamed: _tokenEdits.renamed || {} }),
      }).catch(function () {});
    } catch (_e) { return Promise.resolve(); }
  }

  // Snapshot for the waveform editor: flattened sung tokens with raw + current
  // (offset-applied) times, plus the volume curve + duration.
  function getEditorModel() {
    if (!_rawCues) return null;
    var ranges = _rawCues.map(function (c) { return { s: _cueStart(c), e: _cueEnd(c) }; });
    var tokens = [];
    _rawCues.forEach(function (c, li) {
      if (!Array.isArray(c.words)) return;
      var lineD = _offsetSec + ((_lineOffsets[li] || 0) / 1000);
      c.words.forEach(function (w) {
        var txt = String(w.text || w.char || "").trim();
        if (!txt || txt === "♪") return; // skip music markers
        var rawS = _wordTime(w);
        var rawE = (typeof w.end_s === "number") ? w.end_s : (typeof w.t_end === "number" ? w.t_end : rawS + 0.4);
        var tokD = _tokDeltaSec(rawS);
        tokens.push({
          text: txt, lineIndex: li,
          rawStartMs: Math.round(rawS * 1000),
          rawStart: rawS, rawEnd: rawE,
          curStart: rawS + lineD + tokD, curEnd: rawE + lineD + tokD,
          tokenOffsetMs: Math.trunc(_tokenOffsets[_tokKey(rawS)] || 0),
          // W1048 — 标记用户新增 token, 供编辑器特殊呈现 + 删除(走 removeAddedToken)。
          added: !!w._added, addId: w._addId || "",
        });
      });
    });
    var dur = 0;
    try { var au = document.getElementById("watch-audio-preview"); dur = (au && au.duration) || 0; } catch (_e) {}
    if (!dur && tokens.length) dur = tokens[tokens.length - 1].curEnd + 4;
    return {
      tokens: tokens,
      volCurve: globalThis.cssosSongVolumeCurve || null,
      duration: dur,
      workId: _offsetWorkId,
    };
  }
  // Live-adjust the current work's subtitle offset. ms signed. opts.persist
  // (default true) saves to the server so it sticks across reloads/devices.
  function setOffset(ms, opts) {
    var o = opts || {};
    var sec = (Number(ms) || 0) / 1000;
    _offsetSec = sec;
    applyWithOffset(); // instant live re-shift
    if (o.persist !== false && _offsetWorkId) {
      try {
        fetch("/api/works/" + encodeURIComponent(_offsetWorkId) + "/subtitle-offset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offset_ms: Math.trunc(Number(ms) || 0) }),
        }).catch(function () {});
      } catch (_e) {}
    }
  }
  function getOffsetMs() { return Math.round(_offsetSec * 1000); }

  // ── W1739 — Undo/redo for ALL fine-tune edits (Jing「安全底座, 拖错能撤」) ───────────────
  // Snapshots the 4 non-destructive overlays (全局对齐 _offsetSec / 单句+整体平移 _lineOffsets /
  // 逐字 _tokenOffsets / 加删字 _tokenEdits). UI wraps each discrete action in undoBegin()…
  // undoCommit() (a no-op entry is skipped by the equality check). undo()/redo() restore a
  // snapshot then re-persist all overlays. In-memory model is the single source of truth.
  var _undoStack = [], _redoStack = [], _undoBegin = null, _UNDO_MAX = 80;
  function _cloneJSON(x) { try { return JSON.parse(JSON.stringify(x == null ? null : x)); } catch (_e) { return null; } }
  function _snapshot() {
    return {
      o: _offsetSec,
      l: _cloneJSON(_lineOffsets) || {},
      t: _cloneJSON(_tokenOffsets) || {},
      e: { added: _cloneJSON(_tokenEdits && _tokenEdits.added) || [], deleted: _cloneJSON(_tokenEdits && _tokenEdits.deleted) || {}, renamed: _cloneJSON(_tokenEdits && _tokenEdits.renamed) || {} },
    };
  }
  function _restore(s) {
    if (!s) return;
    _offsetSec = Number(s.o) || 0;
    _lineOffsets = _cloneJSON(s.l) || {};
    _tokenOffsets = _cloneJSON(s.t) || {};
    _tokenEdits = { added: _cloneJSON(s.e && s.e.added) || [], deleted: _cloneJSON(s.e && s.e.deleted) || {}, renamed: _cloneJSON(s.e && s.e.renamed) || {} };
    if (_pristineCues) _remergeEdits(); else applyWithOffset();   // 全量重应用(加删字 + 各级偏移)
  }
  function _persistOffset() {
    if (!_offsetWorkId) return;
    try {
      fetch("/api/works/" + encodeURIComponent(_offsetWorkId) + "/subtitle-offset", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offset_ms: Math.round(_offsetSec * 1000) }),
      }).catch(function () {});
    } catch (_e) {}
  }
  function _persistAllOverlays() {
    try { _persistOffset(); } catch (_e) {}
    try { _persistAllLines(); } catch (_e) {}
    try { saveTokenOffsets(); } catch (_e) {}
    try { saveTokenEdits(); } catch (_e) {}
  }
  // 动作开始: 记下当前状态。动作结束: 若确有改动就压入撤销栈(跳过空操作), 并清空重做栈。
  function undoBegin() { _undoBegin = _snapshot(); }
  function undoCommit() {
    if (!_undoBegin) return;
    if (JSON.stringify(_undoBegin) !== JSON.stringify(_snapshot())) {
      _undoStack.push(_undoBegin);
      if (_undoStack.length > _UNDO_MAX) _undoStack.shift();
      _redoStack.length = 0;
    }
    _undoBegin = null;
  }
  function undo() {
    if (!_undoStack.length) return false;
    _redoStack.push(_snapshot());
    _restore(_undoStack.pop());
    _persistAllOverlays();
    return true;
  }
  function redo() {
    if (!_redoStack.length) return false;
    _undoStack.push(_snapshot());
    _restore(_redoStack.pop());
    _persistAllOverlays();
    return true;
  }
  function canUndo() { return _undoStack.length > 0; }
  function canRedo() { return _redoStack.length > 0; }
  function clearUndoHistory() { _undoStack.length = 0; _redoStack.length = 0; _undoBegin = null; }

  globalThis.cssosEmotionSubtitle = {
    load: load, reset: reset, loadForWork: loadForWork,
    setOffset: setOffset, getOffsetMs: getOffsetMs,
    // W995 — per-line fine tuning (cinema drag editor).
    currentLineIndex: currentLineIndex,
    setLineOffset: setLineOffset, getLineOffset: getLineOffset,
    nudgeCurrentLine: nudgeCurrentLine,
    rippleLineOffset: rippleLineOffset,   // W1738 — 从这句起全体平移
    // W1739 — 撤销/防误(安全底座)
    undoBegin: undoBegin, undoCommit: undoCommit, undo: undo, redo: redo,
    canUndo: canUndo, canRedo: canRedo, clearUndoHistory: clearUndoHistory,

    getWorkId: function () { return _offsetWorkId; },
    // W996 — waveform per-token editor.
    setTokenOffset: setTokenOffset, saveTokenOffsets: saveTokenOffsets,
    getEditorModel: getEditorModel,
    // W1048 — non-destructive token add/delete.
    addToken: addToken, deleteToken: deleteToken,
    undeleteToken: undeleteToken, removeAddedToken: removeAddedToken,
    setTokenText: setTokenText,   // W1741 — 直接改字(行内)
    saveTokenEdits: saveTokenEdits,
  };

  try {
    window.addEventListener("cssos:work-id-changed", function (ev) {
      var id = ev && ev.detail && ev.detail.workId;
      if (!id) return;
      // CSSOS_WAVE_1108 — 切到【别的】作品时, 立刻把上一首的字幕缓存清空, 别等 700ms 重载完成。
      // 否则这段窗口里渲染器还在用旧 cue → 屏幕显示上一首的残留字幕(就是"切歌字幕串台/对不上"
      // 的现象)。靠 applyToKaraoke 打的 workId 戳判定是否真换了作品。
      try {
        var _c = globalThis.watchKaraokeTimelineCache;
        if (_c && _c.workId && _c.workId !== id) { _c.data = null; _c.pending = true; }
      } catch (_e) {}
      // 稍候 700ms 等 watch 面板/媒体元素就位再加载。
      /* CSSOS_WAVE_1919 20260824 — Jing:「字幕是另一种语言」根治。
       *
       * 原本是裸 setTimeout(700ms) 去加载字幕, 【既不取消也不复检】。
       * 连播时两次切歌的间隔常常小于 700ms, 于是【上一首的定时器照样开火】,
       * 把旧作品的字幕拉进来覆盖掉新的 —— 一场没人管的赛跑。
       * 屏幕上就成了: 标题是新歌, 字幕是上一首(甚至上上首)的语言。
       *
       * 两道闸(与 app.title-authority.js 的闸①同一思路):
       *   ① 新的一次切歌先【取消】上一次挂起的定时器, 不让过期请求还在路上;
       *   ② 到点时【复检 id 是否仍是当前】, 700ms 里又切了就丢弃。
       * 复检依赖 __cssosCurrentWorkId —— 它现在由广播统一维护(W1918), 判据才可靠。 */
      try { if (globalThis.__cssosSubLoadTimer) clearTimeout(globalThis.__cssosSubLoadTimer); } catch (_e) {}
      globalThis.__cssosSubLoadTimer = setTimeout(function () {
        try {
          var now = String(globalThis.__cssosCurrentWorkId || "");
          /* now 为空说明全局还没就位 → 照常加载(总比不加载好)。 */
          if (now && String(id) !== now && String(id).indexOf(now) < 0 && now.indexOf(String(id)) < 0) {
            try { console.info("[emo-sub] 丢弃过期字幕加载:", String(id).slice(0,8), "→ 当前", now.slice(0,8)); } catch (_e2) {}
            return;
          }
        } catch (_e) {}
        loadForWork(id);
      }, 700);
    });
  } catch (_e) {}
})();
