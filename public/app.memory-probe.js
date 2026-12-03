/* CSSOS_WAVE_220A 20260517 — Jing: memory & leak probe.
 *
 * Purpose: surface the metrics that predict iOS WKWebView WebContent
 * process termination so we know WHAT to cut in W220.B (real unload)
 * and W220.C (asset lifecycle). NOT a fix — pure instrumentation.
 *
 * Diagnosis (cold facts):
 *   - public/index.html ships ~203 eager <script src="app.*.js"> tags
 *   - iOS WKWebView WebContent process is killed by iOS at ~1.5 GB
 *   - Symptom: "page just refreshes, no console error" — because the
 *     process carrying the console died. WKWebView reloads silently.
 *
 * What we measure (every 2s, lightweight):
 *   - JS heap (Chrome/Edge expose performance.memory; Safari hides it,
 *     we fall back to a synthetic estimator that doubles when DOM grows)
 *   - DOM node count + <img> + <video> + <audio>
 *   - Active blob URLs (we patch URL.createObjectURL to register them)
 *   - In-flight fetch / XHR
 *   - Detached panel scripts still loaded (heuristic: count
 *     window.<modulePrefix>* globals)
 *   - Active timers (best-effort via setInterval patching)
 *   - Document visibility + freshness (uptime since last reload)
 *
 * Beacon: every 30s POST snapshot to /api/telemetry/memory plus on
 * pagehide / visibility hidden / before unload. The server side is in
 * src/index.ts; lightweight JSON insert into telemetry_memory_samples.
 *
 * Exposes:
 *   globalThis.cssmemProbe.snapshot()          → current metrics object
 *   globalThis.cssmemProbe.subscribe(fn)       → fn(metrics) every tick
 *   globalThis.cssmemProbe.markPanelOpen(id)
 *   globalThis.cssmemProbe.markPanelClose(id)
 *   globalThis.cssmemProbe.recoveredFromCrash() → true if iOS killed us
 *
 * Touch nothing if Capacitor isn't present AND user isn't admin — we
 * still measure on web for dev visibility, but skip the network beacon
 * to avoid noise.
 */
