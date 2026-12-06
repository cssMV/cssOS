/* CSSOS_WAVE_788 20260614 — Jing「旗舰版要有特殊标记」: ⚜ 旗舰 + ⚡ Epic 双徽章。
 * 独立 defer 脚本(不进 bundle / 零崩站风险)。数据来自公开端点 /api/works/flagships
 * (旗舰=admin_pinned_at; Epic=有 'orig-pre-epic' 备份轨), 三处落点:
 *   ① 作品卡片角标(扫描任意 [data-work-id] 卡 + MutationObserver 跟新卡)
 *   ② MV 影院面板(随 globalThis.cssosCurrentWorkId 显示, #watch-panel 左上角, 很淡)
 *   ③ 专属「⚜ 旗舰精选」墙入口(for-you 面板顶部一个 chip → 全屏 overlay 网格, 点卡即播)
 * 徽章做得很淡(符合 Sora 式若隐若现 + 胶囊宪法), 不抢画面。 */
(function () {
  "use strict";
  if (globalThis.__cssosFlagshipBadges) return;
  globalThis.__cssosFlagshipBadges = true;

  var DATA = { flagship: new Set(), epic: new Set(), items: [], ready: false };
  function tr(en, zh) { return typeof globalThis.loginCopy === "function" ? globalThis.loginCopy(en, zh || en) : en; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function load() {
    return fetch("/api/works/flagships", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok) { DATA.flagship = new Set(j.flagshipIds || []); DATA.epic = new Set(j.epicIds || []); DATA.items = j.items || []; DATA.ready = true; }
        return DATA;
      }).catch(function () { return DATA; });
  }

  function injectStyle() {
    if (document.getElementById("cssos-flagship-badge-style")) return;
    var s = document.createElement("style"); s.id = "cssos-flagship-badge-style";
    s.textContent = [
      ".cssos-flagship-badge{position:absolute;top:6px;right:6px;z-index:5;display:flex;gap:4px;pointer-events:none;}",
      ".cssos-flagship-badge span{font:700 9px/1 -apple-system,system-ui,sans-serif;letter-spacing:.04em;padding:3px 6px;border-radius:999px;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);white-space:nowrap;}",
      ".cssos-flagship-badge .fb-flag{background:rgba(212,175,55,0.30);color:#ffeab0;border:1px solid rgba(212,175,55,0.55);}",
      ".cssos-flagship-badge .fb-epic{background:rgba(255,150,40,0.26);color:#ffd9a8;border:1px solid rgba(255,150,40,0.5);}",
      /* MV 影院面板: 固定左上, 更淡 */
      // W2215 — 原 left:12px。top:10 不动(W2214 的顶栏行锚就是照着它定的)。
      "#cssos-mv-flagship-badge{position:absolute;top:8px;left:8px;z-index:8;display:flex;gap:5px;pointer-events:none;opacity:0.82;}",
      "#cssos-mv-flagship-badge span{font:700 10px/1 -apple-system,system-ui,sans-serif;letter-spacing:.05em;padding:4px 8px;border-radius:999px;text-shadow:0 1px 3px rgba(0,0,0,.5);}",
      "#cssos-mv-flagship-badge .fb-flag{background:rgba(212,175,55,0.22);color:#ffeab0;border:1px solid rgba(212,175,55,0.45);}",
      "#cssos-mv-flagship-badge .fb-epic{background:rgba(255,150,40,0.20);color:#ffd9a8;border:1px solid rgba(255,150,40,0.4);}",
      /* 旗舰精选入口 chip */
      // W797 — 实底金 + 深色字 + 加粗放大, 明暗主题都清晰(原来淡金描边在白天几乎看不清)。
      "#cssos-flagship-entry{display:flex;align-items:center;justify-content:center;gap:8px;margin:10px 10px 4px;padding:11px 18px;border-radius:14px;cursor:pointer;width:calc(100% - 20px);box-sizing:border-box;",
      "  font:800 14px/1.1 -apple-system,system-ui,sans-serif;letter-spacing:.06em;color:#2a1c00;background:linear-gradient(180deg,#f6d873,#e7b73f);border:1px solid rgba(150,110,20,0.55);box-shadow:0 2px 10px rgba(212,175,55,0.35);}",
      "#cssos-flagship-entry:active{transform:scale(0.97);}",
      /* overlay 旗舰墙 */
      "#cssos-flagship-wall{position:fixed;inset:0;z-index:2147483600;display:flex;flex-direction:column;background:rgba(4,8,7,0.94);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);}",
      "#cssos-flagship-wall .fw-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;color:#ffeab0;font:800 16px/1.2 -apple-system,system-ui,sans-serif;letter-spacing:.04em;}",
      "#cssos-flagship-wall .fw-close{all:unset;cursor:pointer;font-size:22px;color:#ffeab0;padding:4px 10px;}",
      "#cssos-flagship-wall .fw-scroll{flex:1;overflow-y:auto;padding:0 16px 24px;}",
      "#cssos-flagship-wall .fw-sec{color:#ffeab0;font:800 12px/1.2 -apple-system,system-ui,sans-serif;letter-spacing:.06em;opacity:.85;margin:14px 2px 8px;}",
      "#cssos-flagship-wall .fw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;}",
      "#cssos-flagship-wall .fw-card{all:unset;cursor:pointer;display:flex;flex-direction:column;border-radius:14px;overflow:hidden;background:rgba(255,255,255,0.05);border:1px solid rgba(212,175,55,0.3);position:relative;}",
      "#cssos-flagship-wall .fw-cover{width:100%;aspect-ratio:1/1;object-fit:cover;background:rgba(255,255,255,0.06);}",
      "#cssos-flagship-wall .fw-meta{padding:8px 10px;color:#f4ecd8;font:600 12px/1.3 -apple-system,system-ui,sans-serif;}",
      "#cssos-flagship-wall .fw-civ{display:block;opacity:0.6;font-weight:500;font-size:10px;margin-top:2px;}",
    ].join("\n");
    document.head.appendChild(s);
  }

  function badgeInner(isFlag, isEpic) {
    return (isFlag ? '<span class="fb-flag">⚜ ' + esc(tr("Flagship", "旗舰")) + "</span>" : "")
         + (isEpic ? '<span class="fb-epic">⚡ Epic</span>' : "");
  }

  // ① 作品卡片角标
  function decorateCards(root) {
    if (!DATA.ready) return;
    var scope = (root instanceof Element) ? root : document;
    scope.querySelectorAll("[data-work-id]").forEach(function (card) {
      var id = card.getAttribute("data-work-id"); if (!id) return;
      var flag = DATA.flagship.has(id), epic = DATA.epic.has(id);
      if (!flag && !epic) return;
      /* CSSOS_WAVE_2439 20261202 — 【守卫查的那一层, 必须和插入的那一层是同一层】。
       *
       * 原来是:
       *   if (card.querySelector(":scope > [data-flagship-badge]")) return;  // 幂等
       *   var host = card.querySelector(".work-cover") || card;
       *   host.appendChild(b);
       *
       * 守卫只看 card 的【直接子】, 而徽章被 append 进 .work-cover(card 的子节点)——
       * 徽章成了【孙节点】, 守卫永远找不到它。于是只要卡片有 .work-cover,
       * 那句 `// 幂等` 从写下那天起就是假的: 每扫一遍就再加一个。
       *
       * 喂它的是 start() 里那个 document.body + subtree 的 MutationObserver(去抖 600ms)。
       * 空闲页面几乎不触发; 但【一开播】进度条 / 火花 / 逐字字幕每秒产生上百条变更,
       * 把去抖顶在地板上 → 每 600ms 全量重扫一次, 每次给每张旗舰卡再加一个。
       * 这正是"观察器被别人喂着转"那个老形状(W2427 栽过一次)。
       *
       * 线上实测代价(2026-12-02 19:36): 单个播放页堆到 9,795 个徽章
       * = DIV+SPAN 共 19,590 个节点 = 那一页 DOM(25,214)的 78%。
       *
       * 修法两件, 都只动这一处:
       *   ① 先算 host, 再在 host 上按【同一层】查守卫;
       *   ② 已堆起来的重复徽章, 扫到就清掉(保留第一个)—— 只改判据的话,
       *      存量那 9,795 个会一直留在页面上, 页面不刷新就永远不会变好。
       * 不动观察器范围、不动去抖、不动徽章样式。
       */
      var host = card.querySelector(".work-cover") || card;
      var dup = host.querySelectorAll(":scope > [data-flagship-badge]");
      if (dup.length) {
        for (var di = 1; di < dup.length; di++) dup[di].remove();   // 存量去重
        return;                                                     // 幂等(这次是真的)
      }
      try { if (getComputedStyle(host).position === "static") host.style.position = "relative"; } catch (_e) {}
      var b = document.createElement("div");
      b.className = "cssos-flagship-badge"; b.setAttribute("data-flagship-badge", "1");
      b.innerHTML = badgeInner(flag, epic);
      host.appendChild(b);
    });
  }

  // ② MV 影院面板
  function decorateMv() {
    if (!DATA.ready) return;
    var panel = document.getElementById("watch-panel"); if (!panel) return;
    /* CSSOS_WAVE_2026 — cssosCurrentWorkId 同样是【函数】。原来是 String(fn || "") ——
     * 把函数源码当成 work id 去比对, 于是这个徽章【从来没有显示过】。
     * (列表里那个 ★Flagship 是另一套代码, 一直正常 —— 所以这个坏了也没人发现。) */
    var id = String((typeof globalThis.cssosCurrentWorkId === "function"
      ? globalThis.cssosCurrentWorkId() : globalThis.cssosCurrentWorkId) || "");
    var flag = DATA.flagship.has(id), epic = DATA.epic.has(id);
    var el = document.getElementById("cssos-mv-flagship-badge");
    var visible = panel && !panel.classList.contains("hidden");
    if (!visible || (!flag && !epic)) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("div"); el.id = "cssos-mv-flagship-badge"; panel.appendChild(el); }
    var want = badgeInner(flag, epic);
    if (el.innerHTML !== want) el.innerHTML = want;
  }

  // play a flagship item; W797 — 整个旗舰墙当作 scoped 播放池(只在 Epic 之间连播)。
  function playWork(item) {
    var w = (item && typeof item === "object") ? item : { id: String(item || "") };
    var id = String(w.id || "");
    // CSSOS_WAVE_822 — Jing: 从 Epic 墙开播 → 把统一播放列表的【活动列表】设成 epic,
    // 这样后续连播/循环/菜单都走 Epic 列表(个人 Epic → 平台 Epic),与"按首歌来源定列表"一致。
    var work = Object.assign({}, w, { __cssosOpenedFrom: "flagship", __source: "epic", __cssosPlaylistPool: DATA.items.slice() });
    try {
      if (typeof globalThis.openMarketWorkPreview === "function") { globalThis.openMarketWorkPreview(work, { source: "epic" }); return; }
    } catch (_e) {}
    try { location.href = "/?cssMV=" + encodeURIComponent(id); } catch (_e) {}
  }

  // ③ 旗舰墙 overlay
  function openWall() {
    if (document.getElementById("cssos-flagship-wall")) return;
    injectStyle();
    var ov = document.createElement("div"); ov.id = "cssos-flagship-wall";
    function cardHtml(it) {
      return '<button type="button" class="fw-card" data-fw-id="' + esc(it.id) + '">' +
        (it.cover ? '<img class="fw-cover" loading="lazy" src="' + esc(it.cover) + '" alt="">' : '<div class="fw-cover"></div>') +
        '<div class="cssos-flagship-badge" style="position:absolute;top:6px;right:6px;">' + badgeInner(true, it.epic) + "</div>" +
        '<div class="fw-meta">' + esc(it.title || "") + '<span class="fw-civ">' + esc(it.civ || "") + "</span></div>" +
        "</button>";
    }
    // W799 — 分区: 我的 Epic(用户级, 仅本人可见)在前, 系统旗舰(所有人)在后。
    var mine = DATA.items.filter(function (i) { return i.level === "user"; });
    var sys = DATA.items.filter(function (i) { return i.level !== "user"; });
    var body = "";
    if (mine.length) body += '<div class="fw-sec">' + esc(tr("My Epic", "我的 Epic")) + " · " + mine.length + "</div>" +
      '<div class="fw-grid">' + mine.map(cardHtml).join("") + "</div>";
    body += '<div class="fw-sec">⚜ ' + esc(tr("Flagship Picks", "系统旗舰")) + " · " + sys.length + "</div>" +
      '<div class="fw-grid">' + (sys.map(cardHtml).join("") || ('<div style="color:#bbb;padding:18px;">' + esc(tr("No flagships yet", "暂无旗舰")) + "</div>")) + "</div>";
    ov.innerHTML = '<div class="fw-head"><span>⚜ ' + esc(tr("Flagship Picks", "旗舰精选")) + '</span><button class="fw-close" aria-label="close">×</button></div>' +
      '<div class="fw-scroll">' + body + "</div>";
    document.body.appendChild(ov);
    ov.addEventListener("click", function (e) {
      var t = e.target;
      if (t && (t.classList.contains("fw-close") || t.id === "cssos-flagship-wall")) { ov.remove(); return; }
      var card = t && t.closest ? t.closest("[data-fw-id]") : null;
      if (card) { var id = card.getAttribute("data-fw-id"); ov.remove(); var it = null; for (var i = 0; i < DATA.items.length; i++) { if (DATA.items[i].id === id) { it = DATA.items[i]; break; } } playWork(it || { id: id }); }
    });
  }

  // CSSOS_WAVE_1000 20260619 — Jing「删掉 Epic 墙」: 取消 31+ 封面网格 overlay(一次性加载几十张
  // 封面 = 内存吸血鬼)。改为【打开 Epic 歌即默认走 Epic 连播池】(见 start() 里 openMarketWorkPreview
  // 包装)。这里把入口 chip 改成【移除】, 墙彻底不可达; openWall 保留但无人调用(惰性死代码, 不打包成本)。
  function ensureEntry() {
    try {
      var old = document.getElementById("cssos-flagship-entry");
      if (old && old.parentNode) old.parentNode.removeChild(old);
    } catch (_e) {}
    return;
  }
  // CSSOS_WAVE_1013 20260619 — Epic 墙构建函数(_ensureEntry_DEPRECATED_wall)本波物理删除, 零残留。
  // 入口已永久移除(ensureEntry 只负责"移除 chip"); 连播仍由 _installEpicAutoPool() 提供。

  function tick() { decorateCards(); decorateMv(); ensureEntry(); }

  // CSSOS_WAVE_1000 — Jing「打开的第一首歌若是 Epic, 就默认播放 Epic 列表」: 包装
  // openMarketWorkPreview —— 打开的作品是 Epic 且调用方没指定播放池时, 自动把活动列表设成
  // Epic 连播池(等同旧 Epic 墙 playWork 的效果), 无需墙。
  function _installEpicAutoPool() {
    try {
      var orig = globalThis.openMarketWorkPreview;
      if (typeof orig !== "function" || orig.__epicPoolWrapped) return;
      var wrapped = function (work, opts) {
        try {
          if (DATA.ready && work && typeof work === "object" && !work.__cssosPlaylistPool) {
            var id = String(work.id || work.work_id || "");
            if (id && DATA.epic.has(id) && DATA.items.length) {
              work.__source = "epic";
              work.__cssosPlaylistPool = DATA.items.slice();
              opts = Object.assign({}, opts || {}, { source: "epic" });
            }
          }
        } catch (_e) {}
        return orig.call(this, work, opts);
      };
      wrapped.__epicPoolWrapped = true;
      globalThis.openMarketWorkPreview = wrapped;
    } catch (_e) {}
  }

  function start() {
    injectStyle();
    load().then(function () {
      tick();
      _installEpicAutoPool();
      // CSSOS_WAVE_794 — 防 CPU 抖动: 观察器回调【去抖 600ms】(原来每次 DOM 变动都跑 decorateCards,
      // 在泄漏/字幕逐字刷新的繁忙页面上空烧 CPU)。徽章本就幂等, 600ms 合批足够及时。
      var _moT = null;
      var mo = new MutationObserver(function () {
        if (!DATA.ready || _moT) return;
        _moT = setTimeout(function () { _moT = null; decorateCards(); ensureEntry(); }, 600);
      });
      try { mo.observe(document.body, { childList: true, subtree: true }); } catch (_e) {}
      setInterval(decorateMv, 1500);   // 跟随当前播放作品
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
