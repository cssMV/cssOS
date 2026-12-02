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
    try {
      localStorage.setItem(KEY_PREFIX + workId,
        JSON.stringify({ t: Math.floor(t), ts: Date.now(), src: currentSrcTag() }));
      pruneIfNeeded(workId);
    } catch (_e) {}
  }
  function clearResume(workId) {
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
    var lastSnapshotAt = 0;
    var resumed = false;
    var tryResume = function () {
      if (resumed) return;
      if (!isFinite(el.duration) || el.duration < MIN_RESUME_SECONDS + TAIL_BUFFER_SECONDS) return;
      var workId = getCurrentWorkId();
      if (!workId) return;
      var rec = readResume(workId);
      if (!rec) return;
      /* W2429 — 只有【同一个音频 URL】才续。旧记录没有 src 字段, 一律不续:
       * 宁可从头播, 也不把 ♪1 的进度坐到 ♪3 身上。 */
      var tag = currentSrcTag();
      if (!rec.src || !tag || rec.src !== tag) return;
      if (rec.t < MIN_RESUME_SECONDS) return;
      if (rec.t > el.duration - TAIL_BUFFER_SECONDS) return;
      try {
        el.currentTime = rec.t;
        resumed = true;
        showResumeToast(rec.t);
      } catch (_e) {}
    };
    el.addEventListener("loadedmetadata", tryResume, { passive: true });
    el.addEventListener("canplay", tryResume, { passive: true });
    el.addEventListener("timeupdate", function () {
      var now = Date.now();
      if (now - lastSnapshotAt < SNAPSHOT_INTERVAL_MS) return;
      lastSnapshotAt = now;
      var workId = getCurrentWorkId();
      if (!workId) return;
      writeResume(workId, el.currentTime);
    }, { passive: true });
    el.addEventListener("ended", function () {
      var workId = getCurrentWorkId();
      if (workId) clearResume(workId);
    }, { passive: true });
    el.addEventListener("emptied", function () {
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
