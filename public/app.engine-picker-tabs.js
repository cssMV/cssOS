/* CSSOS_WAVE_522/524 20260606 — Jing「引擎面板: 我们胶囊风格分类标签 + Kie 全目录列表」.
 *
 * 独立脚本(defer, 不进 bundle / 不动打包器 → 零崩站风险)。在引擎面板
 * ([data-mv-engines-panel]) 渲染好后注入:
 *   1) 一条我们 data-pill-bar 凸嵌凹胶囊标签行: [全部] 歌词/封面图/音乐/视频/字幕/合成;
 *   2) 一个 Kie 模型列表区(拉 /api/engines/kie-catalog): 点歌词/封面图/音乐/视频标签 →
 *      列出该类几十上百个 Kie 模型(🔥人气 + 名称 + 厂商 + 我们的价 + 搜索), 点卡片即选中
 *      (写 cssmvEngines.setSelection → 广播全平台同步)。
 *   3) [全部] 显示原有 6 段下拉网格; 字幕/合成为本地, 仅显示该段本地下拉。
 * 命名/顺序按我们平台风格, 歌词为根基排第一(三强已由后端置顶)。 */
(function () {
  "use strict";
  if (globalThis.__cssosEnginePickerTabs) return;
  globalThis.__cssosEnginePickerTabs = true;

  // CSSOS_WAVE_781 — Jing「最近文案没走 i18n」: label=en(默认英文/全球), zh=中文回退, tr() 自适应。
  function tr(en, zh) {
    return typeof globalThis.loginCopy === "function" ? globalThis.loginCopy(en, zh || en) : en;
  }
  var STAGE_META = {
    lyrics:    { icon: "📝", label: "Lyrics", zh: "歌词", kie: true },
    cover:     { icon: "🖼", label: "Cover", zh: "封面图", kie: true },
    music:     { icon: "🎵", label: "Music", zh: "音乐", kie: true },
    video:     { icon: "🎬", label: "Video", zh: "视频", kie: true },
    subtitles: { icon: "💬", label: "Subtitles", zh: "字幕", kie: false },
    compose:   { icon: "🎚", label: "Compose", zh: "合成", kie: false },
  };
  function lbl(k) { var m = STAGE_META[k] || {}; return tr(m.label || k, m.zh || m.label || k); }
  /* CSSOS_WAVE_2092 20260913 — Jing: 六胶囊 → 四胶囊。
   *
   * 删【compose/合成】: 平台的四轨(歌词/音乐/画面/字幕)【永不烧录在一起】(「永不烧录·四轨分离」),
   *   交付物是可重组的舞台, 不是一个合成好的视频文件 —— 所以「合成」这一阶段本就没有对应物。
   * 删【cover/封面图】: 封面改用【定妆照】—— 它是即时按 MV 画面生成、并以此为基调拍完整部 MV 的,
   *   最贴近成片; 而 W2087 已把封面生成默认数降为 0(生成专辑封面反而会占住 cover_image,
   *   把定妆照挡在外面)。既然不再生成, 这颗胶囊就是个空壳。
   *
   * STAGE_META 里两条【保留不删】: 历史数据与其它模块仍会按 key 取标签, 删了会拿到空标签。
   * 这里只把它们移出 ORDER —— ORDER 同时决定①胶囊显示与顺序 ②KIE 可用阶段筛选, 两处一起干净。 */
  var ORDER = ["lyrics", "music", "video", "subtitles"];

  var kieCache = null, kiePending = null;
  function loadKie() {
    if (kieCache) return Promise.resolve(kieCache);
    if (kiePending) return kiePending;
    kiePending = fetch("/api/engines/kie-catalog", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (j) { kieCache = (j && j.stages) ? j : { stages: {} }; return kieCache; })
      .catch(function () { kieCache = { stages: {} }; return kieCache; });
    return kiePending;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  var PAGE = 10;   // CSSOS_WAVE_772 — Jing: 默认显示 10, 上滑加载 10。
  function renderKieList(listEl, stageKey, query) {
    var cat = (kieCache && kieCache.stages && kieCache.stages[stageKey]) || [];
    var q = String(query || "").trim().toLowerCase();
    var rows = cat.filter(function (e) {
      return !q || (e.label + " " + e.provider).toLowerCase().indexOf(q) !== -1;
    });
    listEl.__rows = rows; listEl.__stage = stageKey; listEl.__shown = PAGE;
    if (!rows.length) {
      listEl.innerHTML = '<div class="cssmv-kie-empty">' +
        (cat.length ? tr("No matching models", "无匹配模型") : tr("Loading Kie catalog…", "正在加载 Kie 目录…")) + "</div>";
      return;
    }
    paintKiePage(listEl);
  }
  /* CSSOS_WAVE_2394 20261128 — Jing「必须达到页面底部某个触发点, 才能触发加载动作」
   *
   * 三个引擎列表(创作面板 / 注入版 / 单阶段弹窗)原本各有一份同样的 scroll 处理器:
   *     if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 40) { ...放 10 条 }
   * 判的是位置不是到达, 且【无节流】—— 停在底部 40px 内时每个 scroll 事件都再放一批。
   * 这里收成一个函数, 统一走平台的触底哨兵(app.list-load-more.js)。
   *
   * 注意 paintKiePage 会整刷 listEl.innerHTML, 哨兵会被冲掉 —— 模块内的
   * MutationObserver 会立刻把它挂回去, 所以这里不用管。
   * W775 那个「点击加载更多」按钮保留不动: 外层还有内容时滚动用不上, 按钮是兜底。 */
  function kieBindLoadMore(listEl, initial) {
    if (typeof globalThis.cssosBindLoadMoreSentinel !== "function") return;
    globalThis.cssosBindLoadMoreSentinel(listEl, function () {
      var rows = listEl.__rows || [];
      var shown = listEl.__shown || initial || PAGE;
      if (shown >= rows.length) return;        // 到头 → 不动, 内容不变高 → 补满链收敛
      listEl.__shown = shown + PAGE;
      paintKiePage(listEl);
    }, { key: "kie", margin: 0 });
  }

  function paintKiePage(listEl) {
    var stageKey = listEl.__stage;
    var rows = listEl.__rows || [];
    var shown = Math.min(listEl.__shown || PAGE, rows.length);
    var api = globalThis.cssmvEngines;
    var sel = api && typeof api.getSelection === "function" ? api.getSelection(stageKey) : null;
    var html = rows.slice(0, shown).map(function (e) {
      var isSel = sel && sel.engine === e.id;
      var fire = e.usageCount > 0 ? ('<span class="cssmv-kie-fire">🔥 ' + e.usageCount + "</span>") : "";
      var price = e.usdOurs ? ("$" + e.usdOurs) : "";
      return '<button type="button" class="cssmv-kie-card' + (isSel ? " is-sel" : "") +
        '" data-kie-id="' + esc(e.id) + '" data-kie-stage="' + esc(stageKey) + '" title="' + esc(e.label) + '">' +
        '<span class="cssmv-kie-name">' + esc(e.label) + "</span>" +
        '<span class="cssmv-kie-meta">' + esc(e.provider) + " " + fire +
        '<span class="cssmv-kie-price">' + esc(price) + "</span></span>" +
        "</button>";
    }).join("");
    if (shown < rows.length) {
      // CSSOS_WAVE_775 — Jing「外层还有内容, 上滑动作用不上」: 改成【点击加载更多】按钮, 不依赖滚动容器。
      html += '<button type="button" class="cssmv-kie-more" data-kie-more="1">' + esc(tr("Showing", "已显示")) + " " + shown + " / " + rows.length + " · " + esc(tr("load 10 more", "点击加载更多 10")) + "</button>";
    }
    listEl.innerHTML = html;
    var moreBtn = listEl.querySelector("[data-kie-more]");
    if (moreBtn) moreBtn.addEventListener("click", function () {
      listEl.__shown = (listEl.__shown || PAGE) + PAGE; paintKiePage(listEl);
    });
    listEl.querySelectorAll(".cssmv-kie-card").forEach(function (card) {
      card.addEventListener("click", function () {
        var id = card.getAttribute("data-kie-id");
        if (api && typeof api.setSelection === "function") {
          api.setSelection(stageKey, id, "kie"); // 广播 → 全平台同步
        }
        /* CSSOS_WAVE_528 20260606 — Jing「seedance 视频整条接通」: 选 seedance 视频模型时,
         * 把后端读得到的 cookie 也写上 → /api/mv/video 的 userPreferredOrder/ModelMap 读到 →
         * callVideoGen prefer:["seedance"] + 该变体 → callKieJob → 计费/🔥。已验证的家族先接,
         * 其余家族接了适配器后同法扩展(目前仅 seedance 会真正驱动生成)。 */
        try {
          if (stageKey === "video" && /^bytedance\/seedance/.test(String(id || ""))) {
            var maxAge = "; path=/; max-age=" + (180 * 24 * 3600);
            document.cookie = "cssos_video_prefer=seedance" + maxAge;
            document.cookie = "cssos_video_seedance_model=" + encodeURIComponent(id) + maxAge;
          }
        } catch (_e) {}
        listEl.querySelectorAll(".cssmv-kie-card.is-sel").forEach(function (c) { c.classList.remove("is-sel"); });
        card.classList.add("is-sel");
      });
    });
  }

  function injectStyleOnce() {
    if (document.getElementById("cssmv-kie-list-style")) return;
    var st = document.createElement("style");
    st.id = "cssmv-kie-list-style";
    st.textContent = [
      "#person-mv-panel .cssmv-engine-tabs,[data-mv-engines-panel] .cssmv-engine-tabs{margin:0 0 10px 0;}",
      "[data-mv-engines-panel] .cssmv-kie-wrap{margin-top:8px;}",
      // CSSOS_WAVE_781 — Jing「白天主题看不清」: 文字改用 var(--text)(明暗自适应), 卡面用
      // var(--panel-strong) 实底(白天有底色,不再是淡绿透明), 边框用 var(--border)。
      "[data-mv-engines-panel] .cssmv-kie-search{width:100%;box-sizing:border-box;margin-bottom:8px;padding:7px 12px;border-radius:999px;border:1px solid var(--border,rgba(0,245,160,0.30));background:var(--panel-strong,rgba(0,245,160,0.06));color:var(--text,#e8fdf4);font:500 13px/1.2 ui-monospace,monospace;}",
      "[data-mv-engines-panel] .cssmv-kie-search::placeholder{color:var(--text,#e8fdf4);opacity:0.5;}",
      "[data-mv-engines-panel] .cssmv-kie-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;max-height:340px;overflow-y:auto;}",
      "[data-mv-engines-panel] .cssmv-kie-card{all:unset;cursor:pointer;box-sizing:border-box;display:flex;flex-direction:column;gap:4px;padding:9px 12px;border-radius:12px;border:1px solid var(--border,rgba(0,245,160,0.22));background:var(--panel-strong,rgba(0,245,160,0.05));color:var(--text,#e8fdf4);transition:background .15s,border-color .15s;}",
      "[data-mv-engines-panel] .cssmv-kie-card:hover{border-color:rgba(0,200,140,0.7);}",
      "[data-mv-engines-panel] .cssmv-kie-card.is-sel{background:rgba(0,180,110,0.92);border-color:rgba(0,200,120,0.9);color:#fff;}",
      "[data-mv-engines-panel] .cssmv-kie-name{font:600 12px/1.25 -apple-system,system-ui,sans-serif;color:var(--text,#e8fdf4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      "[data-mv-engines-panel] .cssmv-kie-meta{display:flex;align-items:center;gap:6px;font:500 11px/1.2 -apple-system,system-ui,sans-serif;color:var(--text,#e8fdf4);opacity:0.7;}",
      "[data-mv-engines-panel] .cssmv-kie-price{margin-left:auto;font-weight:700;opacity:1;}",
      "[data-mv-engines-panel] .cssmv-kie-fire{color:#ff8a3d;font-weight:700;opacity:1;}",
      "[data-mv-engines-panel] .cssmv-kie-empty{padding:18px;text-align:center;color:var(--text,#e8fdf4);opacity:0.7;font-size:13px;}",
      "[data-mv-engines-panel] .cssmv-kie-more{all:unset;grid-column:1/-1;display:block;width:100%;box-sizing:border-box;cursor:pointer;padding:9px;text-align:center;font-size:12px;border-radius:10px;border:1px dashed var(--border,rgba(0,245,160,0.35));background:var(--panel-strong,rgba(0,245,160,0.05));color:var(--text,#e8fdf4);opacity:0.85;}",
      "[data-mv-engines-panel] .cssmv-kie-more:hover{opacity:1;}",
    ].join("\n");
    document.head.appendChild(st);
  }

  function buildTabs(anchor) {
    if (!(anchor instanceof HTMLElement)) return;
    var grid = anchor.querySelector(".mv-engines-grid");
    if (!grid) return;
    var rows = anchor.querySelectorAll(".mv-engine-row[data-mv-engine-stage]");
    if (!rows.length) return;
    if (anchor.querySelector(".cssmv-engine-tabs")) return; // 幂等
    injectStyleOnce();

    var present = [];
    rows.forEach(function (r) {
      var k = String(r.getAttribute("data-mv-engine-stage") || "").toLowerCase();
      if (k && present.indexOf(k) === -1) present.push(k);
    });
    var ordered = ORDER.filter(function (k) { return present.indexOf(k) !== -1; });
    present.forEach(function (k) { if (ordered.indexOf(k) === -1) ordered.push(k); });
    if (!ordered.length) return;

    // 标签行(我们的胶囊)
    var bar = document.createElement("div");
    bar.className = "cssmv-engine-tabs cssmv-pill-bar";
    bar.setAttribute("data-pill-bar", ""); bar.setAttribute("data-pill-text", "dark"); bar.setAttribute("role", "tablist");
    var th = '<button type="button" class="active" data-pill-key="all" data-stage-filter="all">🎛 <span>' + esc(tr("All", "全部")) + '</span></button>';
    ordered.forEach(function (k) {
      var m = STAGE_META[k] || { icon: "•", label: k };
      th += '<button type="button" data-pill-key="' + k + '" data-stage-filter="' + k + '">' + m.icon + ' <span>' + esc(lbl(k)) + "</span></button>";
    });
    bar.innerHTML = th;
    anchor.insertBefore(bar, grid);

    // Kie 列表区(隐藏, 按需显示)
    var wrap = document.createElement("div");
    wrap.className = "cssmv-kie-wrap";
    wrap.style.display = "none";
    wrap.innerHTML = '<input class="cssmv-kie-search" type="search" placeholder="' + esc(tr("Search Kie models by name / vendor…", "按名称 / 厂商搜索 Kie 模型…")) + '" /><div class="cssmv-kie-list"></div>';
    grid.parentNode.insertBefore(wrap, grid.nextSibling);
    var searchEl = wrap.querySelector(".cssmv-kie-search");
    var listEl = wrap.querySelector(".cssmv-kie-list");
    var curStage = null;
    searchEl.addEventListener("input", function () { if (curStage) renderKieList(listEl, curStage, searchEl.value); });
    /* CSSOS_WAVE_2394 20261128 — 触底才加载(原 W772 上滑加载 10 条)。
     * 原写法在 scroll 里判位置 `>= scrollHeight - 40` 且无节流, 停在底部 40px 内
     * 时每个 scroll 事件都再放 10 条。换成哨兵: 进入视口才放一批并上闸。
     * 行数到头时 __shown 不再增长 = 内容不变高, 模块的补满视口链自动收敛。 */
    kieBindLoadMore(listEl, PAGE);
    // CSSOS_WAVE_772 — 标签显示实时家数(歌词 45 / 封面图 72 / 音乐 24 / 视频 179),从 live kie 目录拉。
    loadKie().then(function () {
      ordered.forEach(function (k) {
        var n = (((kieCache || {}).stages || {})[k] || []).length;
        if (!n) return;
        var span = bar.querySelector('[data-stage-filter="' + k + '"] span');
        var m = STAGE_META[k] || { label: k };
        if (span) span.textContent = lbl(k) + " " + n;
      });
    });

    function applyFilter(filter) {
      bar.querySelectorAll("[data-stage-filter]").forEach(function (b) {
        b.classList.toggle("active", b.getAttribute("data-stage-filter") === filter);
      });
      var meta = STAGE_META[filter];
      if (filter !== "all" && meta && meta.kie) {
        // Kie 类: 隐藏网格, 显示该类 Kie 列表
        grid.style.display = "none";
        wrap.style.display = "";
        curStage = filter;
        listEl.innerHTML = '<div class="cssmv-kie-empty">' + esc(tr("Loading Kie catalog…", "正在加载 Kie 目录…")) + '</div>';
        loadKie().then(function () { renderKieList(listEl, filter, searchEl.value); });
      } else {
        // 全部 / 本地(字幕·合成): 显示网格(按段过滤行), 隐藏 Kie 列表
        wrap.style.display = "none";
        grid.style.display = "";
        curStage = null;
        rows.forEach(function (r) {
          var k = String(r.getAttribute("data-mv-engine-stage") || "").toLowerCase();
          r.style.display = (filter === "all" || k === filter) ? "" : "none";
        });
      }
    }
    bar.querySelectorAll("[data-stage-filter]").forEach(function (b) {
      b.addEventListener("click", function () { applyFilter(b.getAttribute("data-stage-filter")); });
    });
    applyFilter("all");
  }

  // CSSOS_WAVE_777 — Jing「接 MV管线 + 人物MV; 参照高级设置, 小窗稍大」: 可复用【裸锚点】kie 选择器
  // (不依赖原生 select 网格 = 不需要 advanced 那套水化)。给 kie 四阶段建标签(实时家数)+ 搜索 + 列表
  // (默认10 + 点击/上滑加载更多 + 点选广播全平台)。供注入到任意面板。
  function buildBareTabs(anchor, opts) {
    opts = opts || {};
    var INIT = opts.initial || PAGE;   // W780 — 人物MV 默认5; 加载仍 +PAGE(10)
    if (!(anchor instanceof HTMLElement)) return;
    if (anchor.querySelector(".cssmv-engine-tabs")) return; // 幂等
    injectStyleOnce();
    var stages = ORDER.filter(function (k) { return STAGE_META[k] && STAGE_META[k].kie; });
    if (!stages.length) return;
    var bar = document.createElement("div");
    bar.className = "cssmv-engine-tabs cssmv-pill-bar";
    bar.setAttribute("data-pill-bar", ""); bar.setAttribute("data-pill-text", "dark"); bar.setAttribute("role", "tablist");
    bar.innerHTML = stages.map(function (k, i) {
      var m = STAGE_META[k] || { icon: "•", label: k };
      return '<button type="button" class="' + (i === 0 ? "active" : "") + '" data-pill-key="' + k + '" data-stage-filter="' + k + '">' + m.icon + ' <span>' + esc(lbl(k)) + "</span></button>";
    }).join("");
    anchor.appendChild(bar);
    var wrap = document.createElement("div");
    wrap.className = "cssmv-kie-wrap";
    wrap.innerHTML = '<input class="cssmv-kie-search" type="search" placeholder="' + esc(tr("Search Kie models by name / vendor…", "按名称 / 厂商搜索 Kie 模型…")) + '" /><div class="cssmv-kie-list"></div>';
    anchor.appendChild(wrap);
    var searchEl = wrap.querySelector(".cssmv-kie-search");
    var listEl = wrap.querySelector(".cssmv-kie-list");
    var curStage = stages[0];
    function show(k) {
      curStage = k;
      bar.querySelectorAll("[data-stage-filter]").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-stage-filter") === k); });
      loadKie().then(function () { renderKieList(listEl, k, searchEl.value); listEl.__shown = INIT; paintKiePage(listEl); });
    }
    bar.querySelectorAll("[data-stage-filter]").forEach(function (b) {
      b.addEventListener("click", function () { show(b.getAttribute("data-stage-filter")); });
    });
    searchEl.addEventListener("input", function () { if (curStage) { renderKieList(listEl, curStage, searchEl.value); listEl.__shown = INIT; paintKiePage(listEl); } });
    kieBindLoadMore(listEl, INIT);   // W2394 — 触底才加载, 见 kieBindLoadMore
    loadKie().then(function () {
      stages.forEach(function (k) {
        var n = (((kieCache || {}).stages || {})[k] || []).length; if (!n) return;
        var span = bar.querySelector('[data-stage-filter="' + k + '"] span'); var m = STAGE_META[k] || { label: k };
        if (span) span.textContent = lbl(k) + " " + n;
      });
      show(stages[0]);
    });
  }
  globalThis.cssosMountKiePicker = function (container, opts) {
    if (!(container instanceof HTMLElement)) return null;
    opts = opts || {};
    var sec = document.createElement("section");
    sec.className = "mv-engines-panel cssos-kie-injected" + (opts.compact ? " cssos-kie-compact" : "");
    sec.setAttribute("data-mv-engines-panel", ""); sec.setAttribute("data-cssos-kie-injected", "1");
    sec.style.cssText = opts.compact
      ? "margin:6px 0 0 0;padding:0;background:transparent;"
      : "margin:14px 8px;padding:12px 14px;border-radius:14px;background:rgba(0,0,0,0.18);";
    if (opts.title) {
      var title = document.createElement("div");
      title.style.cssText = "font:700 12px/1.3 -apple-system,system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;opacity:.78;margin-bottom:8px;";
      title.textContent = opts.title;
      sec.appendChild(title);
    }
    // 插入位置: opts.after 之后(同父); 否则追加到容器末尾。
    if (opts.after && opts.after.parentNode) opts.after.parentNode.insertBefore(sec, opts.after.nextSibling);
    else container.appendChild(sec);
    buildBareTabs(sec, opts);
    return sec;
  };
  function injectInto(panelSel) {
    var panel = document.querySelector(panelSel);
    if (!panel) return;
    // W780 — 人物MV: 放在【多语言/声轨 .pmv-lang-section】之下, 无标题(直接从胶囊开始), 紧凑, 默认5。
    // W780b — 等语言区块渲染后再注入(否则 scan 早跑→after=null→落到面板底部); 已注入则校正到语言区块之下。
    var after = panel.querySelector(".pmv-lang-section");
    if (!after) return; // 语言区块还没渲染, 等下一次 scan
    var existing = panel.querySelector("[data-cssos-kie-injected]");
    if (existing) {
      if (existing.previousElementSibling !== after) after.parentNode.insertBefore(existing, after.nextSibling);
      return;
    }
    globalThis.cssosMountKiePicker(panel, { after: after, compact: true, initial: 5 });
  }

  // CSSOS_WAVE_779 — Jing「MV管线已按阶段分类, 一个阶段单接该阶段 kie 列表, 窗口大一点」。
  // MV管线行 = div.mvp-stage[data-stage] > .mvp-stage-head > .mvp-stage-engine(引擎值) + ⚙(动态拼,
  // 源码 grep 不到 → 运行时接管): 点引擎值/⚙ → 弹【该阶段 kie 下拉】(更大: 380×440, 引擎数 + 搜索 +
  // 默认10 + 加载更多 + 点选写 cssmvEngines.setSelection 广播 + 回填行显示)。只接 kie 四阶段。
  function injectStagePopStyleOnce() {
    if (document.getElementById("cssos-kie-stagepop-style")) return;
    var s = document.createElement("style"); s.id = "cssos-kie-stagepop-style";
    s.textContent = [
      "#cssos-kie-stagepop{position:fixed;z-index:2147483600;width:min(420px,92vw);max-height:460px;display:flex;flex-direction:column;",
      "  background:rgba(6,12,10,0.97);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);",
      "  border:1px solid rgba(0,245,160,0.28);border-radius:14px;padding:10px;box-shadow:0 18px 50px rgba(0,0,0,0.6);color:#eafff6;}",
      "#cssos-kie-stagepop .sp-hd{font:700 12px/1.3 -apple-system,system-ui,sans-serif;letter-spacing:.05em;opacity:.85;margin-bottom:8px;}",
      // W803 — 顶部一行: 搜索框(一半) + 封面数量步进器(一半)。
      // W808 — Jing「统一胶囊轨道」: 整条一个外框圆角胶囊, 内部 搜索(左) | 分隔线 | 封面步进器(右) 无缝两半。
      // 无负 margin 重叠 → 无 W697 触屏偷点击隐患, 桌面/触屏同款。
      "#cssos-kie-stagepop .cssmv-kie-toprow{display:flex;align-items:stretch;margin-bottom:8px;border:1px solid var(--border,rgba(0,245,160,0.30));border-radius:999px;background:rgba(0,245,160,0.06);overflow:hidden;}",
      "#cssos-kie-stagepop .cssmv-kie-toprow .cssmv-kie-search{flex:1 1 auto;margin:0;border:0;background:transparent;border-radius:0;-webkit-mask:none;mask:none;outline:none !important;box-shadow:none !important;-webkit-appearance:none;appearance:none;}",
      "#cssos-kie-stagepop .cssmv-kie-toprow .cssmv-kie-search:focus,#cssos-kie-stagepop .cssmv-kie-toprow .cssmv-kie-search:focus-visible{outline:none !important;box-shadow:none !important;}",
      "#cssos-kie-stagepop .cssmv-cover-count{flex:0 0 auto;display:flex;align-items:center;gap:6px;margin:0;padding:0 12px;border:0;border-left:1px solid var(--border,rgba(0,245,160,0.25));border-radius:0;background:transparent;font:600 12px/1 -apple-system,system-ui,sans-serif;}",
      "#cssos-kie-stagepop .cssmv-cover-count button{all:unset;cursor:pointer;width:22px;height:22px;display:grid;place-items:center;font-size:16px;border-radius:50%;color:#9affd9;}",
      "#cssos-kie-stagepop .cssmv-cover-count button:hover{background:rgba(0,245,160,0.18);}",
      "#cssos-kie-stagepop .cssmv-cc-val{color:#fff;font-weight:800;}",
      "#cssos-kie-stagepop .cssmv-kie-search{width:100%;box-sizing:border-box;margin-bottom:8px;padding:8px 12px;border-radius:999px;border:1px solid rgba(0,245,160,0.30);background:rgba(0,245,160,0.06);color:inherit;font:500 13px/1.2 ui-monospace,monospace;}",
      "#cssos-kie-stagepop .cssmv-kie-list{display:grid;grid-template-columns:1fr;gap:6px;overflow-y:auto;flex:1;}",
      "#cssos-kie-stagepop .cssmv-kie-card{all:unset;cursor:pointer;box-sizing:border-box;display:flex;flex-direction:column;gap:3px;padding:9px 12px;border-radius:10px;border:1px solid rgba(0,245,160,0.22);background:rgba(0,245,160,0.05);}",
      "#cssos-kie-stagepop .cssmv-kie-card:hover{background:rgba(0,245,160,0.12);}",
      "#cssos-kie-stagepop .cssmv-kie-card.is-sel{background:rgba(0,200,120,0.85);color:#fff;}",
      "#cssos-kie-stagepop .cssmv-kie-name{font:600 12px/1.25 -apple-system,system-ui,sans-serif;}",
      "#cssos-kie-stagepop .cssmv-kie-meta{display:flex;align-items:center;gap:6px;font:500 11px/1.2 sans-serif;opacity:.85;}",
      "#cssos-kie-stagepop .cssmv-kie-price{margin-left:auto;font-weight:700;}",
      "#cssos-kie-stagepop .cssmv-kie-fire{color:#ff8a3d;font-weight:700;}",
      "#cssos-kie-stagepop .cssmv-kie-more{all:unset;display:block;width:100%;box-sizing:border-box;cursor:pointer;text-align:center;padding:9px;margin-top:4px;border-radius:10px;border:1px dashed rgba(0,245,160,0.35);background:rgba(0,245,160,0.05);font-size:12px;}",
      "#cssos-kie-stagepop .cssmv-kie-empty{padding:18px;text-align:center;opacity:.7;font-size:13px;}",
    ].join("\n");
    document.head.appendChild(s);
  }
  function closeStagePop() { var p = document.getElementById("cssos-kie-stagepop"); if (p && p.parentNode) p.parentNode.removeChild(p); document.removeEventListener("pointerdown", onStagePopOutside, true); }
  function onStagePopOutside(e) { var p = document.getElementById("cssos-kie-stagepop"); if (p && !p.contains(e.target)) closeStagePop(); }
  function openKieStagePop(anchorEl, stageKey, engineCell) {
    closeStagePop(); injectStyleOnce(); injectStagePopStyleOnce();
    var m = STAGE_META[stageKey] || { icon: "•", label: stageKey };
    var pop = document.createElement("div"); pop.id = "cssos-kie-stagepop";
    pop.dataset.noFrameToggle = "1";
    // W803 — Jing「⚙ 也开 kie + 封面数量整合进小窗(搜索一半、封面数量一半)」。cover 阶段顶部排成一行:
    // 左半=搜索框, 右半=封面数量步进器(localStorage cssos_mvp_param_cover_count, 1-8, work-sync 起跑时读)。
    var searchHtml = '<input class="cssmv-kie-search" type="search" placeholder="' + esc(tr("Search by name / vendor…", "按名称 / 厂商搜索…")) + '" />';
    var topRow;
    if (stageKey === "cover") {
      /* CSSOS_WAVE_2087 20260912 — Jing:「默认是生成真视频的, 只需要定妆照替代之前的封面图。
       * 定妆照是即时根据 MV 的画面生成、并以此为基调生成整部 MV 的, 最接近 MV 画面。」
       * 默认 3 → 0, 下限 1 → 0。
       * 【为什么必须是 0 而不是 1】src/index.ts 里定妆照(mv_plate)升格成封面那条 UPDATE 带
       * `WHERE cover_image = ''` —— 只要生成了专辑封面图, 哪怕只有 1 张, 也会占住位置,
       * 定妆照就永远升不上来。生成封面这件事本身在挡住定妆照。 */
      var cc = 0; try { cc = Math.min(8, Math.max(0, parseInt(localStorage.getItem("cssos_mvp_param_cover_count") || "0", 10) || 0)); } catch (_e) {}
      topRow = '<div class="cssmv-kie-toprow">' + searchHtml +
        '<div class="cssmv-cover-count" title="' + esc(tr("How many cover images to generate (max 8)", "生成几张封面图(最多 8)")) + '">' +
        '<button type="button" data-cc="-1">−</button>' +
        '<span class="cssmv-cc-label">' + esc(tr("Covers", "封面")) + ' <b class="cssmv-cc-val">' + cc + '</b></span>' +
        '<button type="button" data-cc="1">+</button></div></div>';
    } else {
      topRow = searchHtml;
    }
    pop.innerHTML = '<div class="sp-hd">' + m.icon + " " + esc(lbl(stageKey)) + '</div>' + topRow + '<div class="cssmv-kie-list"></div>';
    document.body.appendChild(pop);
    // 定位: 锚点下方, 右对齐, 不出屏。
    var r = anchorEl.getBoundingClientRect();
    var w = pop.offsetWidth, h = pop.offsetHeight;
    var left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w));
    var top = Math.min(window.innerHeight - h - 8, r.bottom + 6);
    if (r.bottom + 6 + h > window.innerHeight) top = Math.max(8, r.top - h - 6);
    pop.style.left = left + "px"; pop.style.top = top + "px";
    // W803 — 封面数量步进器(仅 cover 阶段): 改写 localStorage, work-sync 起跑时读。
    var ccWrap = pop.querySelector(".cssmv-cover-count");
    if (ccWrap) {
      var ccValEl = ccWrap.querySelector(".cssmv-cc-val");
      ccWrap.addEventListener("click", function (e) {
        var b = e.target && e.target.closest ? e.target.closest("[data-cc]") : null;
        if (!b) return;
        e.preventDefault(); e.stopPropagation();
        var cur = parseInt((ccValEl && ccValEl.textContent) || "3", 10) || 3;
        var nv = Math.min(8, Math.max(1, cur + (Number(b.getAttribute("data-cc")) || 0)));
        if (ccValEl) ccValEl.textContent = nv;
        try { localStorage.setItem("cssos_mvp_param_cover_count", String(nv)); } catch (_e) {}
      });
    }
    var searchEl = pop.querySelector(".cssmv-kie-search");
    var listEl = pop.querySelector(".cssmv-kie-list");
    searchEl.addEventListener("input", function () { renderKieList(listEl, stageKey, searchEl.value); });
    kieBindLoadMore(listEl, PAGE);   // W2394 — 触底才加载, 见 kieBindLoadMore
    // 点选某模型 → 回填行显示 + 关闭(setSelection 由 renderKieList 内部已广播)。
    listEl.addEventListener("click", function (e) {
      var card = e.target && e.target.closest ? e.target.closest(".cssmv-kie-card") : null;
      if (!card) return;
      var id = card.getAttribute("data-kie-id");
      if (id && engineCell) engineCell.textContent = id;
      setTimeout(closeStagePop, 60);
    });
    loadKie().then(function () {
      var n = (((kieCache || {}).stages || {})[stageKey] || []).length;
      var hd = pop.querySelector(".sp-hd"); if (hd && n) hd.textContent = m.icon + " " + lbl(stageKey) + " " + n;
      renderKieList(listEl, stageKey, "");
      searchEl.focus();
    });
    setTimeout(function () { document.addEventListener("pointerdown", onStagePopOutside, true); }, 0);
  }
  function wireMvpStages() {
    var panel = document.getElementById("mv-pipeline-panel");
    if (!panel) return;
    panel.querySelectorAll(".mvp-stage[data-stage]").forEach(function (row) {
      if (row.dataset.cssosKieWired) return;
      var stageKey = String(row.getAttribute("data-stage") || "").toLowerCase();
      if (!STAGE_META[stageKey] || !STAGE_META[stageKey].kie) return; // subtitles/compose 本地, 不接 kie
      row.dataset.cssosKieWired = "1";
      var head = row.querySelector(".mvp-stage-head") || row;
      head.addEventListener("click", function (e) {
        var t = e.target;
        var cell = t && t.closest ? t.closest(".mvp-stage-engine") : null;
        // W803 — Jing「⚙ 也开 kie(统一)」: 引擎值【或】⚙ 齿轮 → 都弹 kie 选择器(封面数量已整合进小窗)。
        // ⚙ 是运行时拼的(grep 不到), 按字符特征识别: 元素文本含 ⚙ 且很短(就是那个图标本身)。折叠箭头(—)等不动。
        var gear = null;
        if (!cell) {
          var el = t;
          for (var i = 0; i < 4 && el && el !== head; i++) {
            var tx = (el.textContent || "").trim();
            if (tx.indexOf("⚙") !== -1 && tx.length <= 3) { gear = el; break; }
            el = el.parentElement;
          }
        }
        if (!cell && !gear) return;
        e.preventDefault(); e.stopImmediatePropagation();
        openKieStagePop(cell || gear, stageKey, cell);
      }, true);
    });
  }

  function scan() {
    // 原生网格锚点(高级设置)→ buildTabs(在网格上加 kie 标签)。排除注入的裸锚点。
    document.querySelectorAll("[data-mv-engines-panel]:not([data-cssos-kie-injected])").forEach(buildTabs);
    // CSSOS_WAVE_778 — 人物MV: 整块注入(它本无引擎区, 参照高级设置)。
    injectInto("#person-mv-panel");
    // CSSOS_WAVE_779 — MV管线: 已按阶段分类 → 每个阶段行【点引擎值/⚙ → 该阶段 kie 下拉】(不整块注入)。
    wireMvpStages();
    document.querySelectorAll("[data-cssos-kie-injected]").forEach(function (a) {
      if (!a.querySelector(".cssmv-engine-tabs")) buildBareTabs(a);
    });
  }
  try { new MutationObserver(function () { scan(); }).observe(document.body, { childList: true, subtree: true }); } catch (_e) {}
  if (document.readyState === "complete" || document.readyState === "interactive") scan();
  else document.addEventListener("DOMContentLoaded", scan);
})();
