/* CSSOS_WAVE_760 20260613 — Jing「每个信息在一个 div 就不会打架; 大家都用绝对定位肯定打架」。
 * 彻底改架构: 不再各自绝对定位 + JS 算 bottom(本质还是绝对, 永远抢位)。改成【唯一一个绝对定位的
 * 流式列容器 #cssos-watch-bottomflow】, 把底部所有信息(价格条 / CTA / 左下控制胶囊 / 多语言行)
 * 收编为它的【子元素】, 清掉它们各自的绝对定位 → 浏览器原生 flex 列排队:
 *   • 每行紧贴上一行(gap 固定);
 *   • 隐藏成员 display:none → 0 高度、不占位、无 gap;
 *   • 整列随 --cssos-dock-clear 一起上移(Dock 显示让位);
 *   • 永不重叠、永不打架。
 * 字幕(#watch-subtitle)居中、独立轨, 不进本列(保持自身居中定位), 仅确保它在列上方。
 *
 * 取代 W561 的绝对坐标计算器 + W744 的 calc(bottom) 栈器(均已弃用)。 */
(function () {
  "use strict";
  if (globalThis.__cssosBottomFlowWired) return;
  globalThis.__cssosBottomFlowWired = true;

  /* W2426 — 止住【每帧自我喂食】的死循环(Safari 原生侧 24 MB/s 的主来源, 2026-12-01 实测)。
   *
   * 环是这样闭合的:
   *   MutationObserver(#watch-panel, subtree, attributes:["class","style","hidden"])
   *     → schedule() → rAF → adopt() → ensurePriceLine()
   *     → 无条件往子树里写 ~80 条 !important 内联样式
   *     → 又触发同一个观察器 … 一秒 60 圈, 永不停止。
   *
   * 实测(探针挂在 CSSStyleDeclaration.prototype 上, 现场取 10 秒):
   *   style.setProperty 4851 次/秒 ÷ 80 条 = 60.6 = 正好每帧一次。
   *   同期原生侧(footprint/heap)只有一项在涨: non-object 小块 3276 万 → 5431 万 → 8121 万,
   *   其余每一类纹丝不动(CachedFont 恒 1616 / Text ~5500 / div ~1300), 整个 DOM 不到 3 MB。
   *
   * 修法只有一条: 【值没变就不写】。写同样的值在 CSSOM 语义上本来就是空操作,
   * 所以布局一个像素都不会动 —— 但它不再产生 mutation record, 环断在第一帧。
   * 这是针对【环】的修, 不是针对布局的修: 下面那几十条声明一条都没改过。
   *
   * 不接受的替代方案(留档, 别回头去做):
   *   • 把 attributeFilter 里的 "style" 去掉 —— 会漏掉别的模块真改 style 的情况;
   *   • 只在观察器回调里加"自写标志" —— 只挡我们这一路, 换个模块写 style 照样把环喂活;
   *   • 调大 rAF 节流 —— 治的是频率不是环, 环还在, 慢一点而已。
   *
   * f.style.cssText(创建分支)【故意没动】: 它一生只跑一次, 不在环上。 */
  /* W2427 修正 W2426 的一个真 bug: 上一版直接拿 getPropertyValue(prop) 跟要写的串比,
   * 但 CSSOM 会【归一化】—— 写 "0" 读回来是 "0px", 两串永不相等 → 守卫对 min-width/margin/
   * padding 这类值从来没生效过。实测它们仍以 353 次/秒、236 次/秒在写。
   * 改成记住【我们上次写进去的原串】+【写完浏览器归一化成什么】, 两者都没变才跳过;
   * 外面若真把这条样式改了(归一化串对不上), 照常重写。 */
  function sp(el, prop, val, pri) {
    if (!el || !el.style) return;
    pri = pri || "";
    var c = el.__cssosSpMemo || (el.__cssosSpMemo = Object.create(null));
    var k = prop + "|" + pri;
    var m = c[k];
    try {
      if (m && m[0] === val
          && el.style.getPropertyValue(prop) === m[1]
          && el.style.getPropertyPriority(prop) === pri) return;
    } catch (_e) {}
    try {
      el.style.setProperty(prop, val, pri);
      c[k] = [val, el.style.getPropertyValue(prop)];
    } catch (_e2) {}
  }
  function rp(el, prop) {
    if (!el || !el.style) return;
    try { if (el.style.getPropertyValue(prop) === "") return; } catch (_e) {}
    try { el.style.removeProperty(prop); } catch (_e2) {}
  }
  function sct(el, val) {
    if (!el || !el.style) return;
    // cssText 读回来是浏览器归一化过的串, 跟写进去的原串比不相等 → 自己记一份写过的原串。
    if (el.__cssosLastCssText === val) return;
    try { el.style.cssText = val; el.__cssosLastCssText = val; } catch (_e) {}
  }

  // 从下往上的成员(列容器是 column-reverse → 第一个 DOM 子 = 最底)。
  // CSSOS_WAVE_762 — Jing 拍板从下往上(每个一 div, 隐藏=0 高度):
  //   价格条 → 左下信息包 → 多语言/多声线 → CTA(播放结束前的作品卡片队列) → Want(创作引导卡)。
  // 注: CTA = #cssos-up-next-strip(队列卡片,「Tap to queue…」); Want = #cssos-create-cta(「Want an MV like this」)。
  /* CSSOS_W2481 20261213 — Jing 同意:「字幕移出价格行、改成底部居中满宽」。
   *
   * 这是对 W845 的撤销。W845 当年把传统字幕并进价格行左列、左截断, 省下一行;
   * 代价是字幕只分到 grid 的 minmax(72px,1fr) 左列、text-align:left ——
   * 实测它贴在 left=8、宽度在 0/126/164 之间每 4 秒跳 8 次(格子按文字内容重算),
   * 屏幕上就是「左下角一块东西在抖」。Jing 报的「传统字幕在左下角不断闪烁」正是它。
   *
   * 注意: 本文件【开头第 9 行】原本就写着「字幕居中、独立轨, 不进本列」——
   * 注释和代码从 W845 起就是矛盾的。现在代码回到注释说的样子。
   *
   * 闪烁的直接原因不是样式而是【宽度归零】: 字幕清空时那一格塌成 0。
   * 独立成行 + width:100% 之后, 行宽不再跟文字走, 清空也不塌 → 抖动消失。 */
  var ORDER = [
    "#cssos-watch-priceline",                         // 价格条 + 多语言 + AI助理(字幕已于 W2481 移出)
    "#cssos-watch-subline",                           // W2481 — 传统字幕独占一行·满宽·居中
    // CSSOS_WAVE_906 — Jing「多语言飘太高」根因之一: 旧 .watch-commerce-actions 仍在列里占一大块空高度,
    //   把它上面的多语言顶到屏幕中段。它是 W837 早该并入的遗留行 → 移出 ORDER, 不再进底部列(价格已在 priceline)。
    // "#watch-panel .watch-commerce-actions" — 已移除
    // W846 — 信息包(.cssmv-capsule)移出底部列, 改去左上头像之后(见 app.watch-control-capsule.js 定位)。
    // CSSOS_WAVE_862 — Jing「传统字幕/AI助理 和 多语言打架, 不是各自在自己的 div 吗?」根治:
    //   W854/857 曾把多语言移出本列、改回 absolute(bottom 60px)→ 又回到「大家都绝对定位 = 必打架」老路,
    //   且 60px 正好落进价格条(App 两行)的竖直跨度 → 与价格条/AI助理行重叠。回归 W760 本意:
    //   多语言重新【收编为本列子元素】, 排在价格条上方一行, 浏览器 flex 原生排队, 永不重叠。
    //   (lang-flag-pills.js 同步撤掉自身 absolute 钉死, 本列是唯一定位 owner。)
    // CSSOS_WAVE_1122 — Jing 指令: 传统字幕 + 多语言【同一行】(字幕左, 多语言居中)。多语言不再独立成行,
    //   改并进 priceline 的中列(见 ensurePriceLine)。故从 ORDER 移除 #cssos-lang-fold。
    "#cssos-up-next-strip",                           // CTA — 结束前作品卡片队列(全宽)
    "#cssos-create-cta"                               // Want — 创作引导卡(最上)
  ];
  // 铺满容器宽的成员(卡片条 + 价格行需全宽: 字幕 flex:1 占左, 价格条靠右)。
  var FULLWIDTH = { "cssos-up-next-strip": 1, "cssos-watch-priceline": 1, "cssos-watch-subline": 1 };

  function screenEl() { return document.querySelector("#watch-panel .watch-screen"); }
  // CSSOS_WAVE_927 20260617 — Jing「iPad Safari 语言条还跑中央」终极根因: bottomflow 原锚
  //   `.watch-screen`, 而它是 `aspect-ratio:16/9` 信箱盒 —— 原生 App 把它撑满全屏(底=屏底),
  //   但 iPad Safari 上它居中letterbox、底边在屏幕【中段】→ 锚在它底部的 bottomflow(语言条+
  //   价格行)就掉到中段。这正是"App 正常、Safari 中央"。改: bottomflow 锚到【全屏的 #watch-panel】
  //   (始终铺满视口), 底部 = 真正屏底, 与信箱媒体盒无关。W923 的 display 门控也跟着指向新容器。
  function hostEl() { return document.getElementById("watch-panel") || screenEl(); }

  function ensureFlow() {
    var screen = hostEl();
    if (!screen) return null;
    var f = document.getElementById("cssos-watch-bottomflow");
    if (!f) {
      f = document.createElement("div");
      f.id = "cssos-watch-bottomflow";
      f.dataset.noFrameToggle = "1";
      // 唯一的绝对定位锚点: 底部居中、坐在 Dock 上方(--cssos-dock-clear 让位), 随之上移。
      // CSSOS_WAVE_1259 — Jing「App 端底部栈不要压住右轨」。右轨(app.watch-social-rail.js)=
      //   right:14px + 46px 宽 ≈ 占右边 60px。App(窄屏)右侧让出 64px 给右轨, 整条左移避让
      //   (Jing 明确: 不一定居中, 不压右轨即可)。桌面宽屏维持 right:8px 不变。
      var _isApp = false;
      try { _isApp = document.documentElement.classList.contains("cssos-app") || (window.innerWidth || 9999) < 640; } catch (_e) {}
      f.style.cssText = [
        "position:absolute", "left:8px", _isApp ? "right:64px" : "right:8px",   // W762 全宽容器(CTA 卡片条铺开)
        // CSSOS_WAVE_883 — Jing「价格条距 home 指示条 = 指示条距底边(对称)」。
        // home 指示条约离底边 8px、自身高 ~5px(顶约离底 13px)。安全区 inset(~34)整段加上去会把价格条
        // 顶到安全区之上、离指示条一大截。改: inset - 13px(≈指示条顶位)+ 留 8px 对称间隔, 即贴指示条上方
        // ~8px。无安全区设备(老机/桌面)用 8px 下限兜底。其他行间距 = 5px(gap)。
        "bottom:calc(var(--cssos-dock-clear,0px) + max(8px, env(safe-area-inset-bottom,0px) - 13px))",
        "display:flex", "flex-direction:column-reverse",
        "align-items:center", "gap:5px",   // W882 — 各行间距 5px(多语言↔字幕/AI 等)
        "text-align:center",
        "z-index:20",
        "pointer-events:none"   // 容器穿透, 子元素各自 auto
      ].join(";");
      if (getComputedStyle(screen).position === "static") screen.style.position = "relative";
      screen.appendChild(f);
    } else if (f.parentNode !== screen) {
      screen.appendChild(f);
    }
    return f;
  }

  // 清掉成员各自的绝对定位 → 进入静态流。用 important 压过内联/CSS。
  // 幂等守卫: 仅当还没静态化(computed position !== static)才写, 否则 MutationObserver 会
  // 因每帧写 style 而自激成死循环。
  function makeFlowChild(el, force) {
    if (!el) return;
    try { if (!force && getComputedStyle(el).position === "static") return; } catch (_e) {}
    sp(el, "position", "static", "important");
    ["left", "right", "top", "bottom"].forEach(function (p) { sp(el, p, "auto", "important"); });
    sp(el, "transform", "none", "important");
    sp(el, "margin", "0", "important");
    sp(el, "pointer-events", "auto", "important");
    sp(el, "z-index", "auto", "important");
    // 宽成员(CTA 作品卡片队列)铺满容器宽; 其余保持内容自然宽(靠左)。
    if (el.id && FULLWIDTH[el.id]) {
      sp(el, "align-self", "stretch", "important");
      sp(el, "width", "100%", "important");
      sp(el, "max-width", "100%", "important");
    } else if (el.id === "cssos-lang-fold") {
      // CSSOS_WAVE_1260 — App 端多语言独立成行【居左】(容器 W1259 已 right:64px 让位右轨 → 居左即不压右轨);
      //   桌面端多语言不在本列(并入 priceline 中列), 不会走到这分支。
      var _isAppMf = false;
      try { _isAppMf = document.documentElement.classList.contains("cssos-app") || (window.innerWidth || 9999) < 640; } catch (_e) {}
      sp(el, "align-self", _isAppMf ? "flex-start" : "center", "important");
      sp(el, "max-width", "100%", "important");
    } else {
      sp(el, "align-self", "center", "important");   // W767 — 底部居中(原 flex-start 靠左)
    }
    // CSSOS_WAVE_768 — Jing「传统普通字幕那一行请保持高度」: 它从头驻留到播放结束、不随空内容塌 0、
    // 不随 10 秒无操作隐藏(常驻三件套: 价格条/AI助理/传统普通字幕)。强制始终占一行高度 + 不被 :empty 收起。
    if (el.id === "watch-subtitle") {
      sp(el, "display", "block", "important");
      sp(el, "min-height", "1.5em", "important");
      sp(el, "visibility", "visible", "important");
    }
  }

  /* CSSOS_W2481 20261213 — 传统字幕的独立行。满宽, 字幕在里面居中。
   *
   * 为什么要一个包裹行而不是把 #watch-subtitle 直接丢进 bottomflow:
   * bottomflow 是 column-reverse 的 flex 列, 成员靠 align-self 定位。字幕自身被
   * 一堆历史规则(W768/W908/W1126…)按「行内的一个格子」在管; 给它一个自己的行,
   * 这些规则作用在行【内】, 行的宽度由容器决定 —— 文字再怎么变, 行宽恒为 100%。
   * 这正是闪烁的根治点: 旧写法里宽度跟着文字走, 清空就塌成 0。 */
  function ensureSubLine() {
    var screen = screenEl();
    if (!screen) return null;
    var row = document.getElementById("cssos-watch-subline");
    if (!row) {
      row = document.createElement("div");
      row.id = "cssos-watch-subline";
      row.dataset.noFrameToggle = "1";
      // 先落进 screen —— 否则 adopt 的 querySelector 取不到游离节点, 这一行永远进不了底部列
      // (W847 在 priceline 上踩过同一个坑: 整行从不被收编 = 字幕直接消失)。
      screen.appendChild(row);
    }
    var sub = document.getElementById("watch-subtitle");
    if (sub && sub.parentNode !== row) row.appendChild(sub);
    sct(row, "display:block;width:100%;min-width:0;box-sizing:border-box;text-align:center;");
    return row;
  }

  // CSSOS_WAVE_845 — Jing「取消传统字幕那一行, 整合到价格条; 传统/价格条/AI助理 同一行」:
  // 建一个横行 #cssos-watch-priceline = [传统字幕(左, flex:1, 单行截断到 Tip)] [价格条(右)],
  // 右侧留出 AI 助理 FAB 的位置。字幕不再单独占一行 → 底部少一行。
  function ensurePriceLine() {
    var screen = screenEl();
    if (!screen) return null;
    var line = document.getElementById("cssos-watch-priceline");
    if (!line) {
      line = document.createElement("div");
      line.id = "cssos-watch-priceline";
      line.dataset.noFrameToggle = "1";
      // CSSOS_WAVE_847 — 必须先落进 DOM(screen), 否则 adopt 的 querySelector 取不到游离节点 →
      // 整行(含价格条/传统字幕)从不被加进底部列 = 三件套行消失。
      screen.appendChild(line);
    }
    var sub = document.getElementById("watch-subtitle");
    var price = document.getElementById("cssos-watch-price-strip");
    // CSSOS_WAVE_863 — 三件套常驻: 价格条还没建出来 → 主动催价格条模块渲染一次, 再取。
    if (!price && typeof globalThis.cssosRenderPriceStrip === "function") {
      try { globalThis.cssosRenderPriceStrip(); } catch (_e) {}
      price = document.getElementById("cssos-watch-price-strip");
    }
    // W2481 — 字幕不再进本行(改由 ensureSubLine 收编为独立满宽行)。
    if (price && price.parentNode !== line) line.appendChild(price);
    // CSSOS_WAVE_1122 — 桌面: 多语言并进本行(中列居中)。
    // CSSOS_WAVE_1260 — App: 多语言【独立成行·居左】(字幕上方), 不并进 priceline → 由 ORDER(adopt)
    //   收编为 bottomflow 独立行, 故 App 端这里【不】把 lang 收进本行。
    var _isAppPL = false;
    try { _isAppPL = document.documentElement.classList.contains("cssos-app") || (window.innerWidth || 9999) < 640; } catch (_e) {}
    var lang = document.getElementById("cssos-lang-fold");
    if (lang && !_isAppPL && lang.parentNode !== line) line.appendChild(lang);
    // CSSOS_WAVE_881 — Jing 拍板布局(按平台分):
    //   桌面端 = 三件套【一行】: [传统字幕 左] [价格条 中] [AI助理 右]  → grid 1fr auto 1fr。
    //   App 端  = 【两行】(窄屏一行塞不下): 上行 [传统字幕(左) ⟷ AI助理(右, FAB 抬高一行落此处)],
    //            下行 [价格条 独占·居中·不被 AI 遮挡]。价格条在【下】。字幕与 AI 在上行上下居中对齐。
    //   (之前 W868 误把 App 也压成一行 = 错; 这里回到 Option B。)
    var isApp = false;
    try { isApp = document.documentElement.classList.contains("cssos-app") || (window.innerWidth || 9999) < 640; } catch (_e) {}
    var AI_FAB_H = "42px";
    // CSSOS_WAVE_1020 20260619 — Jing「小屏里 AI 助理应和传统字幕/价格条【同一行】」: 撤销 W881 的
    //   窄屏两行布局(那是评估反馈"拥挤"的来源, 也非最初样子)。统一【单行】:
    //   [传统字幕 左(flex 截断)] [价格条 中] [AI 助理 右(44px 留位, fixed FAB 竖向对齐本行)]。
    //   窄屏装不下时: 字幕省略号 + 价格条宪法 overflow-x:auto 横滑, 仍一行。桌面/App 一致。
    // CSSOS_WAVE_1032 20260620 — Jing「价格条请居中」: 旧 minmax(0,1fr) auto 44px 左列撑开把价格挤到右边。
    //   改【左右对称】minmax(0,1fr) auto minmax(44px,1fr) → 价格条(中列)真正居中, 字幕左、AI 右对称留位。
    // CSSOS_WAVE_1122 — 对称三列: [字幕 左, ≥72px 防挤到0] [多语言 中, auto 居中] [备用 右]。字幕给最小宽度
    //   是吸取上次"多语言挤爆字幕只显两字"的教训 —— 字幕永远保住至少 72px, 不再归零。
    // CSSOS_WAVE_1255 — Jing「传统字幕可以长到右下角 AI 助理前面」: 右列原 minmax(72px,1fr) 对称占了半幅,
    //   把字幕卡在约一半就截断。改右列 minmax(44px,auto)(只留 AI 按钮自身宽), 字幕左列 1fr 即可一路长到
    //   价格条/AI 之前(价格条空时直抵 AI 前)。
    // CSSOS_WAVE_1262 — Jing 诊断: 网格不对称(右列 minmax44,auto)→ 左列1fr把中列多语言挤到右边, 没居中。
    //   改【左右对称 1fr】→ 中列(桌面=多语言/价格)真正居中。字幕左、AI 右对称留位。
    // CSSOS_WAVE_1263 — Jing「字幕/多语言/AI 都要贴底」: 网格三列【底部对齐】end(原 center 让较矮的字幕显得偏上)。
    sct(line, "display:grid;grid-template-columns:minmax(72px,1fr) auto minmax(72px,1fr);align-items:end;column-gap:6px;width:100%;min-width:0;min-height:" + AI_FAB_H + ";box-sizing:border-box;");
    if (sub) {
      /* W2481 — 字幕现在是 #cssos-watch-subline 的唯一子元素, 不再是 priceline 的 grid item。
       * 清掉它当年作为 grid item 的全部定位属性, 否则留在元素上会继续生效。 */
      ["grid-row", "grid-column", "justify-self"].forEach(function (pn) { rp(sub, pn); });
      sp(sub, "position", "static", "important");
      ["left", "right", "bottom", "top"].forEach(function (pp) { sp(sub, pp, "auto", "important"); });
      sp(sub, "transform", "none", "important");
      sp(sub, "opacity", "1", "important");
      sp(sub, "width", "100%", "important");
      sp(sub, "max-width", "100%", "important");
      sp(sub, "min-width", "0", "important");
      sp(sub, "text-align", "center", "important");      // ← Jing 要的「底部居中」
      /* 单行 + 省略号【保留】, 不是偷懒: W908 把这一行钉死 42px 是为了让
       * alignAgentFab 测到的中心恒定(字幕时有时无 → AI 助理跳上跳下)。
       * 允许折行 = 行高随文字变 = 那个毛病原样回来。满宽之后单行已经够长, 极少触发截断。 */
      sp(sub, "white-space", "nowrap", "important");
      sp(sub, "overflow", "hidden", "important");
      sp(sub, "text-overflow", "ellipsis", "important");
      // W1126 — 纯展示文字, 永不接点击; 满宽之后更要穿透, 否则整条横在底部会挡住下面的东西。
      sp(sub, "pointer-events", "none", "important");
      // W768 / W908 — 常驻一行高, 空内容也不塌、有字也不长高。
      sp(sub, "height", AI_FAB_H, "important");
      sp(sub, "min-height", AI_FAB_H, "important");
      sp(sub, "max-height", AI_FAB_H, "important");
      sp(sub, "line-height", AI_FAB_H, "important");
      sp(sub, "display", "block", "important");
    }
    if (price) {
      sp(price, "position", "static", "important");
      ["left", "right", "bottom", "top"].forEach(function (p) { sp(price, p, "auto", "important"); });
      sp(price, "transform", "none", "important");
      sp(price, "margin", "0", "important");
      sp(price, "justify-self", "center", "important");
      sp(price, "align-self", "end", "important");   // W1263 贴底
      // CSSOS_WAVE_864 — 价格条自适应 + 装不下横滑: min-width:0(可收缩)+ 有界 max-width → 宪法 overflow-x:auto 接管。
      sp(price, "min-width", "0", "important");
      // CSSOS_WAVE_1020 — 统一单行: 价格条恒在【中列】, 窄屏靠宪法横滑收纳, 不再下沉成第二行。
      sp(price, "grid-row", "1", "important");
      sp(price, "grid-column", "2", "important");
      sp(price, "max-width", isApp ? "min(58vw, 420px)" : "min(72vw, 640px)", "important");
    }
    // CSSOS_WAVE_1122 — 桌面: 多语言并入中列居中(清掉它自身的绝对定位, 由本行 grid 接管)。
    // CSSOS_WAVE_1260 — App 端多语言已独立成行(不在本网格), 这段中列样式仅桌面跑; App 居左由 makeFlowChild 接管。
    if (lang && !isApp) {
      /* W2427 — 原来这里先写 position:static, 十几行后又写 position:relative(z-index 需要定位上下文)。
       * 两条都在同一个 if 块里, 净效果本来就只有 relative; 但每次调用都写两遍 = 每帧两次真实属性变更
       * (实测 static→relative 与 relative→static 各 118 次/秒, 自己跟自己打架)。
       * 删掉这条被自己覆盖的 static —— 最终计算值完全相同。清绝对定位靠下面那行 left/right/top/bottom:auto。 */
      ["left", "right", "bottom", "top"].forEach(function (p) { sp(lang, p, "auto", "important"); });
      sp(lang, "transform", "none", "important");
      sp(lang, "margin", "0", "important");
      sp(lang, "grid-row", "1", "important");
      sp(lang, "grid-column", "2", "important");       // 中列
      sp(lang, "justify-self", "center", "important"); // 居中
      sp(lang, "align-self", "end", "important");   // W1263 贴底
      sp(lang, "min-width", "0", "important");
      sp(lang, "max-width", isApp ? "min(64vw, 460px)" : "min(70vw, 680px)", "important");
      sp(lang, "pointer-events", "auto", "important");
      sp(lang, "z-index", "8", "important");          // W1126 — 抬到字幕之上, 确保可点
      sp(lang, "position", "relative", "important");  // z-index 生效需定位上下文(此处 relative 不脱流)
    }
    return line;
  }

  // CSSOS_WAVE_1261 — 远程布局探针(临时诊断: Chrome 被组织策略挡住 cssstudio.app, 无法本地看活 DOM)。
  //   App 进影院加载完后量一次底部各元素 + 右轨的 bounding rect, 上报遥测 → 让我精确看到谁压右轨。修对即删。
  var _probeN = 0;
  function layoutProbe() {
    if (_probeN >= 2) return;
    try {
      var isApp = document.documentElement.classList.contains("cssos-app") || (window.innerWidth || 9999) < 640;
      var lang = document.getElementById("cssos-lang-fold") || document.getElementById("watch-language-pill");
      // 等"加载后状态": 多语言已出现再采样(此时 Settings/Fine-tune 等也已冒出)。桌面/App 都采。
      if (!lang) return;
      var vh = window.innerHeight, vw = window.innerWidth;
      // 只报【胶囊尺寸】元素: 排除全宽包裹层(w>vw*0.8)和太小/太高的; 底部 ~150px 内。压成短字符串避免被截。
      var items = [];
      // 点名汇报关键元素(含父容器), 不受过滤/数量限制影响。
      [["fold", document.getElementById("cssos-lang-fold")],
       ["pill", document.getElementById("watch-language-pill")],
       ["sub", document.getElementById("watch-subtitle")],
       ["price", document.getElementById("cssos-watch-priceline")],
       ["aifab", document.getElementById("cssos-agent-fab")]].forEach(function (pair) {
        var el = pair[1]; if (!el) { items.push(pair[0] + ":none"); return; }
        var r = el.getBoundingClientRect();
        var par = el.parentNode && el.parentNode.id ? el.parentNode.id.replace("cssos-watch-", "").replace("cssos-", "") : (el.parentNode && el.parentNode.className ? String(el.parentNode.className).split(" ")[0].slice(0, 10) : "?");
        items.push(pair[0] + "@" + par + ":" + Math.round(r.left) + "-" + Math.round(r.right) + "(t" + Math.round(r.top) + ")");
      });
      _probeN += 1;
      var rr = document.getElementById("cssos-watch-social-rail"); var rrx = rr ? rr.getBoundingClientRect() : null;
      var nonce = String(Date.now()).slice(-6);   // 唯一化绕过遥测去重
      var msg = "layout_probe#" + nonce + " " + (isApp ? "app" : "desk") + " vw" + vw + " railL" + (rrx ? Math.round(rrx.left) : "?") + " | " + items.join(" , ");
      fetch("/api/telemetry/error", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: msg.slice(0, 380), code: "layout_probe", panel: "cinema" }) }).catch(function () {});
    } catch (_e) {}
  }

  var lastSig = "";
  function adopt() {
    var f = ensureFlow();
    if (!f) return;
    try { ensurePriceLine(); } catch (_e) {}
    try { ensureSubLine(); } catch (_e2) {}   // W2481 — 与 priceline 同批建行, 否则下面 querySelector 取不到
    // 收集当前存在的成员(按 ORDER)。
    // CSSOS_WAVE_1260 — Jing「App 端: 最底=传统字幕(居左), 上一行=多语言(居左, 不压右轨)」。
    //   App 把 #cssos-lang-fold 加入 ORDER(priceline 之上一行); 桌面维持 W1122(多语言并入 priceline 中列)。
    var _isAppOrd = false;
    try { _isAppOrd = document.documentElement.classList.contains("cssos-app") || (window.innerWidth || 9999) < 640; } catch (_e) {}
    var order = _isAppOrd
      // 顺序必须和下面 W1262「语言条紧跟价格行」一致。原来字幕排在语言条前面: 这里按名单重排一次,
      // 下面又把语言条挪回价格行后面 → 每帧都判「顺序不对」、每帧重建底部栈(App 与手机网页, 面板关着也跑)。
      // 改的是名单, 不是画面: 每帧跑完的最终顺序本来就是 价格行 → 语言条 → 字幕。
      ? ["#cssos-watch-priceline", "#cssos-lang-fold", "#cssos-watch-subline", "#cssos-up-next-strip", "#cssos-create-cta"]
      : ORDER;
    var els = [];
    for (var i = 0; i < order.length; i++) {
      var el = document.querySelector(order[i]);
      if (el) els.push(el);
    }
    // 仅当【成员集合或顺序变化】时才重排, 避免每帧 appendChild churn。
    var sig = els.map(function (e) { return e.id || e.className; }).join("|");
    var childrenNow = Array.prototype.filter.call(f.children, function (c) { return true; });
    var orderRight = childrenNow.length === els.length &&
      els.every(function (e, idx) { return childrenNow[idx] === e; });
    if (sig !== lastSig || !orderRight) {
      els.forEach(function (e) { f.appendChild(e); makeFlowChild(e, true); });
      lastSig = sig;
    } else {
      // 集合未变: 仅在某成员被别的模块重置回绝对定位时才纠正(幂等守卫内部判断)。
      els.forEach(function (e) { makeFlowChild(e, false); });
    }
    // CSSOS_WAVE_1262 — App 端【每轮强制】把多语言收进底部栈、独立行、居左(防某隐藏 owner 把它塞回
    //   priceline 中列 = 探针实测它跑中右压右轨的真因)。priceline 之后插入 → column-reverse 落在字幕上方一行。
    if (_isAppOrd) {
      var _lf = document.getElementById("cssos-lang-fold");
      if (_lf && f) {
        var _pl = document.getElementById("cssos-watch-priceline");
        if (_lf.parentNode !== f || (_pl && _pl.parentNode === f && _lf.previousSibling !== _pl)) {
          if (_pl && _pl.parentNode === f && _pl.nextSibling) f.insertBefore(_lf, _pl.nextSibling);
          else f.appendChild(_lf);
        }
        sp(_lf, "position", "static", "important");
        // align-self 只在下面按横竖屏写一次。先写 flex-start 再写 center = 每轮两次真实变更, 又把观察器喂活。
        ["left", "right", "top", "bottom"].forEach(function (p) { sp(_lf, p, "auto", "important"); });
        sp(_lf, "transform", "none", "important");
        sp(_lf, "margin", "0", "important");
        sp(_lf, "max-width", "calc(100% - 2px)", "important");   // 容器已 right:64 让位右轨 → 居左即不压
        /* CSSOS_WAVE_2387 20261123 — Jing:「胶囊应该和搜索框一样, 底部居中。」
         *
         * 居左(flex-start)是【竖屏】才对的: 那时容器 right:64 为右轨让了位, 居左才不压它。
         * 媒体转横屏之后容器是整条横幅画布(实测 916 宽)、右轨也不在这一行上,
         * 再居左就成了贴着画面最左边的一长条 —— 而搜索框是居中的, 两者对不上。
         * 判据只读 face-crop 写的那一个标记, 不自己判方向(与 W2368 同一条纪律)。 */
        var _rotNow = false;
        try {
          var _wp = document.getElementById("watch-panel");
          _rotNow = !!(_wp && _wp.getAttribute("data-media-rotated") === "1");
        } catch (_e) {}
        sp(_lf, "align-self", _rotNow ? "center" : "flex-start", "important");
        // CSSOS_WAVE_1262b — 真凶: 探针实测里面的 #watch-language-pill 轨道【绝对定位 + max-width:96vw≈397px】
        //   逃出外壳、又长又压右轨(外壳因此塌成宽0)。这里【每轮强制】把轨道本身 static + 封顶宽度清右轨。
        var _bar = document.getElementById("watch-language-pill");
        if (_bar) {
          sp(_bar, "position", "static", "important");
          ["left", "right", "top", "bottom"].forEach(function (p) { sp(_bar, p, "auto", "important"); });
          sp(_bar, "transform", "none", "important");
          sp(_bar, "margin", "0", "important");
          /* W2379 — 100vw → var(--cssos-stage-w): 媒体转横屏后这条轨落在 100vh 宽的
           * 画布里, 再按设备视口的 430 封顶就只能用到 346 / 916。
           * 竖屏时变量就是 100vw, 与改动前逐字等价。84px 仍是给右轨让的位, 没动。 */
          sp(_bar, "max-width", "calc(var(--cssos-stage-w, 100vw) - 84px)", "important");   // 竖屏 414→330; 右缘≤8+330=338 < 右轨353
        }
      }
    }
    // 字幕保持自身居中定位, 仅确保不被列遮挡: 它自己的 bottom 由情绪字幕引擎管, 这里不动。
    try { alignAgentFab(); } catch (_e) {}
  }

  // CSSOS_WAVE_906 — Jing「传统字幕和 AI 助理不在同一行(同行则 AI 太高)」根治: AI 助理 FAB 是 position:fixed,
  //   靠固定 +54px 猜位置永远对不齐。改成【实测字幕行的竖直中心, 把 FAB 的竖直中心对齐过去】(仅 App/窄屏)。
  //   桌面端清掉内联 bottom, 回归 CSS 默认(三件套一行)。内联 !important 压过 W855 的 +54。
  function alignAgentFab() {
    var fab = document.getElementById("cssos-agent-fab");
    if (!fab) return;
    /* CSSOS_WAVE_1776 20260726 — Jing「我拖到哪里, 他就在哪里; 下次进去他还在哪里」根因:
     * 本函数(每 2s 安全网 + resize + 一堆 cssos 事件都会跑)会 removeProperty("bottom")
     * 或 setProperty("bottom", …, "important") —— 于是用户拖走后最多 2 秒就被拉回原位。
     * 修法: FAB 一旦被手动拖过, app.agent-chat.js 会给它打 data-user-placed="1" 并写 left/top。
     * 这里认这个标记 → 完全不插手, 用户的位置说了算。自动对齐只服务"从未拖过"的默认态。 */
    if (fab.getAttribute("data-user-placed") === "1") return;
    // W1735 — Jing「AI 助理跑到上面去了, 放回右下角高于 Dock」根因: 下面按 #watch-subtitle 底边对齐,
    //   只有 watch/影院真正打开时字幕才在底部那一行; 着陆页/大厅字幕元素飘在屏幕中部, 对齐它会把 FAB
    //   顶到中间。改: 仅 cssos-watch-open 时才对齐字幕; 否则清掉内联 bottom → 回落 CSS 默认(Dock 上方)。
    if (!document.documentElement.classList.contains("cssos-watch-open")) {
      rp(fab, "bottom");
      return;
    }
    // CSSOS_WAVE_1263 — Jing: AI 助理要和字幕/多语言【同一行】(左中右)。原来只 App 实测对齐, 桌面用 CSS
    //   默认 bottom → 飘在别处不贴那一行。改: App+桌面【都】实测字幕行竖直中心, 把 FAB 中心对齐过去 = 同一行。
    /* CSSOS_W2481 20261213 — 锚从 #watch-subtitle 换成 #cssos-watch-priceline。
     *
     * 必须一起改, 不是顺手: 字幕 W2481 移出价格行、上移了一行, 而 AI 助理是按
     * 【字幕底边】定位的 —— 不换锚, AI 助理就跟着字幕一起往上跑, 正好把 W1735
     * 「AI 助理跑到上面去了, 放回右下角高于 Dock」原样复现一遍。
     * 价格行仍是底部那一行、仍有 min-height 42px, 锚它 = AI 助理一个像素都不动。
     * 取不到价格行才回落字幕(冷启动极早期)。 */
    var anchor = document.getElementById("cssos-watch-priceline")
              || document.getElementById("watch-subtitle");
    if (!anchor) { rp(fab, "bottom"); return; }
    var sr = anchor.getBoundingClientRect();
    if (!sr || !sr.height) { rp(fab, "bottom"); return; }
    // W1263 — 对齐那一行的【底边】(而非中心), 让 AI 和价格条/多语言贴底齐平。
    var bottomPx = Math.max(8, Math.round(window.innerHeight - sr.bottom));
    sp(fab, "bottom", bottomPx + "px", "important");
  }

  var rafPending = false;
  function schedule() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () { rafPending = false; adopt(); });
  }
  // CSSOS_WAVE_870 — Jing「多语言久不久跑到上面」根治: 暴露 schedule 给 lang-flag-pills, 它每次重渲染
  // /重建 fold 后立刻喊一声 → 同帧 adopt 把 fold 收回底部列, 不再等 2s 安全网(那 2s 窗口 = "跑上面")。
  globalThis.cssosScheduleBottomFlow = schedule;

  function start() {
    // W803 — Jing 审计: 原 300ms forever 定时器与下面的 resize+一堆 cssos 事件+MutationObserver 高度冗余。
    // 底部栈是关键布局(价格条/字幕/AI助理), 保留一个【慢安全网】即可 → 300ms→2000ms(省 85% 空转)。
    setInterval(schedule, 2000);
    window.addEventListener("resize", schedule, { passive: true });
    ["cssos:work-changed", "cssos:work-id-changed", "cssos:playlist-advance",
     "cssos:dock-toggle", "cssos:cinema-toggle", "cssos:purchase-complete",
     "cssos:open-watch-for-run", "fullscreenchange"].forEach(function (ev) {
      document.addEventListener(ev, schedule);
      window.addEventListener(ev, schedule);
    });
    var host = document.getElementById("watch-panel") || document.body;
    try {
      new MutationObserver(schedule).observe(host, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ["class", "style", "hidden"]
      });
    } catch (_e) {}
    schedule();
    // W1261c — 延迟量尺: 8s/14s 各采一次"加载后settled状态"(早期采会抓到加载中假象)。修对即删。
    setTimeout(function () { try { layoutProbe(); } catch (_e) {} }, 8000);
    setTimeout(function () { try { layoutProbe(); } catch (_e) {} }, 14000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else { start(); }
  globalThis.cssosRelayoutBottomStack = schedule;   // 兼容旧调用名
})();
