/* CSSOS_WAVE_561/566 20260531 — Jing「多语言/声线胶囊 = 国旗 + 凹凸镶嵌; 折叠成🌐多语言, hover 展开轨道」。
 * 语言按钮真实结构: #watch-language-pill > button[data-lang][data-take], 激活态 class=.active。
 * 折叠态(默认)只显一颗合成的【🌐 多语言】引导胶囊; hover(桌面)/.is-open(轻触)展开整条语言胶囊轨道。
 * 附加式: 不改 mv-language-pill 构建器; 只注入样式 + 前置国旗 + 折叠交互。胶囊宪法: min-width=高度×3。 */
(function () {
  "use strict";
  if (globalThis.__cssosLangFlagWired) return;
  globalThis.__cssosLangFlagWired = true;

  var FLAG = {
    en: "🇬🇧", english: "🇬🇧", "英": "🇬🇧",
    zh: "🇨🇳", cn: "🇨🇳", "中": "🇨🇳", chinese: "🇨🇳",
    ja: "🇯🇵", jp: "🇯🇵", "日": "🇯🇵", japanese: "🇯🇵",
    ko: "🇰🇷", kr: "🇰🇷", "한": "🇰🇷", "韩": "🇰🇷", korean: "🇰🇷",
    fr: "🇫🇷", "法": "🇫🇷", french: "🇫🇷",
    de: "🇩🇪", "德": "🇩🇪", german: "🇩🇪",
    es: "🇪🇸", "西": "🇪🇸", spanish: "🇪🇸",
    it: "🇮🇹", "意": "🇮🇹", italian: "🇮🇹",
    ru: "🇷🇺", "俄": "🇷🇺", russian: "🇷🇺",
    pt: "🇵🇹", "葡": "🇵🇹", portuguese: "🇵🇹",
    ar: "🇸🇦", "阿": "🇸🇦", arabic: "🇸🇦",
    hi: "🇮🇳", "印": "🇮🇳", hindi: "🇮🇳",
    el: "🇬🇷", "希": "🇬🇷", greek: "🇬🇷",
    la: "🏛", latin: "🏛", "拉": "🏛",
    peo: "🏺", fa: "🇮🇷", sa: "🕉", bo: "☸", ur: "🇵🇰",
    vi: "🇻🇳", is: "🇮🇸", sv: "🇸🇪", sw: "🇰🇪", tr: "🇹🇷", he: "🇮🇱"
  };

  // CSSOS_WAVE_567 — 语言完整单词(用本语言自称, 正好让胶囊较宽、符合宽=高×3)。
  var NAME = {
    en: "English", zh: "中文", ja: "日本語", ko: "한국어", fr: "Français",
    de: "Deutsch", es: "Español", it: "Italiano", ru: "Русский", pt: "Português",
    ar: "العربية", hi: "हिन्दी", el: "Ελληνικά", la: "Latina",
    peo: "𐎠𐎭", fa: "فارسی", sa: "संस्कृत", bo: "བོད", ur: "اردو",
    vi: "Tiếng Việt", is: "Íslenska", sv: "Svenska", sw: "Kiswahili", tr: "Türkçe", he: "עברית"
  };
  function nameFor(code) {
    var s = String(code || "").trim().toLowerCase().replace(/[0-9０-９]+$/, "").trim();
    return NAME[s] || NAME[s.slice(0, 2)] || NAME[s.slice(0, 1)] || code;
  }

  // CSSOS_WAVE_587 — 声线 glyph + 双语名(与 app.add-voice-modal.js 的 VOICES 对齐; auto=原声)。
  var VOICE_GLYPH = {
    auto: "🎙", feminine: "👩", masculine: "👨", childlike: "🧒", duet: "👫",
    androgynous: "🧑", polyphonic_choir: "🎶", raspy: "🔥", operatic: "🎭",
    whisper: "🌬", robotic: "🤖",
    orig: "🕰", // CSSOS_WAVE_2114 — 覆盖事故前的旧版音乐(从烧录备份找回)
    jing: "🎙", // CSSOS_WAVE_587 — 创始人声线(RVC 真人声纹)
    jing_tenor: "🎤" // Jing 男高音版(同声纹 + 升调)
  };
  var VOICE_NAME_EN = {
    auto: "Original", feminine: "Feminine", masculine: "Masculine", childlike: "Childlike",
    duet: "Duet", androgynous: "Androgynous", polyphonic_choir: "Choir", raspy: "Raspy",
    operatic: "Operatic", whisper: "Whisper", robotic: "Robotic",
    orig: "Earlier version",
    jing: "Jing's Voice", jing_tenor: "Jing (Tenor)"
  };
  var VOICE_NAME_ZH = {
    auto: "原声", feminine: "女声", masculine: "男声", childlike: "童声", duet: "二重唱",
    androgynous: "中性声", polyphonic_choir: "合唱", raspy: "沙哑", operatic: "美声",
    whisper: "气声", robotic: "电子声",
    orig: "旧版",
    jing: "Jing 声线", jing_tenor: "Jing 男高音"
  };
  function voiceGlyph(v) { return VOICE_GLYPH[String(v || "auto").toLowerCase()] || "🎤"; }
  function voiceName(v) {
    var k = String(v || "auto").toLowerCase();
    var zh = String(document.documentElement.lang || navigator.language || "").toLowerCase().indexOf("zh") === 0;
    return (zh ? VOICE_NAME_ZH[k] : VOICE_NAME_EN[k]) || k;
  }
  function curMode() {
    var m = globalThis.__cssosLangPillMode;
    /* CSSOS_WAVE_1880 (Jing:「请给多语言胶囊/多声线胶囊加上多画面胶囊」) —— 第三态 visual。 */
    return (m === "voice") ? "voice" : (m === "visual") ? "visual" : "lang";
  }

  function flagFor(txt) {
    var s = String(txt || "").trim().toLowerCase();
    var base = s.replace(/[0-9０-９]+$/, "").trim();
    if (FLAG[base]) return FLAG[base];
    var two = base.slice(0, 2);
    if (FLAG[two]) return FLAG[two];
    var one = base.slice(0, 1);
    if (FLAG[one]) return FLAG[one];
    return "🌐";
  }

  // W1768 — 导出给市场语言筛选条(app.market-commerce.js)复用同一份 code/name→国旗映射,
  //   避免各处重造 FLAG 表; 未命中回退 🌐(正好用作「全部」的全球图标)。
  try { globalThis.cssosLangFlag = flagFor; } catch (_eFlagExport) {}

  function foldedLabel() {
    try {
      if (typeof globalThis.loginCopy === "function") return globalThis.loginCopy("Languages", "多语言");
      var l = String(document.documentElement.lang || navigator.language || "").toLowerCase();
      return l.indexOf("zh") === 0 ? "多语言" : "Languages";
    } catch (_e) { return "Languages"; }
  }

  function injectStyle() {
    if (document.getElementById("cssos-lang-flag-style")) return;
    var st = document.createElement("style");
    st.id = "cssos-lang-flag-style";
    st.textContent = [
      // CSSOS_WAVE_587 — 单行布局: [模式胶囊 🌐多语言 | 🎤多声线] + [一条 cell 轨道]。
      // 不再折叠成单颗; 两个模式胶囊常显, 点谁就只显谁那一类 cell(lang/voice)。
      // CSSOS_WAVE_587 — z-index 抬到 40 + pointer-events:auto: 之前两颗模式胶囊很难点(被字幕/Dock 等层盖住或层级不够)。
      // CSSOS_WAVE_862 — 不再自绝对定位: 由 app.watch-bottom-stack.js 收编为底部 flex 列子元素(单一 owner),
      // 浏览器原生排在价格条上方一行, 永不与价格条/AI助理打架。这里只留视觉/命中属性。
      "#cssos-lang-fold{z-index:40;align-items:center;max-width:92vw;pointer-events:auto;}",
      // CSSOS_WAVE_884/923 — 只有【收进底部栈】后才显示; 否则(还浮在 DOM 出生点/中段)一律藏起, 杜绝"跑中央"。
      // W923 真凶: 旧版用 visibility:hidden, 但子元素(.cssos-mode-cap 等)自带 visibility/pointer 规则会
      // 【覆盖父级 visibility】→ 父藏子显 = 胶囊照样飘在中央。改用 display:none(子元素无法覆盖, 整棵子树消失),
      // 仅当 fold 真在 #cssos-watch-bottomflow 里才 display:inline-flex 显示 → 永不在中段闪现/常驻。
      "#cssos-lang-fold{display:none;}",
      "#cssos-watch-bottomflow #cssos-lang-fold{display:inline-flex;}",
      "#cssos-lang-fold .cssos-mode-cap,#cssos-lang-fold #watch-language-pill,#cssos-lang-fold #watch-language-pill>button{pointer-events:auto !important;}",
      // CSSOS_WAVE_587 — 难点击根因: 宪法凹凸咬合用【负margin+透明遮罩】让相邻胶囊盒子伸进激活胶囊 20px,
      // 那块透明咬口仍然捕获点击 → 偷走激活/模式胶囊边缘的点击。把它们的 z 抬高于相邻咬口, 点击就落自己身上。
      "#cssos-lang-fold #watch-language-pill>button{position:relative;z-index:1;}",
      "#cssos-lang-fold .cssos-mode-cap{z-index:3 !important;}",
      "#cssos-lang-fold #watch-language-pill>button.active{z-index:5 !important;}",
      // CSSOS_WAVE_587d — Jing「只要一条轨道」: 两颗模式胶囊 + cell 全在【同一条】pill-bar(#watch-language-pill)里,
      // 一条连续凹凸镶嵌轨: [🌐多语言·N][🎤多声线·N][cell…]。模式胶囊(.cssos-mode-cap)常显, cell 折叠时隐藏。
      "#watch-language-pill .cssos-mode-cap .cssos-mode-ico{font-size:0.95em;line-height:1;}",
      "#watch-language-pill .cssos-mode-cap .cssos-mode-n{opacity:0.7;font-weight:700;margin-left:2px;}",
      // 折叠/展开: data-expanded 决定显哪类 cell; 模式胶囊永不隐藏(它们不是 .cssos-cell)。
      //  · none → 只剩两颗模式胶囊。 · lang → 接着展开语言 cell。 · voice → 接着展开声线 cell。
      //  · 选了 cell → 收回 none。未选不收。太多横滑。
      // CSSOS_WAVE_587h — 默认收起【只要不是明确 lang/voice 展开就收】: 覆盖 data-expanded=none/缺失/任何非展开值,
      // 防止渲染时机里属性未设 → cell 全露(语言声线混一起)。只有 lang/voice 才放对应 cell 出来。
      // CSSOS_WAVE_678 胶囊宪法 v2 — 门控直接挂 bar 本身(不依赖 #cssos-lang-fold 祖先): 之前选择器要求
      // bar 在 fold 里, render 重建后若没包进 fold → 门控全失效 → 语言/声线 cell 混显 + 两个 guide 全露。
      // 现在每个胶囊头各管各轨: [data-expanded=lang]→只显语言 cell, [voice]→只显声线 cell, 折叠→只剩模式胶囊。
      /* W1880 — 门控从两态扩到三态(lang / voice / visual)。每一条都要显式列出第三态,
       * 漏掉任何一条就会出现"画面 cell 混进语言轨"这类串显。 */
      /* CSSOS_WAVE_2105 20260914 — Jing:「请开始在播放器里显示 ♪1/♪2 切换胶囊。」
       * 第四个模式 take 并进【同一条轨】, 而不是把 W437 删掉的那颗旧 #watch-take-toggle 搬回来 ——
       * 它当初被删正是因为固定在 top:12px right:12px, 在影院模式下和退出按钮打架(Jing 图2/图3 拍到的遮挡)。
       * 并进统一轨既满足「恢复 ♪1/♪2」, 又不会再撞, 也符合胶囊宪法(所有切换器都是 pill-bar)。 */
      "#watch-language-pill:not([data-expanded=\"lang\"]):not([data-expanded=\"voice\"]):not([data-expanded=\"visual\"]):not([data-expanded=\"take\"]) .cssos-cell{display:none !important;}",
      "#watch-language-pill[data-expanded=\"lang\"]   .cssos-cell-take,",
      "#watch-language-pill[data-expanded=\"voice\"]  .cssos-cell-take,",
      "#watch-language-pill[data-expanded=\"visual\"] .cssos-cell-take{display:none !important;}",
      "#watch-language-pill[data-expanded=\"take\"] .cssos-cell-lang,",
      "#watch-language-pill[data-expanded=\"take\"] .cssos-cell-voice,",
      "#watch-language-pill[data-expanded=\"take\"] .cssos-cell-visual,",
      "#watch-language-pill[data-expanded=\"take\"] .cssos-lang-guide,",
      "#watch-language-pill[data-expanded=\"take\"] .cssos-voice-guide,",
      "#watch-language-pill[data-expanded=\"lang\"]   .cssos-take-guide,",
      "#watch-language-pill[data-expanded=\"voice\"]  .cssos-take-guide,",
      "#watch-language-pill[data-expanded=\"visual\"] .cssos-take-guide{display:none !important;}",
      "#watch-language-pill[data-expanded=\"take\"] .cssos-visual-guide,",
      "#watch-language-pill[data-expanded=\"take\"] .cssos-want-guide{display:none !important;}",
      "#watch-language-pill[data-expanded=\"lang\"]  .cssos-cell-voice,",
      "#watch-language-pill[data-expanded=\"lang\"]  .cssos-cell-visual,",
      "#watch-language-pill[data-expanded=\"lang\"]  .cssos-visual-guide,",
      "#watch-language-pill[data-expanded=\"lang\"]  .cssos-voice-guide{display:none !important;}",
      "#watch-language-pill[data-expanded=\"voice\"] .cssos-cell-lang,",
      "#watch-language-pill[data-expanded=\"voice\"] .cssos-cell-visual,",
      "#watch-language-pill[data-expanded=\"voice\"] .cssos-visual-guide,",
      "#watch-language-pill[data-expanded=\"voice\"] .cssos-lang-guide{display:none !important;}",
      "#watch-language-pill[data-expanded=\"visual\"] .cssos-cell-lang,",
      "#watch-language-pill[data-expanded=\"visual\"] .cssos-cell-voice,",
      "#watch-language-pill[data-expanded=\"visual\"] .cssos-lang-guide,",
      "#watch-language-pill[data-expanded=\"visual\"] .cssos-voice-guide,",
      "#watch-language-pill[data-expanded=\"visual\"] .cssos-want-guide{display:none !important;}",
      /* CSSOS_WAVE_1883 (Jing:「多画面胶囊轨道最后的新建胶囊根本没有动作, 根本打不开」)
       * —— 上一行把非作者的 want-guide 在画面模式下也藏了, 而画面模式【自己那颗从没做过】,
       * 结果画面轨道末尾空空如也。这里给它补上, 并保证它只在画面模式出现。 */
      "#watch-language-pill:not([data-expanded=\"visual\"]) .cssos-visual-guide{display:none !important;}",
      // 非作者的统一 guide(cssos-want-guide, 不带 lang/voice 类)在任一展开模式都显一颗(去重双 Want an MV)。
      "#watch-language-pill:not([data-expanded=\"lang\"]):not([data-expanded=\"voice\"]) .cssos-want-guide{display:none !important;}",
      "#watch-language-pill .cssos-cell-visual .cssos-vspec{opacity:0.72;font-weight:700;margin-left:3px;font-size:0.86em;}",
      /* CSSOS_WAVE_2185 20260925 — take 格子的附加位也要间距, 而且要【更宽】。
       * Jing:「没有空格的话, 会让人误会成第 6 首歌 5:04 以为是 65:04」——
       * 版本号和时长都是数字, 贴在一起会被读成一个数, 这不是美观问题, 是【读错】。
       * 上面那条只写给 .cssos-cell-visual, take 格子吃不到, 所以渲染成 "♪65:04"。
       * 给 6px(visual 那边是 3px, 但它前面还有个 "·" 分隔; take 这边没有, 要靠间距本身)。 */
      "#watch-language-pill .cssos-cell-take .cssos-vspec{opacity:0.78;font-weight:600;margin-left:5px;font-size:0.86em;}",
      /* CSSOS_WAVE_2189 20260925 — Jing:「♪ 和版本号之间不要有空格」。
       * 那 5px 来自 .lang-name 的 margin-left —— 它是给【旗帜 + 语言名】准备的
       * (🇯🇵 日本語 中间本来就该有气口)。♪ 和数字是一个整体("♪2"), 不该被拆开。
       * 只收 take 格子这一处, 语言/声线/画面格子的间距一个字不动。 */
      "#watch-language-pill .cssos-cell-take .lang-name{margin-left:0 !important;}",
      // cell 紧接着模式胶囊向右展开(transform-origin 左 = 从🎤胶囊处长出); 仅 transform/opacity(合规)。
      "#watch-language-pill{transform-origin:left center;}",
      "#cssos-lang-fold[data-expanded=\"lang\"] #watch-language-pill,",
      "#cssos-lang-fold[data-expanded=\"visual\"] #watch-language-pill,",
      "#cssos-lang-fold[data-expanded=\"voice\"] #watch-language-pill{animation:cssosExpandTrack .24s cubic-bezier(.2,.7,.2,1);}",
      "@keyframes cssosExpandTrack{from{transform:scaleX(.55);opacity:0.2}to{transform:scaleX(1);opacity:1}}",
      // CSSOS_WAVE_571 — 不要覆盖宪法 button 的 width/min-width! 宪法用 width:calc(100%+20px) 做左右咬合,
      // 我之前的 min-width:90px !important 把它压死 → 左侧凹口算不出来(只有右侧对)。这里【只】补图标排版。
      "#watch-language-pill > button .lang-flag{font-size:0.95em;line-height:1;}",
      // CSSOS_WAVE_579 — Jing「没凹就是子弹」根治: 上一版我加 grid-auto-columns:max-content 覆盖了宪法的
      // 列定义 minmax(max-content,1fr) → 宪法凹凸咬合的列数学(width:calc(100%+20px)+负margin)崩了 → 变子弹。
      // 【绝不覆盖宪法 grid 列】。宪法 minmax 下限本就是 max-content, 完整单词不会被压; 只需容器可横滑 + 文字不省略。
      // CSSOS_WAVE_587j — Jing「胶囊撑满轨道, 别空一截; Want an MV 别被截断」:
      //  · 轨道高度=胶囊高度(40px)+ 子胶囊撑满(height:100%, 居中), 消除宪法 42px 容器底部的空缝。
      //  · max-width 放宽到 min(96vw,980px), 桌面端 6 颗满文字胶囊放得下不被圆角裁切; 窄屏仍可横滑。
      // CSSOS_WAVE_1262c — Jing「左中右是 flex 一行, 不该有绝对定位; max-width:96vw≈397px 才是'太长压右轨'真根」。
      //   改根: App(窄屏)封顶 = 视口宽 - 84px(给右轨≈60+左10+余量), 自动清右轨; 桌面保持 980。纯 CSS, 无绝对、无强制。
      "#watch-language-pill{overflow-x:auto !important;max-width:min(calc(100vw - 84px),980px) !important;height:40px !important;min-height:40px !important;align-items:center !important;scrollbar-width:none;}",
      // CSSOS_WAVE_678j — Jing「别平均胶囊长度, 要自适应」: 宪法列是 minmax(max-content,1fr), 那个 1fr 在轨道比
      // 内容宽时把每颗等分拉成平均宽 → 长文案(Want an MV like this)分不到够宽被截断。语言条单独改 max-content
      //(每颗按内容自适应)+ 左对齐。凹咬靠固定 +20px 重叠, 与基础宽无关, 不受影响。仅覆盖本条, 不动全局宪法。
      "#watch-language-pill{grid-auto-columns:max-content !important;justify-content:start !important;}",
      // CSSOS_WAVE_678o — 兜底防截断: width:calc(100%+20) 在 max-content 网格里会列宽↔width 循环、某些内容下解析偏小
      // → 截断(声线维度 Want an MV li)。给所有凹咬/合并/cell 加 min-width:max-content(地板=内容宽), 永不截断。
      "#watch-language-pill > button.cssos-cell,#watch-language-pill > button.cssos-mode-cap{min-width:max-content !important;}",
      // CSSOS_WAVE_678q — 引导胶囊(Want an MV / 加语言 / 加声线)【退出凹咬宽度】: cc-left 的 width:calc(100%+20px)
      // 在 WebKit 网格里 100% 循环引用解析偏小 → guide 被压窄(既截断、点击区又变小=像点不动)。强制 width:auto
      //+min-width:max-content+无mask+margin归零 → 纯自适应整颗, 永远完整 + 全可点。(guide 不需要凹咬嵌套。)
      "#watch-language-pill > button.cssos-want-guide,#watch-language-pill > button.cssos-lang-guide,#watch-language-pill > button.cssos-visual-guide,#watch-language-pill > button.cssos-voice-guide{",
      "width:auto !important;min-width:max-content !important;margin-left:0 !important;margin-right:0 !important;",
      "-webkit-mask-image:none !important;mask-image:none !important;border-radius:999px !important;}",
      // CSSOS_WAVE_758 — Jing「Want an MV 胶囊总不凹向左边」: 给引导胶囊补【左凹咬】, 但避开 W678q 截断陷阱
      // (那是 width:calc(100%+20px) 在 max-content 网格里循环解析偏小所致)→ 改用【负 margin + 左 mask +
      // 保 max-content/width:auto】: 既凹向左邻、又不截断不缩点击区。仅 Want an MV(want-guide), 加/语言加/声线
      // 引导仍保持实心(它们常在轨道末尾不需要嵌)。
      "#watch-language-pill > button.cssos-want-guide{",
      "margin-left:-20px !important;padding-left:38px !important;width:auto !important;min-width:max-content !important;",
      "border-radius:0 999px 999px 0 !important;z-index:0 !important;",
      "-webkit-mask-image:radial-gradient(circle 20px at 20px 50%,transparent 19.5px,#000 20px) !important;",
      "mask-image:radial-gradient(circle 20px at 20px 50%,transparent 19.5px,#000 20px) !important;}",
      "#watch-language-pill > button{height:40px !important;min-height:40px !important;max-height:40px !important;align-self:center !important;}",
      "#watch-language-pill::-webkit-scrollbar{display:none;}",
      /* CSSOS_WAVE_2193 20260925 — Jing:「手动移动胶囊靠近轨道两头的时候, 自动吸附到两边,
       * 即显示完整的胶囊, 而不是只显示一半。」
       *
       * 用浏览器原生 scroll-snap, 不自己写惯性/吸附逻辑 —— 自己写必然和触控板/触屏的
       * 原生惯性打架(那是"谁最后写谁赢"的又一种)。
       * proximity 而不是 mandatory: 只在【停在吸附点附近】时才吸, 中途滑动不粘手,
       * 正对应 Jing 说的「靠近两头的时候」。
       * align:start —— 每个胶囊都是吸附点, 于是左端永远是一个完整胶囊的起点;
       * 滑到尽头时浏览器自己钳到 scrollWidth, 右端那个也就整个露出来。 */
      "#watch-language-pill{scroll-snap-type:x proximity;scroll-behavior:smooth;}",
      "#watch-language-pill>button{scroll-snap-align:start;}",
      // CSSOS_WAVE_587f — 根因: 全局 @media(pointer:coarse){.lang-name{display:none}} 在【触屏=App】上把所有
      // .lang-name 隐藏 → 胶囊只剩国旗/图标(中文「日本語」「多语言」都没了)。这里强制语言轨内的 .lang-name 常显。
      // CSSOS_WAVE_587g — 根因有二: 全局 .lang-name 基样式是【opacity:0 + translateY】(只在 .lang-card:hover 才显),
      // 且触屏 media query 还 display:none。我的胶囊复用了 .lang-name → 文字一直透明/隐藏。这里全部强制可见。
      "#watch-language-pill .lang-name{display:inline-flex !important;align-items:center !important;margin-left:5px !important;opacity:1 !important;transform:none !important;overflow:visible !important;text-overflow:clip !important;}",
      // CSSOS_WAVE_678p — 二维交叉计数小标(N🎤 / N🌐): 略小、半透明、左留间距, 不抢主名字。
      "#watch-language-pill .cssos-xcount{display:inline-flex !important;align-items:center !important;margin-left:7px !important;font-size:0.82em !important;opacity:0.78 !important;font-weight:600 !important;white-space:nowrap !important;}",
      // CSSOS_WAVE_574 — 不依赖 :has 的【左凹】(JS 给激活左侧的胶囊打 .cssos-laft)。镜像宪法左凹规则,
      // 让左侧胶囊也凹向激活(右边缘咬出弧口), 与右侧 .active~ 对称。",
      "#watch-language-pill > button.cssos-laft{",
      "border-radius:999px 0 0 999px !important;margin-right:-20px !important;width:calc(100% + 20px) !important;",
      "padding-right:36px !important;z-index:0 !important;",
      "-webkit-mask-image:radial-gradient(circle 20px at 100% 50%,transparent 19.5px,#000 20px) !important;",
      "mask-image:radial-gradient(circle 20px at 100% 50%,transparent 19.5px,#000 20px) !important;}",
      // CSSOS_WAVE_675 — Jing「多语言/多声线胶囊很难点击」: 两颗【模式胶囊】退出负margin/透明mask 凹咬
      //(那块透明咬口一直偷点击), 给足实心点击区 + 抬到最高层, 点击稳稳落自己身上。cell 轨仍保留凹咬美学。
      "#watch-language-pill .cssos-mode-cap{margin:0 6px 0 0 !important;width:auto !important;min-width:max-content !important;",
      "padding:0 18px !important;height:40px !important;display:inline-flex !important;align-items:center !important;",
      "justify-content:center !important;cursor:pointer !important;position:relative !important;z-index:8 !important;",
      "-webkit-mask-image:none !important;mask-image:none !important;border-radius:999px !important;}",
      "#watch-language-pill .cssos-mode-cap.cssos-laft{margin-right:6px !important;width:auto !important;padding-right:18px !important;}",
      "#watch-language-pill .cssos-mode-cap *{pointer-events:none !important;}",  // 子元素不拦点击, 全落按钮
      // CSSOS_WAVE_678c 胶囊宪法 v2 ── 统一凹咬模型(paintConcave 全权控制本条, 全局凹凸已跳过本 bar)──
      // 头胶囊按需显隐(非作者单选轴)。
      "#watch-language-pill .cssos-mode-cap.cssos-cap-hidden{display:none !important;}",
      // cc-right: 右边缘碗口, 实体向右延伸 20px 嵌进右邻(= 旧 pill-laft 网格配方: width:calc(100%+20)+负margin)。
      // 【网格布局里, 单负 margin 不产生重叠, 必须配 width:calc 让胶囊实体延伸, 碗口才能咬住邻居】(图: 没咬紧的真凶)。
      "#watch-language-pill > button.cssos-cc-right{border-radius:999px 0 0 999px !important;width:calc(100% + 20px) !important;margin-right:-20px !important;margin-left:0 !important;padding-right:46px !important;border-left:1px solid rgba(0,245,160,0.30) !important;",
      "-webkit-mask-image:radial-gradient(circle 20px at 100% 50%,transparent 19.5px,#000 20px) !important;mask-image:radial-gradient(circle 20px at 100% 50%,transparent 19.5px,#000 20px) !important;}",
      // cc-left: 左边缘碗口, 实体向左延伸 20px 嵌进左邻(镜像)。padding-left 必须 >碗口半径(20) + 重叠(20), 否则图标落进碗口透明区被吃(图)。
      "#watch-language-pill > button.cssos-cc-left{border-radius:0 999px 999px 0 !important;width:calc(100% + 20px) !important;margin-left:-20px !important;margin-right:0 !important;padding-left:46px !important;border-right:1px solid rgba(0,245,160,0.30) !important;",
      "-webkit-mask-image:radial-gradient(circle 20px at 0 50%,transparent 19.5px,#000 20px) !important;mask-image:radial-gradient(circle 20px at 0 50%,transparent 19.5px,#000 20px) !important;}",
      // cc-solid: 被抱者(被两激活夹住的未激活头)= 实心满圆角无碗口, margin 清零让邻居咬到底。
      "#watch-language-pill > button.cssos-cc-solid{-webkit-mask-image:none !important;mask-image:none !important;border-radius:999px !important;margin:0 !important;}",
      // cc-merge-*: 相邻激活合成【一条连续激活胶囊】—— 内侧削平紧贴, 外侧圆角, 无碗口无分隔, 图标自然分隔。
      // 真凶: 宪法激活态有 border-left+border-right 各1px → 两激活相接处=两条内侧边框叠成分隔线。
      // 合并组只保留【外侧】边框, 删【内侧】边框 → 连成一条无缝激活胶囊。
      // 内侧内边距收紧到 6px(像话筒那样近), 让合体的图标不隔太远; 外侧保持 16px。
      "#watch-language-pill > button.cssos-cc-merge-l{-webkit-mask-image:none !important;mask-image:none !important;border-radius:999px 0 0 999px !important;margin:0 !important;border-right:0 !important;padding-left:16px !important;padding-right:6px !important;}",
      "#watch-language-pill > button.cssos-cc-merge-m{-webkit-mask-image:none !important;mask-image:none !important;border-radius:0 !important;margin:0 !important;border-left:0 !important;border-right:0 !important;padding-left:6px !important;padding-right:6px !important;}",
      "#watch-language-pill > button.cssos-cc-merge-r{-webkit-mask-image:none !important;mask-image:none !important;border-radius:0 999px 999px 0 !important;margin:0 !important;border-left:0 !important;padding-left:6px !important;padding-right:16px !important;}",
      // CSSOS_WAVE_866 — Jing「App 端应是【设置/多声线两个未激活胶囊凹咬包住激活的多语言】, 之前好好的,
      // 是搬 loop 胶囊那波动了无关代码弄坏的」。根治: 【彻底删掉】W697/W865 的 @media(pointer:coarse) 触屏
      // 改写块。那块把 cc-right/cc-left/cc-solid 等的凹咬(width:calc(100%+20)+负margin+mask 碗口)在触屏上
      // 抹平 → App 失去凹凸咬合。现在 App 与桌面【同走 paintConcave 的真凹咬】: ⚙(cc-right 右咬)+ 🎤多声线
      // (cc-left/right 咬向中心)双双凹抱激活的 🌐多语言。W697 当年怕"透明碗口在触屏偷相邻点击"——但这三颗是
      // 大胶囊、点中心即可, 偷点只在密集 cell 轨才明显; 视觉正确优先, 恢复原貌。
      ""
    ].join("");
    (document.head || document.documentElement).appendChild(st);
  }

  // 作者本人判定 + workId 解析(多处复用)。
  function resolveOwn() {
    var isOwn = false, wid = "";
    try {
      var w = (typeof globalThis.cssosCurrentWork === "function") ? globalThis.cssosCurrentWork() : null;
      if (w) { isOwn = !!w.is_own; wid = w.id || w.work_id || ""; }
    } catch (_e) {}
    if (!isOwn || !wid) {
      try {
        var ps = (typeof globalThis.cssosMvPipelinePanelState === "function") ? globalThis.cssosMvPipelinePanelState() : null;
        if (ps) { isOwn = isOwn || !!(ps.is_own || (ps.work && ps.work.is_own)); wid = wid || (ps.workId ? String(ps.workId).split("|")[0] : ""); }
      } catch (_e2) {}
    }
    return { isOwn: isOwn, wid: wid };
  }

  // CSSOS_WAVE_587c — 折叠/展开状态: 'none'(只两颗胶囊) | 'lang' | 'voice'。默认折叠。
  var _expanded = "none";

  // CSSOS_WAVE_587d — 两颗模式胶囊塞进【同一条】轨道(#watch-language-pill)的最前面, 与 cell 同属一条 pill-bar。
  // render() 每次会清空 bar → 这里在 enhance 中保证它们作为前两颗常驻(没有就 prepend)。
  function ensureModeSwitch(fold, bar) {
    if (bar.querySelector(".cssos-mode-cap")) return; // 已在
    var caps = [];
    /* W1880 — 逆序 prepend, 最终顺序 = 多语言 | 多声线 | 多画面。 */
    ["take", "visual", "voice", "lang"].forEach(function (mode) { // prepend 逆序 → 最终顺序 lang, voice, visual, take
      var b = document.createElement("button");
      b.type = "button";
      b.className = "cssos-mode-cap";
      b.dataset.mode = mode;
      b.setAttribute("data-pill-key", "m-" + mode);
      b.innerHTML = '<span class="cssos-mode-ico"></span><span class="lang-name"></span><span class="cssos-mode-n"></span>';
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        // 点同一个已展开的模式 → 收回折叠; 否则激活该模式并展开它的轨道。
        if (curMode() === mode && _expanded === mode) { _expanded = "none"; }
        else { globalThis.__cssosLangPillMode = mode; _expanded = mode; }
        applyState(fold);
        paintModeSwitch(bar);
      }, false);
      bar.insertBefore(b, bar.firstChild);
      caps.push(b);
    });
    return caps;
  }
  // data-mode = 激活高亮的模式; data-expanded = 当前展开的轨道('none' 为折叠)。
  function applyState(fold) {
    fold.setAttribute("data-mode", curMode());
    fold.setAttribute("data-expanded", _expanded);
    // CSSOS_WAVE_678 — 门控同时挂到 bar 本身(选择器 #watch-language-pill[data-expanded]),
    // 即便某次渲染 bar 没被包进 #cssos-lang-fold, 门控仍生效 → 永不混显。
    var bar = (fold.querySelector && fold.querySelector("#watch-language-pill")) || document.getElementById("watch-language-pill");
    if (bar) { bar.setAttribute("data-mode", curMode()); bar.setAttribute("data-expanded", _expanded); paintConcave(bar); }
    // CSSOS_WAVE_884 — Jing「多语言总是跑那么远(屏幕中段)」根治: W870 只 schedule(异步 rAF)且依赖 adopt
    // 的判断, 实测没收进去 → fold 停在 DOM 出生点(中段)。这里【同步直接】把 fold 塞进 #cssos-watch-bottomflow,
    // 绕开 adopt 所有守卫, 每次渲染都保证它在底部栈里(adopt 之后再校正顺序)。bottomflow 还没建出来时,
    // fold 由 CSS(visibility:hidden, 仅 bottomflow 内才显)藏住, 绝不在中段闪现。
    try {
      // CSSOS_WAVE_1127 — Jing「多语言整合进字幕行后闪烁+点不动」根治: 两个 owner 抢 fold 的父 ——
      //   bottom-stack(W1122)把它放进 #cssos-watch-priceline(与字幕同一行), 而这里原把它放进
      //   #cssos-watch-bottomflow(独立行)→ 来回搬=闪+点击handler失效。统一【优先放进 priceline】,
      //   两边目标一致, 不再来回搬。priceline 在 bottomflow 内, CSS 显示门(bottomflow 后代)仍成立。
      // CSSOS_WAVE_1260 — Jing「App: 多语言独立成行(字幕上方·居左)」。App 端目标=bottomflow(独立行),
      //   桌面端=priceline(与字幕同一行·中列)。两边与 app.watch-bottom-stack.js 的收编目标一致, 不来回搬。
      var _isAppLF = false;
      try { _isAppLF = document.documentElement.classList.contains("cssos-app") || (window.innerWidth || 9999) < 640; } catch (_e) {}
      var _tgt = _isAppLF
        ? document.getElementById("cssos-watch-bottomflow")
        : (document.getElementById("cssos-watch-priceline") || document.getElementById("cssos-watch-bottomflow"));
      if (_tgt && fold.parentNode !== _tgt) _tgt.appendChild(fold);
      if (typeof globalThis.cssosScheduleBottomFlow === "function") globalThis.cssosScheduleBottomFlow();
      // CSSOS_WAVE_1264 撤销(Jing: 别复杂化, 现状可接受) — 原"折叠态滚到多语言cap隐藏⚙✎"已移除。
    } catch (_e) {}
  }
  function paintModeSwitch(bar) {
    var caps = bar.querySelectorAll(".cssos-mode-cap");
    if (!caps.length) return;
    var zh = String(document.documentElement.lang || navigator.language || "").toLowerCase().indexOf("zh") === 0;
    // CSSOS_WAVE_587 — 双向计数: 🌐=当前声线有几种语言(bar.dataset.nLang); 🎤=当前语言有几种声线(nVoice)。
    // render() 已算好写进 dataset; 拿不到才回落到 DOM cell 计数。
    /* W2088 — 计数回退必须【排除那三颗「➕」引导】。引导为了跟着模式 show/hide 也带
     * .cssos-cell-lang/-voice/-visual, 直接 querySelectorAll 会把它算成一个版本 →
     * 只有一个原始版本时头上会错标「· 2」。 */
    function nCells(cls) {
      return bar.querySelectorAll("button." + cls + ":not(.cssos-lang-guide):not(.cssos-voice-guide):not(.cssos-visual-guide):not(.cssos-take-guide)").length;
    }
    var nLang = Number(bar.dataset.nLang || 0) || nCells("cssos-cell-lang");
    var nVoice = Number(bar.dataset.nVoice || 0) || nCells("cssos-cell-voice");
    [].slice.call(caps).forEach(function (b) {
      var mode = b.dataset.mode;
      var ico = b.querySelector(".cssos-mode-ico");
      var nm = b.querySelector(".lang-name");
      var nn = b.querySelector(".cssos-mode-n");
      if (mode === "lang") { ico.textContent = "🌐"; nm.textContent = zh ? "多语言" : "Languages"; nn.textContent = nLang > 1 ? ("· " + nLang) : ""; }
      /* W1880 — 多画面头。计数 = 本作品【真实可用】的画面形态数(由 app.watch-visual-pills.js
       * 写进 bar.dataset.nVisual), 不是写死的 3 —— 只有一种形态时不显数字, 与另两个头同规矩。 */
      else if (mode === "visual") {
        var nVis = Number(bar.dataset.nVisual || 0) || nCells("cssos-cell-visual");
        ico.textContent = "🎞"; nm.textContent = zh ? "多画面" : "Visuals"; nn.textContent = nVis > 1 ? ("\u2022 " + nVis) : "";
      }
      /* W2105 — ♪ 多版本头: 计数 = 当前作品这条语言轨真实拥有的 take 数(1 或 2)。
       * 由 app.mv-language-pill.js 注入 cell 后写进 bar.dataset.nTake; 拿不到就按 DOM 数。 */
      else if (mode === "take") {
        var nTake = Number(bar.dataset.nTake || 0) || nCells("cssos-cell-take");
        ico.textContent = "♪"; nm.textContent = zh ? "多版本" : "Takes"; nn.textContent = nTake > 1 ? ("\u2022 " + nTake) : "";
      }
      else { ico.textContent = "🎤"; nm.textContent = zh ? "多声线" : "Voices"; nn.textContent = nVoice > 1 ? ("· " + nVoice) : ""; }
      /* CSSOS_WAVE_2199 20260925 — 绿色(.active)与凹咬身份(activeHead)必须是【同一条规则】。
       *
       * 原来这里用 curMode(), 而它只在 lang / voice 之间取值 —— 展开 Takes 时它照样判
       * Languages 为 active, 于是轨道上显示的是 Takes 的子胶囊、绿色却在 Languages 身上。
       * 这正是 Jing 指出的逻辑不自洽。
       *
       * 上面 paintConcave 的 activeHead 已改成【展开的那个头】, 这里必须同步 ——
       * 只改一处会更怪: 凹咬把 Takes 当岛、绿色却画在 Languages 上, 两套身份互相打架。
       * 折叠态(_expanded 为空)维持原来的 curMode() 语义, 一个字不动。 */
      var _isExp = (_expanded === "lang" || _expanded === "voice"
                 || _expanded === "visual" || _expanded === "take");
      b.classList.toggle("active", _isExp ? (_expanded === mode) : (curMode() === mode));
      // CSSOS_WAVE_678f — 两个头【永远都显】: 未激活头是宪法凹咬编排的主角(咬向激活组), 不可隐藏。
      b.classList.remove("cssos-cap-hidden");
      // CSSOS_WAVE_587c — 短 title(长串原生 tooltip 浮在轨道上很乱, 见图2)。
      /* W2431b — 模式头的 title 也是每次重绘无条件写。值没变就不写, 显示完全一致。 */
      var _bt = mode === "lang" ? (zh ? "多语言" : "Languages")
        : mode === "visual" ? (zh ? "多画面" : "Visuals")
        : mode === "take" ? (zh ? "多版本(♪1/♪2)" : "Takes (♪1/♪2)") : (zh ? "多声线" : "Voices");
      if (b.title !== _bt) b.title = _bt;
    });
  }
  // CSSOS_WAVE_678c 胶囊宪法 v2 — 统一凹咬模型(本条由 paintConcave 全权控制, 全局凹凸已跳过本 bar)。
  // 规则(Jing 定): 激活 cell 永远排最前(头保持 Languages|Voices 固定序); 被两激活夹住的未激活头=实心被抱;
  // 相邻两激活=合并实心(无分隔, 靠图标); 边缘未激活凹向相邻激活; 其余未激活 cell 一律向左凹(包左邻)。
  /* CSSOS_WAVE_2193 20260925 — Jing:「让激活胶囊在左边第一个位置。」
   *
   * 做法是【滚动轨道】, 不是重排 DOM: 模式头(Settings/Fine-tune/Languages/Voices/
   * Visuals/Takes)是一组固定的导航, 把某个 ♪ 插到它们前面会把导航拆散。
   * 滚到激活胶囊贴左, 既满足「第一个位置」, 又不动任何人的位置关系。
   *
   * 减掉 margin-left 的负值: 激活胶囊常带 cc-left(margin-left:-20px, 向左咬住邻居),
   * 直接按 offsetLeft 贴边会把那 20px 咬口连同邻居的一角一起顶出屏幕 ——
   * 左端就又成了"半个胶囊"。要的是它【可见的左缘】贴轨道左缘。
   *
   * 只在【激活项或展开组真的变了】时滚一次: 每次重绘都滚会把用户手动滑到的位置
   * 一直拽回来(那正是 Jing 说的"胶囊自己跑")。 */
  /* CSSOS_WAVE_2193 20260925 — Jing:「让激活胶囊在左边第一个位置。」
   *
   * 做法是【滚动轨道】, 不是重排 DOM: 模式头(Settings/Fine-tune/Languages/Voices/
   * Visuals/Takes)是一组固定的导航, 把某个 ♪ 插到它们前面会把导航拆散。
   *
   * W2193b — 第一版只在 paintConcave 里滚一次, 实测【没生效】: 重绘那一刻胶囊条常常
   * 还在折叠态(#cssos-lang-fold display:none), 量出来的 offsetLeft/宽度全是 0,
   * 于是滚到了 0; 等用户把它展开时 sig 没变、不再重绘, 机会就永远错过了。
   * 所以改成【记一笔待办, 等量得到再滚】—— 量不到就不消费这笔待办, 由 ResizeObserver
   * 在它真正有尺寸时补上。 */
  function applyPendingPillScroll(bar) {
    try {
      var key = bar.__ccPendingKey;
      if (!key) return false;
      if (!bar.clientWidth) return false;                 // 折叠态, 量不了 → 等
      /* 目标元素【记下来】, 不要在这里重新 querySelector。
       * 实测踩过: querySelector('button.cssos-cell.active') 按 DOM 顺序抓到的是
       * 【当前语言】那个格子(🇯🇵日本語)—— 它排在 take 格子前面, 而且在 take 模式下
       * 被 CSS 藏着、宽度为 0, 于是这里永远判定"量不到"、待办永远不兑现。
       * 一条轨里同时有好几个 active(模式头/语言/声线/♪), "第一个 active"根本不是
       * 我们要滚到的那个。 */
      var act = bar.__ccPendingEl;
      if (!act || !act.isConnected || !act.offsetWidth) return false;
      var ab = act.getBoundingClientRect(), bb = bar.getBoundingClientRect();
      /* 加回 margin-left 的负值: 激活胶囊常带 cc-left(margin-left:-20px)——
       * 它的边框盒比实际画面多出左边那 20px 的透明碗口。按边框盒贴边, 左端会露出
       * 一个 20px 的空缺; 要贴的是它【可见的左缘】。 */
      var ml = parseFloat(getComputedStyle(act).marginLeft) || 0;
      bar.scrollLeft = Math.max(0, bar.scrollLeft + (ab.left - bb.left) + Math.max(0, -ml));
      /* CSSOS_WAVE_2200d 20260925 — 写完【回读核对】, 不对就再来一次。
       *
       * 原来写一次就把 key 记下收工, 落错了也不回头 —— 实测目标已经记对
       * (take|m-take), 位置却还差 476px, 于是双激活胶囊的后半截被右边缘切掉。
       * 原因是这一刻布局还会再动(W2200 刚重排过 order、scroll-snap 也会再吸一下),
       * 一次写入不保证落位。
       *
       * 所以按【结果】收工, 不按【动作】收工: 回读偏差 >2px 就在下一帧再滚一次,
       * 最多 6 次(约 100ms), 既能追上迟到的布局, 也不会和用户的手动滑动长期较劲。 */
      var _after = act.getBoundingClientRect().left - bar.getBoundingClientRect().left
                   - Math.max(0, -ml);
      var _tries = Number(bar.__ccScrollFix || 0);
      if (Math.abs(_after) > 2 && _tries < 6) {
        bar.__ccScrollFix = _tries + 1;
        requestAnimationFrame(function () { applyPendingPillScroll(bar); });
        return false;                      // 还没落位 → 不消费待办
      }
      bar.__ccScrollFix = 0;
      bar.__ccScrollKey = key;
      bar.__ccPendingKey = "";
      bar.__ccPendingEl = null;
      return true;
    } catch (_e) { return false; }
  }

  function scrollActiveToStart(bar, order, expandedGroup, activeHeadEl) {
    try {
      if (!bar || !order || !order.length) return;
      /* CSSOS_WAVE_2200b 20260925 — 滚动目标 = 【双激活胶囊的起点】, 不是那个子胶囊。
       *
       * 这一行原来明确跳过模式头(「模式头不算"选中的胶囊"」)—— 那在 W2199 之前是对的:
       * 那时头不是激活岛。W2199/W2200 之后, 展开的头才是激活头, 而且就紧贴在它的激活子
       * 前面, 两个合成一条连续胶囊。再按"子胶囊"贴左, 就把头顶出屏幕 ——
       * 实测: scrollLeft=781 时 ♪Takes·6 在 x=-62(屏外), 用户只看到半条胶囊。
       *
       * 改成取 order 里【第一个激活元素】: 头激活就取头(capsule 起点), 没有激活头
       * (折叠态 / 该组没有激活子)就退回原来的子胶囊逻辑, 行为不变。 */
      /* CSSOS_WAVE_2200c 20260925 — 目标直接用【已经算好的 activeHead】, 不要去扫 ".active"。
       *
       * 扫类会踩时序: paintModeSwitch 负责把 .active 从旧头挪到新头, 而 paintConcave
       * 这边可能先跑 —— 实测 __ccScrollKey 记成了 "take|m-lang": 展开的明明是 take,
       * 滚动目标却是 Languages 头, 因为那一刻它身上的 .active 还没被摘掉。
       * activeHead 是本函数上游按 _expanded 算出来的, 不依赖任何类何时更新。
       * 拿不到(折叠态)才退回扫 .active 的老办法。 */
      var act = null;
      if (activeHeadEl && order.indexOf(activeHeadEl) >= 0) act = activeHeadEl;
      if (!act) {
        for (var i = 0; i < order.length; i++) {
          var p = order[i];
          if (p.classList.contains("active")) { act = p; break; }
        }
      }
      if (!act) return;
      /* 键 = 展开的是哪一组 + 选中的是哪一个。
       * 【不能】直接用 paintConcave 的那个 sig 当键 —— sig 里还含别的组的状态,
       * 动了别的组也会让这里重滚一次, 把用户手动滑到的位置拽回去。 */
      var key = String(expandedGroup || "") + "|" + (act.getAttribute("data-pill-key") || "");
      if (bar.__ccScrollKey === key) return;   // 同一个激活项 → 不跟用户抢滚动位置
      bar.__ccPendingKey = key;
      bar.__ccPendingEl = act;
      bar.__ccScrollFix = 0;   // 新目标 → 重试计数归零
      if (!applyPendingPillScroll(bar)) {
        requestAnimationFrame(function () { applyPendingPillScroll(bar); });
        if (!bar.__ccRO && typeof ResizeObserver === "function") {
          try {
            bar.__ccRO = new ResizeObserver(function () { applyPendingPillScroll(bar); });
            bar.__ccRO.observe(bar);
          } catch (_e) {}
        }
      }
    } catch (_e) {}
  }

  function paintConcave(bar) {
    if (!bar) return;
    var caps = [].slice.call(bar.querySelectorAll("button.cssos-mode-cap"));
    var langCap = null, voiceCap = null;
    caps.forEach(function (c) { if (c.dataset.mode === "lang") langCap = c; else if (c.dataset.mode === "voice") voiceCap = c; });
    /* CSSOS_WAVE_2199 20260925 — Jing:「当胶囊头 Takes·6 被选中的时候(轨道上现在显示的
     * 就是 Takes·6 的子胶囊), Languages 胶囊就不应该还处于绿色被选中激活状态。」
     *
     * 他这条逻辑是对的, 而且可以归成一句: 【哪个头展开着, 哪个头就是激活头】——
     * 轨道上显示谁的子胶囊, 绿色就该在谁身上。
     *
     * 原来这一行只在 lang / voice 之间二选一(curMode() 只有这两个值), 是当年只有两个
     * 模式时写的; W2088 加了 visual、之后又加了 take 之后, 展开 Takes 时 activeHead
     * 仍被算成 Languages —— 于是 Languages 一直绿着, 而真正展开的 Takes 是灰的。
     * 这与 W2197 是同一类"老代码没跟上新胶囊", 只是那次漏的是分类, 这次漏的是身份。
     *
     * 展开态: 激活头 = 展开的那个头。折叠态: 维持原来的 curMode() 语义, 一个字不动。 */
    var expandedCap = null;
    caps.forEach(function (c) { if (_expanded && c.dataset.mode === _expanded) expandedCap = c; });
    var activeHead = expandedCap || (curMode() === "lang" ? langCap : voiceCap);
    var inactiveHead = (activeHead === langCap) ? voiceCap : langCap;
    // 可见头(固定 lang,voice 序)。
    var heads = caps.filter(function (c) { return !c.classList.contains("cssos-cap-hidden"); });
    // W2088 — 三个模式一视同仁, visual 也能展开。
    var expanded = (_expanded === "lang" || _expanded === "voice" || _expanded === "visual" || _expanded === "take");
    // 展开轨可见 cell = 本模式的版本 cell + 本模式那颗「➕」引导; 激活 cell 提到最前。
    var cells = [];
    if (expanded) {
      var sel = ".cssos-cell-" + _expanded;   // .cssos-cell-lang / -voice / -visual(引导也带同一 class, 跟着走)
      cells = [].slice.call(bar.querySelectorAll("button" + sel));
      cells.sort(function (a, b) {
        return (a.classList.contains("active") ? 0 : 1) - (b.classList.contains("active") ? 0 : 1);
      });
    }
    /* CSSOS_WAVE_2200 20260925 — Jing:「请把展开的那个头挪到头组末尾, 紧贴他的子胶囊。」
     *
     * 为什么要挪: W2199 之后【展开的那个头】才是激活头, 它应当和自己那一个激活的子胶囊
     * 合成一条连续的双激活胶囊(merge-l + merge-r)。可合并的前提是【相邻】——
     * 头组顺序固定为 lang, voice, visual, take, 子胶囊排在四个头之后, 于是只有 take
     * (恰好是最后一个头)能贴上; 展开 Languages 时, 🌐 与 🇯🇵日本語 中间隔着三个头,
     * 两个都绿却合不成一条。规则对四个头必须一视同仁。
     *
     * 只动【视觉次序】: 下面 order.forEach 写的是 CSS order, DOM 位置一个都不动
     * (每轮先把 style.order 清空再按 order 数组重写, 见上面 all.forEach)。
     * 折叠态不挪 —— 那时没有"展开的头", 头组保持固定的 lang, voice, visual, take 序。 */
    if (expanded && activeHead && heads.indexOf(activeHead) >= 0) {
      heads = heads.filter(function (h) { return h !== activeHead; }).concat([activeHead]);
    }
    var order = heads.concat(cells);
    // CSSOS_WAVE_678n — 幂等护栏(根治"整条轨道抖动"): 算出当前状态签名, 与上次相同就【直接返回, 不写任何
    // style/class】→ 任何反复调用(applyState/observer/其它)都不再触发重排 → 不抖。仅状态真变时才重绘一次。
    var sig = curMode() + "|" + _expanded + "|" + order.map(function (p) {
      if (p.classList.contains("cssos-mode-cap")) return "C" + p.dataset.mode + (p === activeHead ? "*" : "");
      return "X" + (p.dataset.lang || "") + "/" + (p.dataset.voice || "") + (p.classList.contains("active") ? "*" : "") + (p.className.indexOf("want-guide") >= 0 ? "g" : "");
    }).join(",");
    if (bar.__ccSig === sig) return;
    bar.__ccSig = sig;
    // 状态变了 → 清旧标记 + 内联 order/z, 重绘一次。
    var all = [].slice.call(bar.querySelectorAll("button.cssos-cell,button.cssos-mode-cap"));
    all.forEach(function (p) {
      p.classList.remove("cssos-cc-left", "cssos-cc-right", "cssos-cc-solid", "cssos-cc-merge-l", "cssos-cc-merge-m", "cssos-cc-merge-r");
      p.style.order = ""; p.style.zIndex = "";
    });
    if (!order.length) return;
    // 视觉顺序(z 在分类后按角色定, 见 setZ)。
    order.forEach(function (p, i) { p.style.order = String(i); });
    // 按角色分层 z: 被抱/合并实心(cc-solid)最高, cc-left 次之(链内左高右低), cc-right 最低 →
    // 包者永远在被包者之下, 碗口才能让邻居完整露出(修"选别的语言时 Voices 又被盖"的真凶)。
    function setZ() {
      order.forEach(function (p, i) {
        var z = 100 - i; // 默认/cc-right: 最低层
        if (p.classList.contains("cssos-cc-solid") ||
            p.classList.contains("cssos-cc-merge-l") || p.classList.contains("cssos-cc-merge-m") || p.classList.contains("cssos-cc-merge-r")) z = 1000 - i;
        else if (p.classList.contains("cssos-cc-left")) z = 500 - i;
        p.style.zIndex = String(z);
      });
    }

    function isActive(p) {
      if (!p) return false;
      if (p.classList.contains("cssos-mode-cap")) return p === activeHead;
      return p.classList.contains("active");
    }
    function bitesRight(el) { return !!el && el.classList.contains("cssos-cc-right"); }
    function addBite(p, cls, left) {
      if (cls === "cssos-cc-left" && bitesRight(left)) { p.classList.add("cssos-cc-solid"); return; }
      p.classList.add(cls);
    }
    if (!expanded) {
      /* v1(只有头): 未激活头凹向激活头。
       *
       * CSSOS_WAVE_2197 20260925 — Jing 截图:「头顶头的胶囊」。
       * 这一段是当年只有【语言 / 声线】两个模式时写的, 所以它只认 activeHead 与
       * inactiveHead 两个。W2088 加了 Visuals、之后又加了 Takes —— 这两个新头在折叠态
       * 【一个 cc 类都拿不到】, 于是保留默认的 border-radius:999px + margin-right:6px,
       * 变成各自独立的整椭圆、彼此留缝 = 宪法点名的「飘椭圆 / 凸顶凸」回归。
       * 实测: Visuals 与 Takes 的 cc 为空, 缝 0px / 6px; 其余四个都是 -20px 咬合。
       *
       * 修法不是新写几何, 而是【把本来就有的那条规则用到所有头上】——
       * 宪法原话:「ALL inactive pills concave toward active」, 本来就不是"只有一个"。
       * 激活左边的头 → cc-right(凹向右, 抱右邻); 激活右边的头 → cc-left(凹向左)。
       * 走 addBite 保证【一条缝只许被咬一次】(W2194 那条不变式)。 */
      var _ai = order.indexOf(activeHead);
      order.forEach(function (p, i) {
        if (p === activeHead) { p.classList.add("cssos-cc-solid"); return; }
        if (_ai < 0) return;                       // 没有激活头 → 维持原样, 不擅自造一个
        if (i > _ai) addBite(p, "cssos-cc-left", order[i - 1]);
        else p.classList.add("cssos-cc-right");
      });
      setZ();
      return;
    }
    // v2(展开): 逐胶囊。
    var iiHead = order.indexOf(inactiveHead);
    var _aiV2 = order.indexOf(activeHead);   // W2201 — 激活岛在哪, 决定左右两侧凹的方向
    /* CSSOS_WAVE_2194 20260925 — Jing:「请一并治那处 40px 双咬。」
     *
     * 不变式只有一条:【一条缝只许被咬一次】。
     *   cc-right = margin-right:-20px, 向右伸 20 咬住右邻;
     *   cc-left  = margin-left:-20px,  向左伸 20 咬住左邻。
     * 两边都伸, 同一条缝就是 40px —— 实测 🌐Languages(激活头, cc-right)与
     * 🎤Voices(cc-left)正是这样, 互相各咬 20, 叠成 40px 重叠。
     *
     * 本 forEach 是从左往右跑的, 轮到第 i 个时左邻的类【已经定了】, 所以可以直接问
     * 「这条缝是不是已经从左边被咬过了」—— 比把分类逻辑再推导一遍可靠得多
     * (那段分类挺精细, 重推一遍必然漏掉某一支)。
     *
     * 已经被咬过就降级成 cc-solid —— 这不是新造的状态, 正是本文件已有的「被抱者」语义:
     * 实心满圆角、margin 清零, 让邻居咬到底。原来只用在"被两激活夹住"那一支。 */
    order.forEach(function (p, i) {
      var left = order[i - 1], right = order[i + 1];
      var la = isActive(left), ra = isActive(right), me = isActive(p);
      if (me) {
        if (la && ra) p.classList.add("cssos-cc-merge-m");         // 激活连续段中部 → 两侧削平
        else if (ra) p.classList.add("cssos-cc-merge-l");          // 激活段左端 → 左圆右平
        else if (la) p.classList.add("cssos-cc-merge-r");          // 激活段右端 → 左平右圆
        else if (iiHead >= 0 && iiHead > i) p.classList.add("cssos-cc-right"); // 孤立激活, 未激活头在右 → 右凹抱它
        else if (iiHead >= 0 && iiHead < i) addBite(p, "cssos-cc-left", left);  // 未激活头在左 → 左凹抱它
        else p.classList.add("cssos-cc-solid");
      } else if (p === inactiveHead) {
        if (la && ra) p.classList.add("cssos-cc-solid");           // 被两激活夹住 → 实心被抱
        else if (ra) p.classList.add("cssos-cc-right");            // 右邻激活 → 右凹抱
        /* W2201 — 不相邻也要认【在岛的哪一侧】。
         * 这条分支原来只看"右邻是不是激活", 不是就一律向左凹 —— 于是展开 Takes 时
         * 🌐Languages(在岛左边、但右邻是 Voices 不是激活)拿到 cc-left, 背对着岛,
         * 和右边的 Voices 头顶头。与上面那个 else 同一条规则: 在岛左边就凹向右。 */
        else if (_aiV2 >= 0 && i < _aiV2) p.classList.add("cssos-cc-right");
        else addBite(p, "cssos-cc-left", left);                    // 否则向左凹(左邻已右咬则降 solid)
      } else {
        /* CSSOS_WAVE_2201 20260925 — Jing:「既然现在是 Takes·6 和子胶囊组成的双激活胶囊,
         * 那么左侧的胶囊应该往右抱激活胶囊才对, 而不是头顶头。」
         *
         * 这个 else 原来【一律 cc-left】—— 那在"子胶囊永远排在所有头右边"的年代是对的,
         * 因为那时不激活的东西全在激活岛右侧。W2200 把展开的头挪到头组末尾之后,
         * 另外三个头就落在激活岛【左边】了, 再一律 cc-left 就成了背对着岛、彼此头顶头。
         *
         * 按宪法原话办: 激活【右边】的凹向左, 激活【左边】的凹向右 —— 与上面 v1
         * (W2197)那段是同一条规则, 这里只是把它补齐。 */
        if (_aiV2 >= 0 && i < _aiV2) p.classList.add("cssos-cc-right");
        else addBite(p, "cssos-cc-left", left);
      }
    });
    setZ();
    scrollActiveToStart(bar, order, _expanded, expanded ? activeHead : null);
  }

  function enhance() {
    var bar = document.getElementById("watch-language-pill");
    if (!bar) return;
    injectStyle();
    // 胶囊宪法: cell 轨道容器。
    bar.setAttribute("data-pill-bar", "");
    bar.setAttribute("data-pill-compact", "");
    bar.setAttribute("data-pill-mono", "");
    bar.style.position = "static";
    bar.style.transform = "none";
    bar.style.left = "auto";
    // 外层单行包装: [模式胶囊][cell 轨道]。
    var fold = document.getElementById("cssos-lang-fold");
    if (!fold) {
      fold = document.createElement("div");
      fold.id = "cssos-lang-fold";
      bar.parentNode.insertBefore(fold, bar);
      fold.appendChild(bar);
    }
    // CSSOS_WAVE_1110 — Jing「胶囊总跑中央/浮在视频上」真正根治。探针实锤: bar 的父常是 .watch-screen
    //   (不是 fold)。两个 owner 打架: mv-language-pill 把 bar 造成 absolute 挂 .watch-screen, 本函数旧码
    //   只在【首次建 fold】时 fold.appendChild(bar) → fold 已存在但 bar 被甩回 .watch-screen 时不再收编,
    //   bar 留在 .watch-screen 被其居中布局推到正中。改: 每次 enhance 都【强制把 bar 收回 fold】, 并撕掉
    //   W437 残留的 absolute 内联 → bar 永远 static 待在 fold → fold 进底部栈 = 老实做"中间一行"。
    if (bar.parentNode !== fold) fold.appendChild(bar);
    ["position", "left", "right", "top", "bottom", "transform"].forEach(function (p) {
      try { bar.style.removeProperty(p); } catch (_e) {}
    });
    // CSSOS_WAVE_862 — Jing「不是各自在自己的 div 吗? 为什么打架?」根治: 撤掉 W857 的 absolute 钉死。
    // 多语言行交给 app.watch-bottom-stack.js 收编为底部 flex 列子元素(单一 owner), 它会 appendChild 进
    // #cssos-watch-bottomflow 并 makeFlowChild(static), 浏览器原生排在价格条上方一行 → 永不重叠。
    // 这里【绝不】再设 position/left/bottom/transform(两个 owner = W760 之前的「都绝对定位必打架」老路)。
    // CSSOS_WAVE_669 — Jing「取消 hover 展开轨道, 改成点击才展开」: 撤掉桌面 hover(mouseenter/leave)
    // 自动展开/收回。展开统一走【点击模式胶囊「多语言/多声线」】(ensureModeSwitch 里已有, 桌面/移动一致):
    // 点一下展开该模式轨道, 再点收回, 选中真实 cell 自动收回。鼠标划过不再立刻弹轨道。
    /* (原 W587 hover 展开逻辑已移除) */
    // CSSOS_WAVE_587c — 选了某颗真实 cell(非引导胶囊) → 收回折叠(回到两胶囊)。委托一次即可(bar 元素常驻)。
    if (bar.dataset.collapseWired !== "1") {
      bar.dataset.collapseWired = "1";
      bar.addEventListener("click", function (e) {
        var cell = e.target && e.target.closest && e.target.closest("button.cssos-cell");
        if (!cell) return;
        // W2088 — 三颗「➕」引导都不是版本 cell, 一律跳过(原列表漏了 visual-guide)。
        if (cell.classList.contains("cssos-lang-guide") || cell.classList.contains("cssos-voice-guide")
            || cell.classList.contains("cssos-visual-guide") || cell.classList.contains("cssos-take-guide")
            || cell.classList.contains("cssos-want-guide")) return;
        _expanded = "none";
        var f = document.getElementById("cssos-lang-fold");
        if (f) applyState(f);
      }, false);
    }
    ensureModeSwitch(fold, bar);
    applyState(fold);
    // CSSOS_WAVE_678c — 选 cell(switchToLanguage→render 改 .active)/重渲染后, 重算凹咬 + 激活前置。
    // 全局凹凸已跳过本 bar, 故本条自带观察器保活(防抖)。幂等。
    if (bar.dataset.ccObserved !== "1") {
      bar.dataset.ccObserved = "1";
      var _ccT = null, _ccObs = null;
      // CSSOS_WAVE_678L — 只监听 childList(cell 重建/重渲染才重算; 选歌走 render 重建会触发)。
      // 【绝不监听 class】: paintConcave 自己改 class → 若监听 class 会自我回灌 → 反复重绘 = "Want an MV"等闪烁。
      var _ccOpts = { childList: true, subtree: true };
      var _ccGo = function () {
        if (_ccT) return;
        _ccT = setTimeout(function () {
          _ccT = null;
          try { if (_ccObs) _ccObs.disconnect(); } catch (_e) {}   // 断开防自触发(paintConcave 改 class)
          try { paintConcave(bar); } catch (_e) {}
          try { if (_ccObs) _ccObs.observe(bar, _ccOpts); } catch (_e) {}
        }, 60);
      };
      try { _ccObs = new MutationObserver(_ccGo); _ccObs.observe(bar, _ccOpts); } catch (_e) {}
    }

    // ── cell 标签重排(语言 cell=国旗+语言名; 声线 cell=声线 glyph+声线名) ──
    /* CSSOS_WAVE_2112 20260916 — Jing 定的四轨显示格式(「改进: 请使用小国旗+名字」):
     *   🌐多语言 → 「国旗 + 语言名」   如 🇨🇳 中文
     *   🎤多声线 → 「国旗 + 声线名」   国旗取该声线所属语言, 一眼看出是哪种语言的声线
     *   🎞多画面 → 「🎞1 / 🎞2 / 🎞3」+ 分辨率(4K 等)
     *   ♪多版本  → 「♪1 / ♪2」; 只有一个也显示 ♪1
     *
     * 【同时修掉一个我上一轮埋的 bug】原来这段只区分 isVoice, 其余【一律当语言 cell 处理】——
     * 我加的 ♪ cell 带着 dataset.lang, 会被这里把「♪1」改写成国旗+语言名。
     * 画面 cell 侥幸没坏, 只因为它是 enhance() 之后才注入、没赶上这轮重排 —— 那是时序运气,
     * 不是设计。现在四类各走各的分支, 不再靠"谁先谁后"。 */
    var cells = bar.querySelectorAll("button.cssos-cell");
    var visualSeq = 0;
    cells.forEach(function (p) {
      if (/cssos-(lang|voice|visual|take|want)-guide/.test(p.className)) return;  // 引导胶囊文案归 GUIDES 管
      var lang = p.dataset.lang || "";
      var voice = p.dataset.voice || "auto";
      var isVoice  = p.classList.contains("cssos-cell-voice");
      var isVisual = p.classList.contains("cssos-cell-visual");
      var isTake   = p.classList.contains("cssos-cell-take");
      var glyph, label, tip, extra = "";
      if (isTake) {
        var tk = p.dataset.take || "1";
        glyph = "♪"; label = tk;
        /* W2116 —— 胶囊上【永远显示 ♪N】(W2112 定的四轨统一格式, 不因版本有名字而破例),
         * 但版本自己的名字(如「Suno V6 新版 #2」, 来自 work_media_versions.label)
         * 放进 tooltip。播放器把它存在 data-take-label 上, 这里读出来拼。
         * 不这么分开, 两个模块就会为同一段文字来回重绘 —— 那是 W2112 已经踩过的坑。 */
        /* CSSOS_WAVE_2184 20260925 — take 格子的附加位(时长)与 visual 同样【原样保留】。
         * 时长由 app.mv-language-pill.js 注入 .cssos-vspec; 本模块是格子的单一 owner,
         * 不保留就会在下一次重绘时把它清掉(我第一版正是这么被清掉的)。 */
        var _tsp = p.querySelector(".cssos-vspec");
        if (_tsp) extra = _tsp.textContent;
        /* CSSOS_WAVE_2473 20261209 — 提示与胶囊脸上一致: ♪N · m:ss, 只有符号和数字。
         * 改前这里是 `zh ? "第 N 版" : "Take N"` —— 正是 W2470 语言宪法第三节点名的
         * 「看起来像 i18n, 其实只认中文」: 日/法/西/阿语用户一律回落英文。
         * 纯符号+数字不需要翻译, 这条路从根上不会再长出硬编码。 */
        tip = "\u266a" + tk + (extra ? " " + String(extra).replace(/\u00a0/g, " ").trim() : "");
      } else if (isVisual) {
        visualSeq += 1;
        glyph = "🎞"; label = String(visualSeq);
        var sp0 = p.querySelector(".cssos-vspec");        // 分辨率/张数由 watch-visual-pills 注入, 原样保留
        extra = sp0 ? sp0.textContent : "";
        tip = (zh ? "画面 " : "Visual ") + visualSeq + (extra ? " " + extra : "");
      } else if (isVoice) {
        // CSSOS_WAVE_587 — 「原声(auto)」用作品真实声线名显示; 未知才退回「原声」。
        var ov = String(bar.dataset.originVoice || "").toLowerCase();
        var effVoice = (voice === "auto" && ov) ? ov : voice;
        glyph = flagFor(lang); label = voiceName(effVoice); tip = label + " \u2022 " + nameFor(lang);
      } else {
        glyph = flagFor(lang); label = nameFor(lang); tip = label;
      }
      if (!p.getAttribute("data-pill-key")) {
        p.setAttribute("data-pill-key",
          (isTake ? "t-" : isVisual ? "vs-" : isVoice ? "v-" : "l-") + lang + "-" + voice + "-" + label);
      }
      // 二维交叉计数: 语言 cell 标【有几声线 N🎤】, 声线 cell 标【有几语言 N🌐】。只对这两类。
      var xc = (isTake || isVisual) ? 0 : (parseInt(p.dataset.xcount || "0", 10) || 0);
      var xglyph = p.dataset.xkind === "lang" ? "🌐" : "🎤";
      var xtxt = xc > 1 ? (xc + xglyph) : "";
      var sig = glyph + "|" + label + "|" + xtxt + "|" + extra;
      if (p.dataset.cellSig !== sig) {
        p.dataset.cellSig = sig;
        p.innerHTML = "";
        var fs = document.createElement("span"); fs.className = "lang-flag"; fs.textContent = glyph;
        var ls = document.createElement("span"); ls.className = "lang-name"; ls.textContent = label;
        p.appendChild(fs); p.appendChild(ls);
        if (extra) { var xp = document.createElement("span"); xp.className = "cssos-vspec"; xp.textContent = extra; p.appendChild(xp); }
        if (xtxt) { var xs = document.createElement("span"); xs.className = "cssos-xcount"; xs.textContent = xtxt; p.appendChild(xs); }
      }
      /* W2431b — 同上: cell 的 title 每次重绘都写(实测 101 条/秒), 内容几乎从不变。 */
      var _pt = tip + (xc > 1 ? " \u2022 " + xtxt : "");
      if (p.title !== _pt) p.title = _pt;
    });
    // ── 上下文引导胶囊(胶囊宪法 v2 / CSSOS_WAVE_678) ──
    // W2088 起: 三颗各模式引导(➕加语言 / 🎤加声线 / 🎞加画面), 由门控按模式 show/hide,
    // 不再按作者身份分叉(旧的共享「✨ Want an MV like this」已退役)。
    var zh = String(document.documentElement.lang || navigator.language || "").toLowerCase().indexOf("zh") === 0;
    var own = resolveOwn();
    function mkGuide(cls, key, glyph, label, tip, onClick) {
      var g = bar.querySelector("." + key);
      if (!g) {
        g = document.createElement("button"); g.type = "button"; g.className = cls + " " + key;
        g.setAttribute("data-pill-key", key);
        g.innerHTML = '<span class="lang-flag"></span><span class="lang-name"></span>';
        // CSSOS_WAVE_678k — guide 点击铁布衫: 拦住 pointer/touch/click 冒泡(防触发 watch 暂停/折叠),
        // preventDefault 防默认, 然后可靠执行 onClick(打开创作面板)。
        ["pointerdown", "pointerup", "mousedown", "touchstart", "touchend"].forEach(function (ev) {
          g.addEventListener(ev, function (e) { e.stopPropagation(); }, false);
        });
        g.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); onClick(); }, false);
        bar.appendChild(g);
      } else { g.className = cls + " " + key; }
      /* W2431b — 这三行每次重绘都写, 而值几乎从不变。写 textContent 会删旧文本节点再建新的,
       * 写 title 会重写属性 —— 每一次都是一条真实 mutation, 再扇出给订阅方。
       * 实测: 这两行各 22~33 条/秒。值没变就不写, 显示完全一致。 */
      var _gf = g.querySelector(".lang-flag"); if (_gf && _gf.textContent !== glyph) _gf.textContent = glyph;
      var _gn = g.querySelector(".lang-name"); if (_gn && _gn.textContent !== label) _gn.textContent = label;
      if (g.title !== tip) g.title = tip;
      return g;
    }
    function rm(sel) { var el = bar.querySelector(sel); if (el) el.remove(); }
    // CSSOS_WAVE_678k — Jing「Want an MV 一直不工作; 要弹 MV 管线/AI 助理, 别触发暂停」。
    // ⚠ 下面这句【已不成立】, 更正见本函数下方 W2454 那段注释(约 25 行后)。
    //   invokeUniversalCreationEntry 现在是定义着的(app.watch-surface-bridges.js:17),
    //   makeOwnMv 早已改走它。别照这句去改代码。
    // invokeUniversalCreationEntry 全站从未定义 → 旧主路径恒为空操作。改为直接打开 MV 管线
    //(open-shim 会懒加载 mv-pipeline 模块再开), 失败兜底点 AI 助理 FAB。不暂停当前播放。
    // CSSOS_WAVE_679c — Jing 铁律: MV 面板内打开的任何东西(MV 管线/AI 助理)都必须【高于媒体】, 否则被影院
    // 媒体框盖住 = 看着没反应。开面板后把它 z 抬到 watch popover(10055)之上 + display 强制可见(懒加载→重试)。
    /* CSSOS_WAVE_1883 —— Jing:「根本没有动作, 根本打不开」的真因, 浏览器实测锁定:
     *   点击后 #cssmv-panel 的 className 仍是 "panel flow hidden", computed opacity = 0。
     * 也就是说面板【确实被打开了】, 但 .hidden 类从没被摘掉, 而 .hidden{opacity:0 !important}
     * 压过这里写的内联 opacity:1 → 面板存在、占位、z 也抬了, 就是完全透明 = 看着毫无反应。
     * 旧代码只写内联样式, 从不碰 class, 所以永远赢不了那个 !important。
     * 修法: 先摘 class/属性(让 CSS 自己回到可见), 内联只作兜底。 */
    var raiseAboveMedia = function (sel, tries) {
      var el = document.querySelector(sel);
      if (el) {
        try { el.classList.remove("hidden"); } catch (_e) {}
        try { el.removeAttribute("hidden"); } catch (_e) {}
        el.style.zIndex = "10060";
        if (getComputedStyle(el).display === "none") el.style.display = "flex";
        el.style.visibility = "visible"; el.style.opacity = "1";
        return true;
      }
      if (tries > 0) setTimeout(function () { raiseAboveMedia(sel, tries - 1); }, 120);
      return false;
    };
    /* CSSOS_WAVE_2454 20261208 — Jing:「这个怎么删都删不掉的 CSS MV 面板为什么跳出来?
     * 请彻底删掉。」这里就是把它叫出来的那条路。
     *
     * 【上面 W678k 那段注释有一句是错的, 别再照着它改】
     *   「invokeUniversalCreationEntry 全站从未定义 → 旧主路径恒为空操作」
     * 这句【今天已经不成立】: 它定义在 app.watch-surface-bridges.js:17, 实现是
     * app.watch-ui.js:10339 的 invokeUniversalCreationEntryModule, 另有四个调用方
     * (app.create-cta.js · app.up-next-strip.js · app.market-commerce.js ·
     *  app.advanced-panel-settings-render.js)一直在用它。
     * 当年它可能真的不存在, 后来补上了, 而这段代码没跟着回来 —— 于是「临时兜底」
     * 变成了唯一路径, 用户点「再添加一个版本」就被送进一个早该不存在的面板。
     *
     * 现在: 走平台真正的万能创作入口。#cssmv-panel 一个字都不再碰。
     * raiseAboveMedia 保留 —— 下面 AI 助理那一支还在用它(W679c: MV 面板内打开的
     * 东西必须高于媒体, 否则被影院媒体框盖住 = 看着没反应)。 */
    var makeOwnMv = function () {
      try {
        if (typeof globalThis.invokeUniversalCreationEntry === "function") {
          globalThis.invokeUniversalCreationEntry({ origin: "capsule-add", forceNew: true });
          return;
        }
      } catch (_e) {}
      try { var fab = document.getElementById("cssos-agent-fab"); if (fab) { fab.click(); raiseAboveMedia("#cssos-agent-panel", 15); return; } } catch (_e) {}
    };
    /* CSSOS_WAVE_2088 20260912 — Jing:「多语言胶囊/多声线胶囊/多画面胶囊, 必须统一。
     * 点开每一个多X胶囊, 必须显示该类的多个版本, 从原始版本开始, 用户可以添加多个;
     * 如果当前只有一个原始版本, 也要在后面加上加多一个, 而不是 Want A like this。」
     *
     * 改了两件事:
     *  ① 三个模式【一视同仁】—— 原本只有 lang 和 voice 有「➕」引导, visual 一颗都没有,
     *     所以点开多画面胶囊只能看, 不能加。现在补上第三颗。
     *  ② 不再按「是不是作者」分叉成「➕」vs「✨ Want an MV like this」。
     *     每条轨永远在最后带一颗本模式的「➕」, 只有一个原始版本时也带 —— 这才是
     *     「从原始版本开始, 可以添加多个」。
     *     非作者点它不会失败: 下面三个 onClick 本来就带 `else makeOwnMv()` 兜底,
     *     拿不到自己的 wid 就转去创作自己的 MV(= 旧「Want an MV like this」的去处)。
     *     也就是说去处没变, 变的是这颗胶囊不再假装这条轨只能看。 */
    /* CSSOS_WAVE_2108 20260915 — Jing:「选中🌐多语言胶囊头, 轨道上显示的就是所有的语言,
     * 作者本人显示「再添加一个」/ 非作者显示「Want one like this?」。🎤🎞♪ 以此类推。」
     *
     * 【修正 W2088】: 我当时把共享的「Want an MV like this」整个退役、一律显「➕」——
     * 那是把身份区分一刀切掉了。Jing 要的是【按模式各一颗, 且按身份换文案】:
     *   作者   → 「再添加一个X」, 去处是添加弹窗(加在【本作品】上)
     *   非作者 → 「想要这样的?」, 去处是创作面板(做【自己的】)
     * 两者去处本来就不同, 文案也应该不同 —— 统一成「➕」会让访客以为能改别人的作品。 */
    var GUIDES = [
      { key: "cssos-lang-guide",   cls: "cssos-cell cssos-cell-lang",   glyph: "➕",
        ownTxt: [zh ? "再添加一个语言" : "Add a language", zh ? "为这首作品添加多一种语言" : "Add another language to this MV"],
        fn: function (o) { if (o.wid && o.isOwn && typeof globalThis.cssosOpenAddLanguageModal === "function") globalThis.cssosOpenAddLanguageModal(o.wid); else makeOwnMv(); } },
      { key: "cssos-voice-guide",  cls: "cssos-cell cssos-cell-voice",  glyph: "🎤",
        ownTxt: [zh ? "再添加一个声线" : "Add a voice", zh ? "旋律不变, 换声线重唱" : "Add another voice (same melody, re-sung)"],
        fn: function (o) { if (o.wid && o.isOwn && typeof globalThis.cssosOpenAddVoiceModal === "function") globalThis.cssosOpenAddVoiceModal(o.wid); else makeOwnMv(); } },
      { key: "cssos-visual-guide", cls: "cssos-cell cssos-cell-visual", glyph: "🎞",
        ownTxt: [zh ? "再添加一个画面" : "Add a visual", zh ? "幻灯 / 混合 / 真视频" : "Slides / hybrid / real video"],
        fn: function (o) { if (o.wid && o.isOwn && typeof globalThis.cssosOpenAddVisualModal === "function") globalThis.cssosOpenAddVisualModal(o.wid); else makeOwnMv(); } },
      { key: "cssos-take-guide",   cls: "cssos-cell cssos-cell-take",   glyph: "♪",
        ownTxt: [zh ? "再添加一个版本" : "Add a take", zh ? "同一份歌词再唱一版" : "Another take of the same lyrics"],
        fn: function (o) { if (o.wid && o.isOwn && typeof globalThis.cssosOpenAddTakeModal === "function") globalThis.cssosOpenAddTakeModal(o.wid); else makeOwnMv(); } },
    ];
    var VIS_TXT = [zh ? "想要这样的?" : "Want one like this?", zh ? "创作你自己的 MV" : "Create your own MV like this"];
    rm(".cssos-want-guide");   // 旧的共享单颗引导已退役(改为按模式各一颗)
    GUIDES.forEach(function (g) {
      var t = own.isOwn ? g.ownTxt : VIS_TXT;
      mkGuide(g.cls, g.key, own.isOwn ? g.glyph : "✨", t[0], t[1],
        function () { g.fn(resolveOwn()); });
    });

    paintModeSwitch(bar);

    // CSSOS_WAVE_588 — 左凹统一: 不再用本组件自己的 .cssos-laft(会与全局兜底 .cssos-pill-laft 双重咬合)。
    // 改为完全交给全局 app.pill-left-concave.js(已统一取【最右 active】作锚点)。这里只清掉历史遗留的 .cssos-laft。
    [].forEach.call(bar.querySelectorAll("button.cssos-laft"), function (p) { p.classList.remove("cssos-laft"); });
  }

  var pending = false;
  /* W1880 — 暴露给 app.watch-visual-pills.js: 它注入/更新画面 cell 后要重画头计数与凹咬。 */
  globalThis.cssosLangPillRepaint = function () {
    try {
      var bar = document.getElementById("watch-language-pill");
      if (!bar) return;
      paintModeSwitch(bar);
      paintConcave(bar);
    } catch (_e) {}
  };

  /* W2427 — 这个观察器会【自己喂自己】, 修法照抄本文件 760 行 _ccGo 已有的那一手。
   *
   * 环: MutationObserver(#watch-panel, childList, subtree) → schedule()
   *     → 120ms 后 enhance() → enhance 就在 #watch-panel 里重建整条胶囊
   *     → 又触发同一个观察器 → 永远 8.3 Hz(=1000/120), 外面什么都没变也照转。
   *
   * 现场实测(2026-12-01, 内置浏览器里跑同一个作品):
   *   paintModeSwitch 8 次/秒 · mkGuide 33 次/秒 —— 与 1000/120 = 8.33 完全对上。
   *   #watch-panel 子树(548 个节点)每秒 2147 条 mutation record:
   *     加节点 454/秒 · 删节点 453/秒 · 属性 1646/秒。
   *   全场 69 个 subtree 观察器, 每条变更要给每个各造一份 record + 两个 NodeList
   *   → 记录形状 1 : 0.87 : 1.53, 与 Safari 原生堆里那三档(256B : 32B : 16B =
   *     1 : 0.87 : 1.53)逐位吻合, 速率 2147×N 也正好框住实测的 3.5 万 / 7.4 万每秒。
   *
   * 本文件 760 行早就知道这个坑, 注释原话:
   *   「【绝不监听 class】: paintConcave 自己改 class → 若监听 class 会自我回灌 → 反复重绘」
   * 那里用的是 disconnect → 画 → 重新 observe。外层这个 schedule 漏了这一手, 照补。
   *
   * 为什么不改成"值没变就不写": enhance 是整条重建(mkGuide 造节点), 不是逐条赋值,
   * 没有"值"可比。断开观察器才是对症的那一下。
   * 断开期间丢掉的是【我们自己造的】那些变更; 真有外部变化, 下一次变更照样会触发。 */
  var _enhObs = null, _enhHost = null;
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(function () {
      pending = false;
      try { if (_enhObs) _enhObs.disconnect(); } catch (_e) {}
      try { enhance(); } catch (_e) {}
      try { if (_enhObs && _enhHost) _enhObs.observe(_enhHost, { childList: true, subtree: true }); } catch (_e) {}
    }, 120);
  }
  /* CSSOS_WAVE_2434 20261202 — 【永不间断】: 断开自己还不够, 它是被【别人】喂着转的。
   *
   * W2427 那一手(画之前 disconnect)只堵住了【自我回灌】。可这个观察器盯的是整个
   * #watch-panel 的 childList+subtree, 而同一个面板里还住着进度条(.cssmv-glow-edge
   * 的 style 61 条/秒 + rect 的 stroke-dasharray 43 条/秒)、情绪字幕的火花
   * (#cssfx-spark childList 39 条/秒)、音环…… 这些跟多语言胶囊八竿子打不着的变更,
   * 每一条都在把 schedule() 顶到 120ms 的地板上 —— 于是 enhance() 照样 8.3 次/秒
   * 整条重建, 实测这一片(cell 的 class / lang-name 的文本 / mode-ico / mq-inner /
   * bar 自己的 style)合计 142 条/秒, 占当时全场 486 条/秒的 29%。
   *
   * 所以这一刀切在【触发】上, 不在【绘制】上: 只有真正可能影响 enhance 的变更才排。
   * enhance() 读的东西只有三样 ——
   *   ① #watch-language-pill 自己和它的子树(cell 被 render() 重建)
   *   ② 它在树里的位置(W1110: 别的模块会把 bar 甩回 .watch-screen, 要收回 fold)
   *   ③ JS 全局(curMode / resolveOwn / loginCopy)—— 这些【本来就不产生变更记录】,
   *      宽观察器从来也没有替它们兜住过, narrow 掉不丢任何东西。
   * 于是判据: 变更落在 bar 之内、或落在某个【包含 bar 的祖先】上(覆盖 ① ② 与
   * <html lang> 改语言), 或者 removedNodes 里带着 bar(bar 被整个摘走 —— 这一类
   * 摘完之后祖先已经不再 contains 它, 必须单独看)。
   *
   * 不用"值没变就不写"是因为上面那条注释说得对: enhance 是整条重建, 没有值可比。
   * 但"要不要重建"是可以判的 —— 判的是输入变没变, 不是输出。 */
  function relevant(records) {
    var bar = document.getElementById("watch-language-pill");
    if (!bar) return true;                       // 胶囊还没造出来 → 照常排, 别把首次构建挡掉
    for (var i = 0; i < records.length; i += 1) {
      var r = records[i], t = r.target;
      if (t === bar) return true;
      if (t && t.nodeType === 1 && (bar.contains(t) || t.contains(bar))) return true;
      if (t && t.nodeType === 3 && t.parentNode && bar.contains(t.parentNode)) return true;
      var rn = r.removedNodes;
      for (var j = 0; rn && j < rn.length; j += 1) {
        var n = rn[j];
        if (n === bar || (n && n.nodeType === 1 && n.contains && n.contains(bar))) return true;
      }
    }
    return false;
  }

  function start() {
    _enhHost = document.getElementById("watch-panel") || document.body;
    try {
      _enhObs = new MutationObserver(function (records) { if (relevant(records)) schedule(); });
      _enhObs.observe(_enhHost, { childList: true, subtree: true });
    } catch (_e) {}
    schedule();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else { start(); }
})();
