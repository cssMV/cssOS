/* CSSOS_WAVE_2451 20261206 —— 自动播放被浏览器拦住时, 告诉用户【怎么一次性解决】。
 *
 * ── 为什么非有不可 ──────────────────────────────────────────────────────────
 * Jing 2026-12-06 实测(macOS Safari, W2450 内存修复之后):
 *
 *   Safari「自动播放」默认 Stop Media with Sound  →  任何一次页面重载 = ❚❚ 永久静音
 *   改成 Allow All Auto-Play                      →  同一次重载 ▶ 续播,【连进度都保住】
 *                                                     (172.8 → 172.3 接着走)
 *
 * 也就是说: 平台这一侧【本来就是对的】。app.resume-after-kill.js(W2441) 一直在存位置、
 * 一直在续播; 人为 pause()+muted=true 之后 3 秒内平台自己就恢复了。
 * 缺的从来不是续播逻辑, 是【浏览器的出声许可】。
 *
 * 而默认设置下用户撞上的是: 页面被内存回收 → 重载 → 画面回来了、声音没回来 →
 * 他不在电脑前 → 后面几小时全是静音。「一年不间断」在 Safari 上结构性不成立。
 *
 * ── 这个模块【不是】第二个 Tap-for-sound ────────────────────────────────────
 * 平台已有 W1890 的「🔇 Tap for sound」胶囊(promptManualWatchPlaybackModule),
 * 它治【这一次】: 用户点一下, 声音回来。
 * 本模块治【下一次】: 告诉用户那个一次性开关在哪, 从此不再发生。
 * 两者互补, 不重叠 —— 平台铁律「不许重复造轮子」, 所以提示条照样用
 * cssosGuidedToast(W588), 一个新组件都没造。
 *
 * ── 四条克制 ────────────────────────────────────────────────────────────────
 *  ① iOS / iPadOS / App 端【一个字都不提】。iOS Safari 根本没有「按站点允许自动播放」
 *     这个设置 —— 给用户指一条不存在的路, 比不说更糟。判据沿用平台唯一的
 *     __cssosIsIOSLike(), 不另造一套。
 *  ② 第一次被拦【不算毛病】。没有手势就被拦是浏览器的正常行为, 用户刚进站本来就
 *     该点一下。累计 ≥2 次才说明他在反复失去声音。
 *  ③ 一周最多提醒一次, 按过「知道了」就永不再提。引导说到第三遍就是骚扰。
 *  ④ 只对【我亲自验证过的路径】给出具体菜单。macOS Safari 那条是 2026-12-06 在
 *     Jing 机器上一步步点出来、并用无手势重载验证过的; 别的浏览器只给一句通用话,
 *     不编菜单树。(平台教训:「先找再动」「不信屏幕的成功提示, 去查真值」。)
 */
