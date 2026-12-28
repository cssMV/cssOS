/* CSSOS_WAVE_1114 20260622 — Jing 影院右轨(TikTok 经典位)。
 * 把"评论 / 聆听 / 观赏 / 打赏 / 买断 / AI"全部收进画面【右边缘竖排】, 拆掉底部价格条 + 撤 AI FAB。
 * 顶=作者头像(➕关注), 底=AI 最底紧挨买断。每项下挂【计数·价】(计数 Wave 后补, 先显价)。
 *   · 评论  → globalThis.openPersonMvComments(workId)   (现成抽屉)
 *   · 聆听  → dispatchMarketWorkPayment(workId,"listen") · ¢69
 *   · 观赏  → 真视频上线后开放(置灰) · ¢99
 *   · 打赏  → dispatchMarketWorkPayment(workId,"tip")   金额随意
 *   · 买断  → dispatchMarketWorkPayment(workId,"buyout") 仅图标(买断即归属转移, 无计数)
 *   · AI    → cssosOpenAssistantWithPrompt("") / 点 #cssos-agent-fab
 * 只在 watch-panel 打开时显示; 跟 cssos:work-id-changed 刷新 workId/价。
 * 设计稿: 左上=返回, 顶部中=搜索, 右上 ✕ 已撤; 多语言胶囊居中; 左下标题摘要(Wave 2)。 */
