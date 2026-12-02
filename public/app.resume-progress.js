/* CSSOS_RESUME_PROGRESS 20260506 — Jing
 *
 * Persistent watch progress. When you stop mid-MV (close, switch
 * tabs, navigate away, browser crash) and come back to that work, the
 * player picks up from where you left off.
 *
 * Storage:
 *   localStorage.cssos_resume_<work_id> = { t: <seconds>, ts: <epoch_ms> }
 *
 * Behavior:
 *   - Every 5 s of timeupdate, snapshot currentTime keyed by the
 *     active work id. (Cheap. localStorage write is single-digit
 *     microseconds.)
 *   - On loadedmetadata, look up the saved t. Only resume if:
 *       • t is between 5 s and (duration - 10 s) — otherwise the
 *         start/end was effectively the natural choice
 *       • record is newer than 30 days
 *   - On ended event, clear the entry — finished works don't resume.
 *   - Cap stored entries at 200 to keep localStorage compact; oldest
 *     are evicted when the cap is reached.
 *
 * Public API: cssosResume.clear(workId?) — wipe one or all entries.
 */
(function () {
  "use strict";

  var KEY_PREFIX = "cssos_resume_";
  var INDEX_KEY = "cssos_resume_index";
  var SNAPSHOT_INTERVAL_MS = 5000;
  var MIN_RESUME_SECONDS = 5;
  var TAIL_BUFFER_SECONDS = 10;
  var MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
  var MAX_ENTRIES = 200;
  /* W2429c — 原来这里有个 RESUME_WINDOW_SECONDS = 12 的"续播窗口", 已删。
   * 它赌的是"12 秒内应用一定就绪", 而整页加载时并不一定 —— 赌输了就永远从 0 播。
   * 现在改成一直试到有定论为止(见 bindMedia 里的 checked), 不靠时间窗。 */

  function readIndex() {
    try {
      var raw = localStorage.getItem(INDEX_KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.filter(function (s) { return typeof s === "string"; }) : [];
    } catch (_e) { return []; }
  }
  function writeIndex(list) {
    try { localStorage.setItem(INDEX_KEY, JSON.stringify(list.slice(-MAX_ENTRIES))); } catch (_e) {}
  }
  function pruneIfNeeded(workId) {
    var idx = readIndex();
    var pos = idx.indexOf(workId);
    if (pos !== -1) idx.splice(pos, 1);
    idx.push(workId);
    if (idx.length > MAX_ENTRIES) {
      var dropped = idx.splice(0, idx.length - MAX_ENTRIES);
      dropped.forEach(function (id) {
        try { localStorage.removeItem(KEY_PREFIX + id); } catch (_e) {}
      });
    }
    writeIndex(idx);
  }

  /* W2429 20261202 — 这个模块【已经静默死了很久】。
   *
   * 它唯一的作品 id 来源是 globalThis.currentWatchPreviewWork, 而那个全局早就不存在了
   * (实测 typeof 为 "undefined")。于是 getCurrentWorkId() 恒返回空串 →
   * 快照不写、恢复不读, 两头都是空操作。现场证据: 正在播到 139 秒时, localStorage 里
   * 那条记录还停在 9 天前的 {"t":22}。崩溃重载后同一首从 0 开始, 就是这么来的。
   *
   * 改成按顺序问四个来源, 全都是现在真实存在的:
   *   cssosCurrentWorkId() → cssosCurrentWork() → #watch-panel[data-active-work-id]
   *   → 旧的 currentWatchPreviewWork(留着, 万一哪天又有了) → URL 的 ?cssMV=
   *
   * 不留"静默失败": 取不到 id 时在 verbose 控制台吼一声, 不再默默什么都不做 ——
   * 这个 bug 能藏这么久, 正因为它失败时毫无声息。 */
  var _warnedNoId = false;
  function getCurrentWorkId() {
    try {
      var f = globalThis.cssosCurrentWorkId;
      if (typeof f === "function") { var id = String(f() || "").trim(); if (id) return id; }
    } catch (_e) {}
    try {
      var g = globalThis.cssosCurrentWork;
      if (typeof g === "function") {
        var v = g();
        var id2 = String((v && (v.id || v.work_id)) || v || "").trim();
        if (id2 && id2 !== "[object Object]") return id2;
      }
    } catch (_e) {}
    try {
      var p = document.getElementById("watch-panel");
      var id3 = p && String(p.getAttribute("data-active-work-id") || "").trim();
      if (id3) return id3;
    } catch (_e) {}
    var w = globalThis.currentWatchPreviewWork;
    if (w && (w.id || w.work_id)) return String(w.id || w.work_id).trim();
    try {
      var sp = new URLSearchParams(window.location.search);
      var fromUrl = String(sp.get("cssMV") || "").trim();
      if (fromUrl) return fromUrl;
    } catch (_e) {}
    if (!_warnedNoId) {
      _warnedNoId = true;
      try {
        var O = globalThis.__cssosConsoleOrig;
        (O && O.warn ? O.warn : console.warn)(
          "[cssos-resume] 取不到当前作品 id —— 续播功能这一会儿是停的。" +
          "检查 cssosCurrentWorkId / #watch-panel[data-active-work-id]。");
      } catch (_e2) {}
    }
    return "";
  }

  /* 版本身份只能是音频 URL, 不能是作品 id ——
   * 一个作品有 ♪1..♪N(多声线胶囊), 只按作品 id 存会把 ♪1 的进度续到 ♪3 上。
   * 四轨分离下声音的权威是 <audio>; 没有音轨的作品(纯视频)才退回 <video>。 */
  function currentSrcTag() {
    try {
      var a = document.getElementById("watch-audio-preview");
      if (a && a.currentSrc) return String(a.currentSrc).slice(-40);
      var v = document.getElementById("watch-video");
      if (v && v.currentSrc) return "V" + String(v.currentSrc).slice(-40);
    } catch (_e) {}
    return "";
  }

  function readResume(workId) {
    if (!workId) return null;
    try {
      var raw = localStorage.getItem(KEY_PREFIX + workId);
      if (!raw) return null;
      var rec = JSON.parse(raw);
      if (!rec || typeof rec.t !== "number" || rec.t <= 0) return null;
      if (Date.now() - Number(rec.ts || 0) > MAX_AGE_MS) {
        // Expired — drop it.
        try { localStorage.removeItem(KEY_PREFIX + workId); } catch (_e) {}
        return null;
      }
      return rec;
    } catch (_e) { return null; }
  }
  function writeResume(workId, t) {
    if (!workId || !(t > 0)) return;
    /* W2429h —【根本性的那一道】: 小于 MIN_RESUME_SECONDS 的值永远不会被用来续播
     * (readResume 读到 t<5 就不续), 所以把它写进去只有一个效果 —— 把原来那个有用的断点抹掉。
     *
     * 这正是实测抓到的现场:
     *     2627ms watch-video 定论: src 不符
     *     2760ms ✎ 写入小值 t=0 ← timeupdate
     *     2798ms watch-audio-preview 定论: 没有记录      ← 40 秒就这么没的
     *
     * 只写不可能被用到的值, 是纯粹的信息损失。直接不写, 旧断点原样留着;
     * 真从头听的话, 5 秒后自然会被正常写入覆盖。 */
    if (t < MIN_RESUME_SECONDS) return;
    try {
      localStorage.setItem(KEY_PREFIX + workId,
        JSON.stringify({ t: Math.floor(t), ts: Date.now(), src: currentSrcTag() }));
      pruneIfNeeded(workId);
    } catch (_e) {}
  }
  function clearResume(workId) {
    /* W2429g — 断点在新页面上总是"没有记录", 而重载前明明还在。
     * 已经排除了视频轨覆盖(W2429f)和 ended 误清(W2429e), 不再猜: 把【谁删的】记下来。 */
    try {
      var T = globalThis.__cssosResumeTrace || (globalThis.__cssosResumeTrace = []);
      var who = String(new Error().stack || "").split("\n").slice(1, 4)
        .map(function (l) { return l.trim().replace(/https:\/\/[^/]+\//, "").replace(/\?v=[^:]*/, ""); }).join(" ← ");
      T.push(Math.round(performance.now()) + "ms 🗑 清除 " + String(workId || "全部").slice(0, 8) + " ← " + who);
      if (T.length > 40) T.shift();
    } catch (_e) {}
    if (workId) {
      try { localStorage.removeItem(KEY_PREFIX + workId); } catch (_e) {}
      var idx = readIndex().filter(function (s) { return s !== workId; });
      writeIndex(idx);
      return;
    }
    // Clear all
    readIndex().forEach(function (id) {
      try { localStorage.removeItem(KEY_PREFIX + id); } catch (_e) {}
    });
    writeIndex([]);
  }

  function bindMedia(el) {
    if (!el || el.dataset.cssosResumeBound === "1") return;
    el.dataset.cssosResumeBound = "1";
    try { (globalThis.__cssosResumeTrace || (globalThis.__cssosResumeTrace = []))
            .push(Math.round(performance.now()) + "ms 绑定 " + (el.id || el.tagName)); } catch (_e) {}
    var lastSnapshotAt = 0;
    var resumed = false;
    /* W2429c — 不再赌"谁先就绪"。
     *
     * 前两版都卡在同一个地方: 整页加载时 loadedmetadata / canplay 触发得比应用初始化早,
     * getCurrentWorkId() 还取不到 id, 于是 tryResume 直接 return 且【再也没人来试第二次】。
     * 实测证据: 同样这条恢复路径, 在已经跑起来的页面里对 <audio> 调一次 load(),
     * 立刻从 200 秒续上(轨迹 201→208, 稳); 而整页重载永远从 0 起。
     * 差别不是逻辑错, 是时机 —— 所以把时机这个变量整个去掉。
     *
     * 做法: 一直试到【真的续上】或【确认这一首没有可续的记录】为止(checked),
     * 不设时间窗。快照在 checked 之前一律不写, 免得把还没读到的断点覆盖成 0~5 秒
     * (之前 localStorage 里那个 {"t":0} 就是这么来的)。
     * 轮询只在没定论时跑, 一有定论立刻停 —— 不留常驻定时器。 */
    var checked = false;
    var pollId = 0;
    var stopPoll = function () { if (pollId) { clearInterval(pollId); pollId = 0; } };
    /* W2429d — 永久保留的决策轨迹(最多 40 条, 每条一个短字符串)。
     * 这个模块静默死了好几周没人发现, 正因为它每一步失败都悄无声息。
     * 代价: 一个最长 40 项的数组。换来的是下次再哑时一句 __cssosResumeTrace 就能看见卡在哪。 */
    var TRACE = globalThis.__cssosResumeTrace || (globalThis.__cssosResumeTrace = []);
    var trace = function (s) {
      try { TRACE.push(Math.round(performance.now()) + "ms " + (el.id || el.tagName) + " " + s);
            if (TRACE.length > 40) TRACE.shift(); } catch (_e) {}
    };
    var tryResume = function () {
      if (resumed || checked) { stopPoll(); return; }
      if (!isFinite(el.duration) || el.duration < MIN_RESUME_SECONDS + TAIL_BUFFER_SECONDS) {
        return;                                  // 时长还没出来 —— 继续试
      }
      var workId = getCurrentWorkId();
      if (!workId) return;                       // id 还没就绪 —— 不算有定论, 继续试
      var tag = currentSrcTag();
      if (!tag) return;                          // 源还没定 —— 同上
      var rec = readResume(workId);
      /* 到这里 id 和源都齐了, 可以下定论了。 */
      checked = true;
      stopPoll();
      if (!rec) { trace("定论: 没有记录 wid=" + workId.slice(0, 8)); return; }
      /* 只有【同一个音频 URL】才续。旧记录没有 src 字段, 一律不续:
       * 宁可从头播, 也不把 ♪1 的进度坐到 ♪3 身上。 */
      if (!rec.src || rec.src !== tag) {
        trace("定论: src 不符 存=" + String(rec.src).slice(-18) + " 现=" + tag.slice(-18)); return;
      }
      if (rec.t < MIN_RESUME_SECONDS) { trace("定论: t 太小 " + rec.t); return; }
      if (rec.t > el.duration - TAIL_BUFFER_SECONDS) { trace("定论: t 太靠后 " + rec.t + "/" + Math.round(el.duration)); return; }
      try {
        el.currentTime = rec.t;
        resumed = true;
        trace("✅ 续到 " + rec.t + "s");
        showResumeToast(rec.t);
        holdPosition(rec.t);
      } catch (_e) { trace("seek 抛异常: " + _e.message); }
    };
    /* W2429i — 续播写进去了, 却还是从头播。实测轨迹:
     *     2768ms ✅ 续到 50s        ← 我们确实写进去了
     *     17 秒后 现在 14s          ← 被拨回 0 重走
     * 加载后第 2.7 秒时应用自己的播放启动管线还在给音轨定位, 它排在我们后面, 把位置覆盖了。
     * (在【已经跑起来】的页面上手动 seek 到 150 秒是稳的 —— 所以不是"有人一直在压", 是启动期的先后。)
     *
     * 所以续完之后守一小会儿: 8 秒内每 400ms 看一眼, 位置被拨回去就再续一次, 最多 3 次。
     * 三个边界都是刻意的:
     *   · 有窗口(8s)—— 过了启动期就不再插手, 用户自己拖进度条是他的事;
     *   · 有次数(3)—— 万一真有人一直在压, 不陪它死磕成循环;
     *   · 判据是"掉回 target 之前很多"(>5s), 正常播放只会往前走, 不会触发。 */
    var holdPosition = function (target) {
      var tries = 0;
      var until = (globalThis.performance ? performance.now() : Date.now()) + 8000;
      var h = setInterval(function () {
        var nowMs = (globalThis.performance ? performance.now() : Date.now());
        if (nowMs > until || tries >= 3) { clearInterval(h); return; }
        if (el.currentTime < target - 5) {
          tries++;
          try { el.currentTime = target; trace("位置被拨回, 第 " + tries + " 次续回 " + target + "s"); } catch (_e) {}
        }
      }, 400);
    };
    var startPoll = function () {
      if (pollId || resumed || checked) return;
      pollId = setInterval(tryResume, 400);
    };
    startPoll();
    /* 应用换作品时 id 才真正落定 —— 这两个事件是最准的时机。 */
    ["cssos:work-id-changed", "cssos:work-changed"].forEach(function (ev) {
      document.addEventListener(ev, function () { checked = false; resumed = false; startPoll(); tryResume(); });
    });
    el.addEventListener("loadedmetadata", tryResume, { passive: true });
    el.addEventListener("canplay", tryResume, { passive: true });
    el.addEventListener("durationchange", tryResume, { passive: true });
    el.addEventListener("playing", tryResume, { passive: true });
    el.addEventListener("timeupdate", function () {
      /* W2429 第二刀 —— 上面那两个事件【来得太早】: loadedmetadata / canplay 触发时
       * 作品 id 往往还没就绪(应用还在初始化), getCurrentWorkId() 返回空 → 直接 return,
       * 而且 resumed 仍是 false 却再也没人来试第二次。实测: 记录里明明有 t=35,
       * 重载后仍从 0 播起。
       * 所以在开头这段窗口里【每次 timeupdate 都再试一次】, id 一就绪立刻续上。 */
      if (!resumed && !checked) tryResume();

      var now = Date.now();
      if (now - lastSnapshotAt < SNAPSHOT_INTERVAL_MS) return;
      lastSnapshotAt = now;
      var workId = getCurrentWorkId();
      if (!workId) return;

      /* 还没下定论之前绝不写 —— 不然重载后头几秒的快照会把【还没读到的那个断点】
       * 原地覆盖成 0~5 秒, 断点永久丢失。 */
      if (!resumed && !checked) return;

      /* W2429e —【断点总是丢的真凶, 第二面】。决策轨迹把时刻钉死了:
       *     2677ms watch-video         定论: src 不符
       *     2846ms watch-audio-preview 定论: 没有记录
       * 视频轨一下完定论, 它的 timeupdate 就开始往【作品级】记录里写【自己的】时间,
       * 那会儿才 0.x 秒 → Math.floor 成 {t:0} → 169 毫秒后音轨去读, 读到 t<=0,
       * readResume 判为 null = "没有记录", 音轨那 41 秒就这么被视频轨抹掉了。
       * (之前在 localStorage 里看到的那条 {"t":0} 也是这么来的。)
       *
       * 四轨分离下作品的时间轴归【声音权威】: 有音轨就是 <audio>, 纯视频作品才轮到 <video>。
       * 视频轨自己的播放位置不代表作品进度, 永远不许写进作品级记录。 */
      /* W2429h — 判据从「音轨有没有源」改成「页面上有没有音轨元素」。
       * 换源那一瞬音轨是空的, 按旧判据视频轨会临时当上"权威"并写进 t=0(实测 2760ms 那一条)。
       * 元素在不在是稳定的, currentSrc 有没有是会抖的 —— 判据要取稳定的那个。 */
      var _a = document.getElementById("watch-audio-preview");
      var _auth = _a || document.getElementById("watch-video");
      if (el !== _auth) return;

      writeResume(workId, el.currentTime);
    }, { passive: true });
    el.addEventListener("ended", function () {
      /* W2429d —【这就是断点总是丢的真凶】, 由决策轨迹一行点名:
       *     2661ms watch-video         定论: src 不符 存=…mp3 现=…mp4
       *     3004ms watch-audio-preview 定论: 没有记录 wid=508e4d1a
       * 重载前明明写进去了, 到了新页面却"没有记录"。
       *
       * 原因: ended 处理器同时绑在 <video> 和 <audio> 上。四轨分离下视频是独立一轨,
       * 常常比歌短得多(幻灯/短镜头), 视频一放完就 ended → 把整个作品的断点清掉,
       * 而音轨还在唱。于是每首歌刚开头断点就被抹了, 崩溃重载后只能从 0 开始。
       *
       * 两道闸:
       *   ① 只认【声音权威】那一轨 —— 有音轨时就是 <audio>, 纯视频作品才轮到 <video>;
       *   ② 必须真的放到了尾巴(距结束 < 3 秒), 否则不算"听完了"。 */
      var a = document.getElementById("watch-audio-preview");
      var soundAuthority = a || document.getElementById("watch-video");   // W2429h 同上: 取稳定判据
      if (el !== soundAuthority) { trace("ended 但不是声音权威, 不清"); return; }
      if (isFinite(el.duration) && el.duration - el.currentTime > 3) {
        trace("ended 但没到尾巴(" + Math.round(el.currentTime) + "/" + Math.round(el.duration) + "), 不清");
        return;
      }
      var workId = getCurrentWorkId();
      if (workId) { trace("听完了, 清掉断点"); clearResume(workId); }
    }, { passive: true });
    el.addEventListener("emptied", function () {
      trace("emptied → 重开判定");
      checked = false; startPoll();
      // Source switched — reset the resumed flag so the new source can
      // be re-resumed if applicable.
      resumed = false;
    }, { passive: true });
  }

  /* Subtle bottom-toast so the user knows we resumed (and can rewind
   * if they wanted to start over). Shown for 3 seconds, no buttons. */
  function showResumeToast(seconds) {
    var t = document.createElement("div");
    t.id = "cssos-resume-toast";
    var mm = Math.floor(seconds / 60);
    var ss = String(Math.floor(seconds) % 60).padStart(2, "0");
    var en = "Resumed at " + mm + ":" + ss;
    var zh = "从 " + mm + ":" + ss + " 续播";
    var lang = (navigator.language || "en").toLowerCase();
    t.textContent = lang.indexOf("zh") === 0 ? zh : en;
    t.style.cssText =
      "position:fixed;left:50%;bottom:32px;transform:translateX(-50%) translateY(8px);" +
      "z-index:2147483645;padding:8px 14px;border-radius:999px;" +
      "background:var(--panel-strong);color:var(--text);" +
      "font:500 12px/1 ui-monospace,monospace;letter-spacing:.04em;" +
      "border:1px solid rgba(0,245,160,0.3);" +
      "box-shadow:0 12px 28px rgba(0,0,0,0.45);" +
      "opacity:0;transition:opacity .25s ease,transform .25s ease;pointer-events:none;";
    document.body.appendChild(t);
    requestAnimationFrame(function () {
      t.style.opacity = "1";
      t.style.transform = "translateX(-50%) translateY(0)";
    });
    setTimeout(function () {
      t.style.opacity = "0";
      t.style.transform = "translateX(-50%) translateY(8px)";
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 300);
    }, 3000);
  }

  function init() {
    bindMedia(document.getElementById("watch-video"));
    bindMedia(document.getElementById("watch-audio-preview"));
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
  if (document.body) {
    new MutationObserver(function () {
      bindMedia(document.getElementById("watch-video"));
      bindMedia(document.getElementById("watch-audio-preview"));
    }).observe(document.body, { childList: true, subtree: true });
  }

  globalThis.cssosResume = {
    clear: clearResume,
    /** Read-only inspection helper for debugging. */
    readResume: readResume,
    listIds: readIndex,
  };
})();