(function () {
  "use strict";
  if (globalThis.cssosAutoplayGuide) return;

  var K_COUNT = "cssos.autoplay.blockedCount";   // 累计被拦次数(localStorage: 跨会话累计)
  var K_SHOWN = "cssos.autoplay.guideShownAt";   // 上次弹引导的时刻
  var K_DONE  = "cssos.autoplay.guideDismissed"; // 用户按过「知道了」
  var COOLDOWN_MS   = 7 * 24 * 60 * 60 * 1000;   // ③ 一周一次
  var MIN_INCIDENTS = 2;                          // ② 第二次才算毛病

  function t(en) {
    try { if (typeof globalThis.tr === "function") return globalThis.tr(en); } catch (_e) {}
    return en;
  }
  function ss(fn, d) { try { return fn(); } catch (_e) { return d; } }
  function num(k) { return Number(ss(function () { return localStorage.getItem(k); }, 0)) || 0; }

  /* ── 自检之一: 浏览器自己说 ────────────────────────────────────────────────
   * navigator.getAutoplayPolicy 返回 allowed | allowed-muted | disallowed。
   *
   * ⚠ 实测更正(2026-12-06, Jing 机器 Safari 27.3 / AppleWebKit 605.1.15):
   *   typeof navigator.getAutoplayPolicy === "undefined"
   * 我原以为 Safari 17+ 支持 —— 【错了】。目前只有 Firefox 有。
   * 也就是说在【最需要它的那个浏览器上这条路是空的】, 所以下面还有一个真探针。
   * 这一条留着是因为 Firefox 上它确实给出权威答案, 零成本。 */
  function policy() {
    try {
      if (typeof navigator.getAutoplayPolicy === "function") {
        return String(navigator.getAutoplayPolicy("mediaelement"));
      }
    } catch (_e) {}
    return "unknown";
  }

  /* ── 自检之二: 自己试一次 ──────────────────────────────────────────────────
   * 合成一段 0.05 秒的合法静音 WAV(8kHz/8bit, 8-bit 静音 = 0x80), 无手势 play()。
   * resolve = 这个页面现在可以无手势出声; NotAllowedError = 被策略拦住。
   *
   * 为什么要现场合成而不是写一个 data:URI 的 mp3: 实测那条路不可靠 ——
   * 同一段 base64, muted 那次 NotSupportedError、audible 那次却 played,
   * 因为片子本身解不出来, 测到的是解码失败, 不是策略。WAV 头简单、必然可解。
   *
   * volume=0 且内容本来就是静音 —— 探针自己绝不会发出任何声音。
   *
   * ⚠⚠ 【诚实标注: 只有一头验过】⚠⚠
   *   · played(放行)      —— 2026-12-06 在 Jing 机器上连跑 4 次, 4/4 一致。✅
   *   · NotAllowedError   —— 【没能验证】。那台机器当时已经把本站设成
   *     Allow All Auto-Play, 而实测发现 per-site 的这个设置【压得过】
   *     iframe 的 allow="autoplay 'none'"(照规范本该拦住, 实际仍然 played),
   *     所以在不关掉 Jing 那个开关的前提下造不出"被拦"的上下文。
   *   因此本探针【只被当作加分项】: 它说 NotAllowedError 才有用, 说 played 时
   *   什么都不改变。退一万步, 即使它误报一次, 后果也只是一周里多弹一条提示 ——
   *   而真正的闸是下面 canGuide() 里那个「累计 ≥2 次真实事故」。
   *   (平台铁律:「先做对照实验别照假设发车」—— 做不出对照时, 就把做不出这件事写下来。) */
  var PROBE_KEY = "probe";
  var probeResult = null;              // null=还没测 | "played" | 错误名
  function silentWavUrl() {
    var sr = 8000, n = 400;            // 0.05s
    var buf = new ArrayBuffer(44 + n), dv = new DataView(buf);
    function w(o, s) { for (var i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); }
    w(0, "RIFF"); dv.setUint32(4, 36 + n, true); w(8, "WAVE"); w(12, "fmt ");
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr, true);
    dv.setUint16(32, 1, true); dv.setUint16(34, 8, true);
    w(36, "data"); dv.setUint32(40, n, true);
    for (var i = 0; i < n; i++) dv.setUint8(44 + i, 128);   // 8-bit 静音
    return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  }
  function probe() {
    var url = "";
    try {
      url = silentWavUrl();
      var a = new Audio(url);
      a.muted = false; a.volume = 0;   // 要问的是【有声】能不能自动播
      var p = a.play();
      if (!p || typeof p.then !== "function") { probeResult = "unknown"; return; }
      p.then(function () {
        try { a.pause(); } catch (_e) {}
        probeResult = "played";
        try { URL.revokeObjectURL(url); } catch (_e) {}
      }, function (err) {
        probeResult = String((err && err.name) || "unknown");
        try { URL.revokeObjectURL(url); } catch (_e) {}
        /* 正面检出「被拦」—— 这正是探针唯一有用的那一支。 */
        if (probeResult === "NotAllowedError") show("probe_" + PROBE_KEY);
      });
    } catch (_e) {
      probeResult = "unknown";
      try { if (url) URL.revokeObjectURL(url); } catch (_e2) {}
    }
  }

  /* 两条自检合成一句话。只有【确证放行】才算 allowed —— 不知道就是不知道。 */
  function verdict() {
    var p = policy();
    if (p === "allowed") return "allowed";
    if (p === "disallowed") return "disallowed";
    if (probeResult === "played") return "allowed";
    if (probeResult === "NotAllowedError") return "disallowed";
    return "unknown";
  }

  function isIOSLike() {
    try { if (typeof globalThis.__cssosIsIOSLike === "function") return !!globalThis.__cssosIsIOSLike(); } catch (_e) {}
    return false;
  }
  function isSafariDesktop() {
    var ua = String(navigator.userAgent || "");
    var safariish = /Safari/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua) && !/OPR\//.test(ua) && !/Firefox/.test(ua);
    return safariish && !isIOSLike();
  }

  /* 指路。④ 只有 macOS Safari 给具体菜单 —— 那条是实测走通的。 */
  function howTo() {
    if (isSafariDesktop()) {
      return t("Safari ▸ Settings ▸ Websites ▸ Auto-Play ▸ this site ▸ Allow All Auto-Play");
    }
    return t("Allow this site to auto-play audio in your browser's site settings.");
  }

  function canGuide() {
    if (isIOSLike()) return false;                       // ① iOS 没有这个设置
    if (ss(function () { return localStorage.getItem(K_DONE); }, null)) return false;  // ③
    if (Date.now() - num(K_SHOWN) < COOLDOWN_MS) return false;                         // ③
    var v = verdict();
    if (v === "allowed") return false;                   // 已经开着了, 没什么可引导的
    /* 探针【正面检出】被拦时可以立刻说 —— 不必等用户先丢两次声音。
     * 这是探针唯一的加分点; 它说 played / unknown 时什么都不改变(见上面的诚实标注)。 */
    if (v === "disallowed" && probeResult === "NotAllowedError") return true;
    return num(K_COUNT) >= MIN_INCIDENTS;                // ②
  }

  function show(reason) {
    if (!canGuide()) return false;
    if (typeof globalThis.cssosGuidedToast !== "function") return false;
    try { localStorage.setItem(K_SHOWN, String(Date.now())); } catch (_e) {}
    globalThis.cssosGuidedToast(
      t("Sound keeps stopping when this page reloads. One-time fix:") + " " + howTo(),
      {
        kind: "error",
        code: "autoplay_blocked",
        duration: 0,                                     // 指路要照着做, 不能自己跑掉
        actions: [{
          label: "✓ " + t("Got it"),
          onClick: function () { try { localStorage.setItem(K_DONE, String(Date.now())); } catch (_e) {} },
        }],
      }
    );
    try { console.info("[W2451] autoplay guide shown · reason=" + reason + " · policy=" + policy() + " · count=" + num(K_COUNT)); } catch (_e) {}
    return true;
  }

  /* 外部每撞一次墙就喊一声。计数先加, 再看够不够格引导。 */
  function report(reason) {
    var n = num(K_COUNT) + 1;
    try { localStorage.setItem(K_COUNT, String(n)); } catch (_e) {}
    try { console.info("[W2451] autoplay blocked #" + n + " · reason=" + String(reason || "")); } catch (_e) {}
    return show(String(reason || "report"));
  }

  globalThis.cssosAutoplayGuide = {
    policy: policy,
    verdict: verdict,
    /** 诊断: 立刻跑一次真探针(结果落在 state().探针 里) */
    probeNow: probe,
    report: report,
    show: show,
    /** 诊断: 此刻的自检结果与各道闸的状态 */
    state: function () {
      return {
        判定: verdict(),
        浏览器自述: policy(),
        探针: probeResult,
        被拦次数: num(K_COUNT),
        上次引导: num(K_SHOWN) || null,
        用户已知道: !!ss(function () { return localStorage.getItem(K_DONE); }, null),
        是否iOS: isIOSLike(),
        是否桌面Safari: isSafariDesktop(),
        此刻会不会引导: canGuide(),
        指路: howTo(),
      };
    },
    /** 诊断/测试: 清掉本模块自己的记录, 不碰别人的 */
    reset: function () {
      [K_COUNT, K_SHOWN, K_DONE].forEach(function (k) { try { localStorage.removeItem(k); } catch (_e) {} });
    },
  };

  /* ── 开机自检 ──────────────────────────────────────────────────────────────
   * 不必等今晚再哑一次 —— 现在就问清楚。两条路各跑一次:
   *   · 浏览器自述 disallowed(Firefox 走这条)→ 直接指路
   *   · 真探针(Safari/Chrome 只有这条)→ 它在自己的 then/catch 里决定要不要指路
   * 延迟 6 秒是等 guided-toast 挂上(它在本文件之后加载), 也避开冷启动最忙那一段。
   *
   * iOS 上【连探针都不跑】: 那边没有可指的路, 测出来也无处可用, 白耗一次解码。 */
  try {
    setTimeout(function () {
      if (isIOSLike()) return;
      if (policy() === "disallowed") { show("startup_selfcheck"); return; }
      probe();
    }, 6000);
  } catch (_e) {}
})();
