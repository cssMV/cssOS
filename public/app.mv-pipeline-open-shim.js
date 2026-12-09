/* CSSOS_WAVE_144 20260514 — Jing
 *
 * Define globalThis.openMvPipelinePanel — the missing entry point.
 *
 * It's referenced from 40+ call sites (person codex "Make an MV"
 * button, agent chat seed cards, mic + logo handoff, advanced apply,
 * mv-import, music-input-panel, etc.) but no implementation existed.
 * All those buttons looked like no-ops.
 *
 * This shim:
 *   1. Stores the optional seed { prompt, style, language, work_type,
 *      __personId, __landmarkId, __storyAngle, autoStart } so the
 *      heavy app.mv-pipeline-panel.js module can pre-fill its form on
 *      open. Until that module reads the seed, downstream callers
 *      already work because the panel itself is functional — they
 *      just need it to be visible.
 *   2. Opens the existing #cssmv-panel via the global openPanel(el)
 *      (existing function in app.js).
 *   3. (Superseded by W145 below.) NOTE: this shim does NOT gate guests —
 *      it only lazy-loads + opens the heavy panel. Guest gating happens
 *      downstream at the generate/run step (wallet + login), not here.
 *      Entrances wanting an upfront "sign in to create" prompt should route
 *      through invokeUniversalCreationEntry (app.watch-ui.js) instead of
 *      calling openMvPipelinePanel directly.
 */
/* CSSOS_WAVE_145 20260514 — Jing: the REAL fix.
 *
 * The heavy app.mv-pipeline-panel.js DOES define globalThis.openMvPipelinePanel
 * at line ~8037, but it's lazy-loaded (<script type="cssos-lazy" data-panel=
 * "mv-pipeline">). Until something triggers `cssosLoadPanel("mv-pipeline")`,
 * the function doesn't exist — so person-codex / agent-chat / mic / play /
 * advanced-apply call sites silently no-op.
 *
 * This shim installs a *placeholder* openMvPipelinePanel that:
 *   1. Triggers cssosLoadPanel("mv-pipeline") which loads the heavy module.
 *   2. The heavy module's IIFE re-assigns globalThis.openMvPipelinePanel
 *      with the real implementation.
 *   3. Once that's done, we call the real one with the same args.
 *
 * After the first invocation, the shim is gone (overwritten by the heavy
 * module) and every subsequent call hits the real function directly. */