(function () {
  if (globalThis.cssmemProbe) return; // idempotent

  const BOOT_TS = Date.now();
  const SAMPLE_MS = 2000;
  const BEACON_MS = 30000;

  // ─── Blob URL registry (createObjectURL patch) ────────────────────
  const blobRegistry = new Set();
  const origCreate = URL.createObjectURL.bind(URL);
  const origRevoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = function (obj) {
    const url = origCreate(obj);
    blobRegistry.add(url);
    return url;
  };
  URL.revokeObjectURL = function (url) {
    blobRegistry.delete(url);
    return origRevoke(url);
  };

  // ─── In-flight fetch counter ──────────────────────────────────────
  let inflightFetch = 0;
  const origFetch = globalThis.fetch?.bind(globalThis);
  if (origFetch) {
    globalThis.fetch = function (...args) {
      inflightFetch++;
      const p = origFetch(...args);
      p.finally(() => { inflightFetch = Math.max(0, inflightFetch - 1); });
      return p;
    };
  }

  // ─── CSSOS_WAVE_1078 — 泄漏定位: 给每个定时器/rAF 打【创建处标签】+ DOM 热点容器 ──
  // 旧版只数"有多少个定时器/多少 DOM 节点"(症状), 不知道【是谁建的、堆在哪】(位置)。
  // 反复"抓到根因"又复发, 就是因为只有症状靠猜。这里加位置: 下一次真实 OOM 报告
  // 直接带"哪个函数泄漏了 N 个定时器 + 哪个 DOM 容器在膨胀"。
  // CSSOS_WAVE_1446m 20260627 — Jing 长会话 OOM 真凶定位修复: 旧 captureSite 靠【函数名正则】
  // 跳过探针自己的帧(memory-probe/captureSite/setInterval…), 但前端【打包压缩后所有帧都是匿名
  // bundle.appN.js:2:X、无函数名】→ 正则永远不匹配 → 返回了【setInterval 包装帧自身】(就是
  // digest 里那条没用的 ivsrc=bundle.app3:2:659)。修: 只看【带 :line:col 位置的帧】, 按序号
  // 无条件跳过前两帧(captureSite 本身 + setInterval/raf 包装), 返回第三帧 = 真正的调用方。
  // 不依赖函数名 → 抗压缩。V8(Error 前缀行) / Safari(无前缀) 两种栈格式都兼容。
  function captureSite() {
    try {
      const stack = (new Error()).stack || "";
      const frames = stack.split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
      // 只保留带 :行:列 的真实栈帧(丢掉 V8 的 "Error" 前缀行)。
      let loc = frames.filter(function (ln) { return /:\d+:\d+/.test(ln); });
      // CSSOS_WAVE_1446r — 组合拳找真业务调用方(前几次都卡在埋点层):
      //  ① 本探针自己(captureSite + setInterval/raf 包装)= 栈顶恒定 2 帧 → 按【序号】无条件跳过
      //     (打包后文件名变 bundle.appN, 按 URL "memory-probe" 过滤失效, 但函数名 captureSite 也兜一道);
      //  ② Sentry SDK(bundle.min.js / sentry-cdn)包装了 rAF/setInterval/AudioContext → 按【URL】滤掉;
      //  剩下第一帧 = 真正发起 rAF/setInterval 的业务代码。
      const _wrap = /captureSite|sentry-cdn|bundle\.min\.js|origSet|origRaf|memory-probe/i;
      const _rest = loc.slice(2).filter(function (ln) { return !_wrap.test(ln); });
      const target = _rest[0] || loc.filter(function (ln) { return !_wrap.test(ln); })[0] || loc[2] || loc[loc.length - 1] || "";
      if (!target) return "?";
      // 解析 "fn@file:line:col" (Safari) 或 "at fn (file:line:col)" (V8)。
      // CSSOS_WAVE_1446o — 连【列号】一起留(file:line:col): 压缩后整包是一两行, 没列号根本
      // 定位不到泄漏那一句(digest 只报 bundle.min.js:2 无从下手)。带上列号即可精确点名。
      const m = target.match(/(?:at\s+)?([^\s(@]+)?\s*[@(]?\s*([^)\s@]*?:\d+:\d+)\)?/);
      if (m) {
        const fn = (m[1] && m[1] !== "<anonymous>" && !/^https?$/.test(m[1])) ? m[1] : "";
        const file = String(m[2] || "").split("/").pop();
        return ((fn ? fn + "@" : "") + file).slice(0, 70);
      }
      return target.replace(/^at\s+/, "").slice(0, 60);
    } catch (_) {}
    return "?";
  }

  // ─── Active interval tracking (id → creation site) ────────────────
  const intervalRegistry = new Map();
  const origSetInterval = globalThis.setInterval.bind(globalThis);
  const origClearInterval = globalThis.clearInterval.bind(globalThis);
  globalThis.setInterval = function (...args) {
    const id = origSetInterval(...args);
    try { intervalRegistry.set(id, captureSite()); } catch (_) { intervalRegistry.set(id, "?"); }
    return id;
  };
  globalThis.clearInterval = function (id) {
    intervalRegistry.delete(id);
    return origClearInterval(id);
  };
  // Top creation-sites among LIVE intervals → 谁建的最多(=泄漏源)。
  function intervalTopSites(n) {
    const c = Object.create(null);
    for (const site of intervalRegistry.values()) c[site] = (c[site] || 0) + 1;
    return Object.keys(c).sort((a, b) => c[b] - c[a]).slice(0, n || 3).map((s) => s + "×" + c[s]);
  }

  // ─── requestAnimationFrame leak sampling ──────────────────────────
  // rAF 每帧 ~60 次, 抓栈太贵 → 每 30 次采样一次创建处。自调度的泄漏循环(如孤儿
  // dualLoop)会持续累积同一处样本 → 浮出水面。窗口值每次 beacon 后清零看"速率"。
  let rafWindow = Object.create(null);
  let _rafN = 0;
  const origRAF = globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame.bind(globalThis) : null;
  if (origRAF) {
    globalThis.requestAnimationFrame = function (cb) {
      if ((++_rafN % 30) === 0) { try { const s = captureSite(); rafWindow[s] = (rafWindow[s] || 0) + 1; } catch (_) {} }
      return origRAF(cb);
    };
  }
  function rafTopSites(n) {
    return Object.keys(rafWindow).sort((a, b) => rafWindow[b] - rafWindow[a]).slice(0, n || 3).map((s) => s + "×" + rafWindow[s]);
  }

  // ─── DOM hotspot: 哪个容器装着最多节点(膨胀的真身)──────────────
  function selectorOf(el) {
    try {
      if (el.id) return "#" + el.id;
      let seg = el.tagName.toLowerCase();
      if (el.className && typeof el.className === "string") {
        const c = el.className.trim().split(/\s+/).slice(0, 2).join(".");
        if (c) seg += "." + c;
      }
      const p = el.parentElement;
      if (p && p.id) return "#" + p.id + ">" + seg;
      return seg;
    } catch (_) { return "?"; }
  }
  /* CSSOS_WAVE_1838 — 原版只报【后代最多】的那一个容器, 粒度太粗。
   * 2026-08-19 实测: 它每次都指向 main.stage(descendants 2244→5931, span 369→2056),
   * 而 main.stage 是整个舞台的根 —— 等于只说了"泄漏在页面里", 没说在哪个组件里。
   * 改成: 按 span 数排序取前三, 并【剔除祖先】(父子都上榜时只留最深的那个),
   * 于是报出来的一定是真正在长的那个组件, 而不是包着它的容器。
   * 仍保留 top1 的旧字段名(sel/descendants/span/…), 老看板不受影响。 */
  function domHotspot() {
    try {
      const cands = document.querySelectorAll(".panel,[id],main,section,[data-work-id],div");
      const rows = [];
      for (let i = 0; i < cands.length; i++) {
        const el = cands[i];
        const sp = el.getElementsByTagName("span").length;
        if (sp >= 40) rows.push({ el, span: sp });      // 40 以下不是泄漏, 别刷屏
      }
      if (!rows.length) return null;
      rows.sort((x, y) => y.span - x.span);
      // 剔祖先: 若某行包含了另一行(更深的), 留深的 —— 深的才是真正的产出点
      const kept = [];
      for (let i = 0; i < rows.length && kept.length < 3; i++) {
        const r = rows[i];
        let isAncestor = false;
        for (let j = 0; j < rows.length; j++) {
          if (rows[j] !== r && r.el.contains(rows[j].el) && rows[j].span >= r.span * 0.8) { isAncestor = true; break; }
        }
        if (!isAncestor) kept.push(r);
      }
      const list = (kept.length ? kept : rows.slice(0, 3)).map((r) => ({
        sel: selectorOf(r.el),
        span: r.span,
        descendants: r.el.getElementsByTagName("*").length,
      }));
      const top = list[0];
      const topEl = (kept.length ? kept[0] : rows[0]).el;
      /* CSSOS_WAVE_2393 — 容器名只回答了「在哪」, 回答不了「是什么在涨」。
       *
       * 2026-11-28 实测现场: dom_hotspot 把容器点名为
       *   #foryou-market-list>div.works-list-results (15902 后代 / 全页 19021 = 84%),
       * 其中单个 div.work-cover 里有 1094 个 span、2189 个后代 —— 正常只该有 4 个。
       * 但【谁在往里塞】查不出来: 游客态那个列表不渲染, 复现不了; grep 也没找到写入点。
       *
       * 所以再往深一层: 把热点容器里的后代按 "TAG.首个class" 计数, 取前 6。
       * 下一份现场报告会直接写出是哪一类节点在堆 —— 这正是 W1837 加 dom_hotspot
       * 那一次用过的招, 今天的容器名就是它给出来的。
       *
       * 只取 class 名, 不取任何 textContent —— 卡片里有用户内容, 不能进遥测。 */
      const kinds = (function () {
        try {
          const m = Object.create(null);
          const all = topEl.getElementsByTagName("*");
          const n = Math.min(all.length, 20000);   // 封顶: 别在 2 万节点的页面上空转
          for (let i = 0; i < n; i++) {
            const e = all[i];
            let c = "";
            try { c = String(e.getAttribute("class") || "").trim().split(/\s+/)[0] || ""; } catch (_e2) {}
            const k = (e.tagName + (c ? "." + c : "")).slice(0, 48);
            m[k] = (m[k] || 0) + 1;
          }
          return Object.keys(m).sort((x, y) => m[y] - m[x]).slice(0, 6).map((k) => k + ":" + m[k]);
        } catch (_e) { return null; }
      })();
      return {
        sel: top.sel,
        descendants: top.descendants,
        span: top.span,
        strong: kept.length ? kept[0].el.getElementsByTagName("strong").length : 0,
        a: kept.length ? kept[0].el.getElementsByTagName("a").length : 0,
        kinds,
        top3: list,
      };
    } catch (_) { return null; }
  }

  // ─── Panel open/close tracking ────────────────────────────────────
  const openPanels = new Set();
  function markPanelOpen(id) { if (id) openPanels.add(String(id)); }
  function markPanelClose(id) { if (id) openPanels.delete(String(id)); }

  // ─── Capacitor / iOS detection ────────────────────────────────────
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
                (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isCapacitor = !!(globalThis.Capacitor && globalThis.Capacitor.isNativePlatform && globalThis.Capacitor.isNativePlatform());

  // ─── CSSOS_WAVE_2392 · 合成面积(WebKit OOM 的真正自变量)───────────
  // 为什么要加这一项: 库里 683 条 crash_recovered 现场, 每一条的 dom_nodes≈3000 /
  // images≈19 / videos=3 / audios=2 —— 和一个【健康页面】量出来的一模一样
  // (2026-11-26 实测: 堆 22.9↔26.3MB 波动无泄漏, 节点 3055 平稳)。
  // 也就是说现场记录【是存在的, 但里面没有致命的那个数】。
  // Safari 的 "reloaded because it was using significant memory" 吃掉的不是 JS 堆,
  // 是【合成面】: 每一层 filter / backdrop-filter / 被提升的层都按
  //   宽 × 高 × devicePixelRatio² × 4 字节
  // 常驻占用, 而且【被挡住、opacity:0 的层照样全额收费】。这一项就是把那个数记下来。
  //
  // 开销自限(别让看门狗自己变成病灶):
  //   · 只在后台不可见时完全跳过;
  //   · 25ms 时间预算, 每 200 个元素查一次表, 超预算立即收手并把 truncated 记进结果
  //     (宁可报"我只量了一部分", 也不许静默少算 —— 见 audit-must-report-its-own-gaps);
  //   · 60s 一次 + 每次 beacon 前一次, 不跟 2s 的 tick 走。
  /* CSSOS_WAVE_2400b 20261128 — 预算 25ms 是【卡在刀刃上】的, 实测会频繁截断。
   *
   * 2026-11-28 线上实测(首页 2797 个元素): 纯 getComputedStyle 扫一遍就要 24ms。
   * 于是四次采样里两次完整(17ms / 2797 个 / 27MB)、两次截断(28ms / 1600~2000 个 /
   * 21~23MB)—— 【截断那两次把 surface_mb 少报了 22%】。
   *
   * 这比不量更坏: 下面的 pressure 正是拿 surf 跟 150/300 比出来的, 一次截断就可能
   * 把该 yellow 的判成 green; 而 W2398 的水位闸又是消费 pressure 的, 等于闸门被
   * 一把会随机缩水的尺子驱动。提到 45ms 让完整扫描成为常态(24ms 基线 + 近一倍余量)。
   * 本函数 60s 才跑一次 + 每次 beacon 前一次, 不在 2s 的 tick 上, 这点开销付得起。
   *
   * CSSOS_WAVE_2407 20261129 — 45ms 在【出事的那一刻】又不够了, 再提到 90ms。
   *
   * 2026-11-29 02:54 Jing 被强退那次的尾部实测: 层数从 24 爬到 165 的同时,
   * cost_ms 48 / 59 / 48 / 50, scanned 掉到 2000~2200(全量 2990) —— 又开始截断。
   * 也就是说【越接近崩溃, 这把尺子缩得越厉害】: 正常时 29ms 量全, 一出事就只量三分之二,
   * 报回来的 surface_mb 35~41MB 是少报的, 真值未知。
   *
   * 这是最坏的一种失效: 不是随机误差, 是【与被测现象同向】的系统性低估 ——
   * 页面越危险, 水位报得越低, pressure 越不可能升到 yellow/red, 水位闸越不会动。
   * 见 [[audit-must-report-its-own-gaps]]「错尺子比不量更坏」。
   *
   * 为什么 90ms 付得起: 这一函数 60s 一次。即便真用满 90ms, 占比是 0.15%,
   * 而它换来的是【出事那一刻的数据可信】。截断仍会如实记进 truncated,
   * 看门狗也已按 W2400b 把截断读数当下界处理 —— 三道防线都在, 这里只是把第一道加宽。 */
  const _SURF_BUDGET_MS = 90;
  const _SURF_MAX_EL = 4000;
  function compositingSurface() {
    const t0 = (performance && performance.now) ? performance.now() : 0;
    const dpr = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
    const out = {
      dpr: Math.round(dpr * 100) / 100,
      layers: 0,              // 带 filter/backdrop/will-change/transform 的层数
      surface_mb: 0,          // 全部这些层的字节估算 (w*h*dpr²*4)
      hidden_mb: 0,           // 其中【看不见却照样付钱】的部分
      backdrop_layers: 0,     // backdrop-filter: 每帧重采样, 最贵
      backdrop_mb: 0,
      opacity_layers: 0,      // W2392c: 只靠 opacity<1 入账的媒体层(video/canvas/iframe)
      opacity_mb: 0,          //         单独记账, 便于复校下面 150/300 的阈值
      blur_px_max: 0,         // 最大模糊半径 (drop-shadow/blur 按包围盒放大算面)
      panels_total: 0,
      panels_laid_out: 0,     // "关着"却仍 display!==none —— 仍在付合成费
      panels_zero_opacity: 0, // 只靠 opacity:0 藏起来的(最典型的白付钱)
      scanned: 0,
      truncated: false,
    };
    const _by = Object.create(null);   // W2400 — 按选择器累加占面, 循环内顺带
    const _cnt = Object.create(null);  // W2410 — 按选择器累加【个数】, 见下方 top_n
    try {
      if (document.visibilityState === "hidden") return null;
      const vw = Math.max(1, globalThis.innerWidth || 1);
      const vh = Math.max(1, globalThis.innerHeight || 1);
      const all = document.getElementsByTagName("*");
      const n = Math.min(all.length, _SURF_MAX_EL);
      for (let i = 0; i < n; i++) {
        if ((i % 200) === 0 && performance && performance.now &&
            (performance.now() - t0) > _SURF_BUDGET_MS) { out.truncated = true; break; }
        const el = all[i];
        out.scanned++;
        let cs;
        try { cs = getComputedStyle(el); } catch (_) { continue; }
        if (!cs) continue;
        const disp = cs.display;
        const isPanel = el.classList && el.classList.contains("panel");
        if (isPanel) {
          out.panels_total++;
          if (disp !== "none") {
            out.panels_laid_out++;
            if (Number(cs.opacity) === 0) out.panels_zero_opacity++;
          }
        }
        if (disp === "none") continue;   // display:none 真的不画, 不收费
        const filt = cs.filter && cs.filter !== "none" ? cs.filter : "";
        const back = cs.backdropFilter || cs.webkitBackdropFilter || "";
        const hasBack = !!back && back !== "none";
        const wc = cs.willChange && cs.willChange !== "auto" ? cs.willChange : "";
        const tf = cs.transform && cs.transform !== "none" ? cs.transform : "";
        /* CSSOS_WAVE_2392c 20261127 — 【只靠 opacity 的层】以前在量尺寸之前就被扔掉了。
         *
         * 这是本文件自己跟自己打架: 上面 out 的注释写着 panels_zero_opacity =
         * 「只靠 opacity:0 藏起来的(最典型的白付钱)」, 下面 paidButUnseen 也明确
         * 把 `opacity===0` 算作付钱不露脸 —— 可是只靠 opacity 的元素【永远走不到
         * 那两行】, 因为这一行先 continue 了。于是 surface_mb / hidden_mb 双双少算。
         * style.watch.css:307 我也亲手写着「opacity < 1 单独也会逼出一个独立层」。
         * 最典型的漏网者正是 .watch-video.cssos-video-swapping(切歌时 opacity:0,
         * 带 0.26s 过渡 → 过渡期间是分数透明度), 而那恰恰是一个 <video>: 硬解码面
         * 本来就常驻, 再按分数 alpha 混合就要多一遍离屏。
         *
         * ⚠ 为什么只给【媒体元素】开这个口子, 不是见到 opacity<1 就算:
         * 纯文字/div 的分数透明度, 引擎多数时候直接带 alpha 画, 不单独开 GPU 面。
         * 见谁算谁会把页面上几十个淡显文字全算进来 → surface_mb 虚高 →
         * 把下面按实测定的 150/300 阈值整个带偏, 变成另一个「100% 命中的检测器」
         * (那正是本段注释一开始要治的毛病)。所以范围收在 video/canvas/iframe:
         * 它们在 Safari 里本来就各自持有合成面, 判断确定, 不靠猜。
         *
         * 单独记 opacity_layers / opacity_mb, 是为了让这条规则的贡献【看得见】——
         * 哪天阈值要复校, 能一眼知道有多少 MB 是这条带进来的。 */
        const _op = Number(cs.opacity);
        const _tag = (el.tagName || "").toUpperCase();
        const opacityOnlySurface =
          Number.isFinite(_op) && _op < 1 &&
          (_tag === "VIDEO" || _tag === "CANVAS" || _tag === "IFRAME");
        if (!filt && !hasBack && !wc && !tf && !opacityOnlySurface) continue;
        let w = el.offsetWidth || 0, h = el.offsetHeight || 0;
        if (!w || !h) { try { const r = el.getBoundingClientRect(); w = r.width; h = r.height; } catch (_) {} }
        if (!w || !h) continue;
        // 模糊/投影按【包围盒放大】算面: 8px 光晕要为整圈多付一圈像素。
        let grow = 0;
        const bm = (filt + " " + back).match(/(?:blur|drop-shadow)\([^)]*?([\d.]+)px/g);
        if (bm) {
          for (const seg of bm) {
            const v = parseFloat((seg.match(/([\d.]+)px/) || [])[1] || "0");
            if (v > grow) grow = v;
          }
          if (grow > out.blur_px_max) out.blur_px_max = grow;
        }
        const aw = w + grow * 4, ah = h + grow * 4;   // 四周各放大 2× 半径
        const mb = (aw * ah * dpr * dpr * 4) / 1048576;
        out.layers++;
        out.surface_mb += mb;
        /* CSSOS_WAVE_2400 20261128 — 记【是谁】在占面, 不只是占了多少。
         *
         * 为什么非加不可: 库里两条临死快照只有 surface_mb 340/420 这个总数,
         * 没有名单。于是排查只能在开发机的小窗格里复现 —— 而那个窗格未登录、
         * 视口 1024×768, 根本到不了 420MB 的状态。这几轮我因此连着出错:
         * 先按 W2344 的注释说「.cssmv-trail 80MB + #watch-svg.glow 54MB 是最大一块」,
         * 实测两者 filter 早已是 none(W2345 当天就换成了 box-shadow / 孪生描边);
         * 又说「#logo-panel 的 saturate(.8) blur(1px)」, 实测也是 none。
         * 注释会过期, 名单不会。让线上自己说出名字, 比在本地猜十轮都管用。
         *
         * 开销: 就在本来就要跑的这个循环里累加, 不额外扫一遍 DOM; 只有被判定为
         * 合成层的元素(实测首页 55 个)才做字符串拼接。 */
        try {
          let key = el.tagName.toLowerCase();
          if (el.id) key += "#" + el.id;
          else {
            const cls = String(el.className || "");
            if (cls && cls.split) {
              const c = cls.trim().split(/\s+/).filter(Boolean).slice(0, 2);
              if (c.length) key += "." + c.join(".");
            }
          }
          _by[key] = (_by[key] || 0) + mb;
          _cnt[key] = (_cnt[key] || 0) + 1;
        } catch (_) {}
        if (hasBack) { out.backdrop_layers++; out.backdrop_mb += mb; }
        /* 只在【这一层是靠 opacity 才入账的】时候记 —— 已经有 filter/transform 的
         * 媒体元素本来就算进来了, 不该重复记在这一笔上(那会让复校读到假数)。 */
        if (opacityOnlySurface && !filt && !hasBack && !wc && !tf) {
          out.opacity_layers++; out.opacity_mb += mb;
        }
        // "看不见却付钱": opacity 0 / 完全移出视口 / 被祖先透明化
        let paidButUnseen = Number(cs.opacity) === 0 || cs.visibility === "hidden";
        if (!paidButUnseen) {
          try {
            const r = el.getBoundingClientRect();
            if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) paidButUnseen = true;
          } catch (_) {}
        }
        if (paidButUnseen) out.hidden_mb += mb;
      }
      out.surface_mb   = Math.round(out.surface_mb);
      out.hidden_mb    = Math.round(out.hidden_mb);
      out.backdrop_mb  = Math.round(out.backdrop_mb);
      out.opacity_mb   = Math.round(out.opacity_mb);
      out.blur_px_max  = Math.round(out.blur_px_max);
      /* W2400 — 前 6 名随快照一起进 telemetry_memory_samples.surface,
       * 也就随 post_mortem.prev 一起留在临死现场。下次不必再猜。 */
      try {
        out.top = Object.keys(_by)
          .map(function (k) { return { sel: k, mb: Math.round(_by[k] * 10) / 10 }; })
          .sort(function (a, b) { return b.mb - a.mb; })
          .slice(0, 6);
      } catch (_) { out.top = null; }
      /* CSSOS_WAVE_2410 20261129 — top 是按【MB】排的, 答不出"这 145 层都是谁"。
       * 2026-11-29 实测: 层数 145 时榜上最大的 cssfx 项才 2.2MB —— 真正多的是
       * 又小又多的元素, 按 MB 永远进不了前 6。我因此两次按"每 grp 摊几层"反推
       * 并且两次算出互相矛盾的系数(1.6 与 3.0), 说明模型是猜的。
       * top_n 按【个数】排, 直接回答"谁占了这么多层"。同一个循环里顺带, 不额外扫。 */
      try {
        out.top_n = Object.keys(_cnt)
          .map(function (k) { return { sel: k, n: _cnt[k] }; })
          .sort(function (a, b) { return b.n - a.n; })
          .slice(0, 8);
      } catch (_) { out.top_n = null; }
      out.cost_ms      = (performance && performance.now) ? Math.round(performance.now() - t0) : null;
      return out;
    } catch (_) { return null; }
  }
  let _surfCache = null, _surfAt = 0;
  /* CSSOS_WAVE_2413 20261130 — TTL 改成【危险时加密】。
   *
   * 为什么非改不可: 黑匣子(FDR)每 2s 覆写, 所以临死那份里 media/dom/images 都是
   * 死前 ~2s 的新鲜值, 【只有 surface 是 60s 缓存】。而合成面恰恰是 Safari 真正
   * 杀进程的那个量纲(见 safari-oom-is-compositing-not-heap)—— 我唯一拿不到
   * 新鲜值的维度, 正好是唯一致命的那个维度。
   *
   * 实测证据(11-30 03:29:52 那次崩溃): 入库的 30s beacon 看到层数
   * 26→58→101→128→68→51, 一场之内摆动 5 倍; 而临死黑匣子报 56 层。
   * 那 56 可能是一分钟前的数 —— 最后 60 秒有没有冲到 400, 我完全看不见。
   *
   * 为什么不是直接把 TTL 降到 10s: 这个扫描实测 29ms(预算 90ms), 搬到高频上
   * 就是每 10s 卡掉 2~5 帧 —— 看门狗自己变成病灶, 正是 W2345 的教训。
   * 所以只在【已经危险】时加密: 上一次读数 layers > 80 → TTL 10s。
   * 正常态(实测常驻 20~40 层)一分钱不多花; 真出事时黑匣子里那份最多陈 10s。
   *
   * 阈值 80 的来处: 平静段实测 20~31 层, 危险段 101/128/135/308。
   * 80 落在两群之间的空档, 不是拍的。 */
  function surfaceCached(force) {
    const now = Date.now();
    const ttl = (_surfCache && (_surfCache.layers || 0) > 80) ? 10000 : 60000;
    if (force || !_surfCache || (now - _surfAt) > ttl) {
      const s = compositingSurface();
      if (s) { _surfCache = s; _surfAt = now; }
    }
    return _surfCache;
  }

  // ─── Crash-recovery flag ──────────────────────────────────────────
  // The native side (Swift webViewWebContentProcessDidTerminate hook)
  // sets a localStorage key just before forcing reload. We read it on
  // boot, beacon it, then clear it.
  let crashRecovered = false;
  let crashSource = "";
  try {
    if (localStorage.getItem("cssos.crashRecovered") === "1") {
      crashRecovered = true;
      crashSource = "native_hook";
      localStorage.removeItem("cssos.crashRecovered");
    }
  } catch (_) {}

  // ─── CSSOS_WAVE_2392 · 黑匣子(飞行记录器)─────────────────────────
  // 上面那个 flag 只有【App 壳(Capacitor)】会被置位 —— 它来自 Swift 的
  // webViewWebContentProcessDidTerminate 钩子。库里实测印证了这一点:
  // 683 条 crash_recovered 全是 platform=capacitor, 最后一条是 2026-08-29。
  // 而 Jing 截图里那句 "This webpage was reloaded because it was using
  // significant memory" 是【Safari 网页版自己】干的 —— 没有原生钩子, 于是
  // 三个月来一条都没记上。
  //
  // 纯 JS 怎么认出"上一页是被杀掉的":
  //   · sessionStorage 跟标签页同生死, 【能活过这种重载】;
  //   · 每个 tick 覆写一份压缩快照(一个键, 不增长);
  //   · pagehide 时盖一个 clean 章(用户自己刷新/离开 → 有章);
  //   · 被杀时 pagehide 不触发 → 【没有章】。
  // 开机读回: 有快照 + 没盖章 + 本次导航是 reload ⇒ 上一页死于非命,
  // 把【死前最后那一份】当现场补报上去。
  //
  // clean 章带时间戳, 而不是"有章就丢掉":后台被系统回收时 pagehide 是
  // 会触发的(iOS 切后台), 但那一章和重载之间会隔很久 —— 留着时间差才分得清
  // 【用户自己刷新】和【进后台后被回收】。扔掉信息比记错更难查。
  const FDR_KEY = "cssos.mem.fdr";
  function fdrWrite(snap, extra) {
    try {
      if (!snap) return;
      sessionStorage.setItem(FDR_KEY, JSON.stringify({
        v: 2,
        at: Date.now(),
        uptime_s: snap.uptime_s,
        pressure: snap.pressure,
        heap: snap.heap || null,
        dom_nodes: snap.dom_nodes,
        images: snap.images,
        videos: snap.videos,
        audios: snap.audios,
        blob_urls: snap.blob_urls,
        active_intervals: snap.active_intervals,
        interval_sites: snap.interval_sites || [],
        open_panels: snap.open_panels || [],
        surface: snap.surface || null,
        now_playing: snap.now_playing || null,   // W2404 — 黑匣子也要带上"在播哪首"
        /* W2441 — 上一次【续播】走到哪一步。读一个全局(app.resume-after-kill.js 写),
         * 零成本、不动数据库列: 它随 post_mortem.prev 一起落在临死现场。
         * 为什么非带不可: 2026-12-02 实测续播 0/6, 而当时每个失败分支都是静默 return,
         * 事后只能猜是哪一道闸关的。「校验器必须报自己的漏」。 */
        resume: globalThis.__cssosResumeOutcome || null,
        media: snap.media || null,               // W2412 — 临死那一刻媒体管线扣着多少
        tick_late: snap.tick_late || null,       // W2413 — 临死前主线程被拖住了没有
        bytes: snap.bytes || null,               // W2418 — 临死前累计经过了多少字节的媒体
        surf_age_ms: snap.surf_age_ms,           // W2413 — 上面那份 surface 有多陈
        visibility: snap.visibility,
        url: String(location.pathname + location.search).slice(0, 160),
        plays: _playCount,
        ...(extra || {}),
      }));
    } catch (_) { /* 隐身模式 / 配额满 — 看门狗绝不能因此抛错 */ }
  }
  let postMortem = null;
  try {
    const raw = sessionStorage.getItem(FDR_KEY);
    if (raw) {
      const prev = JSON.parse(raw);
      sessionStorage.removeItem(FDR_KEY);          // 只报一次
      let navType = "";
      try {
        const nav = (performance.getEntriesByType &&
                     performance.getEntriesByType("navigation") || [])[0];
        navType = nav ? String(nav.type || "") : "";
      } catch (_) {}
      const gapS = Math.round((Date.now() - Number(prev.at || 0)) / 1000);
      /* CSSOS_WAVE_2406 20261129 — 把 navType 这道闸摘掉。它让黑匣子在【唯一出问题的
       * 浏览器上】从未响过一次。
       *
       * 实据(2026-11-29 查全表): post_mortem 历史记录共 2 条, 全部来自 Claude 窗格
       * (Chromium), nav_type 都是 "reload"。而真 Safari 近 3 天 8795 份样本、12 条
       * crash_recovered, post_mortem【0 条】。2026-11-29 02:54 Jing 那次被
       * "reloaded because it was using significant memory" 强退, 现场也没留下 ——
       * 我只能靠 uptime 归零点手工拼时间线。
       *
       * 原因: Safari 因内存回收而重载时, performance navigation 的 type 不是
       * "reload"(各家对这种"非用户发起的重载"归类不同), 于是整段识别被跳过。
       * 拿一个【各浏览器口径不一】的字段当闸, 等于把检测器的成败交给浏览器实现。
       *
       * 改用判据本身: pagehide 在任何正常卸载(导航/刷新/关标签)时都会触发并盖章。
       * 【黑匣子存在但没盖章】= 上一页没走正常卸载 = 被外力终止, 这件事与 navType 无关。
       * navType 降级为【记录项】(照旧写进 post_mortem.nav_type), 便于事后分辨, 不再决定成败。
       *
       * 误报面评估: 正常站内导航会盖章 → clean=true 且 cleanGapS≈0 → verdict 为 null,
       * 不上报。所以摘掉这道闸不会把日常导航误报成崩溃。 */
      if (prev && typeof prev === "object") {
        // 没盖章 = pagehide 从未触发 = 页面被外力终止。
        // 盖了章但隔得久 = 进后台之后才被回收。
        //
        /* CSSOS_WAVE_2392b 20261127 — 修我自己的死代码(Codex 审阅指出, 核实属实)。
         * 原来判的是 `prev.clean_gap_s > 60`, 而那个值在 pagehide 时被【写死成 0】
         * 之后再没人更新过 —— 于是 `background_kill` 这一支永远不可能触发,
         * 整条「进后台后被回收」的识别等于没有。
         *
         * 时间差只能在【读回来的这一刻】算, 不能在写入时算: 写的时候页面还活着,
         * 根本不知道自己会隔多久才被回收。
         * 真源优先用 clean_at(盖章那一刻的墙钟); 没有就退回 gapS —— 两者本该一致,
         * 因为 fdrWrite 每次都写 `at: Date.now()`, 盖章那次的 at 就是 pagehide 时刻。
         * 留 fallback 是为了老版本快照(v2 之前没有 clean_at)读回来也不至于误判。 */
        const cleanGapS = Number(prev.clean_at)
          ? Math.round((Date.now() - Number(prev.clean_at)) / 1000)
          : gapS;
        const verdict = !prev.clean
          ? "unclean_kill"
          : (cleanGapS > 60 ? "background_kill" : null);
        if (verdict) {
          // gap_s 一律报【解释这个判决的那个间隔】: 被外力终止 → 距最后一次 tick 多久;
          // 进后台被回收 → 盖章之后又隔了多久。报错了的尺子比不量更坏。
          postMortem = {
            verdict,
            nav_type: navType,
            gap_s: verdict === "background_kill" ? cleanGapS : gapS,
            prev,
          };
          crashRecovered = true;
          if (!crashSource) crashSource = verdict;
        }
      }
    }
  } catch (_) {}

  // play 次数 —— 一个被动监听, 几乎零成本。Jing 的毛病总在"听了很久"之后出现,
  // 没有这个数, 现场记录就答不上"切过多少首"。
  let _playCount = 0, _pauseCount = 0, _mediaEvt = Object.create(null);
  try {
    document.addEventListener("play", function () { _playCount++; }, true);
    /* CSSOS_WAVE_2412b —— 【是谁在震荡】。
     *
     * _playCount 数的是 play 【事件】, 不是 .play() 调用 —— 事件只在媒体真的
     * 由暂停转为播放时才派发。00:58 那一程 12 秒里数到 52 次, 意味着它同时也
     * 暂停了 52 次: 不是"重复调 play()", 是每秒 4 次的 play/pause 来回震荡,
     * 而快照那一刻标题还是 ❚❚(暂停赢了那一帧)。两个控制器在对打。
     *
     * 但总数答不出【哪个元素】在打。平台有两个 authority 模块
     * (app.playback-authority.js 管视频对齐 / app.watch-audio-authority.js 管音轨),
     * 加起来 600 行 —— 靠读代码猜是这一晚栽过好几次的做法。
     * 按 tag#id 分别计数, 让现场自己点名, 和 W2410 的 top_n 一个套路。 */
    document.addEventListener("pause", function () { _pauseCount++; }, true);
    ["play", "pause"].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        try {
          var t = e && e.target;
          if (!t || !t.tagName) return;
          var k = t.tagName.toLowerCase() + (t.id ? "#" + t.id : "") + ":" + ev;
          _mediaEvt[k] = (_mediaEvt[k] || 0) + 1;
        } catch (_) {}
      }, true);
    });
  } catch (_) {}

  // ─── Snapshot ─────────────────────────────────────────────────────
  /* CSSOS_WAVE_2404 20261129 — Jing:「让系统自动播放, 看播到哪首歌被强退。」
   *
   * 现有快照答不出这个问题: prev 里只有 url:"/" 和 plays:12(切歌【次数】),
   * 没有 work id、没有标题。崩了只能知道"切到第 12 首时死的", 答不出是哪一首、
   * 什么画面、放到第几秒 —— 那样测一晚上也定位不到。
   *
   * 作品 id 的真源照搬平台已有的取值顺序(app.audio-diag.js:26):
   *     #watch-panel[data-active-work-id]  →  globalThis.__cssosCurrentWorkId
   * 不另造一套。标题取 document.title(播放时是 "▶ 曲名 · CSS Studio")。 */
  function nowPlaying() {
    try {
      var wp = document.getElementById("watch-panel");
      var wid = (wp && wp.getAttribute("data-active-work-id")) ||
                globalThis.__cssosCurrentWorkId || "";
      var title = String(document.title || "").replace(/\s*·\s*CSS Studio.*$/, "").replace(/^▶\s*/, "");
      /* 放到第几秒: 以【正在播且有时长】的那个媒体为准; 视频优先, 没有就取音频。
       * 同时记下这一刻到底是真视频还是幻灯 —— 两者的合成面代价差很多。 */
      var t = null, dur = null, kind = "none";
      var vids = document.querySelectorAll("video");
      for (var i = 0; i < vids.length; i++) {
        var v = vids[i];
        if (!v.paused && v.readyState > 0 && (v.videoWidth || 0) > 0) {
          t = Math.round(v.currentTime || 0); dur = Math.round(v.duration || 0);
          kind = "video:" + (v.videoWidth || 0) + "x" + (v.videoHeight || 0); break;
        }
      }
      if (kind === "none") {
        var auds = document.querySelectorAll("audio");
        for (var j = 0; j < auds.length; j++) {
          var a = auds[j];
          if (!a.paused && a.readyState > 0) {
            t = Math.round(a.currentTime || 0); dur = Math.round(a.duration || 0);
            kind = "audio"; break;
          }
        }
      }
      return { work_id: String(wid).slice(0, 64), title: title.slice(0, 120),
               t: t, dur: dur, kind: kind, play_index: _playCount };
    } catch (_) { return null; }
  }

  /* CSSOS_WAVE_2412 —— 媒体管线这一维, 以前整个缺席。
   *
   * 为什么非加不可: 2026-11-30 00:41 那条临死现场, 我们量的【每一个】指标
   * 从第 28 秒到第 1020 秒全是平的 —— 层数 24~25、DOM 2805~2970、
   * 图 22 / 视 3 / 音 2 一个没多、blob 0、定时器 46~48、压力 green 到死,
   * 然后 Safari 在第 1048 秒把它杀了。
   *
   * 平的原因不是"没有东西在涨", 是【这把尺子不量那个东西】:
   *   · heap 在 Safari 上取不到(本文件 14 行早就写了), 52 行样本全是空。
   *     我此前说的"堆稳定在 24~49MB"是 Chrome 窗格的数 —— 拿它给 Safari
   *     的崩溃背书是错的判据, 在此更正。
   *   · videos/audios 只数【元素个数】。一个播了 17 分钟的 <video>, 涨的是
   *     解码缓冲和 buffered ranges, 元素个数一个都不会多。
   *   · 最要命的一类根本不在 document 里: 已经脱离 DOM、却还没被回收的
   *     媒体元素各自扣着一套解码器, 而 querySelectorAll("video") 看不见它们。
   *     平台是【四轨分离】(见 never-burn-in-separate-tracks), 切歌 156 次,
   *     这类残留正是最可能的去处。
   *
   * 于是量三样:
   *   ① created / alive / attached —— alive-attached = 脱离了却没回收的个数。
   *      alive 用 WeakRef 数(Safari 14.1+)。单看一帧说明不了问题(GC 是懒的),
   *      看【17 分钟里是锯齿还是单调爬升】才是判据。
   *   ② buf_s / ranges —— 还扣在手里的媒体秒数, 以及 buffered 被切成几段。
   *      反复 seek 会把 buffered 打碎, 段数持续涨 = 数据没被放掉。
   *   ③ dec_mb —— webkitVideo/AudioDecodedByteCount(WebKit 专有, 正好是
   *      我们要的那个量)。它是累计值, 所以看【斜率】不看绝对值。
   *
   * ⚠ 钩 document.createElement 是会波及全站的改动: 包装函数一旦抛异常,
   *   全平台的 createElement 都跟着废。所以下面每一层都有 try/catch,
   *   任何一步出问题都原样走原生实现, 并且永久自我关闭(_mediaHookOk=false)。 */
  /* CSSOS_WAVE_2412c —— 数【谁在重设源 / 谁在 load()】。
   *
   * W2412b 点名之后的问题: audio#watch-audio-preview 在 740 秒里收到 642 次
   * pause 事件, 却只有 2 次 play 事件。pause 事件只在 paused 由 false 翻 true 时
   * 派发 —— 642 次翻转配 2 次成功起播, 这个形状说明有人反复调 a.play()
   * (同步把 paused 置 false), 还没起播成功就被 src 重设 / load() / pause() 打断。
   *
   * 为什么非量不可: `aa.src = url` + `aa.load()` 每跑一次, WebKit 内部新建一个
   * media player 对象。那是【原生分配】—— 不在 JS 堆、不在合成面、不在层数、
   * 不在 DOM, 我们一直在量的四个维度它一个都不占。这正好解释了为什么每次崩溃前
   * 所有指标都是平的、绿的。
   *
   * ⚠ 但上面这套机制是我【推出来的, 不是量出来的】。本波就是来证伪它的:
   *   · 如果 src=/load() 的次数随时间单调爬升且与崩溃同步 → 机制成立
   *   · 如果它很小或很平 → 我这个模型错了, 别照着它去改播放逻辑
   *
   * ⚠ 已知盲区, 先写下来免得被当成"已排除": 只钩了 src 属性 setter 与
   *   load/play/pause 三个方法。走 setAttribute("src",…) 的路径【数不到】——
   *   没钩 Element.prototype.setAttribute 是因为那是全站最热的路径之一,
   *   为了一个诊断去包它, 风险大于收益(已读过的代码走的是 aa.src= 属性路径)。
   *
   * ⚠ 这些方法在播放热路径上: 包装函数一旦抛异常, 全平台播放当场废。
   *   所以计数一律在 try/catch 里、且放在原生调用【之前】, 原生调用原样返回。 */
  let _mcall = Object.create(null), _mcallOk = false;
  function _mTag(el) {
    try { return el.tagName.toLowerCase() + (el.id ? "#" + el.id : ""); } catch (_) { return "?"; }
  }

  /* CSSOS_WAVE_2414 20261130 —— 只盯 video#foryou-thumb-video 一个元素, 回答
   * 【为什么 W2413b 的去重一次都没拦住】。
   *
   * 实测(09:25 那页, 修后): src= 在 30.0s 内从 198 涨到 228 = 整整 1.00/s,
   * 而线上字节确认去重就在那里(curl 过)。所以 `cur !== want` 每一次都为真。
   * 我已经按形状猜过三轮(error 重试环 / 探针自己打坏了 getter / 两个调用方
   * 乒乓), 三条都站不住 —— load() 只比 src= 多 2, 说明 removeAttribute+load()
   * 那条复位路径【不在环里】; getter 用的是原生 d.get, 没打坏。
   *
   * 猜不动就别猜。这一轮只要两样事实:
   *   ① same: 新值与当前 src 相等的次数 —— 若 same 很大 = 去重的比较写错了
   *      (两个值其实一样却判成不等); 若 same ≈ 0 = 每次真的换了一个值, 去重
   *      没有可拦的东西, 得去治调用方。
   *   ② who: 调用栈签名 —— 直接点名是谁在 1/s 地调。grep 只找到一个热路径
   *      (handleWatchVideoCanPlay), 但 canplay 没有理由 1/s 地触发, 说明
   *      grep 漏了某条路(bundle 里的旧副本? 动态注入? 另一个事件?)。
   *
   * 成本: new Error().stack 不便宜, 所以 ①只对这一个元素做, ②只采前 400 次,
   * 之后只计数不再取栈。1/s × 400 = 不到 7 分钟就采满, 够用。 */
  const _TW_TAG = "video#foryou-thumb-video", _TW_STACK_MAX = 400;
  let _tw = null;
  try {
    _tw = { sets: 0, same: 0, diff: 0, stacked: 0, who: Object.create(null), tail: [] };
  } catch (_) { _tw = null; }

  /* CSSOS_WAVE_2417 20261130 —— 第二个积累源: play/pause 震荡。只盯主对两个元素。
   *
   * 为什么怀疑它(数, 不是感觉): W2415 那页活了 3771 秒才被杀, 期间
   *   watch-video:play()  494 次  →  每 7.6 秒一次
   *   watch-video:pause() 383 次
   *   watch-audio-preview:play() 375 次
   * 62.9 分钟最多播 15~20 首, play() 该是 20 次量级 —— 实际是【每首 25 次】。
   * 每次 play/pause 都让 WebKit 动一次原生播放器状态, 与 W2415 那台永动机同一类账,
   * 只是频率低 65 倍, 所以要一个钟头才攒到临界(面 94MB / 层 29 / 迟到窗峰 50ms,
   * 与旧字节那页几乎同读数 —— 又一次证明死因不在那四样里)。
   *
   * W2412b 那一波只拿到"总数说明有震荡, 答不出是谁"。这次换三样事实:
   *   ① who  —— 栈签名, 直接点名(签名带 + / - 前缀区分 play 和 pause)
   *   ② gaps —— 间隔分布五桶。【判别力最强的一项】: 正常播放两次 play 之间是
   *      分钟级, 震荡是秒级甚至毫秒级。短桶一旦堆起来, 性质立刻定性。
   *   ③ seq  —— 最近 24 次事件的紧凑串, 如 "v+120 v-85 v+140 v-90" 一眼看出交替。
   *
   * 成本: 两个元素的 play/pause 合计约 0.3/s, 采栈上限 300 次(约 15 分钟采满),
   * 之后只计数。记账全在 try/catch 里、放在原生调用【之前】—— 播放热路径的老规矩。 */
  const _OSC_TAGS = { "video#watch-video": "v", "audio#watch-audio-preview": "a" };
  /* W2417b — 栈帧 3 → 6。W2417 第一轮点到了 `@:3104:24 < forEach@[native code]`,
   * 但【谁在每帧调 forceUnmuteAndPlay】被截在第 3 帧外面。序列 a+0 v+16 a+0 v+16
   * 的 16ms 周期说明上面挂着一个每帧回调, 多留三帧就能看见它。 */
  const _OSC_STACK_MAX = 300, _OSC_SEQ_MAX = 24, _OSC_FRAMES = 6;
  let _osc = null;
  try {
    _osc = { n: 0, stacked: 0, who: Object.create(null), gaps: [0, 0, 0, 0, 0], seq: [], last: 0 };
  } catch (_) { _osc = null; }
  function _oscNote(short, act) {
    if (!_osc) return;
    try {
      _osc.n++;
      const now = Date.now();
      const gap = _osc.last ? (now - _osc.last) : -1;
      _osc.last = now;
      if (gap >= 0) {
        /* 五桶: <50ms / <200ms / <1s / <5s / >=5s */
        const b = gap < 50 ? 0 : gap < 200 ? 1 : gap < 1000 ? 2 : gap < 5000 ? 3 : 4;
        _osc.gaps[b]++;
      }
      try {
        _osc.seq.unshift(short + act + (gap < 0 ? "" : String(Math.min(gap, 99999))));
        if (_osc.seq.length > _OSC_SEQ_MAX) _osc.seq.pop();
      } catch (_) {}
      if (_osc.stacked < _OSC_STACK_MAX) {
        _osc.stacked++;
        let sig = "?";
        try {
          const raw = String(new Error().stack || "").split("\n");
          const fr = [];
          for (let i = 0; i < raw.length && fr.length < _OSC_FRAMES; i++) {
            const ln = raw[i].trim();
            if (!ln || /app\.memory-probe\.js/.test(ln)) continue;   /* 跳过探针自己这几帧 */
            /* W2417c — 跳过【play/pause 的包装层】。实测栈长这样:
             *   at HTMLMediaElement.play (app.echo-probe.js:55)
             *   at HTMLMediaElement.play (app.solo-player.js:204)
             *   at HTMLMediaElement.play (app.single-audio-enforcer…)
             *   at v.p…                      ← 真调用方被挤到第 4 帧外
             * 三个模块各自 patch 了 HTMLMediaElement.prototype.play, 层层套娃,
             * 栈帧从 3 加到 6 只是多看见两层包装。判据取【帧名正好是
             * HTMLMediaElement.play/pause】—— 真正的调用方绝不会这样显示,
             * 所以这一刀不会误伤。sentryWrapped 同理(Sentry 的全局包装)。 */
            if (/at HTMLMediaElement\.(play|pause)\b/.test(ln)) continue;
            if (/\bsentryWrapped\b/.test(ln)) continue;
            fr.push(ln.replace(/https?:\/\/[^/]+\//g, "").replace(/\?v=[^:)]*/g, "").slice(0, 52));
          }
          if (fr.length) sig = fr.join(" < ");
        } catch (_) {}
        const key = short + act + " " + sig;
        _osc.who[key] = (_osc.who[key] || 0) + 1;
      }
    } catch (_) { /* 记账失败绝不能影响播放 */ }
  }
  function _twNote(el, v) {
    if (!_tw) return;
    try {
      _tw.sets++;
      let cur = "";
      try { cur = String(el.currentSrc || el.src || ""); } catch (_) {}
      const want = String(v == null ? "" : v);
      if (cur === want) _tw.same++; else _tw.diff++;
      /* 值的尾巴 —— 只留最后 28 个字符, 够看出是不是在两个地址之间乒乓,
       * 又不会把整条 URL 搬进遥测。只记最近两个【不同的】值。 */
      try {
        const t = want.slice(-28);
        if (_tw.tail[0] !== t) { _tw.tail.unshift(t); if (_tw.tail.length > 2) _tw.tail.pop(); }
      } catch (_) {}
      if (_tw.stacked < _TW_STACK_MAX) {
        _tw.stacked++;
        let sig = "?";
        try {
          const raw = String(new Error().stack || "").split("\n");
          const fr = [];
          for (let i = 0; i < raw.length && fr.length < 3; i++) {
            const ln = raw[i].trim();
            if (!ln || /app\.memory-probe\.js/.test(ln)) continue;   /* 跳过探针自己这几帧 */
            fr.push(ln.replace(/https?:\/\/[^/]+\//g, "").replace(/\?v=[^:)]*/g, "").slice(0, 60));
          }
          if (fr.length) sig = fr.join(" < ");
        } catch (_) {}
        _tw.who[sig] = (_tw.who[sig] || 0) + 1;
      }
    } catch (_) { /* 记账失败绝不能影响播放 */ }
  }
  /* W2417 —— 读法写在这里, 省得查的时候再想:
   *   gaps 前两桶(<50ms / <200ms)堆起来  = 真震荡, 同一帧或相邻帧里反复切
   *   gaps 只有最后一桶(>=5s)有量         = 正常播放节奏, 震荡这条线可以排除
   *   who 排第一那行                      = 调用方, 直接点名
   *   seq 像 "v+120 v-85 v+140 v-90"      = play/pause 交替; 像 "v+ a+ v- a-" = 两个元素联动 */
  function _oscOut() {
    if (!_osc || !_osc.n) return null;
    try {
      const who = [];
      const ks = Object.keys(_osc.who);
      for (let i = 0; i < ks.length; i++) who.push({ k: ks[i].slice(0, 180), n: _osc.who[ks[i]] });
      who.sort(function (x, y) { return y.n - x.n; });
      return {
        n: _osc.n, stacked: _osc.stacked,
        gaps: _osc.gaps.slice(0, 5),                 /* [<50ms, <200ms, <1s, <5s, >=5s] */
        seq: _osc.seq.slice(0, _OSC_SEQ_MAX).join(" ").slice(0, 400),
        who_cut: Math.max(0, who.length - 5),
        who: who.slice(0, 5),
      };
    } catch (_) { return null; }
  }

  /* CSSOS_WAVE_2418 20261130 —— 【累计经过了多少字节的媒体】。
   *
   * 为什么非量这个不可: 11-30 16:38 那次被杀, 面 35MB / 层 25 / 迟到窗峰 7ms ——
   * 主线程几乎没被压住, 我量的四样(堆/合成面/图层/DOM)全都不极端, 可 Safari
   * 还是以内存为由回收了它。那页活了 71.5 分钟、播了二十来首, 每首几十 MB 的
   * 视频+音频经过 WebKit 的媒体缓存。那部分内存【JS 一个字节都看不到】——
   * 只能从"经过了多少"反推。
   *
   * 三样, 都是现成 API, 零额外开销:
   *  ① res  —— Resource Timing 按类型累计字节数 + 条目数。媒体走 range 分段请求,
   *     一首歌可能几十上百条 entry, 条目数本身就是信号。
   *     注意跨域无 Timing-Allow-Origin 时 transferSize 是 0(opaque), 所以
   *     encodedBodySize / decodedBodySize 一起取, 哪个有值用哪个 —— 三个都 0
   *     就老实记成 opaque 条数, 不假装量到了(「错尺子比不量更坏」)。
   *  ② store —— navigator.storage.estimate() 的 usage/quota(Cache API / IndexedDB)。
   *     它是异步的, 所以后台每 30s 刷一次缓存值, 采样时只读缓存。
   *  ③ ents  —— performance 条目总数。buffer 满了(默认 250)会停止记录,
   *     那时 ① 的数字就不再增长 —— 必须报出来, 否则我会把"停止记录"读成"没有流量"。 */
  let _storeUsage = null, _storeQuota = null, _storeAt = 0;
  function _storeRefresh() {
    try {
      if (!navigator.storage || typeof navigator.storage.estimate !== "function") return;
      navigator.storage.estimate().then(function (e) {
        try {
          _storeUsage = Math.round((e.usage || 0) / 1048576);
          _storeQuota = Math.round((e.quota || 0) / 1048576);
          _storeAt = Date.now();
        } catch (_) {}
      }).catch(function () {});
    } catch (_) {}
  }
  try { _storeRefresh(); setInterval(_storeRefresh, 30000); } catch (_) {}

  /* W2418b —— 第一版当场就坏了, 而且是它自己报出来的:
   *   n: 250   buf_full: 1   media_mb 完全缺席
   * Resource Timing buffer 默认只有 250 条, 页面启动的几百个脚本/图片就把它占满,
   * 【之后的媒体请求一条都没进来】。幸好 buf_full 这个自报字段在, 否则我会把
   * "没记到"读成"没有流量" —— 又一个假结论(见 audit-must-report-its-own-gaps)。
   *
   * 改成增量累加: 每次采样把当前 entries 并进运行总计, 然后 clearResourceTimings()
   * 腾空 buffer。好处是双份的 —— 既不再丢数据, 清掉那几百条 entry 本身也省内存。
   * 已 grep 过: 全平台没有第二处读 resource timing, 清空不会动到别人。
   * drained 报累计消化了多少条, 与 n(本次 buffer 里的)分开 —— 两个数字不是一回事。 */
  const _bt = { media: 0, img: 0, script: 0, xhr: 0, other: 0, drained: 0, opaque: 0, overflow: 0 };
  try {
    if (globalThis.performance && typeof performance.setResourceTimingBufferSize === "function") {
      performance.setResourceTimingBufferSize(400);     /* 抬高一点, 减少两次采样之间溢出的概率 */
    }
    /* buffer 真满了会触发这个事件 —— 在这里立刻消化掉, 不等下一次采样 */
    if (globalThis.performance && typeof performance.addEventListener === "function") {
      performance.addEventListener("resourcetimingbufferfull", function () {
        try { _bt.overflow++; _bytesDrain(); } catch (_) {}
      });
    }
  } catch (_) {}

  function _bytesDrain() {
    try {
      if (!globalThis.performance || typeof performance.getEntriesByType !== "function") return;
      const es = performance.getEntriesByType("resource") || [];
      for (let i = 0; i < es.length; i++) {
        const e = es[i];
        let t = "other";
        try {
          const it = String(e.initiatorType || "");
          const u = String(e.name || "");
          if (it === "video" || it === "audio" || /\.(mp4|m4a|mp3|webm|mov)(\?|$)/i.test(u)) t = "media";
          else if (it === "img" || /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(u)) t = "img";
          else if (it === "script") t = "script";
          else if (it === "fetch" || it === "xmlhttprequest") t = "xhr";
        } catch (_) {}
        let b = 0;
        try { b = e.transferSize || e.encodedBodySize || e.decodedBodySize || 0; } catch (_) {}
        if (!b) _bt.opaque++;
        _bt[t] += b;
        _bt.drained++;
      }
      try { performance.clearResourceTimings(); } catch (_) {}
    } catch (_) {}
  }

  function _bytesOut() {
    try {
      if (!globalThis.performance || typeof performance.getEntriesByType !== "function") return null;
      _bytesDrain();
      return {
        n: _bt.drained,                                  /* 累计消化过多少条 */
        opaque: _bt.opaque,                              /* 其中多少条量不到字节(跨域无 TAO) */
        media_mb: Math.round(_bt.media / 1048576),
        img_mb: Math.round(_bt.img / 1048576),
        script_mb: Math.round(_bt.script / 1048576),
        xhr_mb: Math.round(_bt.xhr / 1048576),
        other_mb: Math.round(_bt.other / 1048576),
        buf_full: _bt.overflow,                          /* buffer 溢出过几次(不再是 0/1) */
        store_mb: _storeUsage,
        store_quota_mb: _storeQuota,
        store_age_ms: _storeAt ? (Date.now() - _storeAt) : null,
      };
    } catch (_) { return null; }
  }


  function _twOut() {
    if (!_tw || !_tw.sets) return null;
    try {
      const who = [];
      const ks = Object.keys(_tw.who);
      for (let i = 0; i < ks.length; i++) who.push({ k: ks[i].slice(0, 180), n: _tw.who[ks[i]] });
      who.sort(function (x, y) { return y.n - x.n; });
      return {
        sets: _tw.sets, same: _tw.same, diff: _tw.diff,
        stacked: _tw.stacked, who_cut: Math.max(0, who.length - 4),
        who: who.slice(0, 4), tail: _tw.tail.slice(0, 2),
      };
    } catch (_) { return null; }
  }
  try {
    const MP = (typeof HTMLMediaElement === "function") && HTMLMediaElement.prototype;
    if (MP) {
      ["load", "play", "pause"].forEach(function (m) {
        const orig = MP[m];
        if (typeof orig !== "function") return;
        MP[m] = function () {
          try {
            const tag = _mTag(this);
            _mcall[tag + ":" + m + "()"] = (_mcall[tag + ":" + m + "()"] || 0) + 1;
            /* W2417 —— 主对的 play/pause 另记一份: 谁在调 / 间隔多短 / 交替模式 */
            if (m !== "load") {
              const short = _OSC_TAGS[tag];
              if (short) _oscNote(short, m === "play" ? "+" : "-");
            }
          } catch (_) { /* 记账失败绝不能影响播放 */ }
          return orig.apply(this, arguments);
        };
      });
      const d = Object.getOwnPropertyDescriptor(MP, "src");
      if (d && typeof d.set === "function" && d.configurable) {
        const oset = d.set;
        Object.defineProperty(MP, "src", {
          configurable: true,
          enumerable: d.enumerable,
          get: d.get,
          set: function (v) {
            try {
              const k = _mTag(this) + ":src=";
              _mcall[k] = (_mcall[k] || 0) + 1;
              if (k === _TW_TAG + ":src=") _twNote(this, v);   /* W2414 */
            } catch (_) {}
            return oset.call(this, v);
          },
        });
      }
      _mcallOk = true;
    }
  } catch (_) { _mcallOk = false; }

  let _mediaCreated = 0, _mediaRefs = [], _mediaHookOk = false;
  try {
    if (typeof WeakRef === "function" && document && document.createElement) {
      const _origCreate = document.createElement.bind(document);
      document.createElement = function (tag) {
        const el = _origCreate.apply(null, arguments);
        try {
          const t = String(tag || "").toLowerCase();
          if (t === "video" || t === "audio") {
            _mediaCreated++;
            if (_mediaRefs.length < 4000) _mediaRefs.push(new WeakRef(el));
          }
        } catch (_) { /* 记账失败绝不能影响元素创建 */ }
        return el;
      };
      _mediaHookOk = true;
    }
  } catch (_) { _mediaHookOk = false; }

  function mediaLoad() {
    try {
      const els = [].concat(
        Array.prototype.slice.call(document.querySelectorAll("video")),
        Array.prototype.slice.call(document.querySelectorAll("audio"))
      );
      let ranges = 0, bufS = 0, decBytes = 0, playing = 0;
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        try {
          if (!el.paused) playing++;
          const b = el.buffered;
          if (b) {
            ranges += b.length;
            for (let k = 0; k < b.length; k++) bufS += (b.end(k) - b.start(k)) || 0;
          }
          decBytes += (el.webkitVideoDecodedByteCount || 0) + (el.webkitAudioDecodedByteCount || 0);
        } catch (_) {}
      }
      /* alive: WeakRef 还能 deref 出来的 = 尚未被回收。顺手压实数组,
       * 否则 17 分钟下来全是已死的空壳, 白白占着内存(探针自己变成泄漏源, 很讽刺)。 */
      let alive = 0;
      if (_mediaHookOk) {
        const kept = [];
        for (let i = 0; i < _mediaRefs.length; i++) {
          const o = _mediaRefs[i].deref();
          if (o) { alive++; kept.push(_mediaRefs[i]); }
        }
        _mediaRefs = kept;
      }
      /* W2412b — 谁在打: tag#id:play / tag#id:pause 各自多少次, 取前 6。
       * 一个元素的 play 与 pause 两行【数值接近】= 它在震荡; 只有 play 没有 pause
       * = 正常连播。这一条分得开"风暴"和"切歌", 总数分不开。 */
      const evt = [];
      try {
        const keys = Object.keys(_mediaEvt);
        for (let i = 0; i < keys.length; i++) evt.push({ k: keys[i].slice(0, 48), n: _mediaEvt[keys[i]] });
        evt.sort(function (x, y) { return y.n - x.n; });
      } catch (_) {}
      /* W2412c — 调用侧计数。和 evt(事件侧)配着读才有意义:
       *   play() 次数 ≫ play 事件次数  = 起播被打断, 不是"没人调"
       *   src= / load() 次数持续爬升   = 每一次都在 WebKit 里新建一个 media player */
      const calls = [];
      try {
        const ck = Object.keys(_mcall);
        for (let i = 0; i < ck.length; i++) calls.push({ k: ck[i].slice(0, 48), n: _mcall[ck[i]] });
        calls.sort(function (x, y) { return y.n - x.n; });
      } catch (_) {}
      return {
        attached: els.length,
        pauses: _pauseCount,
        evt: evt.slice(0, 6),
        /* W2413b — 8 → 14, 并把【被切掉几条】如实带出来。
         * 11-30 03:29 那次现场 calls 正好是 8 条 = 顶到上限, 我当时注意到了
         * 却没管, 直接照那 8 条宣布"推测被证伪" —— 而真凶 foryou-thumb-video
         * (1841 次 src=)随时可能就在被切掉的那一截里。这次它恰好排第一才被看见。
         * 「清单 N 实际 M」必须自己报出来, 见 audit-must-report-its-own-gaps。 */
        calls: _mcallOk ? calls.slice(0, 14) : null,
        calls_cut: _mcallOk ? Math.max(0, calls.length - 14) : null,
        /* W2414 —— 去重为什么没拦住。who 里排第一的那一条就是 1/s 的调用方。 */
        thumb_why: _twOut(),
        /* W2417 —— play/pause 震荡: gaps 定性, who 点名, seq 看交替模式。 */
        osc: _oscOut(),
        created: _mediaHookOk ? _mediaCreated : null,
        alive: _mediaHookOk ? alive : null,
        /* 这一个才是要盯的数: 脱离了 DOM 却还没被回收 = 解码器还扣着 */
        orphan: _mediaHookOk ? Math.max(0, alive - els.length) : null,
        playing,
        ranges,
        buf_s: Math.round(bufS),
        dec_mb: Math.round(decBytes / 1048576),
      };
    } catch (_) { return null; }
  }

  function snapshot() {
    const now = Date.now();
    const perf = performance;
    const mem = perf && perf.memory ? {
      used_mb: Math.round((perf.memory.usedJSHeapSize || 0) / 1048576),
      total_mb: Math.round((perf.memory.totalJSHeapSize || 0) / 1048576),
      limit_mb: Math.round((perf.memory.jsHeapSizeLimit || 0) / 1048576),
    } : null;

    const imgs = document.images ? document.images.length : 0;
    const videos = document.querySelectorAll("video").length;
    const audios = document.querySelectorAll("audio").length;
    const nodes = document.getElementsByTagName("*").length;
    const snapSurface = surfaceCached(false);   // W2392 — 合成面(60s 缓存, 预算自限)

    // Heuristic: count globals matching app.*.js module hooks. Many
    // modules add globalThis.cssmv* / cssos* / __cssos* keys.
    let moduleGlobals = 0;
    try {
      for (const k of Object.keys(globalThis)) {
        if (/^cssmv|^cssos|^__cssos/i.test(k)) moduleGlobals++;
      }
    } catch (_) {}

    // Pressure level — green/yellow/red. Tuned for iOS 1.5GB ceiling.
    // Without performance.memory (Safari), fall back to DOM size.
    let pressure = "green";
    if (mem) {
      const r = mem.used_mb / Math.max(1, mem.limit_mb);
      if (r > 0.75) pressure = "red";
      else if (r > 0.5) pressure = "yellow";
    } else {
      /* CSSOS_WAVE_2392 — 旧的 Safari 兜底判据【永远为真】, 等于没有判据:
       *   score = nodes/1000 + blobs*5 + videos*20 + imgs/100
       * 本平台常驻就有 3 个 <video> → 光这一项已是 60 > 50 阈值 → 恒 red。
       * 实测印证: 库里 ios-safari 49058 条【全部 red】, capacitor 33953 条
       * 【全部 red】, 而 yellow 一条都没有 —— 分数直接跳过了黄区。
       * 一个 100% 命中的检测器既抓不到异常, 也让 red 这个字段失去意义。
       *
       * 换成【合成面】: Safari 的 "using significant memory" 杀的是合成面,
       * 不是 JS 堆(见 safari-oom-is-compositing-not-heap)。surface_mb 是
       * 唯一跟那件事同量纲的数, 所以判据必须建在它上面。
       * 阈值按实测定: 一个 1024×768 的窗口静态常驻约 69MB(其中 35MB 是
       * 看不见却照付的), 所以 150 / 300 留了足够余量, 不会天天喊狼来了。 */
      const surf = snapSurface ? snapSurface.surface_mb : 0;
      if (surf > 300) pressure = "red";
      else if (surf > 150) pressure = "yellow";
      else if (nodes > 20000 || blobRegistry.size > 60) pressure = "yellow";
    }

    return {
      ts: now,
      uptime_s: Math.round((now - BOOT_TS) / 1000),
      pressure,
      heap: mem,
      dom_nodes: nodes,
      images: imgs,
      videos,
      audios,
      blob_urls: blobRegistry.size,
      inflight_fetch: inflightFetch,
      open_panels: Array.from(openPanels),
      open_panel_count: openPanels.size,
      active_intervals: intervalRegistry.size,
      interval_sites: intervalTopSites(3),   // W1078 — 谁建的最多(泄漏源)
      module_globals: moduleGlobals,
      script_tags_eager: document.querySelectorAll('script[src*="app."]:not([type="cssos-lazy"])').length,
      script_tags_lazy: document.querySelectorAll('script[type="cssos-lazy"]').length,
      surface: snapSurface,                  // W2392 — 致命的那个数, 以前整个缺席
      plays: _playCount,                     // W2392 — "切过多少首"
      now_playing: nowPlaying(),             // W2404 — 死在【哪一首】的第几秒
      media: mediaLoad(),                    // W2412 — 媒体管线(orphan / buffered / 解码量)
      tick_late: tickLate(),                 // W2413 — 主线程被拖住了没有(挤死 vs 突然死)
      /* W2418 — 累计经过多少字节的媒体。16:38 那次面才 35MB / 迟到 7ms 却被杀,
       * 说明消耗不在我量的四样里 —— 只能从"经过了多少"反推。 */
      bytes: _bytesOut(),
      /* W2413 — surface 是唯一用缓存的维度, 不报出龄期我下次又会把陈值当新值读。
       * 见 audit-must-report-its-own-gaps「错尺子比不量更坏」。 */
      surf_age_ms: _surfAt ? (now - _surfAt) : null,
      crash_recovered: crashRecovered,
      crash_source: crashSource || null,
      platform: isCapacitor ? "capacitor" : (isIOS ? "ios-safari" : "web"),
      visibility: document.visibilityState || "unknown",
      ua: navigator.userAgent.slice(0, 200),
    };
  }

  // ─── Subscribers (HUD reads from here) ────────────────────────────
  const subscribers = new Set();
  function subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); }

  let lastSnap = null;
  /* CSSOS_WAVE_2413 20261130 — tick 迟到量: 【被挤死】与【突然死】的分水岭。
   *
   * 今晚六次崩溃, 临死那一刻我能量的每个维度都是平的 —— 22 张图、~2900 节点、
   * 0 blob、47 定时器、面 50~62MB。所以"哪一维在涨"这个问法已经走到尽头了,
   * 下一个该问的是【它是被慢慢挤死的, 还是一瞬间被终止的】:
   *
   *   · 被内存挤压 → 主线程被 GC / 换页拖住 → 2000ms 的 tick 会明显漂
   *   · 进程被直接干掉(WebKit 自己崩 / GPU 进程崩)→ 到死都精准 2000ms
   *
   * 这两种死法的修法完全相反, 而我现在分不出来 —— 一直在按第一种找, 找不到。
   *
   * 零成本: setInterval(tick, 2000) 本来就在跑, 这里只是减一下。
   * 不新开 rAF —— 探针自己就在统计 rAF 泄漏源, 不该自己去加一条。 */
  let _tickPrev = 0, _lateMax = 0, _lateRing = [];
  function tick() {
    try {
      const t = Date.now();
      if (_tickPrev) {
        const late = t - _tickPrev - SAMPLE_MS;
        if (late > _lateMax) _lateMax = late;
        _lateRing.push(late > 0 ? late : 0);
        if (_lateRing.length > 15) _lateRing.shift();   // 最近 30s
      }
      _tickPrev = t;
      lastSnap = snapshot();
      fdrWrite(lastSnap);                 // W2392 — 黑匣子: 每 tick 覆写一份(一个键, 不增长)
      subscribers.forEach((fn) => { try { fn(lastSnap); } catch (_) {} });
    } catch (_) {}
  }
  function tickLate() {
    /* max = 开场至今最坏一次; w_max/w_sum = 最近 30s(临死那一段) */
    let wm = 0, ws = 0;
    for (let i = 0; i < _lateRing.length; i++) { ws += _lateRing[i]; if (_lateRing[i] > wm) wm = _lateRing[i]; }
    return { max: _lateMax, w_max: wm, w_sum: ws, n: _lateRing.length };
  }
  origSetInterval(tick, SAMPLE_MS);
  setTimeout(tick, 100); // first sample fast

  /* W2392 — pagehide 盖「clean」章。有章 = 用户自己刷新/离开; 无章 = 被外力终止。
   * 章里带时间戳, 下一次启动算得出"盖章到重载隔了多久" → 分得清
   * 【用户刷新(秒级)】和【进后台后被系统回收(分钟级)】。 */
  globalThis.addEventListener("pagehide", function () {
    try {
      /* W2392b — 不再写 clean_gap_s: 这里算不出它(页面还活着, 不知道会隔多久被回收),
       * 写个 0 占位反而让读回侧误以为"有这个数"→ background_kill 永远判不出来。
       * 只留 clean_at(盖章时刻), 时间差在读回来那一刻算。 */
      fdrWrite(lastSnap || snapshot(), { clean: true, clean_at: Date.now() });
    } catch (_) {}
  });

  // ─── Beacon ───────────────────────────────────────────────────────
  let lastBeaconTs = 0;
  async function beacon(reason) {
    try {
      const snap = lastSnap || snapshot();
      // W1078 — beacon 时附带"位置"(每 tick 算太贵, 只在 30s beacon 算): DOM 热点容器 + rAF 泄漏源。
      let dom_hotspot = null, raf_sites = [];
      try { dom_hotspot = domHotspot(); } catch (_) {}
      try { raf_sites = rafTopSites(3); } catch (_) {}
      rafWindow = Object.create(null);   // 清窗口 → 下次 beacon 反映新速率
      // W2392 — beacon 时强制重量一次合成面(tick 用的是 60s 缓存)。
      let surface = snap.surface;
      try { const f = surfaceCached(true); if (f) surface = f; } catch (_) {}
      const body = JSON.stringify({
        ...snap, surface, dom_hotspot, raf_sites, reason,
        post_mortem: (reason === "post_mortem" ? postMortem : null),
      });
      // Use sendBeacon when available — fire-and-forget, survives unload.
      if (navigator.sendBeacon) {
        const blob = new Blob([body], { type: "application/json" });
        navigator.sendBeacon("/api/telemetry/memory", blob);
      } else {
        fetch("/api/telemetry/memory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
          credentials: "include",
        }).catch(() => {});
      }
      lastBeaconTs = Date.now();
    } catch (_) {}
  }
  origSetInterval(() => beacon("interval"), BEACON_MS);
  if (postMortem) setTimeout(() => beacon("post_mortem"), 1200);
  else if (crashRecovered) setTimeout(() => beacon("crash_recovered"), 1500);
  globalThis.addEventListener("pagehide",       () => beacon("pagehide"));
  globalThis.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") beacon("hidden");
  });

  // ─── Public API ───────────────────────────────────────────────────
  globalThis.cssmemProbe = {
    snapshot,
    subscribe,
    markPanelOpen,
    markPanelClose,
    recoveredFromCrash: () => crashRecovered,
    beacon: (r) => beacon(r || "manual"),
    intervalSites: intervalTopSites,   // W1078 — 泄漏定时器创建源
    rafSites: rafTopSites,             // W1078 — 泄漏 rAF 源
    domHotspot,                        // W1078 — 膨胀的 DOM 容器
    surface: () => surfaceCached(true), // W2392 — 合成面(WebKit OOM 的真自变量)
    postMortem: () => postMortem,       // W2392 — 上一页死前的最后一份快照
    isIOS, isCapacitor,
  };

  // CSSOS_WAVE_536 — 静音启动 install 日志(保持控制台干净)。
})();
