/* CSSOS_WAVE_1880 20260823 — 多画面胶囊 (Jing)
 *
 * Jing:「请给多语言胶囊/多声线胶囊加上多画面胶囊。」
 *      「胶囊轨道里必须标记画面的类型: 幻灯 / 混合视频 / 真视频三种。
 *        如果是幻灯, 还必须标记是多少张封面图做的幻灯(默认 3, 用户可自定义 1-8)。
 *        如果是真视频, 是否还可以标记视频的清晰度? 720P/1080P/4K/8K」
 *        ↑ 这一句的实现(档位阶梯)已于 W2474 作废 —— Jing 2026-12-09:「直接标真实像素
 *          1470×630, 把档位名去掉。」理由见下面 resLabel() 上方。**别照这行加回来。**
 *      「像多语言/多声线一样, 默认使用最新生成的, 但是只要用户手动选择过的, 下次就用用户选择过的。」
 *
 * ── 为什么这个胶囊是必需的, 而不是装饰 ─────────────────────────────────────
 * 平台的画面从来不是一个成品文件(见 CLAUDE.md /「永不烧录·四轨分离」): 画面层可以是
 * 封面幻灯、混合、或真视频, 由播放端实时选。既然它本来就是可切换的, 用户就该看得见、
 * 换得动 —— 而不是画面一失败就只剩一句 "Preview unavailable"。
 *
 * ── 清晰度为什么在前端读, 不查库 ────────────────────────────────────────────
 * user_works.frame_width/frame_height 在 146 首已发布作品里【全是 NULL】(实测), 拿不到。
 * 而 <video>.videoWidth/videoHeight 是解码器给的真值, 免费、即时、永不过期。所以清晰度
 * 一律运行时读; 读不到就【不标】—— 宁可不标, 绝不标错。
 *
 * ── 三种形态怎么判定(全部基于当前作品真实拥有的东西, 不猜) ──────────────────
 *   真视频   video URL 存在                     → 🎬 + 清晰度(读到才标)
 *   混合视频 video URL 存在 且 幻灯帧 ≥ 1        → 🎞
 *   幻灯     幻灯帧 ≥ 1                          → 🖼 + N 张
 * N = min(可用帧数, cssos_mvp_param_cover_count[0..8]) —— 与创作侧同一个 key, 但 W2087 起
 * 【两端语义不同】: 创作端 0 = 不生成专辑封面(交给定妆照), 播放端 0 = 不限张数。
 * 用户调过几张(≥1), 这里仍然就标几张。
 *
 * ── 默认 / 记忆 ────────────────────────────────────────────────────────────
 * 没选过 → 用"最新生成的"= 该作品能给出的最高形态(真视频 > 混合 > 幻灯);
 * 选过一次 → 存 localStorage, 之后每首都优先用用户选过的那种, 该作品没有这种才回落。
 * 这与「导演自动流默认法」同一条: 不选不填→系统推荐; 用户干预→系统让位。
 */