(function () {
  // If the heavy module already loaded (unlikely on first paint but possible
  // after a SPA route change), keep its version.
  if (typeof globalThis.openMvPipelinePanel === "function" &&
      globalThis.openMvPipelinePanel.__cssosShim !== true) {
    return;
  }

  var loadInflight = null;

  function placeholder(opts) {
    var args = arguments;
    // CSSOS_WAVE_259 — forceNew = 用户要新版本 = 求新, 开"求新窗口"禁结果复用(W258).
    try { if (opts && opts.forceNew) globalThis.cssosMvMarkFresh?.(); } catch (_) {}
    // Trigger lazy load + recurse once the heavy version is in place.
    if (typeof globalThis.cssosLoadPanel === "function") {
      if (!loadInflight) loadInflight = globalThis.cssosLoadPanel("mv-pipeline");
      loadInflight.then(function () {
        /* CSSOS_WAVE_2459 20261208 — Jing「检查所有生成入口, 是否真的可以生成出作品?」
         *
         * 判据必须查闭包里的 _teReal, 【不能查 globalThis.openMvPipelinePanel】。
         * 原来那句 `globalThis.openMvPipelinePanel.__cssosShim !== true` 永远为 false:
         * 下面 W1500 的《时间帝国》守卫用 defineProperty 把 opener 包成 teGuardedOpen,
         * getter 永远返回这个包装器, 而包装器自己也打了 __cssosShim = true(第 135 行)。
         * 于是重模块明明加载好了, 这里也只会落到 else 打一行 warn ——
         * 【真 opener 一次都没被调用】= 任何生成入口的第一次点击被吞掉, 第二次才真开始。
         *
         * 实测(生产, 干净页, 走 autoStart:false 的不生成路径):
         *   第 1 次调用 → cssmvRunPipeline false→true(模块装上了), 面板没建出来,
         *                控制台 "[mv-pipeline-shim] panel module loaded but didn't expose…"
         *   第 2 次调用 → 面板建出来了
         * 影响面 = 凡走 openMvPipelinePanel 的入口: logo/长按/mic/▶/watch-btn/键盘 N/
         * 应用渲染/右键一键MV/人物卡/胶囊＋/上传音源/草稿续跑/分享 CTA/mv-import。
         * (AI 助理多部编排与「未完成作品续跑」走别的链, 本来就没事 —— 这也是为什么
         *  作品一直生成得出来, 这个 bug 藏住了。)
         *
         * 直接调 _teReal 而不是再走一遍 getter: 后者会把《时间帝国》守卫再跑一次,
         * 而它在这次调用的第一趟里已经判过了。
         *
         * 并发不必在这里去重: runAll 最前面有 W2169 的 8 秒重复触发闸(它才是真源),
         * 加载窗口内连点多次最多被它拦下并打出调用栈, 不会双倍烧钱。 */
        if (typeof _teReal === "function" && _teReal !== placeholder) {
          try { _teReal.apply(null, args); }
          catch (err) { console.warn("[mv-pipeline-shim] heavy opener threw:", err); }
        } else {
          console.warn("[mv-pipeline-shim] panel module loaded but didn't expose openMvPipelinePanel");
        }
      }, function (err) {
        console.warn("[mv-pipeline-shim] lazy load failed:", err);
        if (typeof globalThis.showToast === "function") {
          globalThis.showToast(
            (typeof globalThis.loginCopy === "function"
              ? globalThis.loginCopy("MV pipeline failed to load. Refresh the app and try again.",
                                     "MV 管线加载失败，请重启 app 重试。")
              : "MV pipeline failed to load.")
          );
        }
      });
    } else {
      // No lazy loader available — try to load the script tag directly.
      var tag = document.querySelector('script[type="cssos-lazy"][data-panel="mv-pipeline"]');
      if (tag) {
        var s = document.createElement("script");
        s.src = tag.getAttribute("src");
        s.async = false;
        s.onload = function () {
          /* W2459 — 与上面同一个修法同一个理由: 查 _teReal, 不查公开 getter。 */
          if (typeof _teReal === "function" && _teReal !== placeholder) {
            try { _teReal.apply(null, args); } catch (_) {}
          }
        };
        document.head.appendChild(s);
      }
    }
    // Best-effort fallback: stash seed for any future consumer.
    if (opts && typeof opts === "object") {
      try {
        globalThis.__cssosMvPipelineSeed = {
          ts: Date.now(),
          seed: opts.seed || opts,
          autoStart: !!opts.autoStart,
          forceNew: !!opts.forceNew,
        };
        try {
          document.dispatchEvent(new CustomEvent("cssos:mv-pipeline-seed", {
            detail: { seed: opts.seed || opts, autoStart: !!opts.autoStart, forceNew: !!opts.forceNew },
          }));
        } catch (_) {}
      } catch (_) {}
    }
    return null;
  }
  placeholder.__cssosShim = true;

  /* CSSOS_WAVE_1500 — 持久《时间帝国》开场守卫: 包裹任何被赋值的真实 openMvPipelinePanel
   * (重模块加载后会覆盖 shim, 故用 defineProperty getter 返回守卫、setter 捕获真实实现)。
   * 点开主作品 59578f73(卡片/任意入口)先弹开场页; 与 share-link 守卫共用 teskip/sessionStorage 防循环。 */
  var _teReal = placeholder;
  function teGuardedOpen(opts) {
    try {
      var TE_FILM = "59578f73-7298-4aa7-b92c-38d5a649f2b8";
      var q = (opts && (opts.queue || (opts.seed && opts.seed.queue))) || [];
      var first = Array.isArray(q) ? q[0] : null;
      var wid = typeof first === "string" ? first
        : (first && (first.id || first.work_id)) || (opts && (opts.workId || opts.work_id)) || "";
      var sp = new URL(window.location.href).searchParams;
      var skip = sp.get("teskip") === "1" || sessionStorage.getItem("teIntroSeen") === "1";
      if (String(wid) === TE_FILM && !skip) {
        sessionStorage.setItem("teIntroSeen", "1");
        window.location.assign("/timeempire-intro.html");
        return null;
      }
    } catch (_e) {}
    return _teReal.apply(this, arguments);
  }
  teGuardedOpen.__cssosShim = true;
  try {
    Object.defineProperty(globalThis, "openMvPipelinePanel", {
      configurable: true,
      get: function () { return teGuardedOpen; },
      set: function (fn) { _teReal = fn; },
    });
  } catch (_e) {
    globalThis.openMvPipelinePanel = placeholder;
  }
})();
