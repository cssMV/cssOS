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

  /* ── 自检 ──────────────────────────────────────────────────────────────────
   * navigator.getAutoplayPolicy 是【权威】: Safari 17+ / Firefox 120+ 支持,
   * 返回 allowed | allowed-muted | disallowed。Chrome 至今没有 ——
   * 所以它不在时退回【数被拦次数】, 而不是假装知道。 */
  function policy() {
    try {
      if (typeof navigator.getAutoplayPolicy === "function") {
        return String(navigator.getAutoplayPolicy("mediaelement"));
      }
    } catch (_e) {}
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
    if (policy() === "allowed") return false;            // 已经开着了, 没什么可引导的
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
    report: report,
    show: show,
    /** 诊断: 此刻的自检结果与各道闸的状态 */
    state: function () {
      return {
        策略: policy(),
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
   * 浏览器明确说了 disallowed, 而且这台机器以前就被拦过 —— 不必等今晚再哑一次,
   * 现在就告诉他。延迟是等 guided-toast 与 watch 层挂上(它们在本文件之后加载)。 */
  try {
    setTimeout(function () {
      if (policy() === "disallowed") show("startup_selfcheck");
    }, 6000);
  } catch (_e) {}
})();