(function () {
  "use strict";
  if (globalThis.__cssosSocialRailWired) return;
  globalThis.__cssosSocialRailWired = true;

  function copy(en, zh) {
    try { if (typeof globalThis.loginCopy === "function") return globalThis.loginCopy(en, zh); } catch (_e) {}
    var zhLoc = false;
    try { zhLoc = String(document.documentElement.lang || "").slice(0, 2) === "zh"; } catch (_e) {}
    return zhLoc ? zh : en;
  }
  function fmtCents(c) {
    c = Number(c) || 0;
    return c >= 100 ? "$" + (c / 100).toFixed(2) : "¢" + c;
  }
  function fmtCount(n) {
    n = Number(n) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(n % 1000000 ? 1 : 0) + "m";
    if (n >= 1000) return (n / 1000).toFixed(n % 1000 ? 1 : 0) + "k";
    return String(n);
  }
  // CSSOS_WAVE_1129c — 打赏总额: 整美元去掉 .00($58), 否则两位小数($58.50)。
  function fmtMoney(cents) {
    cents = Number(cents) || 0;
    var d = cents / 100;
    return "$" + (cents % 100 === 0 ? String(d) : d.toFixed(2));
  }

  // 社会证明计数缓存(workId → {listens,watches,tips,comments})。
  var _stats = {};
  function fetchStats(id) {
    if (!id || _stats[id]) return;
    _stats[id] = { listens: 0, watches: 0, tips: 0, tips_total_cents: 0, comments: 0 };   // 占位防重复拉
    try {
      fetch("/api/works/" + encodeURIComponent(id) + "/social-stats", { credentials: "include" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || d.ok === false) return;
          _stats[id] = { listens: Number(d.listens || 0), watches: Number(d.watches || 0), tips: Number(d.tips || 0), tips_total_cents: Number(d.tips_total_cents || 0), comments: Number(d.comments || 0), owner_is_staff: !!d.owner_is_staff };
          // CSSOS_WAVE_1168 — 同时拿到【作品作者】(有效所有者), 灌进作者缓存供头像/菜单用(作品数据常不带 owner)。
          var oid = String(d.owner_user_id || "").trim();
          if (oid) { _authorCache[oid] = { name: String(d.owner_display_name || ""), avatar: String(d.owner_avatar_url || "") }; _statsOwner[id] = oid; }
          schedule();   // 拿到数 → 重渲染带上计数
        }).catch(function () {});
    } catch (_e) {}
  }
  function statsFor(id) { return _stats[id] || { listens: 0, watches: 0, tips: 0, tips_total_cents: 0, comments: 0, owner_is_staff: false }; }
  // CSSOS_WAVE_1169 — Jing 指令: @cssstudio.app 全员 + jingdudc@gmail.com(管理员/工作人员)不参与买卖。
  //   故 staff 观众: 聆听/观赏/买断 置灰; 打赏可用, 但作者也是 staff 时置灰(staff↔staff 禁打赏)。
  function viewerEmail() {
    try { var a = (typeof globalThis.cssosAuthState === "function") ? globalThis.cssosAuthState() : globalThis.authState; return String((a && a.user && a.user.email) || "").toLowerCase().trim(); } catch (_e) { return ""; }
  }
  function viewerIsStaff() {
    var e = viewerEmail(); if (!e) return false;
    try { if (typeof globalThis.isAdminEmailModule === "function") return !!globalThis.isAdminEmailModule(e); } catch (_e) {}
    return e.indexOf("@cssstudio.app") >= 0 || e === "jingdudc@gmail.com";
  }
  // CSSOS_WAVE_1205 — Jing: 自己作品自己不能买卖/打赏。取 viewer 的 user id, 与作品 owner 比对。
  function viewerUserId() {
    try { var a = (typeof globalThis.cssosAuthState === "function") ? globalThis.cssosAuthState() : globalThis.authState; return String((a && a.user && (a.user.id || a.user.user_id)) || "").trim(); } catch (_e) { return ""; }
  }
  // CSSOS_WAVE_1144 — Jing 指令: 评论增删后立即同步右轨计数。清缓存→下次 render 重新拉→重渲染。
  function invalidateStats(id) { try { if (id) delete _stats[id]; } catch (_e) {} }
  document.addEventListener("cssos:comments-changed", function (e) {
    var id = (e && e.detail && e.detail.workId) || workId();
    invalidateStats(id);
    if (typeof globalThis.cssosRenderSocialRail === "function") globalThis.cssosRenderSocialRail();
  });
  // CSSOS_WAVE_1129b — Jing 指令: 始终显"计数/价"(无交易也显 0), 如 "0/¢69"。
  //   用斜杠 "/" 而非圆点 —— "/" 表示【每次/per】这个价(每聆听/每观赏的单价)。
  function countPrice(n, cents) { return fmtCount(Number(n) || 0) + "/" + fmtCents(cents); }

  // 当前播放作品(沿用 watch 既有回退链)。
  function currentWork() {
    try {
      return (globalThis.currentStructuredWatchQueue && globalThis.currentStructuredWatchQueue.items && globalThis.currentStructuredWatchQueue.items[0])
        || (globalThis.__cssosWatchQueue && globalThis.__cssosWatchQueue.items && globalThis.__cssosWatchQueue.items[0])
        || globalThis.currentWatchPreviewWork
        || null;
    } catch (_e) { return null; }
  }
  function workId() { var w = currentWork(); return w ? String(w.id || w.work_id || "").trim() : ""; }
  // CSSOS_WAVE_1141 — Jing: 评论点不动多半是点击时 currentWork() 已空 → workId 为"" → 静默返回。
  //   多源稳健解析 work id, 任一拿到即用。
  function robustWorkId() {
    var id = workId(); if (id) return id;
    try { if (typeof globalThis.cssosCurrentWorkId === "function") { id = String(globalThis.cssosCurrentWorkId() || "").trim(); if (id) return id; } } catch (_e) {}
    try { var ps = globalThis.cssosMvPipelinePanelState && globalThis.cssosMvPipelinePanelState(); if (ps) { id = String(ps.workId || ps.work_id || ps.id || "").trim(); if (id) return id; } } catch (_e) {}
    try { var p = globalThis.currentWatchPreviewWork; if (p) { id = String(p.id || p.work_id || "").trim(); if (id) return id; } } catch (_e) {}
    return "";
  }
  /* CSSOS_WAVE_2189 20260925 — Jing:「从分享链接进去应该显示正确的 ¢66 / ¢99 / Priceless。」
   *
   * 实测: 同一首《鶴の恩返し》, 分享链接进去显示 ¢66 / Priceless(对), 从 feed 卡片进去
   * 显示 ¢69 / $5.99(错)。原因不是逻辑错, 是【卡片上根本没有价格字段】——
   * feed 列表项一共 28 个键, 价格一个都不带 → listenCents / buyoutCents 落到各自的
   * 兜底默认值 69 / 599。分享链接那条路会拉 /api/works/public/:id, 所以它是对的。
   *
   * 补法照抄本文件已有的 fetchAuthor 那套(「作品数据没带 → 按 id 拉一次 → schedule() 重渲染」),
   * 不新造机制、不改后端: 缺字段时拉一次作品公开信息, 拿到再重画。
   * 占位对象防重复拉; 拉失败就保持原来的兜底, 不会比现在更糟。 */
  var _priceCache = {};   // workId → {listen, buyout, buyoutEnabled}
  function priceFieldsMissing(w) {
    if (!w) return true;
    return w.current_listen_price_cents == null && w.listen_price_cents == null
        && w.suggested_listen_price_cents == null && w.current_buyout_price_cents == null
        && w.suggested_buyout_price_cents == null && w.buyout_price_cents == null
        && w.buyout_enabled == null;
  }
  function fetchPrices(id) {
    if (!id || _priceCache[id]) return;
    _priceCache[id] = {};   // 占位防重复拉
    try {
      fetch("/api/works/public/" + encodeURIComponent(id), { credentials: "include" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          var d = j && (j.data || j.work || j); if (!d) return;
          var lis = (d.current_listen_price_cents != null) ? d.current_listen_price_cents : d.listen_price_cents;
          _priceCache[id] = {
            listen: (lis == null) ? null : Number(lis),
            buyout: (d.current_buyout_price_cents == null) ? null : Number(d.current_buyout_price_cents),
            buyoutEnabled: (d.buyout_enabled == null) ? null : !!d.buyout_enabled,
          };
          schedule();   // 拿到价 → 重渲染
        }).catch(function () {});
    } catch (_e) {}
  }
  function cachedPrice() { try { return _priceCache[robustWorkId()] || null; } catch (_e) { return null; } }

  function listenCents(w) {
    if (w && w.current_listen_price_cents == null && w.listen_price_cents == null
        && w.suggested_listen_price_cents == null) {
      var c = cachedPrice();
      if (c && c.listen != null) return Number(c.listen) || 0;
    }
    return Number((w && (w.current_listen_price_cents || w.listen_price_cents || w.suggested_listen_price_cents)) || 69);
  }
  function viewCents(w) { return Number((w && (w.current_view_price_cents || w.view_price_cents)) || 99); }
  // CSSOS_WAVE_1167 — Jing 指令: 买断显示【系统建议价】, 不是 "买断" 字。current 优先, 否则 suggested, 兜底 599。
  /* CSSOS_WAVE_2172 20260925 — 【显式的 0 必须活到判断那一步】。
   *
   * 原来是 `Number(cur || sug || legacy) || 599` —— 一串 ||, 于是 0 被当成"没填",
   * 一路掉到兜底 599。可 0 的含义不是"没填", 是【不卖】。
   *
   * 后果: 下面 430-434 行 W1258 那条铁律(「买断 0/未设 = 无价之宝, 绝不是免费/0」)
   * 从来没生效过 —— 它判的是 `_bc > 0`, 而 _bc 永远 ≥ 599, 永远走不进 Priceless 分支。
   * 两条规矩打架, W1167 的兜底先执行, 就把 W1258 吃掉了。
   * 实测: 《鶴の恩返し/白鹤报恩》买断已设 0 + buyout_enabled=false, 右轨仍显示 $5.99。
   *
   * 改法: 先认【显式信号】, 三个字段都真的缺席时才回到 W1167 的 599 兜底。
   * 注意用 != null 而不是 ||, 这正是 0 被吃掉的原因。 */
  function buyoutCents(w) {
    if (!w) return 599;
    // W2189 — 卡片没带价格字段时, 先问拉回来的缓存(见 fetchPrices)。
    if (w.buyout_enabled == null && w.current_buyout_price_cents == null
        && w.suggested_buyout_price_cents == null && w.buyout_price_cents == null) {
      var c = cachedPrice();
      if (c && c.buyoutEnabled === false) return 0;      // 0 + 关闭 = 无价之宝 Priceless
      if (c && c.buyout != null) return Number(c.buyout) || 0;
    }
    if (w.buyout_enabled === false) return 0;            // 明确关掉买断 = 不卖
    if (w.current_buyout_price_cents != null) return Number(w.current_buyout_price_cents) || 0;
    if (w.suggested_buyout_price_cents != null) return Number(w.suggested_buyout_price_cents) || 0;
    if (w.buyout_price_cents != null) return Number(w.buyout_price_cents) || 0;
    return 599;                                           // 三个字段都缺席 → 保持 W1167 的兜底
  }

  // CSSOS_WAVE_1163 — Jing 指令: 头像必须是【正在播放作品的作者】, 绝不回退登录用户。
  //   从当前作品取作者 id/名/头像; 作品没带头像就按 id 拉(缓存), 拉到再重渲染。
  var _authorCache = {};   // userId → {name, avatar}
  var _statsOwner = {};    // workId → ownerUserId(来自 social-stats, 作品数据没带 owner 时的权威来源)
  function currentAuthor() {
    var w = currentWork() || {};
    var ow = w.owner || {};
    var id = String(w.owner_user_id || w.owner_id || ow.id || ow.user_id || "").trim();
    // 作品数据没带 owner → 用 social-stats 拉到的作者(W1168)。
    if (!id) { try { var wid = robustWorkId(); if (wid && _statsOwner[wid]) id = _statsOwner[wid]; } catch (_e) {} }
    var name = String(w.owner_display_name || w.owner_name || ow.name || ow.display_name || "").trim();
    var avatar = String(w.owner_avatar_url || w.avatar_url || ow.avatar_url || "").trim();
    // CSSOS_WAVE_1268 — Jing 铁律: 解析不出作者时兜底到【系统管理员 CSS Studio(admin@cssstudio.app)】,
    //   绝不兜底登录用户(=合法偷别人作品)或作品标题(=诬作品无作者)。后台/系统输出本就该挂系统管理员。
    //   只有【我正创作输出】(html.cssmv-pipeline-running)才用登录用户(那确实是我的)。
    if (!id) {
      var _running = false;
      try { _running = !!(document.documentElement && document.documentElement.classList.contains("cssmv-pipeline-running")); } catch (_e) {}
      if (_running) {
        try {
          var _a = (typeof globalThis.cssosAuthState === "function") ? globalThis.cssosAuthState() : globalThis.authState;
          var _u = _a && _a.user;
          if (_u) { id = String(_u.id || _u.user_id || "").trim(); name = name || String(_u.display_name || _u.name || "").trim(); avatar = avatar || String(_u.avatar_url || "").trim(); }
        } catch (_e) {}
      }
      if (!id) { id = "ff6d32ab-fc93-4971-9c28-9b9f8c195cbb"; name = name || "CSS Studio"; }   // 系统管理员
    }
    if (id && _authorCache[id]) { name = name || _authorCache[id].name; avatar = avatar || _authorCache[id].avatar; }
    return { id: id, name: name, avatar: avatar };
  }
  function fetchAuthor(id) {
    if (!id || _authorCache[id]) return;
    _authorCache[id] = { name: "", avatar: "" };   // 占位防重复拉
    try {
      fetch("/api/users/" + encodeURIComponent(id) + "/public-avatar", { credentials: "include" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (j && j.ok) { _authorCache[id] = { name: String(j.display_name || ""), avatar: String(j.avatar_url || "") }; schedule(); }
        }).catch(function () {});
    } catch (_e) {}
  }

  function railHost() { return document.getElementById("watch-panel"); }
  function watchOpen() {
    var p = railHost();
    if (!p) return false;
    if (p.hidden || p.classList.contains("hidden")) return false;
    try { var cs = getComputedStyle(p); return cs.display !== "none" && cs.visibility !== "hidden"; } catch (_e) { return true; }
  }

  // 隐藏旧的底部价格条 + AI FAB(功能已迁入右轨)。情绪字幕那行保留。
  function injectHideCss() {
    if (document.getElementById("cssos-social-rail-css")) return;
    var s = document.createElement("style");
    s.id = "cssos-social-rail-css";
    s.textContent =
      // CSSOS_WAVE_1121 — Jing 指令: 右轨已接管聆听/观赏/打赏/买断 → 拆掉旧价格条(只藏价格条, 不动头像/AI FAB)。
      "#cssos-watch-price-strip{display:none !important;}" +
      // CSSOS_WAVE_1123 — Jing 指令②: 删左上旧头像(右轨顶部已有头像); 藏右上旧 ✕(左上 ‹ 返回已替代,
      //   ‹ 仍以编程方式点击这个隐藏的关闭按钮来退出, 故藏其外观不影响退出)。
      "#watch-author-avatar{display:none !important;}" +
      "#watch-panel .panel-actions .icon-btn[aria-label=\"Close\"]{display:none !important;}" +
      // CSSOS_WAVE_1128 — Jing 指令: AI 助理换小机器人收回右轨底部(=右轨第7个图标, 用右轨统一间距),
      //   隐藏旧悬浮 AI FAB(避免"太靠近"+重复)。
      // CSSOS_WAVE_1427 — Jing「外面也要保留 AI 助理」: 只在【影院/watch 面板打开】时藏 FAB(让右轨 🤖 接管);
      //   离开影院(主界面/市场)body 去掉 .cssos-watch-on → 全局 FAB 恢复显示。原全局无条件隐藏=外面也没了。
      "body.cssos-watch-on #cssos-agent-fab{display:none !important;}" +
      // 右轨现含 AI(7 项), bottom 下移到 20px, 让 🤖 落在右下角(旧 FAB 位置), 全轨用统一 9px 间距。
      // CSSOS_WAVE_2215 20260926 — Jing:「我倾向于统一规则, 都靠边 10px。」
      // 原 right:14 / bottom:20。轨内那个 AI ＋(#cssos-rail-ai)是本轨的子节点,
      // 自动跟着走 —— 但用户拖过它之后 applyRailAiPos 会写死 left/top(W1776),
      // 那是用户自己的位置, 本波【不覆盖】(导演铁律: 用户干预 > 系统默认)。
      "#cssos-watch-social-rail{position:absolute;right:8px;bottom:8px;"   /* W2378 — 8 = Home 指示条离边距离 */ +
      "z-index:30;display:flex;flex-direction:column;align-items:center;gap:9px;pointer-events:none;}" +
      "#cssos-watch-social-rail>*{pointer-events:auto;}" +
      ".csr-item{display:flex;flex-direction:column;align-items:center;gap:1px;background:transparent;border:0;padding:0;cursor:pointer;}" +
      ".csr-ic{width:46px;height:46px;border-radius:50%;background:rgba(255,255,255,0.12);display:flex;align-items:center;" +
      "justify-content:center;font-size:21px;line-height:1;color:#fff;transition:transform .15s ease;}" +
      ".csr-item:active .csr-ic{transform:scale(0.92);}" +
      /* CSSOS_WAVE_1776 20260726 — Jing「影院里的 AI 助理改统一的黑绿渐变粗体 ＋, 可拖拽」。
         与全局 FAB(app.agent-chat.js #cssos-agent-fab)用同一套不规则黑绿渐变 —— 两个入口
         必须长得一样, 否则用户会以为是两个不同功能。渐变 = 两层 radial 叠 linear, 亮点偏
         左上 → 不规则的"液态"感, 不是死板对角线。 */
      "#cssos-rail-ai .csr-ic{" +
        "background:radial-gradient(circle at 30% 26%,rgba(0,245,160,0.92) 0%,rgba(0,184,122,0.62) 34%,rgba(6,20,15,0) 62%)," +
        "radial-gradient(circle at 74% 80%,rgba(0,140,95,0.5) 0%,rgba(2,10,7,0) 58%)," +
        "linear-gradient(148deg,#07130e 0%,#0d1a14 46%,#020806 100%);" +
        "border:1px solid rgba(0,245,160,0.36);color:#eafff6;font-size:26px;font-weight:700;" +
        "box-shadow:0 6px 22px rgba(2,10,7,0.62),0 0 0 1px rgba(255,255,255,0.05) inset;}" +
      "#cssos-rail-ai{cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;}" +
      "#cssos-rail-ai[data-dragging='1']{cursor:grabbing;}" +
      "#cssos-rail-ai[data-dragging='1'] .csr-ic{transform:scale(1.1);}" +
      ".csr-item[disabled]{cursor:default;opacity:0.55;}" +
      ".csr-lbl{font-size:11px;color:#e6ddd2;text-shadow:0 1px 3px rgba(0,0,0,0.6);white-space:nowrap;}" +
      ".csr-ic.is-comment{background:rgba(0,245,160,0.18);box-shadow:inset 0 0 0 1.5px #00f5a0;color:#00f5a0;}" +
      ".csr-ic.is-ai{background:#1c2b3a;box-shadow:inset 0 0 0 1px #2e4a63;color:#7fd4ff;}" +
      // CSSOS_WAVE_1159 — Jing 指令: 头像彻底去黑圈——去掉 button 默认边框/阴影/内边距+任何底色,
      //   只剩透明 + 完整 logo(object-fit:contain, 尖角不截)。仅【文字兜底】(.is-text, 无 logo 图)时给半透明圆。
      // CSSOS_WAVE_1161 — Jing 指令: 头像和其它图标一样 = 【无边框的半透明圆】(不是全透明, 也不要白/黑环)。
      //   背景同 .csr-ic 的 rgba(255,255,255,0.12); 去掉一切 border/outline/box-shadow/焦点环。
      // CSSOS_WAVE_1167 — Jing 指令: ➕ 关注角标不要被圈裁掉, 要【压在头像圈边框上】。故容器 overflow:visible,
      //   圆形裁剪交给 img 自身 border-radius; ➕(.csr-follow)绝对定位、骑在底边、z-index 压住边框。
      ".csr-av{position:relative;width:46px;height:46px;border:0!important;outline:0!important;box-shadow:none!important;padding:0;margin:0;" +
      "background:rgba(255,255,255,0.12);-webkit-appearance:none;appearance:none;border-radius:50%;overflow:visible;display:flex;align-items:center;" +
      "justify-content:center;font-weight:600;font-size:16px;color:#fff;}" +
      ".csr-av:focus,.csr-av:focus-visible{outline:0!important;box-shadow:none!important;}" +
      ".csr-av img{width:100%;height:100%;border:0;border-radius:50%;object-fit:cover;display:block;}" +
      // CSSOS_WAVE_1167 — ➕ 骑在头像底边上(压住圈边、不被裁): bottom:-2px 让它半压边框; z-index:2 在最上。
      ".csr-av .csr-follow{position:absolute;bottom:-2px;left:50%;transform:translateX(-50%);width:17px;height:17px;z-index:2;" +
      "border-radius:50%;background:#00f5a0;color:#04241a;font-size:12px;line-height:1;display:flex;align-items:center;justify-content:center;}" +
      // CSSOS_WAVE_1119 — 左上返回键(成熟模式): 退出影院。点它=触发现成 watch-panel 关闭按钮。
      // CSSOS_WAVE_1254 — 返回键跟刘海(和搜索框/右上⋯同行): top 改 notch-aware, 不再写死 12px 跑到上面。
      // CSSOS_WAVE_1265 — Jing「返回按钮太贴边, 要和右上 ⋯/关闭 一样留间距」。原 top:safe+2(桌面 safe=0 → 2px 贴顶)
      //   改 top:safe+14、left:14, 与右上按钮(top≈12/14)对称, 不再死贴左上角。
      // W2215 — 原 left:14px。顶边那一行已在 W2214 对齐到 10px, 左边距一并归 10。
      "#cssos-watch-backbtn{position:absolute;left:8px;top:calc(env(safe-area-inset-top, 0px) + 14px);z-index:31;width:40px;height:40px;border-radius:50%;" +
      "background:rgba(20,16,12,0.55);border:0.5px solid rgba(255,255,255,0.18);color:#fff;font-size:22px;line-height:1;" +
      "display:flex;align-items:center;justify-content:center;cursor:pointer;pointer-events:auto;}" +
      "#cssos-watch-backbtn:active{transform:scale(0.92);}" +
      /* CSSOS_WAVE_2473 20261209 — Jing:「右侧栏整条栏可拖(一个把手, 整条跟着走)+ 长按复位」。
       * 把手是【整条栏唯一的拖拽入口】—— 不给每颗按钮单独拖, 那会把一条有序的栏拆成一堆
       * 散件, 用户下次得回忆自己把某颗丢哪了。把手在栏顶, 三道横纹, 低调但一眼认得出。 */
      ".csr-grip{width:30px;height:16px;border-radius:8px;cursor:grab;touch-action:none;" +
      "user-select:none;-webkit-user-select:none;display:flex;flex-direction:column;" +
      "align-items:center;justify-content:center;gap:2.5px;opacity:0.42;" +
      "transition:opacity .15s ease,transform .15s ease;}" +
      ".csr-grip:hover{opacity:0.85;}" +
      ".csr-grip i{display:block;width:16px;height:1.5px;border-radius:1px;background:#fff;" +
      "box-shadow:0 1px 2px rgba(0,0,0,0.55);}" +
      "#cssos-watch-social-rail[data-dragging='1']{opacity:0.9;}" +
      "#cssos-watch-social-rail[data-dragging='1'] .csr-grip{cursor:grabbing;opacity:1;transform:scale(1.15);}" +
      /* 长按到时的复位提示: 把手闪一下绿, 告诉用户"松手就回默认位置"。 */
      ".csr-grip[data-reset-armed='1'] i{background:#00f5a0;}" +
      ".csr-grip[data-reset-armed='1']{opacity:1;transform:scale(1.2);}" +
      /* CSSOS_WAVE_2473b 20261209 — 右侧栏淡出时, 子元素的点击必须一起关掉。
       * 上面那条 "#cssos-watch-social-rail>*{pointer-events:auto}" 会【压过】父元素的
       * pointer-events:none —— 只把容器设成 none, 按钮照样点得到, 于是栏看不见却仍然
       * 挡住底下的画面。那正是 W2213 里那条常驻 toast 的毛病(看不见却吃点击, 最难查)。
       * 所以淡出时给栏打一个类, 把子元素一并关掉; 这样用户点屏幕唤回 chrome 的那一下
       * 只会唤出, 不会顺手按到"分享"。 */
      "#cssos-watch-social-rail.cssos-chrome-idle>*{pointer-events:none !important;}";
    document.head.appendChild(s);
  }

  function mkItem(emoji, label, opts) {
    opts = opts || {};
    var b = document.createElement("button");
    b.type = "button";
    b.className = "csr-item";
    // CSSOS_WAVE_1790 — <13 关社交: 标记【发/再分发】类按钮, 由 app.social-age-gate.js 统一隐藏。
    //   注意只标"发"的(分享), 💬评论按钮不标 —— 读评论属于"看", 不在禁用范围内
    //   (评论的输入框由 .cwc-composer 单独隐藏)。
    if (opts.social) b.setAttribute("data-social-gated", "1");
    if (opts.disabled) b.setAttribute("disabled", "");
    if (opts.title) b.title = opts.title;
    if (opts.aria) b.setAttribute("aria-label", opts.aria);
    var ic = document.createElement("span");
    ic.className = "csr-ic" + (opts.icClass ? " " + opts.icClass : "");
    ic.textContent = emoji;
    b.appendChild(ic);
    if (label) {
      var l = document.createElement("span");
      l.className = "csr-lbl";
      l.textContent = label;
      b.appendChild(l);
    }
    if (!opts.disabled && typeof opts.onClick === "function") {
      b.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); opts.onClick(b); });
    }
    return b;
  }

  function dispatch(kind, btn) {
    // CSSOS_WAVE_1154 — Jing: 聆听/观赏/打赏/买断点不动 = workId() 常空→静默返回。改稳健多源 id;
    //   支付分发器缺失也给可见提示(不再死按钮)。
    var id = robustWorkId();
    if (!id) { try { if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Loading work…", "作品加载中…")); } catch (_e) {} return; }
    try {
      if (typeof globalThis.dispatchMarketWorkPayment === "function") { globalThis.dispatchMarketWorkPayment(id, kind, btn); return; }
      if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Payment is loading…", "支付组件加载中…"));
    } catch (e) {
      try { if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Could not open payment", "支付打开失败")); } catch (_e) {}
      console.warn("[social-rail] dispatch " + kind, e);
    }
  }

  /* CSSOS_WAVE_2547 20261228 — Jing:「App 端的右侧栏按钮都不工作, 点分享点不动。」
   * 真因(模拟器日志坐实): 影院 10s 空闲会把搜索框 / ⋯ 设成 display:none, 手指一按下
   * (touchstart)又把它们显示出来。iOS 发现"按下的瞬间冒出了新的可点元素", 就把这一下
   * 当成悬停, 只发 touchend【不发 click】 —— 于是每次空闲后的第一下都落空。
   * 修法: 右侧栏自己认 touchend, 不等系统补发的 click。preventDefault 让系统不再补发,
   * 所以绝不会触发两次。长按(≥450ms)和拖动不算点按, 交回原有手势。 */
  function wireRailTaps(rail) {
    var btn = null, x0 = 0, y0 = 0, t0 = 0, lastAi = 0;
    rail.addEventListener("touchstart", function (e) {
      var t = e.touches.length === 1 ? e.touches[0] : null;
      btn = t && e.target.closest ? e.target.closest("button") : null;
      if (btn) { x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }
    }, { capture: true, passive: true });
    rail.addEventListener("touchcancel", function () { btn = null; }, { capture: true, passive: true });
    rail.addEventListener("touchend", function (e) {
      var b = btn, t = e.changedTouches[0]; btn = null;
      if (!b || b.disabled || !t || !e.cancelable) return;
      if (Date.now() - t0 >= 450 || Math.abs(t.clientX - x0) + Math.abs(t.clientY - y0) > 10) return;
      e.preventDefault();
      b.click();
      if (b.id === "cssos-rail-ai") {           // 双击 = 惊喜生成(W1788), 系统不补发就自己补
        var now = Date.now();
        if (now - lastAi < 350) { lastAi = 0; b.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); }
        else lastAi = now;
      }
    }, { capture: true, passive: false });
  }

  function buildRail() {
    var host = railHost();
    if (!host) return null;
    var rail = document.getElementById("cssos-watch-social-rail");
    if (!rail) {
      rail = document.createElement("div");
      rail.id = "cssos-watch-social-rail";
      rail.dataset.noFrameToggle = "1";
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      host.appendChild(rail);
      wireRailTaps(rail);
    } else if (rail.parentNode !== host) {
      host.appendChild(rail);
    }
    return rail;
  }

  // CSSOS_WAVE_1119 — 左上返回键: 退出影院 = 点现成的 watch-panel 关闭按钮(不另造退出逻辑)。
  function ensureBackBtn() {
    var host = railHost(); if (!host) return;
    var b = document.getElementById("cssos-watch-backbtn");
    if (!watchOpen()) { if (b) b.style.display = "none"; return; }
    if (!b) {
      b = document.createElement("button");
      b.id = "cssos-watch-backbtn"; b.type = "button"; b.dataset.noFrameToggle = "1";
      b.setAttribute("aria-label", copy("Back", "返回"));
      b.textContent = "‹";
      b.addEventListener("click", function (e) {
        e.preventDefault(); e.stopPropagation();
        try {
          var x = host.querySelector('.panel-actions .icon-btn[aria-label="Close"]')
               || host.querySelector('.icon-btn[aria-label="Close"]')
               || host.querySelector('.icon-btn[aria-label="close"]');
          if (x) x.click();
        } catch (_e) {}
      });
      host.appendChild(b);
    }
    b.style.display = "flex";
  }

  function render() {
    injectHideCss();
    ensureBackBtn();
    // CSSOS_WAVE_1427 — 影院开=藏 FAB(右轨🤖接管); 离开影院=去 class → 主界面全局 FAB 恢复。
    document.body.classList.toggle("cssos-watch-on", watchOpen());
    if (!watchOpen()) { var r0 = document.getElementById("cssos-watch-social-rail"); if (r0) r0.style.display = "none"; return; }
    var rail = buildRail();
    if (!rail) return;
    rail.style.display = "flex";
    var w = currentWork() || {};
    var id0 = robustWorkId();   // CSSOS_WAVE_1146 — workId() 常空→计数永远0(评论3却显0)。改用稳健多源 id。
    fetchStats(id0);
    var st = statsFor(id0);
    rail.textContent = "";
    ensureRailGrip(rail);
    // CSSOS_WAVE_1196 — Jing 规则: 管理员/工作人员【只能接受打赏】。
    //   · 买卖(聆听/买断): 任一方是 staff 即不可 —— staff 不买, staff 作品也不卖给非 staff。
    //   · 打赏: viewer 是 staff 不可【给】(staff 仅接受); viewer 非 staff 时给 staff/非 staff 都行(staff↔staff 自然被挡)。
    var _staff = viewerIsStaff();
    var _ownerStaff = !!st.owner_is_staff;
    // CSSOS_WAVE_1205 — Jing: 自己作品自己不能买卖/打赏 → 本人作品全灰。owner id 优先 stats(_statsOwner)/作品字段, 再退邮箱。
    var _ownerId = String((currentAuthor() || {}).id || w.owner_user_id || w.owner_id || "").trim();
    var _viewerId = viewerUserId();
    var _ownerEmail = String(w.owner_email || "").toLowerCase().trim();
    var _ownWork = (!!_ownerId && !!_viewerId && _ownerId === _viewerId) ||
                   (!!_ownerEmail && _ownerEmail === viewerEmail());
    // CSSOS_WAVE_1987 — 买断关掉的作品必须【也】置灰: 之前 _noSale 只看 staff/本人,
    //   于是 374 件关了买断的作品按钮仍可点, 点进去走不通。不出售就不该能点。
    var _noSale = _staff || _ownerStaff || _ownWork || w.buyout_enabled === false;
    var _noTip = _staff || _ownWork;                    // 打赏不可(staff 主动给, 或本人作品)

    // 1. 作者头像 + 关注
    var av = document.createElement("button");
    av.type = "button"; av.className = "csr-av";
    av.setAttribute("aria-label", copy("Creator", "作者"));
    // CSSOS_WAVE_1163 — Jing 指令: 头像=【正在播放作品的作者】, 不是登录用户(之前 watch-ui 自我兜底=人人显示自己头像, 错)。
    var au = currentAuthor();
    if (au.id && !au.avatar) fetchAuthor(au.id);   // 作品没带头像 → 按作者 id 拉
    if (priceFieldsMissing(w)) fetchPrices(id0);  // W2189 — 卡片没带价格 → 按作品 id 拉一次
    var avatarUrl = au.avatar;
    var nameForInitial = String(au.name || "CSS Studio").trim();   // W1268 — 绝不用作品标题当作者名(诬无作者)
    if (avatarUrl) { var im = document.createElement("img"); im.src = avatarUrl; im.alt = ""; av.appendChild(im); }
    else { av.classList.add("is-text"); av.textContent = nameForInitial.charAt(0).toUpperCase() || "C"; }   // W1159 仅文字兜底给半透明圆
    var fol = document.createElement("span"); fol.className = "csr-follow"; fol.textContent = "+"; av.appendChild(fol);
    // CSSOS_WAVE_1130 — Jing 指令: 点头像弹【原来左上角那套作者菜单】(关注/只播TA/作品中心/屏蔽/赠礼,
    //   含带图标的用户名)。右轨头像只是 TikTok 风格的新位置 + ➕关注视觉, 菜单复用 watch-ui 的 openMenu。
    av.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      try {
        // CSSOS_WAVE_1137 — Jing 指令: 点头像【切换】菜单显隐(已开→关, 已关→开)。
        var openMenuEl = document.querySelector(".cssos-author-menu");
        if (openMenuEl) { document.querySelectorAll(".cssos-author-menu").forEach(function (m) { m.remove(); }); return; }
        // CSSOS_WAVE_1163 — 把【作品作者】的 id/名字显式传给菜单(不再让 watch-ui 自我兜底)。
        if (typeof globalThis.cssosOpenWatchAuthorMenu === "function") { globalThis.cssosOpenWatchAuthorMenu(av, au.id, au.name); return; }
        var uid = String(au.id || w.owner_user_id || "").trim();
        if (uid && typeof globalThis.openUserHomepage === "function") globalThis.openUserHomepage(uid);
        else if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Creator profile coming soon", "作者主页即将开放"));
      } catch (_e) {}
    });
    rail.appendChild(av);

    // 2. 💬 评论 · 计数(TikTok 式: 直接显计数, 无评论显 0, 不显"评论"二字) — CSSOS_WAVE_1128
    //    CSSOS_WAVE_1134 — Jing 指令: 去掉 is-comment 特殊绿圈, 与其它图标风格统一(普通半透明圆)。
    rail.appendChild(mkItem("💬", fmtCount(st.comments), {
      aria: copy("Comments", "评论"),
      onClick: function () {
        // CSSOS_WAVE_1141 — 稳健取 id; 取不到也给可见提示, 不再静默"点不动"。
        var id = robustWorkId();
        if (!id) { try { if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Loading work…", "作品加载中…")); } catch (_e) {} return; }
        try {
          // CSSOS_WAVE_1138 — 通用作品评论(影院 user_works); 旧的 openPersonMvComments 只认 person_mv → 点不动。
          if (typeof globalThis.cssosOpenWorkComments === "function") { globalThis.cssosOpenWorkComments(id); return; }
          if (typeof globalThis.openPersonMvComments === "function") { globalThis.openPersonMvComments(id); return; }
          if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Comments unavailable", "评论暂不可用"));
        } catch (err) {
          try { if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Comments failed to open", "评论打开失败")); } catch (_e) {}
          try { console.warn("[social-rail] comments open failed", err); } catch (_e) {}
        }
      }
    }));

    // 2.5 📤 分享 — CSSOS_WAVE_1190 — Jing 指令: 右轨补分享按钮。复用已做好的分享小窗口
    //   openCssosShareDialog({workId,...}) (app.share-dialog.js)。谁的作品好, 谁都可分享(不限自己)。
    rail.appendChild(mkItem("📤", copy("Share", "分享"), {
      aria: copy("Share", "分享"), title: copy("Share this work", "分享这首作品"), social: true,
      onClick: function () {
        var id = robustWorkId();
        if (!id) { try { if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Loading work…", "作品加载中…")); } catch (_e) {} return; }
        try {
          if (typeof globalThis.openCssosShareDialog === "function") {
            globalThis.openCssosShareDialog({ workId: id, title: String(w.title || ""), style: String(w.style || ""), ownerName: String((currentAuthor() || {}).name || w.owner_name || "") });
            return;
          }
          if (typeof globalThis.sharePersonMv === "function") { globalThis.sharePersonMv(id); return; }
          if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Share unavailable.", "分享暂不可用。"));
        } catch (err) {
          try { if (typeof globalThis.showToast === "function") globalThis.showToast(copy("Share failed to open", "分享打开失败")); } catch (_e) {}
          try { console.warn("[social-rail] share open failed", err); } catch (_e) {}
        }
      }
    }));

    // 3. 🎧 聆听 · 计数·¢69 — W1196: 任一方 staff → 不可买卖, 置灰
    rail.appendChild(mkItem("🎧", countPrice(st.listens, listenCents(w)), {
      disabled: _noSale, aria: copy("Listen", "聆听"),
      title: _noSale ? (_ownWork ? copy("You can't buy your own work", "自己的作品不能买卖") : copy("Staff works aren't for sale", "管理员/工作人员作品不参与买卖")) : copy("Listen (audio / slideshow)", "聆听(音频/幻灯)"),
      onClick: function (b) { dispatch("listen", b); }
    }));

    // 4. 🎞️ 观赏 · 计数/¢99(真视频, 上线前置灰) — CSSOS_WAVE_1129b 图标改胶片
    rail.appendChild(mkItem("🎞️", countPrice(st.watches, viewCents(w)), {
      disabled: true, aria: copy("Watch", "观赏"),
      title: copy("Real-video viewing — opens once full video ships", "观赏(真视频)— 真视频上线后开放")
    }));

    // 5. 💝 打赏 — W1196: staff 只能【接受】打赏(viewer 非 staff 即可给; staff 自己不可给)。
    rail.appendChild(mkItem("💝", st.tips > 0 ? (fmtMoney(st.tips_total_cents) + "/" + fmtCount(st.tips)) : ("0/" + copy("Tip", "打赏")), {
      disabled: _noTip, aria: copy("Tip the creator", "打赏作者"),
      title: _noTip ? (_ownWork ? copy("You can't tip your own work", "自己的作品不能打赏") : copy("Staff can only receive tips, not give", "管理员/工作人员只能接受打赏,不能打赏他人")) : copy("Tip the creator — any amount", "打赏作者(金额随意)"),
      onClick: function (b) { dispatch("tip", b); }
    }));

    // 6. 💎 买断 — 显示系统建议价(不是"买断"字) — CSSOS_WAVE_1167; W1196: 任一方 staff → 不可买卖, 置灰
    // CSSOS_WAVE_1258 — Jing 铁律: 买断【0/未设/管理员·staff 作品】= 【无价之宝 priceless】, 绝不是免费/0!
    //   priceless 与 0 天差地别。priceless 判定对齐 market-commerce: is_priceless || owner_is_admin || 作者是 staff。
    var _priceless = !!(w.is_priceless || w.owner_is_admin || _ownerStaff);
    var _bc = buyoutCents(w);
    var _buyoutText = _priceless
      ? copy("Priceless", "无价之宝")
      : (_bc > 0 ? fmtCents(_bc) : copy("Priceless", "无价之宝"));   // 没设价(0)也按无价之宝, 绝不显 0/免费
    rail.appendChild(mkItem("💎", _buyoutText, {
      disabled: _noSale, aria: copy("Buyout", "买断"),
      title: _noSale ? (_ownWork ? copy("You can't buy your own work", "自己的作品不能买卖") : copy("Staff works aren't for sale", "管理员/工作人员作品不参与买卖")) : copy("Buyout — system-suggested price", "买断 — 系统建议价"),
      onClick: function (b) { dispatch("buyout", b); }
    }));

    /* 6.5 ~~🔍 搜索作品(W2208)~~ —— 【已删 · CSSOS_WAVE_2264 20261101】
     *
     * Jing:「播放器右侧栏等=右下角的搜索按钮, 请删除掉。」
     *
     * 唤出搜索框的入口【并没有消失】, 只是不再占右轨一格:
     *   · `/` 键(W2207)—— Watch 面板可见时随时唤出
     *   · 顶栏那个 #watch-search-box 本身(影院态 10s 空闲淡出, 鼠标一动就回来)
     * 两者走的仍是 app.watch-search.js 里同一个 summon(), 一个字没动。
     *
     * 别因为「W2208 说要加 Dock 入口」就把它加回来 —— 那一条已被 Jing 当面取消。
     * 回归: scripts/test-rail-search-entry.mjs(现在钉的是「必须不在」)。 */

    // 7. AI 助理 — CSSOS_WAVE_1128 — Jing 指令: 收回右轨底部(用右轨统一间距),
    //   隐藏旧 #cssos-agent-fab(避免"太靠近"+重复)。点击 = 打开常驻 AI 助理。
    // CSSOS_WAVE_1776 20260726 — Jing「影院里那个 🤖 也改成黑绿渐变粗体 ➕, 而且要可拖拽」:
    //   图标 🤖 → ＋(U+FF0B 全宽加号, 不用 emoji ➕ —— emoji 会被系统渲染成彩色方块,
    //   把黑绿渐变盖掉)。样式由 #cssos-rail-ai 承接(见 injectStyles), 与全局 FAB 同一套渐变。
    var aiBtn = mkItem("＋", "", {
      aria: copy("AI assistant", "AI 助理"), title: copy("AI assistant", "AI 助理"),
      onClick: function () {
        try {
          if (typeof globalThis.cssosOpenAssistantWithPrompt === "function") globalThis.cssosOpenAssistantWithPrompt("");
          else { var fab = document.getElementById("cssos-agent-fab"); if (fab) { fab.style.display = ""; fab.click(); } }
        } catch (_e) {}
      }
    });
    aiBtn.id = "cssos-rail-ai";
    rail.appendChild(aiBtn);
    makeRailAiDraggable(aiBtn);
    /* CSSOS_WAVE_1788 20260728 — Jing:「AI 助理在 MV 影院模式下无法使用右击/长按」。
     * 三种手势(单击=开面板 / 双击=惊喜 / 长按·右击=菜单)原本只绑在主界面 FAB 上,
     * 影院右轨这个按钮从来没绑过 —— 所以影院里长按右击都没反应。
     * 复用 agent-chat 暴露的同一套绑定(它自带幂等闸, 右轨反复重建也不会叠加监听),
     * 而不是在这里另写一份 —— 两份手势迟早会走样。 */
    /* 加载顺序: 本文件在 index.html 里排在 app.agent-chat.js 【前面】, 所以右轨若在
     * agent-chat 之前建好按钮, 这个全局还不存在。裸 if 会静默跳过 —— 正是本波要修的那类
     * 无声失败。改成短重试, 最多 ~2s; 绑定端自带幂等闸, 重试命中也不会叠加。 */
    (function wireWhenReady(tries) {
      try {
        if (typeof globalThis.cssosWireAiGestures === "function") {
          globalThis.cssosWireAiGestures(aiBtn);
          return;
        }
      } catch (_e) {}
      if (tries > 0) setTimeout(function () { wireWhenReady(tries - 1); }, 200);
    })(10);
  }

  /* CSSOS_WAVE_1776 20260726 — Jing「影院里的 AI 助理也要可拖拽」。
   * 与全局 FAB(app.agent-chat.js)同构, 但这里有两点不同, 不能照抄:
   *   ① 它原本是右轨(#cssos-watch-social-rail)的 flow 子元素, 不是 fixed。拖动时必须
   *      提成 position:fixed 才能离开右轨; 否则会被父容器的 flex 布局拽回去。
   *   ② 右轨会被重建(换歌/影院开关都会重渲染), 所以同样需要一道自愈安全网 ——
   *      重建出来的新按钮没有内联位置, 靠 localStorage 贴回去。 */
  /* CSSOS_WAVE_1776d 20260726 — Jing「新旧位置在抢 AI 助理, 来回跳」根治:
   * 位置改与主界面 FAB【共用同一份】(app.agent-chat.js 暴露的 cssosRead/WriteAiAssistantPos)。
   * 原因: AI 助理有两个入口元素(主界面 #cssos-agent-fab / 影院右轨 #cssos-rail-ai), 影院一开
   * 一关就换人显示。各存一份位置 → 两处各自出现在各自记住的地方 = 用户看到的"来回跳"。
   * 共用一份后, 拖任一处 = 给"AI 助理"定位, 另一处跟着走。
   * globalThis 取不到时(加载顺序异常)退回本地 key, 保证功能不因依赖缺失而崩。 */
  var RAIL_DRAG_SLOP = 4;
  var RAIL_FALLBACK_KEY = "cssos.aiAssistant.pos";

  function readAiPos() {
    if (typeof globalThis.cssosReadAiAssistantPos === "function") {
      return globalThis.cssosReadAiAssistantPos();
    }
    try {
      var p = JSON.parse(localStorage.getItem(RAIL_FALLBACK_KEY) || "null");
      return (p && typeof p.left === "number") ? p : null;
    } catch (_e) { return null; }
  }
  function writeAiPos(left, top) {
    if (typeof globalThis.cssosWriteAiAssistantPos === "function") {
      globalThis.cssosWriteAiAssistantPos(left, top);
      return;
    }
    try { localStorage.setItem(RAIL_FALLBACK_KEY, JSON.stringify({ left: left, top: top })); } catch (_e) {}
  }

  function applyRailAiPos(el, left, top) {
    var w = el.offsetWidth || 40, h = el.offsetHeight || 40;
    var L = Math.min(Math.max(0, left), Math.max(0, window.innerWidth - w));
    var T = Math.min(Math.max(0, top), Math.max(0, window.innerHeight - h));
    el.style.setProperty("position", "fixed", "important");   // ① 提出右轨的 flow
    el.style.setProperty("left", L + "px", "important");
    el.style.setProperty("top", T + "px", "important");
    el.style.setProperty("right", "auto", "important");
    el.style.setProperty("bottom", "auto", "important");
    el.style.setProperty("z-index", "10092", "important");    // 高于影院层, 拖到哪都点得到
    el.setAttribute("data-user-placed", "1");
  }

  function makeRailAiDraggable(el) {
    var saved = readAiPos();
    if (saved) applyRailAiPos(el, saved.left, saved.top);

    var sx = 0, sy = 0, bl = 0, bt = 0, moved = false, dragging = false;
    el.style.touchAction = "none";

    /* CSSOS_WAVE_1778 20260726 — Jing「AI 助理的动作不要触发别的动作」根因:
     * 影院手势(上下切歌/左右切换)监听在 body 上、右键菜单监听在 document 上, 都是【全局】的。
     * FAB 上的 pointer/touch 事件默认会【冒泡】到它们那里 —— 于是拖一下 AI 助理, 影院以为
     * 用户在滑动切歌, 右击 AI 助理弹出的是作品右键菜单。
     * 修法: 在 FAB 自己这一层把这些事件【就地拦下】(stopPropagation), 不让它们往上走。
     * 用 capture 阶段不行 —— 那只会更早触发全局监听; 必须在冒泡路径的起点吞掉。 */
    ["touchstart", "touchmove", "touchend", "mousedown", "wheel", "contextmenu"].forEach(function (ev) {
      el.addEventListener(ev, function (e) {
        e.stopPropagation();
        // contextmenu 额外阻止默认 —— 否则浏览器/影院的右键菜单照样弹。
        // (长按/右击的自有行为在下面的 pointer 逻辑里实现, 见 W1778 设计。)
        if (ev === "contextmenu") e.preventDefault();
      }, false);
    });

    el.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.stopPropagation();          // 不让影院手势层看到这次按下
      var r = el.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; bl = r.left; bt = r.top;
      moved = false; dragging = true;
      try { el.setPointerCapture(e.pointerId); } catch (_e) {}
    });
    el.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.abs(dx) + Math.abs(dy) < RAIL_DRAG_SLOP) return;
      if (!moved) { moved = true; el.setAttribute("data-dragging", "1"); }
      e.preventDefault();
      applyRailAiPos(el, bl + dx, bt + dy);
    });
    function end(e) {
      if (!dragging) return;
      dragging = false;
      el.removeAttribute("data-dragging");
      try { el.releasePointerCapture(e.pointerId); } catch (_e) {}
      if (moved) {
        var r = el.getBoundingClientRect();
        /* CSSOS_WAVE_1781 20260726 — Jing「MV 面板里, AI 助手拖到右下角附近没有自动吸附」。
         * 上一波(W1778)只给主界面 FAB 加了吸附, 漏了影院右轨这个入口 —— 两处必须一致。
         * 吸附 = 清掉记住的坐标并抹掉内联定位, 让它回落右轨自己的 flow 位置(而不是硬存坐标),
         * 这样窗口尺寸变化时仍跟着右轨走。阈值 90px 与主界面 FAB 保持同一个数。 */
        var toRight = window.innerWidth - r.right;
        var toBottom = window.innerHeight - r.bottom;
        if (toRight < 90 && toBottom < 90) {
          if (typeof globalThis.cssosClearAiAssistantPos === "function") {
            globalThis.cssosClearAiAssistantPos();
          } else {
            try { localStorage.removeItem(RAIL_FALLBACK_KEY); } catch (_e2) {}
          }
          ["position", "left", "top", "right", "bottom", "z-index"].forEach(function (p) {
            el.style.removeProperty(p);
          });
          el.removeAttribute("data-user-placed");
        } else {
          writeAiPos(r.left, r.top);   // 共享 → 主界面那个 FAB 也会跟着走
        }
      }
    }
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    // 真拖过就吞掉这次 click, 不要顺带打开助理面板。
    el.addEventListener("click", function (e) {
      if (moved) { e.preventDefault(); e.stopImmediatePropagation(); moved = false; }
    }, true);
  }

  /* ======================================================================
   * CSSOS_WAVE_2473 20261209 — 整条右侧栏可拖 + 长按复位
   *
   * Jing 2026-12-09 在【每颗按钮各自可拖】与【整条栏一个把手】之间选了后者。
   * 理由记在这里, 免得下一个人(包括我)好心把它"升级"成每颗可拖:
   *   AI 助理能随便拖, 是因为【它只有一个】—— 拖到哪都还是它自己。
   *   右侧栏是一条【有序列表】。七八颗按钮各自散落之后就不再是"栏", 用户下次
   *   要找某颗, 得先回忆自己把它丢在哪 —— 可发现性当场塌掉, 而那正是这条栏
   *   存在的意义。整条拖只要一份坐标, 栏的秩序一点不丢。
   *
   * 实现一律照 W1776/W1778/W1781 那套(AI ＋ 的拖拽), 不另造轮子:
   *   · 拖拽只认把手, 栏上其余地方照常点按钮;
   *   · pointer 事件就地 stopPropagation —— 否则影院手势层会把拖动当成滑动切歌(W1778);
   *   · 落点钳进宿主盒内(面板宪法第 2 条: 面板/悬浮件永远不许出视口);
   *   · 栏每轮重渲染都会被 textContent="" 清空, 所以位置要能自愈(W1776 ②)。
   *
   * 与 W2370 横屏画布的分工(重要, 别改):
   *   媒体转 90° 时, app.mv-chrome-landscape.js 的 placeOne() 会给这条栏写
   *   position:absolute + left/top:50% + transform(rotate90) —— 那是【画布坐标系】,
   *   和用户在竖屏里拖出来的视口坐标完全不是一回事。所以转屏时本模块【让位】:
   *   不贴用户坐标, 也不留内联 left/top, 由画布全权摆放。转回来再贴回去。
   * ====================================================================== */
  var RAIL_POS_KEY   = "cssos.watchRail.pos";
  var RAIL_HOLD_MS   = 600;    // 长按多久算"要复位"
  var RAIL_INLINE    = ["left", "top", "right", "bottom"];

  function mediaRotated() {
    try {
      var p = document.getElementById("watch-panel");
      return !!(p && p.getAttribute("data-media-rotated") === "1");
    } catch (_e) { return false; }
  }
  function readRailPos() {
    try {
      var p = JSON.parse(localStorage.getItem(RAIL_POS_KEY) || "null");
      return (p && typeof p.left === "number" && typeof p.top === "number") ? p : null;
    } catch (_e) { return null; }
  }
  function writeRailPos(left, top) {
    try { localStorage.setItem(RAIL_POS_KEY, JSON.stringify({ left: left, top: top })); } catch (_e) {}
  }
  function clearRailPos() {
    try { localStorage.removeItem(RAIL_POS_KEY); } catch (_e) {}
  }
  /* 回默认位置 = 把内联定位全撤掉, 让 CSS 里那条 right:8px/bottom:8px(W2378 贴边铁律)
   * 重新生效。绝不在这里写死 "right:8px" —— 贴边值的真源只有一处, 写第二遍就是埋雷。 */
  function clearRailInline(rail) {
    if (!rail) return;
    RAIL_INLINE.forEach(function (k) { rail.style.removeProperty(k); });
    rail.removeAttribute("data-user-placed");
  }
  function applyRailPos(rail, left, top) {
    if (!rail || mediaRotated()) return;              // 转屏时让位给横幅画布
    var host = railHost();
    var hw = host ? host.clientWidth  : window.innerWidth;
    var hh = host ? host.clientHeight : window.innerHeight;
    var w = rail.offsetWidth || 60, h = rail.offsetHeight || 200;
    var L = Math.min(Math.max(0, left), Math.max(0, hw - w));   // 面板宪法第 2 条
    var T = Math.min(Math.max(0, top),  Math.max(0, hh - h));
    rail.style.setProperty("left", L + "px", "important");
    rail.style.setProperty("top", T + "px", "important");
    rail.style.setProperty("right", "auto", "important");
    rail.style.setProperty("bottom", "auto", "important");
    rail.setAttribute("data-user-placed", "1");
  }

  function ensureRailGrip(rail) {
    if (!rail) return;
    var g = document.createElement("div");
    g.className = "csr-grip";
    g.setAttribute("data-no-frame-toggle", "1");
    g.setAttribute("role", "button");
    /* 纯符号的提示在这里不够用(它要说明"长按"这个动作), 所以走 copy() —— 本模块
     * 既有的双语助手。W2470: 新写的用户可见文案一律英文源, 由懒翻译链产出其余语言。 */
    g.setAttribute("aria-label", copy("Drag to move the rail, long-press to reset",
                                      "拖动整条栏, 长按复位"));
    g.title = g.getAttribute("aria-label");
    for (var i = 0; i < 3; i++) g.appendChild(document.createElement("i"));
    rail.appendChild(g);
    makeRailDraggable(g, rail);
    /* 贴回用户存的位置。放在 rAF 里是因为此刻栏还是空的(把手是 textContent="" 之后
     * 的第一个子节点), offsetWidth/offsetHeight 量出来是 0 —— 钳制会按错的尺寸算,
     * 栏会被推到贴着右下角。等这一帧的子节点都加完再量才是真尺寸。 */
    try {
      requestAnimationFrame(function () {
        if (mediaRotated()) return;
        var rp = readRailPos();
        if (rp) applyRailPos(rail, rp.left, rp.top);
      });
    } catch (_e) {}
  }

  function makeRailDraggable(grip, rail) {
    var sx = 0, sy = 0, bl = 0, bt = 0, moved = false, dragging = false;
    var holdTimer = null, armed = false;

    /* W1778 的教训原样照搬: 影院的上下/左右手势挂在 body、右键菜单挂在 document,
     * 都是全局的。把手上的事件默认会冒泡过去 —— 拖一下栏, 影院以为在滑动切歌。
     * 必须在冒泡路径【起点】吞掉; 用 capture 反而更早触发全局监听, 没用。 */
    ["touchstart", "touchmove", "touchend", "mousedown", "wheel", "contextmenu"].forEach(function (ev) {
      grip.addEventListener(ev, function (e) {
        e.stopPropagation();
        if (ev === "contextmenu") e.preventDefault();
      }, false);
    });

    function disarm() {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      if (armed) { armed = false; grip.removeAttribute("data-reset-armed"); }
    }

    grip.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.stopPropagation();
      var r = rail.getBoundingClientRect();
      var hr = railHost() ? railHost().getBoundingClientRect() : { left: 0, top: 0 };
      sx = e.clientX; sy = e.clientY;
      bl = r.left - hr.left; bt = r.top - hr.top;   // 存【相对宿主】的坐标, 面板移动时跟着走
      moved = false; dragging = true;
      try { grip.setPointerCapture(e.pointerId); } catch (_e) {}
      disarm();
      holdTimer = setTimeout(function () {          // 按住不动 → 进入"松手即复位"
        if (!dragging || moved) return;
        armed = true;
        grip.setAttribute("data-reset-armed", "1");
      }, RAIL_HOLD_MS);
    });

    grip.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.abs(dx) + Math.abs(dy) < RAIL_DRAG_SLOP) return;
      if (!moved) { moved = true; rail.setAttribute("data-dragging", "1"); disarm(); }
      e.preventDefault();
      applyRailPos(rail, bl + dx, bt + dy);
    });

    function end(e) {
      if (!dragging) return;
      dragging = false;
      rail.removeAttribute("data-dragging");
      try { grip.releasePointerCapture(e.pointerId); } catch (_e) {}
      if (armed) {                                   // 长按复位
        disarm();
        clearRailPos();
        clearRailInline(rail);
        return;
      }
      disarm();
      if (moved) {
        var r = rail.getBoundingClientRect();
        var hr = railHost() ? railHost().getBoundingClientRect() : { left: 0, top: 0 };
        writeRailPos(r.left - hr.left, r.top - hr.top);
      }
    }
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
    grip.addEventListener("click", function (e) { e.stopPropagation(); }, true);
  }

  // ② 右轨重建后自愈: 新按钮没有内联位置 → 从 localStorage 贴回去。2s 慢网, 开销可忽略。
  function startRailAiSelfHeal() {
    setInterval(function () {
      try {
        noteOpenState();
        var el = document.getElementById("cssos-rail-ai");
        if (el && !el.style.left) {
          var p = readAiPos();
          if (p) applyRailAiPos(el, p.left, p.top);
        }
        /* W2473 — 整条栏同理。栏每轮渲染都被 textContent="" 清空, 内联定位也会掉。
         * 转屏时【反过来】: 必须主动把内联位置撤掉, 否则它会和横幅画布的
         * placeOne() 互相覆盖 —— 两边都带 !important, 谁后写谁赢 = 位置乱跳。 */
        var rail = document.getElementById("cssos-watch-social-rail");
        if (rail) {
          if (mediaRotated()) {
            if (rail.hasAttribute("data-user-placed")) clearRailInline(rail);
          } else {
            var rp = readRailPos();
            if (rp && !rail.style.left) applyRailPos(rail, rp.left, rp.top);
          }
        }
      } catch (_e) {}
    }, 2000);
  }

  // CSSOS_WAVE_1124 — Jing 指令④: 10 秒无操作淡出【返回 / 搜索框 / 多语言】。
  //   用 opacity 淡出(不 display:none, 避免布局跳)。任何交互即恢复 + 重置计时。
  //
  // CSSOS_WAVE_2473b 20261209 — Jing:「自动隐藏 —— 右侧栏 + AI 助理 10 秒无操作淡出,
  //   确定:自动隐藏。」于是 W1124 那句「右轨图标/AI 常驻」【作废】, 右侧栏整条(连同
  //   栏内那颗 AI ＋, 它是栏的子节点, 用户拖走后仍然是子节点)一并进入淡出名单。
  //   目的是 Jing 说的「让整个媒体画面清清爽爽」。
  //
  //   两件事刻意【不】跟着变:
  //   · 主界面那颗全局 FAB(#cssos-agent-fab)不进名单 —— 淡出只在影院里发生
  //     (setChromeHidden 由 watchOpen() 守着), 外面的求助入口必须一直在。
  //   · 栏自己的 pointer-events 不去碰。它在 CSS 里本来就是 none(让点击从图标之间的
  //     空隙穿过去落到画面上), 写成 "auto" 会把整条栏变成一块挡板。
  var _idleTimer = null, _tapTimer = null, _railHidden = false;
  var IDLE_HIDE_IDS = ["cssos-watch-backbtn", "watch-search-box", "cssos-lang-fold",
                       "cssos-watch-social-rail"];
  function setChromeHidden(hidden) {
    _railHidden = !!hidden;
    IDLE_HIDE_IDS.forEach(function (id) {
      var e = document.getElementById(id); if (!e) return;
      e.style.transition = "opacity .45s ease";
      e.style.opacity = hidden ? "0" : "1";
      if (id === "cssos-watch-social-rail") {
        // 栏: 容器的 pointer-events 归 CSS 管, 这里只切子元素(见上面的 .cssos-chrome-idle)。
        e.classList.toggle("cssos-chrome-idle", !!hidden);
      } else {
        e.style.pointerEvents = hidden ? "none" : "auto";
      }
    });
  }
  function bumpIdle() {
    setChromeHidden(false);
    if (_idleTimer) clearTimeout(_idleTimer);
    _idleTimer = setTimeout(function () { if (watchOpen()) setChromeHidden(true); }, 10000);
  }
  /* W2547 — Jing:「右侧栏在所有平台都要自动隐藏。」两个漏洞:
   *   ① 计时器在播放器关着时走完, 再打开就没人重新计时 → 栏一直挂着;
   *   ② 电脑上鼠标搁着也会有 1~2px 的抖动, 每抖一下就重新计时 → 永远等不到 10s。
   * 所以: 播放器由关到开时重新计时; 鼠标挪动不足 4px 不算"用户在操作"。 */
  var _wasOpen = false;
  function noteOpenState() {
    var open = watchOpen();
    if (open && !_wasOpen) { _wasOpen = true; schedule(); bumpIdle(); }
    else if (!open) _wasOpen = false;
  }
  var _mx = null, _my = null;
  function realMouseMove(e) {
    if (_mx !== null && Math.abs(e.clientX - _mx) + Math.abs(e.clientY - _my) < 4) return false;
    _mx = e.clientX; _my = e.clientY;
    return true;
  }
  globalThis.cssosWatchChromeBump = bumpIdle;

  var raf = false;
  function schedule() { if (raf) return; raf = true; requestAnimationFrame(function () { raf = false; try { render(); noteOpenState(); } catch (e) { console.warn("[social-rail]", e); } }); }
  globalThis.cssosRenderSocialRail = schedule;

  function start() {
    schedule();
    startRailAiSelfHeal();   // W1776 — 右轨重建后把用户拖过的 AI 位置贴回去
    // CSSOS_WAVE_1134 — Jing 指令: 停止每 2.5s 全量重渲染(耗内存 DOM churn + 头像被反复 detach)。
    //   改【纯事件驱动】: 只在真有变化时渲染(换歌/换 workId/作者解析好/面板开关/全屏切换)。
    ["mousemove", "pointerdown", "touchstart", "keydown", "wheel"].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        if (ev === "mousemove" && !realMouseMove(e)) return;
        /* W2548 — 与 index.html 影院态空闲系统同一条规矩: 手指触摸时等抬手再显示,
         * 否则 iOS 见页面在触摸期间冒出新内容, 会吞掉这一下 click。 */
        if (_railHidden && (ev === "touchstart" || e.pointerType === "touch")) return;
        if (watchOpen()) bumpIdle();
      }, { passive: true });
    });
    function bumpAfterTap(ms) {
      if (_tapTimer) clearTimeout(_tapTimer);
      _tapTimer = setTimeout(function () { _tapTimer = null; if (watchOpen()) bumpIdle(); }, ms);
    }
    ["touchend", "touchcancel"].forEach(function (ev) {
      document.addEventListener(ev, function () { bumpAfterTap(400); }, { capture: true, passive: true });
    });
    document.addEventListener("click", function () { if (_tapTimer) bumpAfterTap(0); }, { capture: true, passive: true });
    ["cssos:work-changed", "cssos:work-id-changed", "cssos:playlist-advance",
     "cssos:open-watch-for-run", "cssos:cinema-toggle", "fullscreenchange",
     "cssos:author-info-changed",                          // W1132 — 作者头像解析好后重渲染
     "cssos:panelopen", "cssos:panelclose"].forEach(function (ev) {   // W1134 — 面板开关时更新显隐
      document.addEventListener(ev, schedule);
      window.addEventListener(ev, schedule);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
