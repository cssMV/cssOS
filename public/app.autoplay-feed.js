/* CSSOS_WAVE_250 20260520 — Jing: TikTok 式进主界面自动播放 MV.
 *
 * 两件事:
 *  1. cssosAutoOpenWatchFeed() — 进主界面后自动把播放队列切到混合
 *     "for-you" 源 (登录: 自己作品最新→最旧, 播完接平台精选; Guest:
 *     纯精选), 并自动打开 watch/MV 面板播第一首. 播完自动下一首靠
 *     现有 queueStructuredWatchAdvanceModule (ended→advance) 走 active
 *     playlist, 已自动覆盖.
 *  2. 上/下滑手势 → watchQueueAdvanceModule(+1 / -1) 切上一首/下一首.
 *
 * 防护: 有深链接 hash (#person-mv / #dm / #watch / 分享/work 参数) 时
 * 不强开, 交给深链处理; 每次加载只自动开一次; 缺依赖时静默降级.
 * 依赖 (全局, 由 app.watch-ui.js / app.playlists.js 提供):
 *   cssosPlaylists.setActive, openWatchPreviewFlowModule,
 *   watchQueueAdvanceModule. */
(function () {
  "use strict";
  if (globalThis.__cssosAutoplayFeedInstalled) return;
  globalThis.__cssosAutoplayFeedInstalled = true;

  var opened = false;

  // CSSOS_WAVE_485 20260528 — Jing「App 一直闪烁 + 进 MV 提示框不出现」根因:
  // 在 App(Capacitor/WKWebView)里, 启动 1.5s 时直接 openWatchPreviewFlow 自动开 MV 影院 —
  // WKWebView 内存吃紧, 重型 MV 渲染 → OOM → webview 崩溃重载 → 又自动开 MV → 又崩 …
  // 现象 = 主界面↔黑屏每 ~2s 反复横跳("一直闪烁"), 且永远走不到"先弹提示"那步 = 提示框不出现。
  // 修复: App 端启动【绝不】直接开 MV, 一律先弹"欣赏最新 MV?"提示; 只有用户点[欣赏 MV]
  // 才以用户手势打开影院(更稳, 也满足自动播放手势解锁)。桌面 web 保持原行为(always 直接进)。
  function isCssosApp() {
    try {
      if (document.documentElement.classList.contains("cssos-app")) return true;
      if (typeof navigator !== "undefined" && navigator.standalone === true) return true;
      var cap = globalThis.Capacitor;
      if (cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()) return true;
    } catch (_e) {}
    return false;
  }

  function hasBlockingDeepLink() {
    // CSSOS_WAVE_467 20260527 — Jing「App 无法进入 MV 面板自动播放」根因之一: 之前【任何
    // 非空 hash 都视为深链】→ 不自动播放。但 App(Capacitor/WKWebView)冷启动常会恢复上次
    // 的 URL 片段(如 #home / #person-mv / 空 #), 于是自动播放【每次都被误判为深链而跳过】。
    // 桌面 web 落在 "/" 无 hash → 正常播放, 完美吻合"网页行, App 不行"。修复: 只有【真正
    // 指向具体内容的深链】才抑制自动播放; #、#home、#main、未知/不完整 hash 一律不算深链。
    // CSSOS_WAVE_731 20260612 — Jing「分享链接被卡住」真凶: app.share-link-router.js
    // 一启动就 stripShareParam() 把 ?cssMV= 从 URL 删掉(防刷新重复触发), 而本提示
    // 延迟 1500ms 才弹 → 那时 location.search 已被清空 → 下面的 URL 守卫判不出深链 →
    // 照弹「欣赏最新 MV?」盖住分享的那首歌 (Jerusalem)。修复: 优先看分享路由设的全局
    // 旗标, strip 多早都拦得住。__cssosShareLinkActive 整个分享会话内为 true,
    // __cssosShareLinkWorkId 是被分享的 work id。
    try {
      if (globalThis.__cssosShareLinkActive === true) return true;
      if (globalThis.__cssosShareLinkWorkId) return true;
    } catch (_e) {}
    try {
      var h = String(location.hash || "").replace(/^#/, "").trim().toLowerCase();
      if (h) {
        if (/^person-mv\/[^/]+\/.+/.test(h)) return true; // person-mv/<civ>/<具体id>
        if (/^(dm|watch|share)(\/|$)/.test(h)) return true;
        if (/^(work|mv)[\/=].+/.test(h)) return true;
        // 其余 (#home / #main / #person-mv / 不完整 / 未知) → 不算阻塞深链。
      }
      var s = String(location.search || "");
      if (/[?&](cssMV|work|work_id|w|share|mv|actor)=/i.test(s)) return true;   // W1647 — ?actor= 分享链接也算深链 → 不弹自动进 MV 倒计时
    } catch (_e) {}
    return false;
  }

  function watchPanelIsOpen() {
    // CSSOS_WAVE_467 — 此前检查 class "open", 但 watch 面板根本不用这个类(用 panel-front /
    // panel-active / is-cssmv-fullscreen, 关闭时是 .hidden) → 永远返回 false。后果: W466 的
    // "开后校验" 永远判定没开成功 → 反复重开 openWatchPreviewFlowModule, 互相打架。改为按
    // 真实开启状态检测。
    try {
      var p = document.getElementById("watch-panel");
      if (!p || !p.classList) return false;
      if (p.classList.contains("hidden")) return false;
      if (p.classList.contains("panel-front") || p.classList.contains("panel-active")
          || p.classList.contains("is-cssmv-fullscreen") || p.classList.contains("maximized")) return true;
      // 兜底: 实际可见且有高度。
      var r = p.getBoundingClientRect();
      return r.height > 40 && getComputedStyle(p).visibility !== "hidden" && getComputedStyle(p).display !== "none";
    } catch (_e) { return false; }
  }

  // CSSOS_WAVE_268 20260521 — Jing 紧急止血: 暂时禁用"进主界面自动打开 watch".
  // 现象: autoplay 自动开 watch → watch 渲染循环(ResizeObserver/readProgress
  // 每帧)烧死主线程 → 用户一进来就冻、什么都点不了. 先关掉自动打开, 让用户
  // 落在可用的 home(已实测无循环、可点); 手动进 watch 的冻结问题另行修复后
  // 把此 flag 改回 true 即恢复连播.
  // CSSOS_WAVE_269 20260521 — 重新启用: 冻结根因(openWatchPreviewFlow 互相递归)
  // 已由 W269 重入护栏修复, autoplay 自动连播恢复.
  var CSSOS_AUTOPLAY_FEED_ENABLED = true;

  // CSSOS_WAVE_366 20260523 — Jing「退出又自动进入」根治: 用户明确点右上角 ✕ 退出
  // 影院后, 若页面因 OOM/某种原因重载(同一 tab → sessionStorage 仍在), 启动自动打开
  // 会再次把 MV 面板怼到用户脸上 → "退出来了又自动进入". 现在: 监听 cssos:watch-close,
  // 一旦用户手动退出就【本会话内禁止自动打开】(sessionStorage, 跨重载仍生效); 只有
  // 真正冷启动(新会话, sessionStorage 清空)才恢复自动连播. 用户想再看, 点 dock/logo 即可.
  var USER_CLOSED_KEY = "cssos.userClosedWatch";
  function userClosedThisSession() {
    try { return sessionStorage.getItem(USER_CLOSED_KEY) === "1"; } catch (_e) { return false; }
  }
  function markUserClosed() {
    try { sessionStorage.setItem(USER_CLOSED_KEY, "1"); } catch (_e) {}
  }
  try {
    document.addEventListener("cssos:watch-close", markUserClosed);
    window.addEventListener("cssos:watch-close", markUserClosed);
  } catch (_e) {}

  // CSSOS_WAVE_478 20260527 — Jing「进主界面先让用户选: 是否自动进 MV 面板连播最新作品」:
  // 给用户多一个选择 —— 有人想先逛逛平台, 不想被直接拽进影院。偏好 cssos.autoEnterMv:
  //   "ask"(默认, 每次进主界面先弹提示) / "always"(记住=欣赏, 直接进) / "never"(记住=稍后, 不进)。
  // 提示: 「欣赏最新 MV?」+ [欣赏 MV ✨] / [稍后再说] + 复选框「记住, 下次不再问」。
  // MV 面板设置区可重设(globalThis.cssosSetAutoEnterMvPref / cssosReadAutoEnterMvPref)。
  var AUTO_ENTER_KEY = "cssos.autoEnterMv";
  function readAutoEnterPref() {
    try { var v = localStorage.getItem(AUTO_ENTER_KEY); return (v === "always" || v === "never") ? v : "ask"; }
    catch (_e) { return "ask"; }
  }
  function writeAutoEnterPref(v) {
    try { localStorage.setItem(AUTO_ENTER_KEY, String(v || "ask")); } catch (_e) {}
  }
  globalThis.cssosReadAutoEnterMvPref = readAutoEnterPref;
  globalThis.cssosSetAutoEnterMvPref = writeAutoEnterPref;

  /* CSSOS_WAVE_1772 20260726 — Jing「凡是广告链接进来的, 直接跳过『要不要看 MV』问询门」。
   * 理由: 广告文案承诺的就是「打开即播 / a music video is already playing」。让点了广告的人
   * 再被问一句"你要不要看", 等于自己毁掉承诺, 还多一次流失机会。
   * 落地参数(Jing 定): ?cssADS=x | meta | x.com | facebook.com …… 任意非空值均视为广告来源。
   * 同时兜住平台【自动附加】的点击 ID(fbclid=Meta / twclid=X / gclid=Google) —— 即使
   * 落地 URL 忘了带 cssADS, 只要是从这些平台点进来的也照样直接进。
   * 注意: 只影响【要不要弹问询框】, 不写入 cssos.autoEnterMv 偏好 —— 广告的一次性行为
   * 不该永久改掉用户的选择。 */
  function isAdReferral() {
    try {
      var s = String(location.search || "");
      if (/[?&]cssADS=[^&]+/i.test(s)) return true;            // Jing 指定的显式广告参数
      if (/[?&](fbclid|twclid|gclid)=[^&]+/i.test(s)) return true; // 平台自动附加的点击 ID
      // W1772b — 兜底: 旧广告(以及任何忘了带参数的外链)的落地址是【裸 URL】, 上面两条都
      // 抓不到, 用户照样被 10 秒倒计时挡住(Jing 实测撞到)。改看 referrer: 从 X/Meta 的域
      // 点进来的一律视同广告来源。referrer 在跨站跳转时可能被隐私策略截断成源(origin),
      // 所以只匹配域名不匹配路径。t.co 是 X 的短链域, l.facebook.com / lm.facebook.com 是
      // Meta 的跳转域。
      var r = String(document.referrer || "");
      if (/^https?:\/\/([^/]*\.)?(t\.co|x\.com|twitter\.com|facebook\.com|instagram\.com|threads\.(net|com))(\/|$)/i.test(r)) return true;
    } catch (_e) {}
    return false;
  }
  globalThis.cssosIsAdReferral = isAdReferral;

  var _autoEnterPromptShown = false;
  // CSSOS_WAVE_1018 20260619 — Jing「进平台弹一次, 选了欣赏进去又弹回来=共 2 次」根治:
  //   内存变量 _autoEnterPromptShown 在【页面重载/影院打开瞬间弹回主界面】后清零 → 又弹。
  //   改用 sessionStorage 持久化"本会话已问过", 跨重载/跨弹回都只问一次。新会话(冷启动)才恢复。
  var AUTOENTER_ASKED_KEY = "cssos:autoEnterAsked";
  function autoEnterAlreadyAsked() {
    if (_autoEnterPromptShown) return true;
    try { return sessionStorage.getItem(AUTOENTER_ASKED_KEY) === "1"; } catch (_e) { return false; }
  }
  function markAutoEnterAsked() {
    _autoEnterPromptShown = true;
    try { sessionStorage.setItem(AUTOENTER_ASKED_KEY, "1"); } catch (_e) {}
  }
  function showAutoEnterPromptOnce() {
    if (autoEnterAlreadyAsked()) return;
    if (document.getElementById("cssos-autoenter-prompt")) return;
    markAutoEnterAsked();
    var lc = function (en, zh) { return (typeof globalThis.loginCopy === "function") ? globalThis.loginCopy(en, zh) : en; };
    var ov = document.createElement("div");
    ov.id = "cssos-autoenter-prompt";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    // CSSOS_WAVE_490g 20260529 — Jing「登录后 ~1.5s deterministic 秒崩」根因(诊断推断+铁律):
    // 本提示框在启动后 1500ms 弹出, 遮罩原用【全屏 backdrop-filter: blur(6px)】盖在已渲染的
    // 整个重型主屏(含 3 个 bg-blob 大模糊 + 全部卡片)之上 → WebKit 必须对整页实时模糊 →
    // iPhone XS Max GPU 瞬间触顶 → 正好在 ~1.5s 处崩 → 静默重载 → 又弹 → 又崩(无 beforeunload,
    // 与诊断每轮只发 400/800/1500ms 三帧后即崩完全吻合)。违反 compositor 铁律(绝不在重型/
    // 移动内容上用 backdrop-filter)。修复: 去掉 backdrop-filter, 改用更深的纯色半透明遮罩
    // (合成器只做廉价 alpha 混合, 不重绘整页), 观感几乎一致。
    ov.style.cssText = "position:fixed;inset:0;z-index:10090;display:flex;align-items:center;justify-content:center;" +
      "background:rgba(2,8,6,0.82);padding:24px;";
    ov.innerHTML =
      '<div style="max-width:360px;width:100%;background:rgba(8,16,13,0.96);border:1px solid rgba(0,245,160,0.28);' +
      'border-radius:20px;padding:18px 18px 16px;box-shadow:0 20px 60px rgba(0,0,0,0.5);font:500 14px/1.5 -apple-system,system-ui,sans-serif;color:#eafff6;">' +
      /* W1594 — 进平台第一眼的祝贺语(默认英文, 走 i18n) + 配四周烟花。
       *
       * CSSOS_WAVE_2482 20261213 — 换成 NVIDIA Inception 入选。
       *
       * 【同一句话印了两份】另一份在 app.appstore-ribbon.js(顶部条幅)。
       *   W2482 先改了那一份, Jing 截图说「这里也要改」—— 因为这两处
       *   是两个独立模块、两串字面量, grep 「now on the App Store」才能一次找全。
       *   下次换这句话, 先 grep 再改, 别只改一处。
       *
       * 【措辞是硬约束】NVIDIA 品牌规范禁止暗示「关联/背书/赞助」。
       *   ❌ supported by / backed by / endorsed by / partnered with / 荣获…支持
       *   ✅ accepted into / member of / has joined
       *   依据: inceptionprogram@nvidia.com, 2026-12-09 09:52, 致 CSS Studio LLC。
       *   完整理由见 app.appstore-ribbon.js 那段注释。
       *
       * lc() 第二参是死参(app.js:1569 `loginCopy(en, _zhIgnoredLegacy){return tr(en);}`),
       * 按语言宪法 W2470 不再留那份永不被读的中文字面量。 */
      '<div style="background:linear-gradient(135deg,rgba(0,245,160,0.18),rgba(0,245,160,0.06));border:1px solid rgba(0,245,160,0.3);border-radius:12px;padding:9px 12px;margin-bottom:14px;font:700 12.5px/1.4 -apple-system,system-ui,sans-serif;color:#eafff6;">' +
        '🎉 ' + lc("CSS Studio has joined NVIDIA Inception — while Empire of Time is being shot one scene at a time, in public.") +
      '</div>' +
      // CSSOS_WAVE_1503 — Jing「进平台提示窗加预告卡条」: 顶部一条左右滑动预告卡条(Next-up 风), 下方才是原内容。
      '<div style="font:700 12px/1 -apple-system,system-ui,sans-serif;letter-spacing:1px;color:rgba(0,245,160,0.85);margin-bottom:10px;">' + lc("TRAILERS", "预告片") + '</div>' +
      '<div id="cssos-ae-trailers" style="display:flex;gap:8px;overflow-x:auto;padding:2px 2px 12px;margin:0 -2px 16px;scrollbar-width:none;-webkit-overflow-scrolling:touch;">' +
        ([
          { h: "/?cssMV=4a844198-ee87-4023-bc78-aa89733da0aa", t: "Empire of Time", c: "https://cdn.cssstudio.app/artifacts/te-trailer-en/feature/poster.jpg" },
          { h: "/?cssMV=23a60517-1bb5-4032-a95b-f0a7831e7e2a", t: "Constellations", c: "https://cdn.cssstudio.app/artifacts/te-trailer-en/constellations/poster.jpg" },
          { h: "/?cssMV=e208554a-427a-4273-ae07-8c5d7d042ab6", t: "The Gambit", c: "https://cdn.cssstudio.app/artifacts/te-trailer-en/gambit/poster.jpg" },
          { h: "/?cssMV=59578f73-7298-4aa7-b92c-38d5a649f2b8", t: "时间的帝国", c: "https://cdn.cssstudio.app/covers/trailer-59578f73-7298-4aa7-b92c-38d5a649f2b8.jpg" },
          { h: "/?cssMV=13c6f963-6c5c-46b6-b2cd-ea4af8ea6036", t: "群星", c: "https://cdn.cssstudio.app/covers/trailer-13c6f963-6c5c-46b6-b2cd-ea4af8ea6036.jpg" },
          { h: "/?cssMV=7dc49021-e47e-4f58-8881-faa7ec9abb02", t: "对弈", c: "https://cdn.cssstudio.app/covers/trailer-7dc49021-e47e-4f58-8881-faa7ec9abb02.jpg" },
          // W1764 — 《时间帝国·双星战争》游戏预告版, 排在电影版之后 (Jing)。海报+史诗配乐已持久到 R2。
          { h: "/?cssMV=7804635b-0e82-4984-abd1-ae979f0e523a", t: "双星战争", c: "https://cdn.cssstudio.app/artifacts/te-trailer/twinwar-poster.png" }
        ]).map(function (w) {
          return '<a href="' + w.h + '" style="flex:0 0 132px;height:98px;border-radius:12px;overflow:hidden;position:relative;text-decoration:none;border:1px solid rgba(0,245,160,0.18);background:#081012 url(' + w.c + ') center/cover;">' +
            '<div style="position:absolute;left:0;right:0;bottom:0;padding:20px 8px 6px;background:linear-gradient(transparent,rgba(0,0,0,0.88));color:#fff;font:600 11px/1.25 inherit;">▶ ' + w.t + '</div></a>';
        }).join('') +
      '</div>' +
      // W1180 — 标题加图标 🎬。
      '<div style="font:700 18px/1.3 -apple-system,system-ui,sans-serif;margin-bottom:6px;display:flex;align-items:center;gap:8px;"><span>🎬</span>' + lc("Watch the latest MV?", "欣赏最新 MV?") + '</div>' +
      '<div style="color:rgba(200,255,232,0.7);font-size:13px;margin-bottom:18px;">' + lc("Auto-play the latest works in the cinema.", "在影院自动连播最新作品。") + '</div>' +
      // 胶囊宪法 v28: 用 data-pill-bar 让 cssosMakePillBar 自动盖章(凸嵌凹 + 随机色), 别再手写胶囊 CSS。
      // watch=激活(满凸绿胶囊), 其余凹向激活。每胶囊带图标 + 120px 下限(W497), 宽度不够横滑。
      '<div data-pill-bar style="grid-auto-columns:minmax(120px,1fr)!important;">' +
      '<button type="button" id="cssos-autoenter-watch" data-pill-key="watch" class="active"><span style="margin-right:6px;">▶</span><span>' + lc("Watch MV", "欣赏 MV") + '</span></button>' +
      // W1546 排序: 欣赏 MV → 导演入口(第二位)→ 数字演员 → 稍后。
      '<button type="button" id="cssos-autoenter-direct" data-pill-key="direct"><span style="margin-right:5px;">🎬</span><span>' + lc("Direct", "开拍") + '</span></button>' +
      '<button type="button" id="cssos-autoenter-actors" data-pill-key="actors"><span style="margin-right:5px;">🎭</span><span>' + lc("Digital Actors", "数字演员") + '</span></button>' +
      '<button type="button" id="cssos-autoenter-later" data-pill-key="later"><span style="margin-right:5px;opacity:.85;">🕘</span><span>' + lc("Maybe later", "稍后再说") + '</span></button>' +
      '</div>' +
      // 底部: 记住复选框
      '<label style="display:flex;align-items:center;justify-content:center;gap:8px;font-size:12.5px;color:rgba(200,255,232,0.65);cursor:pointer;">' +
      '<input type="checkbox" id="cssos-autoenter-remember" style="width:16px;height:16px;accent-color:#00f5a0;cursor:pointer;" />' +
      lc("Remember — don’t ask again", "记住,下次不再问") + '</label>' +
      '</div>';
    document.body.appendChild(ov);

    // W1594 — 进平台仪式感: 弹窗四周喷一圈烟花小 emoji。会话级只喷一次(sessionStorage:
    //   浏览器关闭前不再第二次; 关掉浏览器→新会话→再喷)。用 WAAPI, ~1.9s 后【一次性移除整层】→
    //   立即释放内存, 绝不累积(内存红线)。
    function aeFireworks(cardEl) {
      if (!cardEl || typeof cardEl.getBoundingClientRect !== "function") return;
      var host = document.createElement("div");
      host.style.cssText = "position:fixed;inset:0;z-index:10091;pointer-events:none;overflow:hidden;";
      document.body.appendChild(host);
      var r = cardEl.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var EMO = ["🎉", "✨", "🎊", "🌟", "💥", "🎆", "🥳", "💫", "⭐️", "🎇", "🩷", "💚"];
      var N = 30;
      for (var i = 0; i < N; i++) {
        var e = document.createElement("span");
        e.textContent = EMO[(Math.random() * EMO.length) | 0];
        var side = i % 4, x, y;
        if (side === 0) { x = r.left + Math.random() * r.width; y = r.top; }            // 上
        else if (side === 1) { x = r.right; y = r.top + Math.random() * r.height; }     // 右
        else if (side === 2) { x = r.left + Math.random() * r.width; y = r.bottom; }    // 下
        else { x = r.left; y = r.top + Math.random() * r.height; }                      // 左
        var ang = Math.atan2(y - cy, x - cx) + (Math.random() * 0.8 - 0.4);             // 向外飞(远离卡片中心)
        var dist = 60 + Math.random() * 130;
        var dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist;
        e.style.cssText = "position:absolute;left:" + x + "px;top:" + y + "px;font-size:" + (14 + Math.random() * 16).toFixed(0) + "px;will-change:transform,opacity;";
        try {
          e.animate([
            { transform: "translate(-50%,-50%) scale(.4)", opacity: 0 },
            { transform: "translate(-50%,-50%) scale(1.15)", opacity: 1, offset: .18 },
            { transform: "translate(calc(-50% + " + dx.toFixed(0) + "px), calc(-50% + " + dy.toFixed(0) + "px)) scale(1) rotate(" + (Math.random() * 140 - 70).toFixed(0) + "deg)", opacity: 0 }
          ], { duration: 1100 + Math.random() * 550, easing: "cubic-bezier(.2,.8,.3,1)" });
        } catch (_a) {}
        host.appendChild(e);
      }
      setTimeout(function () { try { host.remove(); } catch (_e) {} }, 1900);   // 一次性移除整层 → 立即释放, 不累积
    }
    try {
      if (!sessionStorage.getItem("cssos_ae_fx")) {
        sessionStorage.setItem("cssos_ae_fx", "1");
        requestAnimationFrame(function () { aeFireworks(ov.firstElementChild); });
      }
    } catch (_fx) {}

    function close() { try { ov.remove(); } catch (_e) {} }
    function remembered() { var c = document.getElementById("cssos-autoenter-remember"); return !!(c && c.checked); }
    ov.addEventListener("click", function (e) { if (e.target === ov) { /* backdrop tap = later, no remember */ close(); } });
    var watchBtn = ov.querySelector("#cssos-autoenter-watch");
    var laterBtn = ov.querySelector("#cssos-autoenter-later");
    if (watchBtn) watchBtn.addEventListener("click", function () {
      if (remembered()) writeAutoEnterPref("always");
      close();
      try { globalThis.cssosAutoOpenWatchFeed({ fromPrompt: true, force: true }); } catch (_e) {}
    });
    if (laterBtn) laterBtn.addEventListener("click", function () {
      if (remembered()) writeAutoEnterPref("never");
      close(); // stay on home
    });
    // 中间「数字演员」→ 关闸并打开数字演员图鉴。
    var actorsBtn = ov.querySelector("#cssos-autoenter-actors");
    if (actorsBtn) actorsBtn.addEventListener("click", function () { stopCd(); close(); try { globalThis.cssosOpenActorGallery && globalThis.cssosOpenActorGallery(1); } catch (_e) {} });
    // 「数字演员」之后「开拍」→ 关闸并打开导演入口(自保证图鉴先开)。
    var directBtn = ov.querySelector("#cssos-autoenter-direct");
    if (directBtn) directBtn.addEventListener("click", function () { stopCd(); close(); try { globalThis.cssosOpenDirectorGate && globalThis.cssosOpenDirectorGate(); } catch (_e) {} });
    // W1532 — 10 秒默认进入「欣赏 MV」; 任意交互(点任一按钮 / 勾记住 / 点背景)即取消。
    var cd = 10, cdTimer = null;
    function stopCd() { if (cdTimer) { clearInterval(cdTimer); cdTimer = null; } }
    [watchBtn, laterBtn, actorsBtn, directBtn].forEach(function (b) { if (b) b.addEventListener("click", stopCd); });
    var _rem = ov.querySelector("#cssos-autoenter-remember"); if (_rem) _rem.addEventListener("change", stopCd);
    ov.addEventListener("click", function (e) { if (e.target === ov) stopCd(); });
    var _cdl = document.createElement("span"); _cdl.style.cssText = "opacity:.75;font-weight:600;"; _cdl.textContent = " (" + cd + ")";
    if (watchBtn) watchBtn.appendChild(_cdl);
    cdTimer = setInterval(function () { cd -= 1; if (cd <= 0) { stopCd(); if (watchBtn) watchBtn.click(); return; } _cdl.textContent = " (" + cd + ")"; }, 1000);
  }
  globalThis.cssosShowAutoEnterPrompt = showAutoEnterPromptOnce;

  // 进主界面自动打开 MV 面板并连播 for-you 混合队列.
  // CSSOS_WAVE_466 20260527 — Jing「App 无法进入 MV 面板自动播放」根因(强韧化): 之前在
  // 启动 1.5s 时只尝试【一次】, 且【在尝试前就把 opened=true】。在 App(WKWebView, 加载更慢
  // /更重)里, 那一刻 openWatchPreviewFlowModule 或 for-you 队列常常还没就绪 → 函数静默
  // return, opened 已被钉成 true → 之后永不再试 = App 永远进不去自动播放。修复: (1) 就绪
  // 轮询——模块没准备好就每 400ms 再试, 最多 ~12s; (2) opened 只在【确认面板真的打开】后
  // 才置 true; (3) 开面板后校验, 没开成功就继续重试。保留所有原有守卫(用户已退出/深链/已开)。
  globalThis.cssosAutoOpenWatchFeed = function cssosAutoOpenWatchFeed(opts) {
    opts = opts || {};
    if (!CSSOS_AUTOPLAY_FEED_ENABLED) return; // W268 止血: 不自动开 watch
    if (opened && !opts.force) return;

    // CSSOS_WAVE_478 — 入场前尊重用户偏好(非 force / 非提示回调时):
    //   never → 不进, 留在主界面; ask(默认) → 弹提示让用户选, 不直接进; always → 直接进。
    if (!opts.force && !opts.fromPrompt) {
      // CSSOS_WAVE_485b 20260528 — Jing「提示框从来没显示过」根因: 崩溃循环里 MV 每次关闭
      // 都派发 cssos:watch-close → sessionStorage.userClosedWatch=1 被钉死, App 从后台恢复
      // 时 sessionStorage 不清空 → cssosAutoOpenWatchFeed 在走到"弹提示"前就被 userClosed
      // 这道闸提前 return = 提示框【永远】不出现。修复: App 端的"温和提示"必须在 userClosed
      // 之前判定 —— userClosed 只该抑制【静默自动开 MV】, 不该抑制【问一句要不要看】。
      if (hasBlockingDeepLink()) return;          // 深链优先(打开了具体分享/作品链接)
      // CSSOS_WAVE_485i 20260528 — Jing「手机端提示框仍不弹(桌面弹)」根因: App 路径原本排在
      // watchPanelIsOpen() 之后, 而 App 冷启动时 #watch-panel 常处于"未 hidden 但在主界面后面"
      // 的陈旧状态 → watchPanelIsOpen() 的高度兜底把它误判为"已打开" → 在弹提示前就 return。
      // 桌面无此陈旧 watch 状态故正常弹。修复: App 的弹提示提到 watchPanelIsOpen 之前(深链仍优先),
      // 冷启动一律弹, 不被陈旧 watch 状态误挡。App 端绝不在启动直接开重型 MV(防 WKWebView 闪烁)。
      if (isCssosApp()) { showAutoEnterPromptOnce(); return; }
      if (watchPanelIsOpen()) { opened = true; return; }
      var _pref = readAutoEnterPref();
      // 桌面 web: 尊重 never + 保留"本会话已退出影院就不再自动打扰"语义。
      if (_pref === "never") return;              // 用户明确选择不自动进
      if (userClosedThisSession()) return;
      /* CSSOS_WAVE_1891 20260823 —— 回退 W1884(Jing:「10 秒倒数又播放一首歌, 就会造成
       * 两首歌打架。请取消新添加的进入平台自动播放」)。
       *
       * 我错在哪: W1884 改成"弹提示 + 继续往下自动进", 但那个提示框自带【10 秒倒计时,
       * 到点自动替用户点「欣赏 MV」】→ 那一下会以 {fromPrompt:true, force:true} 再进一次。
       * 于是同一次进站开了两首歌, 互相抢音频。
       *
       * 而且 W1884 本来就不必要: 已问标记存在 sessionStorage(不是 localStorage), 每个新
       * 会话都会重新弹提示, 倒计时到点自己就进 —— 进站自动播放【原本就有】, 我加的是
       * 一条多余的第二入口。恢复原样: 只留提示框这一条路, 一次进站只开一首歌。 */
      if (_pref !== "always" && !isAdReferral()) { showAutoEnterPromptOnce(); return; }
    }

    // CSSOS_WAVE_468 20260527 — Jing「App 进入 MV 面板时闪退」根因(强韧化收口): 上一版
    // W466 在开面板后用 watchPanelIsOpen() 校验, 检测不到就【最多重开 30 次】—— 在内存
    // 吃紧的 App WKWebView 里, 反复开 MV 面板 = 渲染循环烧主线程 = 闪退(W268 同类)。
    // 现在: 只对【模块尚未就绪】做等待重试(不调用任何东西); 一旦就绪, setActive + 开面板
    // 【只执行一次】并立即 opened=true 收手, 永不重复开。保留 App 慢加载的就绪等待价值,
    // 去掉危险的重复打开。
    function _al(m,x){try{(globalThis.__autoplayLog=globalThis.__autoplayLog||[]).push(m+(x===undefined?"":" "+x));console.info("%c[autoplay-default]%c "+m,"color:#0a0;font-weight:bold","",x===undefined?"":x);}catch(e){}}
    var tries = 0;
    var MAX_TRIES = 30; // 30 × 400ms ≈ 12s 就绪等待窗口
    function attempt() {
      if (opened && !opts.force) { _al("已开过, 收手"); return; }
      if (userClosedThisSession() && !opts.force) { _al("本会话已退出影院, 不自动进"); return; }
      if (hasBlockingDeepLink()) { _al("深链优先, 让位"); return; }
      if (watchPanelIsOpen()) { opened = true; _al("面板已经开着 → 收手(默认曲目不由我决定)"); return; }
      // 模块还没就绪 → 仅【等待】重试, 不调用任何打开逻辑。
      if (typeof globalThis.openWatchPreviewFlowModule !== "function"
          || !(globalThis.cssosPlaylists && globalThis.cssosPlaylists.setActive)) {
        tries++;
        if (tries < MAX_TRIES) setTimeout(attempt, 400);
        return;
      }
      // 就绪 → 收手标记先置位(防止任何并发再次进入), 然后只开一次。
      opened = true;
      try { globalThis.cssosPlaylists.setActive("for-you"); } catch (_e) {}
      /* CSSOS_WAVE_2195b 20260925 — 等列表【真的有内容】再决定, 不要固定 120ms。
       *
       * 实测就栽在这 120ms: setActive("for-you") 之后列表还要去拉 /api/works/mine
       * 与 /api/works/market, 120ms 内几乎不可能回来 —— 于是下面读到的 _items 是空的,
       * _first 为 null, 直接落到兜底 preferLatestOwned → 起播的还是"最新自有作品"。
       * 这就是我改对了判据却毫无效果的原因: 判据根本没拿到东西可判。
       *
       * 改成有上限的轮询(200ms × 30 ≈ 6s): 拿到首位就按判据开; 一直拿不到(离线/接口挂)
       * 就走原来的兜底, 行为与改前一致 —— 绝不因为等不到就把用户晾在空屏上。 */
      // W2538 — 等列表的这几秒里用户可能已经自己点开了一首。代次变了 = 有人开过歌, 默认曲目让位。
      var _genAtStart = Number(globalThis.__cssosPlayGen) || 0;
      var _pickTries = 0;
      var _pickMax = 30;
      function _pickAndOpen() {
        if ((Number(globalThis.__cssosPlayGen) || 0) !== _genAtStart) { _al("用户已自己开了一首 → 默认曲目让位"); return; }
        /* CSSOS_WAVE_1974 20260826 — Jing:「用户进入平台默认播放真视频。」
         *
         * 列表排序(W1970)已经把真视频 MV 排到第一, 但【起播的不是列表第一首】——
         * 这里传的是 preferLatestOwned:true, 它挑的是"最新的自有作品"。实测: 列表首位
         * 是《寻寻觅觅》(real=true), 屏幕上起播的却是另一首。排序修对了也没用。
         *
         * 改法: 列表首位若是真视频 MV, 先 seekTo 到它再开面板 —— 让"默认播放"真的落在
         * 真视频上。首位不是真视频时, 一个字不改, 保持 preferLatestOwned 原行为
         * (登录创作者进来先看到自己最新的作品, 那条是对的, 不该被这次改动波及)。 */
        /* CSSOS_WAVE_2195d 20260925 — 每轮都把列表钉回 for-you 再读。
         *
         * 原来只在进 setTimeout【之前】setActive("for-you") 一次, 然后一路读 getActive()。
         * 实测(诊断日志): 读到的其实是 "mine" —— 别的模块在这中间把活动列表切走了。
         * 而 "mine" 段【不走 W2089 的置顶提升】(那段只在 for-you 的 populate 里),
         * 它的首位永远是"用户最新自有作品"→ 于是默认播放永远是李清照, 与置顶无关。
         *
         * 闸门的本意从头到尾就是「For You 的首位」, 所以按名字读, 不要读"当前活动的那个"。 */
        var _first = null;
        try {
          globalThis.cssosPlaylists.setActive("for-you");
          var _items = (globalThis.cssosPlaylists.getActive() || {}).items || [];
          _first = _items[0] || null;
        } catch (_e) {}
        /* CSSOS_WAVE_2195c 20260925 — 等列表【拼完】, 不是"有任何首位就算数"。
         *
         * 实测(诊断日志拍到的): 第一版轮询在拿到首位的那一刻就停了, 而那一刻首位是
         * 《李清照·寻寻觅觅》—— 因为 For You 是【分两段拼】的:
         *   ① /api/works/mine(登录用户自己的作品, 最新在前) 先到
         *   ② /api/works/market(平台精选) 后到, W2089 这时才把置顶那首提到第 0 位
         * 半成品阶段的首位是①的第一条, 不是置顶那首。judging 在那一刻等于判了个空。
         *
         * 所以判据改成【list.loading 落下来】—— 那是 populate() 拼完两段才置 false 的
         * 唯一信号(app.playlists.js:383)。拼完后再读首位, 才是 W2089 说的那首。 */
        var _lst = null;
        try { _lst = globalThis.cssosPlaylists.getActive() || null; } catch (_e) {}
        var _stillLoading = !!(_lst && _lst.loading);
        if ((_stillLoading || !_first) && _pickTries < _pickMax) {
          _pickTries++; setTimeout(_pickAndOpen, 200); return;
        }
        _al("列表拼完 [" + ((_lst && _lst.id) || "?") + "], 首位 =", _first ? String(_first.title || "").slice(0, 28) : "(始终取不到)");
        /* CSSOS_WAVE_2195 20260925 — Jing:「设置《白鹤报恩》作为用户进入平台默认播放曲目,
         * 取代之前的《李清照·声声慢》。」
         *
         * 库里【已经是对的】: 白鹤报恩 2026-09-25 置顶, 排在李清照(09-10)之前, 队列首位
         * 也确实是它。挡住它的是这里原来那句 is_real_video_mv === true ——
         * 白鹤的 MV 是合成的 canon-(四轨分离下由定妆照合出来的), 这个字段是 false,
         * 于是闸门不放行, 回落到 preferLatestOwned → 起播的是李清照。
         *
         * 为什么去掉这个条件是【接着 W2089 做完】而不是新政策:
         * W2089 已经定下「置顶那首 = 默认播放作品」, 并且专门把它提到队列第 0 位、
         * 排在登录用户自己的作品之前。真视频那个判据(W1974)当时与它【重合】——
         * 李清照既置顶又是真视频, 分不出谁在起作用。现在两者第一次分开, 按 W2089 的
         * 明文: 认置顶, 不认视频类型。
         *
         * 换默认曲目从此【只改库里的置顶时间】, 不再需要动代码。 */
        var _openPinnedFirst = !!_first;   // 名字跟着判据走: 现在认的是【置顶首位】, 不再是真视频
        /* CSSOS_WAVE_1984c 20260826 — W1974 的 seekTo 只【移动播放列表指针】, 没把作品
         *   装进面板。实测冷启动结果是最坏的那种:
         *     画面 = 寻寻觅觅真视频   音频/标题/workId = François-Marie Arouet
         *   —— 正是 Jing 的铁律「没有画面就黑屏, 不要随便拿别的画面充数」的违规,
         *   而且发生在【每个访客进来看到的第一屏】。
         *
         *   成因: seekTo 触发 cssos:work-id-changed → 视频层换了源; 但随后的
         *   openWatchPreviewFlowModule(preferLatestOwned:false) 走 ensureWatchPanelPreviewPlayback(),
         *   它开的是"面板当前作品", 也就是上一次留下的那首 → 音频/标题跟着那首走。
         *   两条线各开各的, 就串台了。
         *
         *   修法: 首位是真视频时, 直接走【点卡片播放走的同一条路】openMarketWorkPreview() ——
         *   它一次性把 targetWork 的音频/画面/标题/playlist 全部对齐到同一个作品,
         *   不再让"指针"和"面板"两头各走各的。首位不是真视频时一个字不改, 保持原行为。 */
        if (_openPinnedFirst && typeof globalThis.openMarketWorkPreview === "function") {
          try {
            _al("按置顶首位开 →", String(_first.title || "").slice(0, 28));
            globalThis.openMarketWorkPreview(
              Object.assign({}, _first, { __cssosOpenedFrom: "for-you" }),
            );
            return;
          } catch (_e) {}
        }
        _al("回落 preferLatestOwned(= 最新自有作品)");
        try {
          globalThis.openWatchPreviewFlowModule({
            preferredTab: "mv",
            clearLimit: true,
            preferLatestOwned: true,
          });
        } catch (_e) {}
      }
      setTimeout(_pickAndOpen, 120);
    }
    setTimeout(attempt, 120);
  };

  // ─── 上/下滑手势 → 上一首/下一首 ───────────────────────────────
  var SWIPE_MIN_PX = 60;     // 触发阈值
  var VERT_DOMINANCE = 1.4;  // 垂直分量须明显大于水平, 不误吞横滑
  var startX = 0, startY = 0, tracking = false, startedInScreen = false;

  function targetInWatchScreen(t) {
    try {
      if (!(t instanceof Element)) return false;
      var screen = t.closest("#watch-panel .watch-screen");
      if (!screen) return false;
      // 起点落在可滚动子区域 (歌词/评论/脚本) 时不抢, 让其正常滚动.
      if (t.closest(".watch-lyrics, .watch-comments, .watch-script, [data-watch-scroll]")) return false;
      return true;
    } catch (_e) { return false; }
  }

  document.addEventListener("touchstart", function (ev) {
    if (!watchPanelIsOpen()) { tracking = false; return; }
    var t = ev.touches && ev.touches[0];
    if (!t) return;
    startedInScreen = targetInWatchScreen(ev.target);
    startX = t.clientX; startY = t.clientY; tracking = true;
  }, { passive: true });

  document.addEventListener("touchend", function (ev) {
    if (!tracking || !startedInScreen) { tracking = false; return; }
    tracking = false;
    var t = (ev.changedTouches && ev.changedTouches[0]);
    if (!t) return;
    var dx = t.clientX - startX;
    var dy = t.clientY - startY;
    if (Math.abs(dy) < SWIPE_MIN_PX) return;
    if (Math.abs(dy) < Math.abs(dx) * VERT_DOMINANCE) return; // 偏横滑, 放过
    if (typeof globalThis.watchQueueAdvanceModule !== "function") return;
    // 上滑 (dy<0) = 下一首; 下滑 (dy>0) = 上一首. 与 TikTok 一致.
    try { globalThis.watchQueueAdvanceModule(dy < 0 ? +1 : -1); } catch (_e) {}
  }, { passive: true });
})();

/* CSSOS_WAVE_1021 20260619 — Jing「关闭标签页/App, 媒体还在继续播放」根治: 全局监听【页面关闭/
 * 离开/退后台】, 暂停所有 audio/video。pagehide 覆盖标签页关闭 + 跳转(iOS WKWebView 进后台也触发);
 * 原生 App appStateChange(isActive=false)再补一道。仅暂停(不清 src)→ 回前台可手动续播, 契合
 * "干净退出, 不留客"。单一来源, 幂等。 */
(function cssosStopMediaOnClose() {
  if (globalThis.__cssosStopMediaOnCloseWired) return;
  globalThis.__cssosStopMediaOnCloseWired = true;
  function stopAllMedia() {
    try {
      var m = document.querySelectorAll("audio, video");
      for (var i = 0; i < m.length; i++) {
        try { if (!m[i].paused) m[i].pause(); } catch (_e) {}
      }
    } catch (_e) {}
  }
  try { window.addEventListener("pagehide", stopAllMedia); } catch (_e) {}
  try { window.addEventListener("beforeunload", stopAllMedia); } catch (_e) {}
  try {
    var cap = globalThis.Capacitor;
    if (cap && cap.Plugins && cap.Plugins.App && typeof cap.Plugins.App.addListener === "function") {
      cap.Plugins.App.addListener("appStateChange", function (st) {
        if (st && st.isActive === false) stopAllMedia();
      });
    }
  } catch (_e) {}
})();