(function () {
  "use strict";
  if (globalThis.__cssosVisualPillsInstalled) return;
  globalThis.__cssosVisualPillsInstalled = true;

  var PREF_KEY = "cssos.visual.mode";        // "video" | "hybrid" | "slides"
  var COVER_N_KEY = "cssos_mvp_param_cover_count";

  /* W2469b —— 英文是唯一真源, 其余语言一律由 W210 翻译链产出。
   *
   * 原来这里是 `T(en, zh) { return zhUI() ? zh : en; }` —— 两重毛病:
   *   1. 中文字面量【硬编码】在 JS 里(违反平台铁律);
   *   2. 它【只认中文】—— 日语/法语/西班牙语等一律回落英文, 等于根本没翻译。
   * 照平台既有的 `loginCopy(en, _zhIgnoredLegacy)` 办法改: 第二个参数保留但忽略,
   * 一律路由到 tr(en)。调用点的中文已全部删掉。 */
  function T(en, _zhIgnoredLegacy) {
    try { if (typeof globalThis.tr === "function") return globalThis.tr(en); } catch (_e) {}
    return en;
  }

  function pref() { try { return localStorage.getItem(PREF_KEY) || ""; } catch (_e) { return ""; } }
  function setPref(v) { try { localStorage.setItem(PREF_KEY, v); } catch (_e) {} }

  /* CSSOS_WAVE_2087 20260912 — 这个 key 现在在两端【语义不同】, 必须分开读。
   *
   * 创作端: "生成几张专辑封面图", 默认改成 0 —— 封面交给定妆照(mv_plate)。
   * 播放端(这里): "幻灯最多标/放几张", 0 张是没有意义的(会变成「🖼 0 张」、slice 出空数组)。
   *
   * 所以这里把 0 读作【不限张数】→ 放开到上限 8, 有几帧就用几帧。
   * (原写法 `Math.max(1, n || 3)` 靠 `0 || 3` 把 0 悄悄变成 3 才没炸 —— 那是巧合不是设计,
   *  而且 3 是个凭空的上限。写成明确语义, 别再靠 falsy 兜底。) */
  function coverCount() {
    try {
      var raw = localStorage.getItem(COVER_N_KEY);
      var n = parseInt(raw == null ? "" : raw, 10);
      if (!isFinite(n) || n <= 0) return 8;        // 0 / 未设置 = 不限
      return Math.min(8, n);
    } catch (_e) { return 8; }
  }

  /* CSSOS_WAVE_1882 20260823 — 修 W1880 的致命假设。
   *
   * Jing:「为什么新加的多画面胶囊, 每次都不按照胶囊宪法套上胶囊风格? 为什么总是先做一个假的占位?」
   *
   * 真相是更难看的那种: 不是"假占位", 是【一颗都没画出来】。W1880 假设
   * globalThis.cssosCurrentWork() 能拿到当前作品 —— 该函数确实存在, 但播放中调用
   * 【返回 null】(2026-08-23 浏览器实测)。forms() 于是恒返回 [], 容器上留下
   * data-n-visual=0, 屏幕上空无一物。容器本来就有 data-pill-bar, 只要真画出来
   * 宪法样式自动就套上了 —— "没套上胶囊风格"只是"没渲染"的表象。
   *
   * 根本过错不在这段代码, 在流程: 我写完就部署, 一次都没在浏览器里看它有没有出现。
   *
   * 改法: 不再依赖那个会返回 null 的函数。作品 id 从平台真正可靠的来源拿
   * (__cssosCurrentWorkId / cssosCurrentWorkId()), 作品数据按 id 拉一次并缓存;
   * 拉之前先用 DOM 里的既有事实(video/幻灯层)兜底, 保证胶囊【任何时候都有得画】。 */
  var _wCache = Object.create(null);
  var _wPending = Object.create(null);

  function curWorkId() {
    try {
      if (typeof globalThis.cssosCurrentWorkId === "function") {
        var a = globalThis.cssosCurrentWorkId();
        if (a && String(a).trim()) return String(a).trim();
      }
    } catch (_e) {}
    try {
      var b = globalThis.__cssosCurrentWorkId;
      if (b && String(b).trim()) return String(b).trim();
    } catch (_e) {}
    try {
      var el = document.getElementById("watch-work-id");
      var t = el && (el.textContent || "").trim();
      if (t && /^[0-9a-f-]{16,}$/i.test(t)) return t;
    } catch (_e) {}
    return "";
  }

  /* DOM 兜底: 就算一次网络都没回来, 画面形态也能从屏幕上的既有事实读出来。 */
  function domWork() {
    var v = document.getElementById("watch-video");
    var vu = "";
    try { vu = String((v && (v.currentSrc || v.getAttribute("src"))) || "").trim(); } catch (_e) {}
    var frames = 0;
    try {
      if (typeof globalThis.cssmvCoverSlidesCount === "function") frames = Number(globalThis.cssmvCoverSlidesCount()) || 0;
    } catch (_e) {}
    var cover = "";
    try {
      var a = document.getElementById("watch-music-art");
      cover = String((a && a.getAttribute("src")) || "").trim();
    } catch (_e) {}
    /* 没有后端 visual_kind 时一律按【幻灯】—— 宁可少标, 绝不错标(W1880 原则不变)。 */
    return { preview_video_url: vu, cover_image: cover, visual_frames: frames, visual_kind: "" };
  }

  function curWork() {
    var id = curWorkId();
    if (!id) return domWork();
    var hit = _wCache[id];
    if (hit) return hit;
    if (!_wPending[id]) {
      _wPending[id] = 1;
      try {
        fetch("/api/works/public/" + encodeURIComponent(id), { credentials: "omit" })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) {
            var d = j && (j.data || j); var w = d && (d.work || d);
            if (w && typeof w === "object") {
              _wCache[id] = w;
              try { var bar = document.getElementById("watch-language-pill"); if (bar) bar.dataset.visualSig = ""; } catch (_e) {}
              try { sync(); } catch (_e) {}
            }
          })
          .catch(function () {})
          .then(function () { delete _wPending[id]; });
      } catch (_e) { delete _wPending[id]; }
    }
    return domWork();   // 网络回来之前先用 DOM 事实, 绝不返回 null
  }

  function videoUrl(w) {
    try { return String((w && (w.final_mv_url || w.preview_video_url)) || "").trim(); } catch (_e) { return ""; }
  }
  function slideList(w) {
    try {
      var a = (w && Array.isArray(w.cover_slides)) ? w.cover_slides : [];
      a = a.filter(function (u) { return typeof u === "string" && u.trim(); });
      if (!a.length) {
        var c = w && (w.cover_image || w.cover_url || w.preview_image_url);
        if (c && String(c).trim()) a = [String(c).trim()];
      }
      return a;
    } catch (_e) { return []; }
  }

  /* 清晰度: 只信解码器。读不到 → 返回 "" → 不标。
   *
   * CSSOS_WAVE_2474 20261209 — Jing:「直接标真实像素 1470×630, 把档位名去掉。同意。」
   * 原来这里是一条 8K/4K/1440P/1080P/720P/480P 的档位阶梯(照 W1880 Jing 最早那句
   * 「是否还可以标记视频的清晰度? 720P/1080P/4K/8K」写的)。**那条阶梯已作废, 不要加回来。**
   *
   * 为什么必须废而不是调阈值:
   *  1. 它按【短边】取档。短边规则本身是对的 —— 当初就是为了防止竖屏 1080×1920 被
   *     误标成 4K。但画幅铁律(W2115)把全平台定成 21:9 之后, 横片的短边天生就矮:
   *     1470×630 取短边 630 → 落进 480P 档。**于是每一部片子都被标低。**
   *     一幅横向 1470 像素的画面标成 480P(640×480), 是实打实地贬低自己的片子。
   *  2. 换成长边或别的阈值也救不了: 630 行确实低于 720, 标「720P」是往上贴金;
   *     标「480P」是往下压。**任何档位名都在撒谎, 只是方向不同。**
   *  3. 平台本来就在标真实像素 —— 版本格走 verSpec(), 显示的就是 "1470×630"。
   *     只有这三个形态格换算成档位, 结果同一部片子胶囊上一格写 1470×630、
   *     另一格写 480P。统一到像素是【消掉一个矛盾】, 不是新加一条规则。
   *  4. 像素不会过期。档位阶梯是按 16:9 的行数设计的, 厂商换档位名、我们换画幅,
   *     它就又对不上;真实像素永远是真实像素。
   *
   * 与 verSpec() 用的是同一种写法(w + "×" + h), 刻意一致 —— 两处显示同一件事,
   * 就不该有两种格式。 */
  function resLabel() {
    try {
      var v = document.getElementById("watch-video");
      if (!v || !v.videoWidth || !v.videoHeight) return "";
      return v.videoWidth + "\u00d7" + v.videoHeight;
    } catch (_e) { return ""; }
  }
  /* 形态格(真视频 / 混合视频)的规格位也带上时长 —— 只有一版画面时不会展开
   * 版本格, 时长就没有别的地方可显示了。读的是正在放的那个元素, 不另发请求。 */
  function resDurLabel() {
    var r = resLabel(), d = "";
    try {
      var v = document.getElementById("watch-video");
      if (v && isFinite(v.duration) && v.duration > 0) d = fmtDur(v.duration);
    } catch (_e) {}
    if (r && d) return r + " \u2022 " + d;
    return r || d;
  }

  /* 当前作品真实可用的画面形态。
   *
   * ⚠ 判据必须来自后端 visual_kind, 【绝不】用"有没有 mp4"来猜 —— 实测(2026-08-23):
   * 已发布作品里 engines.video_cents > 0 的数量 = 0, 也就是说平台今天那 99 个 mp4
   * 全是我们自己用封面拼出来的幻灯片视频, 一个真视频都没有。按"有 mp4 = 真视频"来标,
   * 屏幕上就是在撒谎。后端没给 visual_kind 时一律按【幻灯】处理 —— 宁可少标, 绝不错标。
   * 等用户以后真的加了视频, 后端把 kind 升成 video/hybrid, 这里自然长出三颗。 */
  /* CSSOS_WAVE_2473 20261209 — Jing:「圆点就是一个间隔符号…不然 ♪N 的数字会和时长/
   * 其他内容混在一起(之前发生过)。」于是【全部胶囊轨统一】用实心圆点 \u2022,
   * 原来的中间圆点 \u00b7 太细, 在小字号下几乎看不见, 起不到隔开两个数字的作用。
   * 我第一版只改了 ♪ 那一轨、把画面这轨留着 —— 那是过度自我限制, Jing 当场纠正:
   * 这不是"他只说了 ♪", 而是"分隔符"这件事本来就该全平台一个样。 */
  /* ── W2469 · 版本格 ───────────────────────────────────────────────────
   * 胶囊原来只管【形态】(真视频/混合/幻灯), 不管【版本】: 它读的是
   * preview_video_url 这一个单值, 所以一个作品永远只能摆出一格画面。
   * 旧版本的行和字节都在 work_media_versions 里留着(一版一行, 天生无上限),
   * 缺的从来不是存储, 是【读】。这里把它读出来, 每一版摆一格。 */
  function versionList(w) {
    try {
      var a = (w && Array.isArray(w.video_versions)) ? w.video_versions : [];
      return a.filter(function (v) { return v && typeof v.url === "string" && v.url.trim(); });
    } catch (_e) { return []; }
  }
  /* W2549 — 合并进来的版本行 lang = "merged-<作品 id 前 8 位>"。带作品 id 是因为 cssos.visual.mode
   * 是全局偏好: 不带的话, 在这一首选的「第 5 版」会套到下一首合并作品上。 */
  function isMerged(v) { return String((v && v.lang) || "").indexOf("merged-") === 0; }
  /* CSSOS_WAVE_2556 20261230 — 现场版(Live Concert)。
   *
   * Jing:「和普通版并列, 并默认播放现场版, 之后才播放普通版。」
   *
   * 现场版里主角是【对着 ♪1 的歌声张嘴】的, 换到 ♪2/♪3(另一次演唱, 长短都不同)口型就全错。
   * 所以现场版的版本行 lang = "live-take<N>", N = 它对口型的那一版音乐:
   *   放 ♪N → 现场版;  放别的 ♪ → 普通版(版本表里 is_current 的那一条非现场版)。
   * 连播顺序 ♪1 → ♪2 于是自然就是「先现场版, 后普通版」。
   * 没有现场版的作品, 下面两个函数返回 0 / null, 一切照旧。 */
  function liveTake(v) {
    var m = /^live-take(\d+)(?:@[0-9a-f]+)?$/.exec(String((v && v.lang) || ""));
    return m ? Number(m[1]) : 0;
  }
  /* CSSOS_WAVE_2579 20261231 — a live film can be bound to ONE recording: lang = "live-take1@<audio hash>".
   * A work may have several voices and each voice has its own take 1 (《春风得意》: the June original and
   * a later remake), so the take number alone would put the film on the wrong song. Bound films only
   * follow the audio file that is really playing; unbound ones keep following the take number. */
  function liveAudio(v) {
    var m = /^live-take\d+@([0-9a-f]{8,})$/.exec(String((v && v.lang) || ""));
    return m ? m[1] : "";
  }
  function audioIs(hash) {
    var a = document.getElementById("watch-audio-preview");
    return !!a && String(a.currentSrc || a.src || "").indexOf("aud-" + hash) >= 0;
  }
  function liveFits(v) {
    var n = liveTake(v), h = liveAudio(v);
    return !!n && (h ? audioIs(h) : n === activeTake());
  }
  /* 在播第几版音乐: 切 ♪ 的那一刻由胶囊登记(W2176)。带 workId, 换作品不会串。 */
  function activeTake() {
    try {
      var c = globalThis.__cssosActiveTakeCover;
      if (c && String(c.workId || "") === curWorkId()) return Number(c.take) || 1;
    } catch (_e) {}
    return 1;
  }
  /* 有现场版的作品, 此刻该放哪一条画面。 */
  function concertPick(w) {
    var vers = versionList(w), live = null, normal = null, any = false;
    vers.forEach(function (v) {
      var n = liveTake(v);
      if (n) { any = true; if (liveFits(v)) live = v; }
      else if (v.is_current === true && !normal) normal = v;
    });
    return any ? (live || normal) : null;
  }
  function verKey(v) { return "ver:" + String(v.key || (String(v.lang || "") + "|" + v.version)); }
  /* CSSOS_WAVE_2474c — 哪一条版本行是【幻灯渲染版】。
   * 两个判据都认, 因为两者各自会漏:
   *  · lang === "canon-slideshow" 是 W2474 入库时打的显式标记 —— 最可靠, 但只有新行有;
   *  · 文件名 canon- 是平台给"幻灯渲染 MV"的既有命名(对照 epic-/film-/vid-),
   *    存量行只有这个线索。
   * 判不出来就返回 "" —— 宁可不切, 也不要切到一条不知道是什么的片子上。 */
  function slideshowRenderUrl(w) {
    try {
      var vers = versionList(w);
      for (var i = 0; i < vers.length; i++) {
        var v = vers[i];
        var lang = String(v.lang || "").toLowerCase();
        var base = String(v.url || "").split("?")[0].split("/").pop().toLowerCase();
        if (lang === "canon-slideshow" || base.indexOf("canon-") === 0) return String(v.url || "");
      }
    } catch (_e) {}
    return "";
  }
  function isRealVideoWork(w) {
    try { return (w && w.is_real_video_mv === true) || String((w && w.visual_kind) || "").toLowerCase() === "video"; }
    catch (_e) { return false; }
  }
  /* 版本的规格文字: 库里存了分辨率就显示分辨率(Jing 要的"不同的分辨率版本"),
   * 没存就退回时长。各版时长本来就不同(342 / 348 …), 足以区分。 */
  var _metaCache = {};    // url(路径) → { res: "1470\u00d7630", dur: 342 }
  var _metaPending = {};
  /* 库里没有存分辨率的列, 所以这里【懒探测】: 每一版只取一次 metadata
   * (preload="metadata", 不下整片), 拿到就缓存并重画一次胶囊。
   *
   * 顺手把【时长】也取了 —— 同一次 metadata 本来就带着它, 不多一次请求。
   * 这很有用: 库里 'original' 那几行的 duration_secs 是空的, 靠探测就能补上,
   * 不必为了显示一个数字去改表。(与「每颗 ♪ 的时长必须实测」是同一条道理:
   * 时长要么实测, 要么就别假装知道。) */
  function probeMeta(url) {
    var k;
    try { k = new URL(url, location.href).pathname; } catch (_e) { k = String(url); }
    if (_metaCache[k]) return _metaCache[k];
    if (_metaPending[k]) return null;
    _metaPending[k] = 1;
    try {
      var el = document.createElement("video");
      el.preload = "metadata";
      el.muted = true;
      el.addEventListener("loadedmetadata", function () {
        var w = el.videoWidth || 0, h = el.videoHeight || 0;
        var d = (isFinite(el.duration) && el.duration > 0) ? el.duration : 0;
        _metaCache[k] = {
          res: (w > 0 && h > 0) ? (w + "\u00d7" + h) : "",
          dur: d,
        };
        delete _metaPending[k];
        try { el.removeAttribute("src"); el.load(); } catch (_e1) {}
        try {
          var bar = document.getElementById("watch-language-pill");
          if (bar) bar.dataset.visualSig = "";       // 让下一次 sync 带上新规格重画
        } catch (_e2) {}
      }, { once: true });
      el.addEventListener("error", function () { delete _metaPending[k]; }, { once: true });
      el.src = url;        // 绝不写空串(W2415): 这里一定有值, 调用处已过滤
    } catch (_e) { delete _metaPending[k]; }
    return null;
  }
  /* 时长写成 m:ss —— "5:42" 比 "342s" 好读, 而且不会被误当成别的数字。 */
  function fmtDur(sec) {
    var t = Math.round(Number(sec) || 0);
    if (t <= 0) return "";
    var m = Math.floor(t / 60), ss = t % 60;
    return m + ":" + (ss < 10 ? "0" : "") + ss;
  }
  /* Jing 2026-12-09:「每个版本不但要表明分辨率, 还要时长。」
   * 两样【都显示】, 不是二选一。时长优先用库里的值(写入时就量好的),
   * 库里为空才用探测值。分辨率只能靠探测, 探到之前先只显示时长。 */
  function verSpec(v) {
    var u = String((v && v.url) || "").trim();
    if (!u) return "";
    // W2549 — 合并作品一次列十几版, 时长库里都有; 不为了分辨率同时开十几个 <video>。
    if (isMerged(v) && v.duration_secs) return fmtDur(v.duration_secs);
    var m = probeMeta(u);
    var res = (m && m.res) || "";
    var dur = fmtDur((v && v.duration_secs) || (m && m.dur) || 0);
    if (res && dur) return res + " \u2022 " + dur;
    return res || dur;
  }
  /* 库里的标签也要【当成翻译键】送进 tr() —— 这是 W2470 语言宪法第四节:
   * 存进数据库的展示文案, 翻译链本来够不着它, 写英文也只是"英文硬编码"。
   * 送进 tr() 之后, 英文用户看到原文、其余语言由 W210 链翻译, 才算真的国际化。
   * 前提是标签【只写概念、不带数字】—— "Recut (Take 2)" 是一个键,
   * "Recut (348s)/(407s)/(378s)" 就是三个键。数字一律交给 spec 位。 */
  function verLabel(v) {
    var s = String((v && v.label) || "").trim();
    if (s) return T(s);
    return T("Version") + " " + String((v && v.version) || "?");
  }
  /* 比【路径】不比整串 URL: 播放地址带短时效签名 token, 比整串会每次都判成
   * "换了一版" → 每 2 秒 reload 一次视频。 */
  function samePath(a, b) {
    try { return new URL(a, location.href).pathname === new URL(b, location.href).pathname; }
    catch (_e) { return String(a) === String(b); }
  }
  /* 换版本 = 换 <video> 的 src。三条硬规矩, 一条都不能省:
   *  1. 绝不写 src="" —— 空串会被解析成【首页地址】, 那是 Safari 强退的真因(W2415)。
   *     拿不到地址就【不换】, 保持现状。
   *  2. 对回【音频】的进度, 不是视频自己的 —— 四轨分离, 歌声在
   *     <audio#watch-audio-preview>(W653 单一音频权威), 只对视频会音画分家。
   *     这与 cssosSeekBy 是同一条规矩, 刻意照抄, 不另写一套。
   *  3. 各版时长不同(342 / 348 …), seek 目标必须夹在新版时长内。 */
  function switchVersion(key, w) {
    var vers = versionList(w), hit = null;
    for (var i = 0; i < vers.length; i++) if (verKey(vers[i]) === key) { hit = vers[i]; break; }
    if (!hit) return;
    switchToUrl(hit.url);
  }
  /* CSSOS_WAVE_2474c 20261209 — 原来这段换 src 的逻辑只长在 switchVersion 里。
   * 形态格(幻灯/混合/真视频)也要换片源了(见下面 applyForm), 抽出来【复用同一份】,
   * 而不是在 applyForm 里再写一遍 —— 上面那三条硬规矩抄一遍就等于埋三个坑。 */
  var _detour = "";      // 本模块自己换上去的那条片源(见 backToMain)
  /* W2558 — 此刻该放哪条画面, 给独播器(app.solo-player.js)问的。它每 2 秒把画面拉回
   * 「作品默认视频」, 不知道胶囊已经换了版本 → 两边互相抢, 放 ♪2 时画面每 2 秒跳回一次
   * 现场版(线上实测)。带作品 id: 换了作品就不算数, 防串台那条规矩不受影响。 */
  var _want = null;      // { workId, url }
  globalThis.cssosVisualWant = function (workId) {
    return (_want && _want.workId === String(workId || "") && _want.workId === curWorkId()) ? _want.url : "";
  };
  function switchToUrl(url) {
    var want = String(url || "").trim();
    if (!want) return;
    var v = document.getElementById("watch-video");
    if (!v) return;
    _want = { workId: curWorkId(), url: want };
    var now = String(v.currentSrc || v.src || "");
    if (now && samePath(now, want)) return;          // 已经是这一版
    _detour = want;
    var a = document.getElementById("watch-audio-preview");
    var usable = function (el) {
      return !!(el && (el.currentSrc || el.src) && isFinite(el.duration) && el.duration > 0);
    };
    var t = usable(a) ? (a.currentTime || 0) : (isFinite(v.currentTime) ? v.currentTime : 0);
    var wasPlaying = !v.paused;
    var ws = document.querySelector("#watch-panel .watch-screen") || document.querySelector(".watch-screen");
    if (ws) ws.classList.remove("watch-screen-audio-fallback");
    /* W2556 — 换 src 会让上一条还没落地的 play() 以 AbortError 收场, 而
     * app.video-slideshow-fallback.js 把 AbortError 也当成「浏览器不许播」→ 把画面藏掉,
     * 之后没人还回来(实测 ♪2 切回 ♪1: 歌在唱, 画面一直藏着)。
     * 新片子一能播就说明不是被拦, 把画面还回去; 真被拦的话下一次 play() 被拒会再藏。 */
    v.addEventListener("canplay", function () {
      try {
        if (_detour !== want || !samePath(String(v.currentSrc || v.src || ""), want)) return;
        if (ws) ws.classList.remove("watch-screen-audio-fallback");
        if (typeof globalThis.__cssosFallbackShowVideo === "function") globalThis.__cssosFallbackShowVideo(v);
      } catch (_e3) {}
    }, { once: true });
    try {
      v.src = want;
      v.load();
      v.addEventListener("loadedmetadata", function onMeta() {
        try { v.removeEventListener("loadedmetadata", onMeta); } catch (_e0) {}
        try {
          var d = (isFinite(v.duration) && v.duration > 0) ? v.duration : 0;
          v.currentTime = d ? Math.max(0, Math.min(d - 0.1, t)) : 0;
        } catch (_e1) {}
        if (wasPlaying) { try { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (_e2) {} }
      }, false);
    } catch (_e) {}
  }

  /* CSSOS_WAVE_2544 20261228 — 切回主片源, 但【只撤销本模块自己换过的】。
   *
   * W2474c 的第一版是混合/真视频格无条件 switchToUrl(videoUrl(w))。而混合格是绝大多数作品的
   * 【默认落位】, 每次进作品都会跑到这里; videoUrl() 又先取 final_mv_url —— 实测 133 部作品的
   * final_mv 和播放器正在放的 preview_video_url 不是同一条(final 是没剥音轨的旧成片) →
   * 用户什么都没点, 画面就被换掉, 还会带出第二份声音。
   * 选片源是播放器的事; 这里只负责把自己从幻灯/版本格绕出去的那一步绕回来。 */
  function backToMain(w) {
    var cp = concertPick(w);                 // W2556 — 有现场版: 按在播的 ♪ 决定, 不看 _detour
    if (cp) { switchToUrl(cp.url); return; }
    if (!_detour) return;
    var v = document.getElementById("watch-video");
    var now = String((v && (v.currentSrc || v.src)) || "");
    var mine = !!now && samePath(now, _detour);
    if (mine) switchToUrl((w && w.preview_video_url) || videoUrl(w));
    else _want = null;
    _detour = "";
  }

  /* W2469b(Jing 2026-12-09)——【三种形态恒列】, 版本挂在真视频之下。
   *
   * 改之前这里是三选一: visual_kind 是什么就只摆哪一格, 于是绝大多数作品的胶囊
   * 只有【幻灯】一格, 用户根本看不出还有别的形态。Jing: 「多画面胶囊必须列出
   * 幻灯片/混合视频/真视频, 真视频之下可能还需要列出不同的分辨率版本。」
   *
   * 这一版作品没有的形态【照列但标为不可用】—— 列出来是为了让用户知道有这回事,
   * 点它不会把画面弄黑(黑屏比少一格糟得多)。 */
  function forms() {
    var w = curWork();
    if (!w) return [];
    var vu = videoUrl(w), slides = slideList(w);
    var kind = String((w.visual_kind || "")).toLowerCase();
    var nFrames = Number(w.visual_frames || 0) || 0;
    var n = nFrames || slides.length || 1;
    n = Math.min(Math.max(n, 1), Math.max(coverCount(), nFrames || 1));

    var hasFile   = !!vu;                                   // 有没有一条可放的 mp4
    var hasSlides = slides.length > 0;
    var isReal    = (w.is_real_video_mv === true) || kind === "video";

    var out = [];
    out.push({ key: "slides", glyph: "\ud83d\uddbc", label: T("Slideshow"),
               spec: String(n) + " " + T("img"), n: n, rendered: hasFile,
               avail: hasSlides || hasFile });
    out.push({ key: "hybrid", glyph: "\ud83c\udf9e", label: T("Hybrid video"),
               spec: hasFile ? resDurLabel() : "", avail: hasFile && hasSlides });
    out.push({ key: "video", glyph: "\ud83c\udfac", label: T("Real video"),
               spec: hasFile ? resDurLabel() : "", avail: isReal && hasFile });

    /* 版本格只在【真视频被选中】时展开 —— 它们是真视频的下一层, 不是平级的第四种形态。
     * 两版以上才展开: 只有一版时多一格是噪音。 */
    var vers = versionList(w);
    /* W2556 — 有现场版就把各版直接列出来(用户才看得见「现场版 / 普通版」并列):
     * 现场版在前, 当前普通版次之, 其余照原顺序。 */
    var hasLive = vers.some(liveTake);
    if (hasLive) {
      var rank = function (v) { return liveTake(v) ? 0 : (v.is_current === true ? 1 : 2); };
      vers = vers.slice().sort(function (a, b) { return rank(a) - rank(b); });
    }
    var sel = pref();
    /* W2549 — 同名合并的作品: 并进来的每一版画面都要选得到。它们多是幻灯, 没有「真视频」
     * 可展开, 所以直接列出来。其它作品的展开规则不变。 */
    if (vers.length >= 2 && (hasLive || vers.some(isMerged) || sel === "video" || String(sel).indexOf("ver:") === 0)) {
      vers.forEach(function (ver) {
        out.push({
          key: verKey(ver), glyph: "\ud83c\udfa5", label: verLabel(ver),
          spec: verSpec(ver), avail: true, isVer: true, liveTake: liveTake(ver), liveAudio: liveAudio(ver),
        });
      });
    }
    return out;
  }

  /* 选中哪一种: 用户选过的优先; 否则按【作品本来的形态】落位(真视频 > 混合 > 幻灯),
   * 而不是列表第一格 —— 三格恒列之后, 第一格永远是幻灯, 照旧写法会把真视频作品
   * 默认显示成幻灯。
   *
   * CSSOS_WAVE_2474 20261209 — Jing:「默认优先播放真视频, 如果同时有幻灯片/
   * 混合视频/真视频的时候。」优先级本来就在下面那行 order 里, 真正拦住它的是上面
   * 这一句【认偏好时没查这一形态在本作品可不可用】:
   *
   *   · cssos.visual.mode 是【全局】键, 不是按作品存的。用户在某个只有幻灯的作品上
   *     点过一次"幻灯", 之后每一个作品都落在幻灯 —— 哪怕那个作品有真视频。
   *     Jing 要的"默认优先真视频"于是永远轮不到。
   *   · 反过来更糟: 偏好是 "video" 而这个作品没有真视频时, 这里照样返回 "video",
   *     applyForm 走 else 分支把幻灯回落层撤掉 → 屏幕全黑。点击那条路有 `if (!ok) return`
   *     守着, 偏偏【默认落位】这条路没有, 所以是静默黑屏, 不是点出来的。
   *
   * 改成只在【本作品真有这一形态】时才认偏好。用户的主动选择仍然最高优先
   * (导演铁律: 用户干预 > 系统默认), 只是不再把一个作品的选择强加到另一个
   * 装不下它的作品上。 */
  /* CSSOS_WAVE_2558 20261230 — 画面必须跟着 ♪ 走。
   * Jing:「当播放到♪2, ♪3 的时候, 必须自动切换到相应的版本视频。」
   *
   * W2556 只让「现场版」格跟着 ♪; 手动点过一次【普通版】就写进全局偏好, 从此换到哪个 ♪、
   * 下次打开都钉死在那一条上(线上实测)。有现场版的作品里, 手选的版本格现在只管
   * 【这一部 + 正在放的这一颗 ♪】: 换 ♪ 或重开, 都回到自动配对。
   * 没有现场版的作品照旧认全局偏好。 */
  var _pin = null;                         // { workId, take, key }
  function setPin(key) { _pin = { workId: curWorkId(), take: activeTake(), key: key }; }
  function pinned(key) {
    if (_pin && (_pin.workId !== curWorkId() || _pin.take !== activeTake())) _pin = null;   // 换过就作废, 换回来也不恢复
    return !!_pin && _pin.key === key;
  }
  function chosen(list) {
    var p = pref(), w = curWork(), cp = concertPick(w);
    var cpKey = cp ? verKey(cp) : "";        // W2556
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === p && list[i].avail !== false) {
        if (!cpKey) return p;
        // 选过「真视频」, 或选过现场版但现在放的是别的 ♪ → 由在播的 ♪ 决定。
        var picked = versionList(w).filter(function (v) { return verKey(v) === p; })[0];
        return (p === "video" || liveTake(picked) || (picked && !pinned(p))) ? cpKey : p;
      }
    }
    if (cpKey) return cpKey;
    var byKey = {};
    list.forEach(function (f) { byKey[f.key] = f; });
    var order = ["video", "hybrid", "slides"];
    for (var k = 0; k < order.length; k++) {
      if (byKey[order[k]] && byKey[order[k]].avail) return order[k];
    }
    return list.length ? list[0].key : "";
  }

  /* 真正切换画面层。幻灯/混合都要把帧喂给幻灯模块; 真视频要把幻灯撤下来。 */
  function applyForm(key) {
    var w = curWork();
    if (String(key || "").indexOf("ver:") === 0) { switchVersion(key, w); return; }
    var ws = document.querySelector("#watch-panel .watch-screen") || document.querySelector(".watch-screen");
    var slides = slideList(w);
    try {
      if (key === "slides") {
        /* ⚠ 幻灯若【已渲染成 mp4】(今天绝大多数作品), 那条 mp4 本身就是幻灯 ——
         * 此时挂 audio-fallback 会把 video 压到 opacity:0.1, 等于把幻灯本体关掉,
         * 屏幕反而变空。只有没有渲染视频、需要实时放封面时才挂。
         *
         * CSSOS_WAVE_2474c 20261209 — Jing:「选幻灯时切到那条 canon-*。」
         * 上面那句注释的前提是【preview_video_url 就是幻灯渲染版】—— 在今天以前成立,
         * 因为绝大多数作品只有那一条 mp4。可一旦作品挂上真视频, videoUrl(w) 返回的
         * 就是真视频了, 于是"有 mp4"为真 → 撤掉回落层 → 真视频以全不透明盖在上面,
         * 幻灯层在它背后看不见。【选幻灯, 放出来的是真视频】, 三格变成两格半。
         * 《白鹤报恩》是第一个同时有三形态的作品, 这个毛病从它起看得见。
         *
         * 改法分三种情形, 一种都不能漏:
         *  a) 主片源是真视频、库里又有幻灯渲染版(canon-*)→ 切过去。这是 Jing 要的那条。
         *     W2544: 必须限定【真视频作品】。纯幻灯作品的主片源本来就是幻灯, 而版本列表里
         *     常有新旧两条 canon-*(《小野小町》各场都是), 取第一条会把画面换回旧版。
         *  b) 没有渲染版, 但作品的主片源【是真视频】→ 不能拿真视频冒充幻灯,
         *     挂回落层 + 放封面图。这正是 W789 给"浏览器拦视频"做的那条图片路径,
         *     也是纯音频场景真正顶上去的东西(canon 同样是视频, 拦视频时一样被拦)。
         *  c) 没有渲染版, 主片源本来就是幻灯 mp4 → 原样不动(今天绝大多数作品)。 */
        var canonUrl = isRealVideoWork(w) ? slideshowRenderUrl(w) : "";
        if (canonUrl) {
          switchToUrl(canonUrl);                                   // (a)
          if (ws) ws.classList.remove("watch-screen-audio-fallback");
        } else if (isRealVideoWork(w)) {
          if (ws) ws.classList.add("watch-screen-audio-fallback");  // (b)
        } else {
          var renderedSlideshow = !!videoUrl(w);                    // (c)
          if (ws) {
            if (renderedSlideshow) ws.classList.remove("watch-screen-audio-fallback");
            else ws.classList.add("watch-screen-audio-fallback");
          }
        }
        if (typeof globalThis.cssmvSetCoverSlides === "function") {
          globalThis.cssmvSetCoverSlides(slides.slice(0, Math.min(slides.length, coverCount())));
        }
      } else if (key === "hybrid") {
        /* 混合: 视频照放, 幻灯层留着垫底 —— 视频有空档/放不出时画面不会塌成黑屏。
         * W2474c: 必须【切回主片源】。幻灯格现在会把 src 换成 canon-*,
         * 不切回来的话, 从幻灯点回混合/真视频, 放的还是那条幻灯渲染版。 */
        backToMain(w);
        if (ws) ws.classList.remove("watch-screen-audio-fallback");
        if (typeof globalThis.cssmvSetCoverSlides === "function") {
          globalThis.cssmvSetCoverSlides(slides.slice(0, Math.min(slides.length, coverCount())));
        }
      } else {
        /* 真视频: 撤掉幻灯回落层, 画面完全交给视频。(W2474c: 同上, 切回主片源。) */
        backToMain(w);
        if (ws) ws.classList.remove("watch-screen-audio-fallback");
      }
    } catch (_e) {}
  }

  /* 把画面 cell 同步进多语言/多声线那条同一轨道(复用 .cssos-cell → 自动继承胶囊宪法凸嵌凹)。 */
  function sync() {
    var bar = document.getElementById("watch-language-pill");
    if (!bar) return;
    var list = forms();
    var sel = chosen(list);

    // 签名: 形态集合 + 选中项 + 规格文字。没变就不动 DOM(避免 MutationObserver 自激)。
    var sig = list.map(function (f) { return f.key + ":" + (f.spec || ""); }).join(",") + "|" + sel + "|" + activeTake();
    /* W2549 — 签名没变【且格子还在】才跳过。语言轨晚到时 render() 会 innerHTML="" 整条重画,
     * 签名却留着 → 画面格被清掉后再也不补, 整个「画面」组是空的(线上实测)。 */
    if (bar.dataset.visualSig === sig && (!list.length || bar.querySelector(".cssos-cell-visual[data-visual]"))) return;
    bar.dataset.visualSig = sig;

    // 清掉旧的画面 cell
    [].slice.call(bar.querySelectorAll(".cssos-cell-visual")).forEach(function (el) { el.remove(); });

    list.forEach(function (f) {
      var b = document.createElement("button");
      b.type = "button";
      var ok = (f.avail !== false);
      b.className = "cssos-cell cssos-cell-visual" + (f.key === sel ? " active" : "") + (ok ? "" : " cssos-cell-unavail");
      if (!ok) { b.dataset.unavail = "1"; b.style.opacity = "0.42"; }
      b.dataset.visual = f.key;
      b.setAttribute("data-pill-key", "vis-" + f.key);
      var g = document.createElement("span"); g.className = "lang-flag"; g.textContent = f.glyph;
      var n = document.createElement("span"); n.className = "lang-name"; n.textContent = f.label;
      b.appendChild(g); b.appendChild(n);
      if (f.spec) { var sp = document.createElement("span"); sp.className = "cssos-vspec"; sp.textContent = "\u2022 " + f.spec; b.appendChild(sp); }
      b.title = f.label + (f.spec ? " \u2022 " + f.spec : "")
        + (ok ? "" : " \u2022 " + T("not available for this work"));
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        /* 不可用的形态: 照列(让用户知道有这回事), 但点了【什么都不做】——
         * 切过去只会得到黑屏, 黑屏比少一格糟得多。 */
        if (!ok) return;
        setPref(f.key);                 // ← 用户手动选过 → 从此以它为准
        setPin(f.key);                  // W2558
        /* W2556 — 现场版只配它对口型的那一版音乐: 正在放别的 ♪ 时点它, 连歌一起切过去。 */
        if (f.liveAudio) {                // W2579 — bound to one recording, which may be another voice
          if (!audioIs(f.liveAudio) && typeof globalThis.cssosPlayRecording === "function") globalThis.cssosPlayRecording(f.liveAudio);
        } else if (f.liveTake && f.liveTake !== activeTake()) {
          var tb = bar.querySelector('.cssos-cell-take[data-take="' + f.liveTake + '"]');
          if (tb) tb.click();
        }
        bar.dataset.visualSig = "";     // 强制下一次 sync 重画选中态
        applyForm(f.key);
        sync();
        if (typeof globalThis.cssosLangPillRepaint === "function") globalThis.cssosLangPillRepaint();
      }, false);
      bar.appendChild(b);
    });

    bar.dataset.nVisual = String(list.length);
    if (sel) applyForm(sel);
    if (typeof globalThis.cssosLangPillRepaint === "function") globalThis.cssosLangPillRepaint();
  }

  globalThis.cssosSyncVisualPills = sync;

  /* 作品换了 / 视频元数据到了(清晰度这时才知道) → 重算。 */
  function wire() {
    var v = document.getElementById("watch-video");
    if (v && !v.__cssosVisPillWired) {
      v.__cssosVisPillWired = true;
      ["loadedmetadata", "resize"].forEach(function (ev) {
        try { v.addEventListener(ev, function () { try { document.getElementById("watch-language-pill").dataset.visualSig = ""; } catch (_e) {} sync(); }, { passive: true }); } catch (_e) {}
      });
    }
  }
  /* W2556 — 换 ♪ 那一刻就重算画面, 不等 2 秒一次的轮询(否则 ♪2 开头还挂着现场版的口型)。 */
  try { document.addEventListener("loadstart", function (e) {
    if (e.target && e.target.id === "watch-audio-preview") setTimeout(function () { try { sync(); } catch (_e) {} }, 0);
  }, true); } catch (_e) {}
  try { window.addEventListener("cssos:work-id-changed", function () {
    try { document.getElementById("watch-language-pill").dataset.visualSig = ""; } catch (_e) {}
    wire(); sync();
  }, { passive: true }); } catch (_e) {}

  function start() { wire(); sync(); setInterval(function () { try { wire(); sync(); } catch (_e) {} }, 2000); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
