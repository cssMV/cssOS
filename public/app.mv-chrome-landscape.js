/* CSSOS_WAVE_2368 20261123 — 媒体转横屏时, MV 面板的功能键也跟着转。
 *
 * Jing 2026-11-23:「系统竖屏，媒体横屏时，功能键也横屏。」
 *   「媒体横屏播放，按钮却还是竖屏显示，怪怪的。」
 *
 * ## 这不是 W2363, 方向正好相反
 *
 * W2363/W2365 我把需求听反了, 去放开了 iOS 的横屏(拆掉 W194 那四道竖屏锁), 已在 W2367 整体撤销。
 * **系统永远是 Portrait + PortraitUpsideDown, 这条铁律本波一个字都不碰。**
 * 本波只做一件事: 画面已经转了 90°(W2115 画幅铁律), 让压在画面上的功能键跟着转同样的 90°,
 * 于是用户把手机侧过来看时, 画面和按钮一起是正的。
 *
 * ## 判据只有一个, 不另造
 *
 * 转不转, 由 app.watch-face-crop.js 的 `mismatch`(竖显示区 + 横片源)说了算 ——
 * 它本来就是画幅铁律的唯一真源。本波只是让它把结论写成
 * `#watch-panel[data-media-rotated="1"]`, 这里读那个属性。
 * **绝不在这里重新判一次方向** —— 两套判据迟早会分叉, 那时画面转了按钮没转(或反过来),
 * 比现在更难查。
 *
 * 顺带: 这个判据天然只在该转的时候成立, 所以不需要任何平台嗅探。
 * 桌面影院态容器是横的 → mismatch 为假 → 这里什么都不做, 桌面一个像素不动。
 *
 * ## 几何: 复用画面那块画布, 不自己算一套
 *
 * 画面层的写法是(face-crop 第 159 行起):
 *     width:100vh; height:100vw; left:50%; top:50%;
 *     transform: translate(-50%,-50%) rotate(90deg)
 * 也就是把一块【横幅画布】(100vh 宽 × 100vw 高)按中心转 90° 塞进竖屏视口。
 * 功能键用【同一块画布】的坐标系, 于是「画面的右边」就真的是右边, 不用再换算:
 *
 *     transform: translate(-50%,-50%) rotate(90deg) translate(dx, dy)
 *                └── 居中 ──┘        └ 同画面 ┘   └ 在横幅画布里的偏移 ┘
 *
 * 关键是最后那个 translate 排在 rotate 之后 —— CSS 变换从左往右逐级进入下一个坐标系,
 * 所以它是在【已经转过的那个框】里位移, 那个框就是横幅画布。(dx,dy) 因此可以直接按
 * 「离画布中心多远」来写, 不必做任何三角换算。
 *
 * 为什么不用一个包裹层把功能键装进去(那样子元素自动继承画布坐标, 看着更干净):
 *   app.watch-social-rail.js 的 buildRail() 每轮渲染都有
 *   `else if (rail.parentNode !== host) host.appendChild(rail);` —— 只要右轨不在
 *   #watch-panel 底下就会被拽回来。改父节点等于要同时改那个模块, 波及面更大。
 *   逐元素变换不动 DOM 结构, 一行开关就能全退。
 *
 * ## 转哪四个 —— 正好对上 Jing 点的名
 *
 *   #cssos-watch-social-rail  右侧栏。#cssos-rail-ai(轨内那个 AI ＋)是它的子节点,
 *                             自动跟着转, 不用单独处理。
 *                             Jing:「按钮转一个90度，按键的值在按键下方。」——
 *                             整条轨一起转, 每个 .csr-item 内部那列(图标在上/数值在下)
 *                             就自动还是上下关系, 不需要逐个按钮去转。
 *   #cssos-watch-bottomflow   「左下角的传统标题等板块」。实测 #watch-subtitle(传统字幕)、
 *                             价格行 #cssos-watch-priceline、语言/声线胶囊条 #cssos-lang-fold
 *                             **全都是它的后代** —— 转它一个, 这几样一起到位。
 *   #cssmv-mv-title           顶部标题。它在 #watch-screen 里面, 但转的是它自己,
 *                             没有碰 .watch-screen::after(W1983 锁死的那圈光芒)。
 *   #cssos-watch-danmu        弹幕块(左侧)。
 *
 * ## 刻意没转的四个: W2214/W2215 锁着的顶栏一行
 *
 *   #cssos-watch-backbtn(返回 ‹) · #watch-search-box(搜索框) ·
 *   #watch-exit-cinema(右上 ⋯) · #cssos-mv-flagship-badge(⚜ Flagship)
 *
 * CLAUDE.md 的「影院态顶栏与贴边宪法」把这四个连同行锚 `--cssos-mv-toprow-center`
 * 一起锁了, 红线写明【任何改动都必须先拿到 Jing 明确的 yes】。Jing 这次点的是右侧栏 /
 * 左下板块 / 顶部标题, 没点这四个, 所以**不动, 先问**。
 * (实测这四个里有三个此刻 opacity:0 / display:none —— 影院态 10s 空闲淡出已经把它们
 *  收起来了, 所以先不转也不至于太刺眼; 只有 Flagship 徽章是常驻的。)
 *
 * ## 还原
 *
 * index.html 删掉这一行 <script> → 整个功能消失, 回到今天之前。
 * 想只摘掉其中一个元素: 把 ITEMS 里那一条删掉即可。
 */
(function () {
  "use strict";

  /* CSSOS_WAVE_2378 20261123 — Jing:「MV面板, 所有靠边的物件, 距离边框(屏幕边缘)
   * 必须参照苹果底部 Home 指示条靠边的距离, 苹果 Home 指示条距离多远, 我们的物件
   * 就要距离多远。」
   * 这个数不是查来的, 是量出来的 —— 拿 Jing 自己那张 iPhone 截图(924×2000, 对应
   * 390×844pt 机型)扫底部中轴亮度: 指示条占 y=1971..1981, 离底边 18px → 7.6pt;
   * 指示条自身高 11px → 4.6pt, 与苹果公开的 5pt 吻合, 佐证换算没错。取 8。
   * (原 W2215 是 10; 本条是 Jing 明确改的, 不是我顺手。) */
  var INSET = 8;
  var STYLE_ID = "cssos-mv-chrome-landscape-css";

  /* 每个元素在【横幅画布】里怎么贴边。
   *   ax: left | center | right     ay: top | center | bottom
   *   padX / padY: 覆盖默认 INSET(只在该元素确实需要别的间距时才给)
   *   fit: "width"  → 宽度拉到画布宽 - 2*INSET(横幅是 100vh 宽, 元素原本按竖屏 100vw 排)
   *        "height" → 给 max-height = 画布高 - 2*INSET, 配合下面的瘦身 CSS 把轨压进去
   *   maxH: 直接给一个 max-height(px)。竖屏下的高度是按 932 的屏算的, 搬进只有 430 高的
   *         横幅画布会顶穿 —— 弹幕块实测 260 高, 贴底之后顶边都翻到画布中线以上了。 */
  var ITEMS = [
    { id: "cssos-watch-social-rail", ax: "right",  ay: "center", fit: "height" },
    { id: "cssos-watch-bottomflow",  ax: "center", ay: "bottom", fit: "width"  },
    /* padY 47 = 竖屏下标题的 top 值, 原样搬过来 —— 它在竖屏就是落在顶栏那一行
     * (9..51)下沿附近, 搬进画布后关系不变。给 10 的话会和顶栏撞上。 */
    { id: "cssmv-mv-title",          ax: "center", ay: "top",    fit: "width", padY: 47 },

    /* CSSOS_WAVE_2370 — 顶栏那一行。Jing 2026-11-23 明确:「顶栏那四件…转过来，以横屏显示。」
     * 这四个是 W2214/W2215 锁着的, 之前一直没动就是在等这句话。
     *
     * 关键: **不另定一套数字, 把宪法的那组原样搬进横幅画布。**
     * W2214 锁的是一组【关系】——
     *     行锚 --cssos-mv-toprow-center: 30px, 三个控件各减自己的半高对齐中心;
     *     贴边一律 10px(W2215); 搜索框 left/right 60px( = 10 边距 + 40 按钮 + 10 间隙)。
     * 搬进画布后这组关系一个字没变, 只是「顶」从竖屏的顶变成了画面的顶:
     *     返回 ‹ / 右上 ⋯  40px 高, padY 10 → 占 10..50, 中心 30 ✓
     *     搜索框            42px 高, padY  9 → 占  9..51, 中心 30 ✓
     *     Flagship 徽章     20px 高, padY 10 → 占 10..30(行锚正是照它的下沿定的)✓
     * 这正是宪法红线想保住的东西, 所以搬而不是重排。 */
    /* W2378 — 这四个的 padY 是照【行锚】算出来的, 行锚 30 → 28 之后必须一起走:
     *   返回/⋯ 40 高, padY 8 → 占 8..48, 中心 28 ✓
     *   搜索框  42 高, padY 7 → 占 7..49, 中心 28 ✓
     *   Flagship 20 高, padY 8 → 占 8..28(行锚正是照它的下沿定的)✓
     * 只改 INSET 不改这四个 = 别的件贴边 8、这四件还停在 10, 差 2px 没人看得出来但就是不齐。
     * fitInset 60 → 58 同理: 60 = 10边距+40按钮+10间隙, 边距改 8 后是 58。 */
    { id: "cssos-watch-backbtn",     ax: "left",   ay: "top",    padY: 8 },
    { id: "cssos-mv-flagship-badge", ax: "left",   ay: "top",    padY: 8 },
    { id: "watch-exit-cinema",       ax: "right",  ay: "top",    padY: 8, clearRail: true },
    { id: "watch-search-box",        ax: "center", ay: "top",    padY:  7, fit: "width", fitInset: 58, clearRail: true },

    /* CSSOS_WAVE_2370 — 情绪字幕的中央爆 + 飘字层。Jing:「情绪字幕还在以竖屏显示。请改进。」
     * 这两层是铺满画框的特效层, 所以用 fill(整块画布), 不是贴边。
     * 它们内部的字是按【百分比】定位的(_stagePos 返回 x%/y%), 百分比对的是本层的盒子
     * —— 层变成横幅画布, 所有字自动按横幅重排, 一行坐标数学都不用改。
     *
     * #cssfx-flash-overlay(整屏闪白)【刻意不转】: 它是一层均匀色洗, 转成 100vh×100vw
     * 之后反而盖不满竖屏视口, 上下会露边。转它没有收益, 只有破绽。
     * #cssfx-confetti(彩纸)也没转 —— Jing 点的是「中央爆/飘字层」, 彩纸不在其中。 */
    { id: "cssfx-center-burst",      fill: true },
    { id: "cssfx-spark",             fill: true },
    /* CSSOS_WAVE_2488 20261213 — 左下【标题摘要】小脚。Jing(图1):「其他都横屏显示了,
     * 左下角的内容还是竖屏显示。」那块是 #cssos-watch-caption(app.watch-cinema-caption.js,
     * W1115): 标题 / `single · ♪1 5:07` / 一句说明 —— 正是他截图里躺着没转的三行。
     *
     * 它从来不在这张名单上, 所以整条链(摆位 + 幕布)都没管过它。
     *
     * 搬的还是【同一组关系】, 不另定数:
     *   竖屏 CSS 是 position:absolute; left:14px; right:14px; bottom:58px
     *   → 画布里 fit:"width" + fitInset:14(左右各 14)、padY:58(离画布底 58)。
     * 58 这个数在竖屏的意思是「浮在底栏上方一行」, 搬进画布后意思一个字没变。
     *
     * 它的定位全部来自样式表规则、没有一行内联, 所以 clearOne 退回去时是干净的
     * —— 不会重演 W2387 那种「剥了别人的内联」。 */
    { id: "cssos-watch-caption",     ax: "center", ay: "bottom", fit: "width", fitInset: 14, padY: 58 },
    /* W2488 — 62 → 120。**这是上面那条带出来的, 不是顺手。**
     * 竖屏下两者本来是错开的(caption 58..111 / danmu 120 起), 我把 caption 按 58 搬进画布,
     * 而 danmu 停在 62 → 弹幕正好压在小脚那三行上, 是我造成的重叠。
     * 改回竖屏真值 120, 两者重新回到竖屏时的上下关系。
     * (原 W2370 注释留档: 「padY 62 = 底栏(10 贴边 + 42 高) + 10 间隙」—— 那是按底栏推出来的
     *  派生值, 当时名单里还没有 caption。真源一直是竖屏那个 bottom:120。) */
    { id: "cssos-watch-danmu",       ax: "left",   ay: "bottom", maxH: 200, padY: 120 },
    /* CSSOS_WAVE_2487 20261213 — 水印舞台。Jing:「如水印ID…明明媒体都横屏显示了,
     * 他还在坚持竖屏显示。」实测 #watch-share-info-chip 身上从来没有 data-mv-chrome-rot,
     * 它一直按竖屏躺在画面上。
     *
     * 水印不能直接进这张名单: 它是 Sora 式【随机浮水印】, 每隔一阵自己改 left/top 百分比
     * (reposition() in app.watch-ui.js)。placeOne 会按 ax/ay 把它钉死在某个角上,
     * 等于把那个特性删掉。
     *
     * 所以给它套一层 fill 舞台 —— 这正是 #cssfx-center-burst / #cssfx-spark 的办法:
     * 层本身变成横幅画布(100vh 宽 × 100vw 高), **里面按百分比定位的东西自动按横幅重排,
     * 一行坐标数学都不用改**。水印的 left:x% / top:y% 从此对的是横幅, 不是竖视口。
     *
     * 为什么这次敢用包裹层(头部注释说过右轨不能用): 右轨的 buildRail() 每轮都把轨拽回
     * #watch-panel, 而水印由 ensureWatchShareInfoChipModule() 创建, 开头就是
     * `if (chip) return chip;` —— 只建一次, 不会被谁拽走。 */
    { id: "cssos-watermark-stage",   fill: true },

    /* CSSOS_WAVE_2489 20261213 — 屏幕最底那条法人行(© 2026 CSS Studio LLC · Washington, DC ·
     * admin@cssstudio.app)。Jing:「底部的©️版权信息…还是竖屏显示。」
     *
     * 它**不在 #watch-panel 里** —— 是 body 的直属子节点(W2114 的硬要求: 任何带 transform
     * 的祖先都会把 position:fixed 变成相对那个祖先定位)。名单里头一个这样的外来户。
     *
     * 所以它必须留在 fixed: 换成 absolute 的话, 包含块变成初始包含块,
     * `top:50%` 算的是【整张文档】的一半 —— 落地页能滚好几屏, 这一行会被甩到视口外面去。
     * fixed 的 50%/50% 才是视口中心, 与其它件(都在满视口的 #watch-panel 里)算出来的一样。
     * → 新增 posn 字段, 只此一例。
     *
     * 关系照搬竖屏: left:0/right:0(满宽, fitInset 0) + bottom:2 → padY 2。 */
    { id: "cssos-site-legal",        ax: "center", ay: "bottom", fit: "width", fitInset: 0, padY: 2, posn: "fixed" },

    /* CSSOS_WAVE_2490 20261213 — 「🔇 Tap for sound」两件。Jing:「甚至"Tap for sound"
     * 也还是竖屏显示。」平台有两个长得像、来历不同的:
     *   #watch-sound-hint            W280 的小提示(静音自播时浮 4 秒)  bottom:64
     *   #cssos-tap-to-play-overlay   W1890 的那条可点的提示条          bottom:18
     * 两个都是 left:50% + translateX(-50%), 搬进画布后 ax:"center" 就是同一个意思。
     *
     * **keepInline 是为这两个专门加的, 不是顺手。** 它们的定位【只有内联、没有样式表规则】,
     * 而且只在创建那一刻写一次(showWatchSoundHintModule 里 `if (!hint)` 之后才 cssText)。
     * 原来的 clearOne 是 removeProperty —— 转一次再转回来, 这两个的 position/left/bottom
     * 就被永久删掉了, 退回静态流, 再也回不到原位。
     * (#cssos-watch-bottomflow 没出这个事, 只是因为 app.watch-bottom-stack.js 每 500ms
     *  会把它的内联重写一遍 —— 那是运气, 不是设计。)
     * 所以给这两个开 keepInline: placeOne 第一次动手前先把原内联拍个快照, clearOne 照原样放回去。 */
    { id: "watch-sound-hint",          ax: "center", ay: "bottom", padY: 64, keepInline: true },
    { id: "cssos-tap-to-play-overlay", ax: "center", ay: "bottom", padY: 18, keepInline: true },

    /* CSSOS_WAVE_2492 20261213 — 「Resumed at m:ss」续播提示(app.resume-progress.js)。
     * body 直属子节点 + position:fixed(同 cssos-site-legal) → posn:"fixed"。
     * 竖屏是 left:50% + bottom:32 → ax:"center", padY:32。
     * keepInline: 它自己在做 translateY 的淡入动画, 我们会盖掉 transform,
     * 收工后必须把它原来的内联原样还回去(它只活 3.3 秒, 但别留破绽)。 */
    { id: "cssos-resume-toast",        ax: "center", ay: "bottom", padY: 32, keepInline: true, posn: "fixed" }
  ];
  /* W2492 — 供「出生即摆正」用的 id 集合(见文件末尾那个 childList 观察器)。 */
  var ITEM_IDS = Object.create(null);
  ITEMS.forEach(function (sp) { ITEM_IDS[sp.id] = sp; });

  var ROT_PROPS = ["position", "left", "top", "right", "bottom",
                   "transform", "transform-origin", "width", "height", "max-height"];

  function panel() { return document.getElementById("watch-panel"); }
  /* W2539 — App 系统真横屏: 画布就是视口本身, 角度 0; 否则视口竖着, 画布转 90°。 */
  function sysL() { return typeof globalThis.cssosSysLandscape === "function" && globalThis.cssosSysLandscape(); }

  /* 唯一判据 —— app.watch-face-crop.js 写的。这里只读, 不自己判方向。
   * W2377 起是三态: "1"=要转 / "0"=不转 / null=还没判定。 */
  function rotFlag() {
    var p = panel();
    return p ? p.getAttribute("data-media-rotated") : null;
  }

  /* ── W2377 幕布: 先转好再露面 ──────────────────────────────────────────────
   *
   * Jing:「胶囊和搜索, 似乎是在检测到横屏媒体之后才匆匆忙忙转为横屏显示, 所以每次都要
   *        先显示为竖屏状态才匆忙转为横屏显示状态, 是否可以参照媒体, 在检测到是横屏媒体
   *        的时候, 先转到横屏显示状态再显示?」
   *
   * 他说的"参照媒体"正中要害: 媒体层早就有这套东西 —— W1930 的
   * armCurtain/dropCurtain(app.watch-face-crop.js),「方向已判定且 transform 已落好
   * → 才揭幕」。**功能键这一层从来没进过幕布**, 所以它们按竖屏先画出来, 等方向判定了
   * 才被我翻过去 —— 屏幕上就是匆忙一转。
   *
   * 照搬那套做法, 不另造: 未判定就不露面, 判定了(无论转不转)、位置摆好了才露面。
   *
   * 用 visibility 而不是 opacity: 顶栏那几件的 opacity 归影院态 10s 空闲淡出管
   * (W2214 第三节写明【刻意保留】), 两者抢同一个属性必然打架。visibility 与它正交。
   * 揭幕时是 removeProperty 而不是设成 visible —— 设死了会把别人对 visibility 的控制也夺走。
   *
   * 硬超时是必须的, 不是保险: 纯音乐 / 纯封面作品的 <video> 可能【永远】拿不到元数据,
   * 旗标就永远停在 null。没有超时 = 那类作品的功能键永远不露面。
   * (face-crop 的幕布同样有 CURTAIN_MS 硬超时, 注释写着「绝不黑屏」—— 同一条纪律。) */
  /* CSSOS_WAVE_2384 20261123 — 幕布【整体停用】。
   *
   * Jing:「一直等待在 logo 呼吸那里, 无法进入平台。」——线上事故, 先恢复服务再查原因。
   *
   * 为什么直接停整个幕布, 而不是继续在里面修:
   * 幕布是今天唯一一处【会把东西藏起来】的机制, 而 Jing 连着两次报的都是"看不见/进不去"。
   * 在一个会致盲的机制里继续猜着改, 等于拿他的时间做二分查找。
   * 停掉 = 回到"先按竖屏显示、再转过去"的旧观感(有一下闪), 但**一定看得见**。
   * 闪一下, 和进不去, 不是一个量级的问题。
   *
   * 代码全部保留、一个字没删, 只用这一个开关短路 —— 查清真因后把它改回 true 即可。 */
  /* CSSOS_WAVE_2389 20261123 — 幕布重新启用。两个真因都已修掉, 不是"再试一次":
   *   W2382  硬超时被 500ms 的 sync 循环一直重置 → 永远不揭幕 → 永久不显示。
   *          已加: 计时中绝不重置 + 揭过不再拉 + 一条不依赖计时器的时间戳兜底。
   *   W2385  观察器监听整篇文档且不合并, 而 sync 里有强制同步布局 → 布局抖动 → 卡死启动页。
   *          已改: rAF 合并 + 只盯 #watch-panel 自己(照搬 app.has-class-bridge.js 的做法)。
   *   W2387  clearOne 无条件剥别人的内联(iPad 底栏跑到顶上)。已加"是不是我写的"守卫。
   * 出事就把这一行改回 false —— 十条致盲规则和整套逻辑都挂在它身上。 */
  var CURTAIN_ENABLED = true;
  var CURTAIN_MAX_MS = 900;
  var curtainTimer = null;
  var curtainReleased = false;
  var curtainArmedAt = 0;
  /* CSSOS_WAVE_2382 20261123 — 修 W2380 的致命错: 幕布永远不揭, 功能键永久不显示。
   *
   * 错在哪: sync() 每 500ms 跑一次, 方向未判定时就调 armCurtain(),
   * 而它每次都 clearTimeout + 重新 setTimeout(900)。**500 < 900 → 那个硬超时永远等不到。**
   * 于是「判不定」的情况(纯音乐作品 / 刚换作品那一瞬)直接变成「永远不显示」。
   *
   * 硬超时写了、注释也写了「绝不黑屏」, 却因为被反复重置而从来没真的响过 ——
   * **「写了一个兜底」和「那个兜底真的会触发」是两件事。**
   * 下次再写这种 setTimeout 兜底, 必须问一句: 它会不会被比它更快的循环一直重置?
   *
   * 两处修正:
   *   1. 已经在计时中就不要重置(除非 force) —— 计时器从此一定会走到头;
   *   2. 揭过幕就不再重新拉上(curtainReleased), 否则超时揭幕后下一个 tick 又拉上,
   *      变成每 900ms 闪一次。只有换作品才复位。 */
  function armCurtain(force) {
    if (!CURTAIN_ENABLED) return;        // W2384 — 停用
    if (!force) {
      if (curtainReleased) return;   // 这一首已经揭过幕了, 别再拉
      if (curtainTimer) return;      // 正在计时, **绝不重置** —— 重置就是 W2380 的那个死局
    }
    var p = panel();
    if (p) p.classList.remove("cssos-chrome-ready");
    try { clearTimeout(curtainTimer); } catch (_e) {}
    /* 硬超时不是保险, 是必需: 纯音乐/纯封面作品的 <video> 可能【永远】拿不到元数据,
     * 旗标就永远停在 null。没有它 = 那类作品的功能键永远不露面。
     * (face-crop 的媒体幕布同样有 CURTAIN_MS 硬超时, 注释写着「绝不黑屏」—— 同一条纪律。) */
    curtainArmedAt = Date.now();
    curtainTimer = setTimeout(dropCurtain, CURTAIN_MAX_MS);
  }
  function dropCurtain() {
    try { clearTimeout(curtainTimer); } catch (_e) {}
    curtainTimer = null;
    curtainReleased = true;          // W2382 — 揭过就不再拉, 直到换作品
    var p = panel();
    if (p) p.classList.add("cssos-chrome-ready");
    /* W2377 留下的逐元素内联残留(升级前已经被打上的)一并清掉, 免得它们永远藏着。 */
    ITEMS.forEach(function (spec) {
      var el = document.getElementById(spec.id);
      if (!el || !el.__cssosChromeCurtained) return;
      el.__cssosChromeCurtained = false;
      try { el.style.removeProperty("visibility"); } catch (_e) {}
    });
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent =
      /* W2548 — 搜索结果列表: 竖着的手机上画布转了 90°, 画布的高 = 屏幕的【短边】, 原来的
       * 62vh 按长边算 → 底下约 1/3 伸出屏幕外看不到。65 = 上边距 7 + 框 42 + 间隙 8 + 下边距 8。
       * App 系统真横屏时 62vh 本来就更小, 取 min 不受影响。 */
      '#watch-panel[data-media-rotated="1"] #watch-search-results{' +
        'max-height:min(62vh,calc(100vmin - 65px)) !important;}' +
      /* CSSOS_WAVE_2380 20261123 — 幕布改成【CSS 规则】, 不再逐元素打内联。
       * Jing:「所有物件, 必须在显示之前, 像媒体本身一样, 先调好横屏显示状态再显示。」
       * W2377 那版是逐元素写 inline visibility 的, 漏在这里: 右轨每轮渲染都
       * `rail.textContent=""` 重建子节点, 搜索框/⋯ 也是按需创建的 ——
       * **拉幕那一刻还不存在的元素自然没被盖住**, 照样先按竖屏露一眼。
       * 换成按【祖先状态】匹配的规则, 元素什么时候生出来都自动被管住。
       * 条件 = 面板上既没有 data-media-rotated(方向未判定), 也没有 .cssos-chrome-ready
       * (硬超时还没到)。纯音乐作品永远判不定, 靠的就是后者。 */
      /* 幕布: 方向未判定(没有 data-media-rotated)且硬超时未到(没有 .cssos-chrome-ready)时,
       * 这十个先不露面 —— 「先转好再露面」, 与媒体层 W1930 的幕布同一条纪律。
       * 用 CSS 规则而不是逐元素内联: 右轨每轮渲染重建子节点、搜索框按需创建,
       * 拉幕那一刻还不存在的元素, 内联盖不住(W2380 的教训)。 */
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssos-watch-social-rail,' +
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssos-watch-bottomflow,' +
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssmv-mv-title,' +
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssos-watch-danmu,' +
      /* W2488 — 小脚一并进幕布: 它和别人一样, 没判定方向之前不许先按竖屏露一眼。 */
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssos-watch-caption,' +
      /* W2490 — 这两件进幕布只是为了齐整, 实际几乎不会被它挡到:
       * 它们是播放被拦之后才出现的, 那时 .cssos-chrome-ready 早就挂上了。 */
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #watch-sound-hint,' +
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssos-tap-to-play-overlay,' +
      /* W2489 — 法人行【刻意不进幕布】: 它在 #watch-panel 外面, 落地页(没有 MV 在播)
       * 也一直显示。拿面板状态去藏它 = 平时就看不见那行法人信息。 */
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssos-watch-backbtn,' +
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssos-mv-flagship-badge,' +
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #watch-exit-cinema,' +
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #watch-search-box,' +
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssfx-center-burst,' +
      '#watch-panel:not([data-media-rotated]):not(.cssos-chrome-ready) #cssfx-spark' +
      '{visibility:hidden !important;}' +
      /* CSSOS_WAVE_2379 — 「舞台宽度」变量。胶囊条和传统字幕原本用 calc(100vw - N) 封顶,
       * 而 100vw 是【设备视口】的宽, 它们真正落进去的却是那块 100vh 宽的横幅画布
       * —— 916 宽的容器里被按 430 掐成 346(实测)。这是 W1927「比错对象」的第三次。
       * 没转时变量就是 100vw, 竖屏逐字等价。 */
      /* W2487 水印舞台的常态: 与 .watch-screen 同大小、不吃点击、与水印同层。
       * 没转屏时 clearOne 会把内联剥光, 剩下这条规则 → 舞台仍是满幅,
       * 水印的百分比照旧对着整幅画面算, **与改动前逐字等价**。
       * z-index 跟水印自己原本的 8 一致 —— 与那圈光芒(::after, z-index:2)的
       * 上下关系一个字没变(W1983)。 */
      '#watch-panel #cssos-watermark-stage{' +
        'position:absolute;inset:0;pointer-events:none;z-index:8;}' +
      ':root{--cssos-stage-w:100vw;}' +
      '#watch-panel[data-media-rotated="1"]{--cssos-stage-w:100vh;}' +
      'html[data-cssos-sys-landscape="1"] #watch-panel[data-media-rotated="1"]{--cssos-stage-w:max(100vw,100vh);}' +
      '#watch-panel[data-media-rotated="1"] #cssos-watch-social-rail{gap:0 !important;}' +
      '#watch-panel[data-media-rotated="1"] #cssos-watch-social-rail .csr-item{gap:1px !important;}' +
      '#watch-panel[data-media-rotated="1"] #cssos-watch-social-rail .csr-ic{' +
        'width:38px !important;height:38px !important;font-size:18px !important;line-height:1 !important;}' +
      '#watch-panel[data-media-rotated="1"] #cssos-watch-social-rail .csr-lbl{' +
        'font-size:8px !important;line-height:1.1 !important;}' +
      '#watch-panel[data-media-rotated="1"] #cssos-watch-social-rail .csr-av{' +
        'width:38px !important;height:38px !important;}' +
      /* 头像上那个 ➕ 关注角标跟着缩, 否则 17px 的圆骑在 38px 头像上显得过大(W1167 的比例) */
      '#watch-panel[data-media-rotated="1"] #cssos-watch-social-rail .csr-follow{' +
        'width:14px !important;height:14px !important;font-size:10px !important;}';
    (document.head || document.documentElement).appendChild(s);
  }
  function clearOne(el) {
    /* CSSOS_WAVE_2387 20261123 — 只清【我自己设过的】, 别人的内联一个字都不许碰。
     *
     * Jing:「图1, iPad 端, 胶囊跑到上面去和搜索框在一起了, 应该在底部, 居中。」
     *
     * 这是我造成的回归。#cssos-watch-bottomflow 在样式表里【没有任何定位规则】——
     * 它的 position:absolute / left / bottom 全是 app.watch-bottom-stack.js 写的内联。
     * 而原来的 clearOne 是【无条件】剥 ROT_PROPS 的: iPad 永远不旋转, 于是 sync 每 500ms
     * 就把别人的 position:absolute 剥掉一次 → 底栏退回文档流 → 跑到面板顶上, 和搜索框挤在一起。
     *
     * 判据用我自己打的 data-mv-chrome-rot 标记: 没有这个标记 = 这一轮不是我摆的,
     * 它身上的内联是别人的财产, 直接返回。
     * **通则: 清理内联样式前先问「这是不是我写的」—— 共享 DOM 上, 删比写危险。** */
    if (!el || el.getAttribute("data-mv-chrome-rot") !== "1") return;
    /* W2490 — 有快照就【照原样放回去】, 没有才删。
     * 删是对的只有一种情况: 这些属性本来就来自样式表, 删掉内联它们自己会回来。
     * 定位只写在内联、且只写一次的元素(「Tap for sound」两件)删了就永远回不来。 */
    var snap = el.__cssosRotSnap;
    ROT_PROPS.forEach(function (k) {
      try {
        if (snap && Object.prototype.hasOwnProperty.call(snap, k) && snap[k]) {
          el.style.setProperty(k, snap[k].v, snap[k].p || "");
        } else {
          el.style.removeProperty(k);
        }
      } catch (_e) {}
    });
    if (snap) { try { delete el.__cssosRotSnap; } catch (_e2) { el.__cssosRotSnap = null; } }
    try { el.removeAttribute("data-mv-chrome-rot"); } catch (_e) {}
  }

  /* CSSOS_WAVE_2547 20261228 — Jing:「搜索框右边的三点按钮和右侧栏顶部的手柄打架了,
   * 是否可以把三点按钮往左边移动一点。」画布矮(手机横屏)时右侧栏几乎顶到上沿, 正好压住 ⋯。
   * 只在真会碰到时让位: ⋯ 挪到右侧栏左边, 搜索框右端同步收短; 行高与左边一概不动。
   * 返回要多让出的宽度(0 = 不碰, 位置照旧)。 */
  function railShift(Lh) {
    var r = document.getElementById("cssos-watch-social-rail");
    if (!r || !r.offsetWidth) return 0;
    var top = Math.max(INSET, (Lh - r.offsetHeight) / 2);
    return top < 8 + 40 + 4 ? Math.max(46, r.offsetWidth) + 8 : 0;   // ⋯: 顶 8 + 高 40 + 留 4
  }

  function placeOne(el, spec, Lw, Lh) {
    var shift = spec.clearRail ? railShift(Lh) : 0;
    /* W2490 — 动手之前拍一次快照(只拍第一次, 之后那些值都是我写的了)。
     * 只给 keepInline 的元素拍: 其余元素的定位来自样式表, 删内联就够, 存快照反而会把
     * 某一刻的瞬时值钉死(bottomflow 的 dock-clear 就是会变的)。 */
    if (spec.keepInline && !el.__cssosRotSnap) {
      var snap0 = {};
      ROT_PROPS.forEach(function (k) {
        try { snap0[k] = { v: el.style.getPropertyValue(k), p: el.style.getPropertyPriority(k) }; } catch (_e) {}
      });
      el.__cssosRotSnap = snap0;
    }
    /* 先把尺寸定了再量 —— dx/dy 要用元素【转后画布里】的真实宽高算, 量错一步全错。 */
    if (spec.fill) {
      /* 铺满整块横幅画布 —— 与画面层逐字同几何(face-crop 第 161-162 行), 于是特效层
       * 和画面严丝合缝。偏移为 0, 不贴边。 */
      el.style.setProperty("width", Lw + "px", "important");
      el.style.setProperty("height", Lh + "px", "important");
    }
    if (spec.fit === "width") {
      var _wi = (spec.fitInset == null) ? INSET : spec.fitInset;
      el.style.setProperty("width", (Lw - 2 * _wi - shift) + "px", "important");
    }
    if (spec.fit === "height") el.style.setProperty("max-height", (Lh - 2 * INSET) + "px", "important");
    if (spec.maxH)             el.style.setProperty("max-height", spec.maxH + "px", "important");

    el.style.setProperty("position", spec.posn || "absolute", "important");
    el.style.setProperty("left", "50%", "important");
    el.style.setProperty("top", "50%", "important");
    /* right/bottom 必须显式放开 —— App 端有 `html.cssos-app #watch-panel ... {inset:0}`,
     * inset 是简写会把四边一起钉死, 只设 left/top 会被拉回铺满。W1909 栽过这一次。 */
    el.style.setProperty("right", "auto", "important");
    el.style.setProperty("bottom", "auto", "important");
    el.style.setProperty("transform-origin", "center center", "important");

    /* 量真实盒子。此刻 transform 还是上一轮的值, 但 getBoundingClientRect 会把 transform
     * 算进去 —— 所以用 offsetWidth/offsetHeight(布局盒, 不含 transform)。 */
    var w = el.offsetWidth || 0;
    var h = el.offsetHeight || 0;

    var padX = (spec.padX == null) ? INSET : spec.padX;
    var padY = (spec.padY == null) ? INSET : spec.padY;

    var dx = 0, dy = 0;
    if (spec.ax === "left")  dx = -(Lw / 2 - padX - w / 2);
    if (spec.ax === "right") dx =  (Lw / 2 - padX - w / 2) - shift;
    if (spec.ax === "center") dx = -shift / 2;
    if (spec.ay === "top")    dy = -(Lh / 2 - padY - h / 2);
    if (spec.ay === "bottom") dy =  (Lh / 2 - padY - h / 2);

    el.style.setProperty(
      "transform",
      "translate(-50%,-50%) rotate(" + (sysL() ? 0 : 90) + "deg) translate(" +
        Math.round(dx) + "px," + Math.round(dy) + "px)",
      "important"
    );
    try { el.setAttribute("data-mv-chrome-rot", "1"); } catch (_e) {}
  }

  /* CSSOS_WAVE_2487 20261213 — 把浮水印收进它自己的舞台。
   * 幂等: 已经在舞台里就什么都不做。水印还没被创建(标题是占位假标题时整个 display:none)
   * 也不做 —— 下一轮 sync 再来。 */
  function adoptWatermark() {
    try {
      /* W2538 — 作品 ID(#watch-work-id)同样是随机浮现的水印, 一起进舞台, 跟着转横屏。 */
      var marks = [document.getElementById("watch-share-info-chip"),
        document.getElementById("watch-work-id")].filter(Boolean);
      var stage = document.getElementById("cssos-watermark-stage");
      marks = marks.filter(function (m) { return !stage || m.parentNode !== stage; });
      if (!marks.length) return;
      if (!stage) {
        var screen = document.querySelector("#watch-panel .watch-screen");
        if (!screen) return;
        stage = document.createElement("div");
        stage.id = "cssos-watermark-stage";
        screen.appendChild(stage);
      }
      marks.forEach(function (m) { stage.appendChild(m); });
    } catch (_e) {}
  }

  /* W2548 — 搜索框和 ⋯ 空闲时是 display:none, 那时量到的高是 0 → 摆出来差半个身位;
   * 搜索框出结果时又会突然变高。ResizeObserver 在【排版之后、画到屏幕之前】触发,
   * 正好赶在露面那一帧之前摆好, 不必等 500ms 的下一拍。 */
  function watchSize(el, spec) {
    if (el.__cssosRotRO || typeof ResizeObserver !== "function") return;
    el.__cssosRotRO = new ResizeObserver(function () {
      if (rotFlag() !== "1" || !el.offsetHeight) return;
      var a = window.innerWidth, b = window.innerHeight, L = sysL();
      try { placeOne(el, spec, L ? a : b, L ? b : a); } catch (_e) {}
    });
    el.__cssosRotRO.observe(el);
  }

  function sync() {
    var p = panel();
    if (!p) return;
    injectStyle();
    adoptWatermark();
    var flag = rotFlag();
    /* W2540 — 播放器关了: 挂在 body 上的那几件(版权行等)要放回原位, 否则首页上还竖着。 */
    if (p.classList.contains("hidden")) {
      ITEMS.forEach(function (spec) {
        if (spec.posn !== "fixed") return;
        var el = document.getElementById(spec.id);
        if (el) try { clearOne(el); el.style.removeProperty("visibility"); } catch (_e) {}
      });
      return;
    }
    /* 还没判定 → 不摆位、也不露面。等 face-crop 拿到真实尺寸写下 "1"/"0" 再说。 */
    if (flag === null && !CURTAIN_ENABLED) {
      /* W2384 — 幕布停用: 方向还没判定就先按【不转】处理并揭幕。
       * 宁可先按竖屏露一下再转过去(旧观感), 也绝不把东西扣在幕布后面。 */
      dropCurtain();
      ITEMS.forEach(function (spec) {
        var el = document.getElementById(spec.id);
        if (el) try { clearOne(el); el.style.removeProperty("visibility"); } catch (_e) {}
      });
      return;
    }
    if (flag === null) {
      armCurtain();
      /* W2382 第二道闸: 不依赖 setTimeout 的兜底。
       * 这一波的教训是【写了兜底 ≠ 兜底真的会响】—— 上一版那个 900ms 超时
       * 被 500ms 的 sync 循环一直重置, 写在那里却从来没触发过, 结果就是永久不显示。
       * 这里直接拿时间戳算: 不管计时器有没有被谁重置/清掉, 超过 CURTAIN_MAX_MS 就揭幕。
       * 两道闸互不依赖 —— 这才叫兜底。 */
      if (curtainArmedAt && Date.now() - curtainArmedAt > CURTAIN_MAX_MS) dropCurtain();
      return;
    }
    var on = (flag === "1");
    /* 横幅画布 = 100vh 宽 × 100vw 高, 与画面层逐字一致(face-crop 第 161-162 行)。 */
    var Lw = (sysL() ? window.innerWidth : window.innerHeight) || 0;
    var Lh = (sysL() ? window.innerHeight : window.innerWidth) || 0;
    ITEMS.forEach(function (spec) {
      var el = document.getElementById(spec.id);
      if (!el) return;
      if (spec.clearRail) watchSize(el, spec);
      try {
        if (on && Lw > 0 && Lh > 0) placeOne(el, spec, Lw, Lh);
        else clearOne(el);
      } catch (_e) {}
    });
    /* 位置已经摆好 → 这一刻才揭幕。顺序反了就等于没装幕布。 */
    dropCurtain();
  }

  globalThis.cssosSyncMvChromeLandscape = sync;

  /* ───────────────────────────────────────────────────────────────────────
   * CSSOS_WAVE_2487 20261213 — 进/出影院态那一刻, 立刻重判方向, 别等轮询。
   *
   * Jing:「搜索框总是在横屏和竖屏之间跳跃, 或者先显示为竖屏, 直到媒体被检测为横屏
   * 之后, 才急急忙忙转为横屏显示。」
   *
   * 实测(375×812 竖视口, 从进影院态开始计时):
   *     t =  390ms  chrome 露面(这一首的幕布早在窗口态就揭过, armCurtain 因
   *                 curtainReleased 直接 return —— 而换态根本不复位这个旗标)
   *     t = 1778ms  data-media-rotated 才翻成 "1"(等的是 face-crop 那个 2 秒轮询)
   *     ──────────  1,388ms, 功能键整整一秒多按竖屏压在画面上, 然后当场翻过去
   *
   * 三个动作, 顺序不能换:
   *   1. armCurtain(true) —— force, 因为 curtainReleased 已经是 true 了,
   *      不 force 就等于没拉幕(这正是上面 390ms 那一行的由来);
   *   2. 让 face-crop 当场重判 —— 数据一件不缺(视频在播、容器矩形换态当帧就定),
   *      1.4 秒纯粹是在等轮询的下一拍;
   *   3. sync() —— 摆好位置再揭幕。顺序反了就等于没装幕布。
   *
   * 节流照搬 W2385 的做法(rAF 合并 + 只盯 #watch-panel 自己): sync 里有强制同步布局,
   * 监听整篇文档 + 不合并 = 布局抖动 = 卡死启动页, 那个坑踩过一次。
   * 另外按【状态字符串】去重 —— #watch-panel 的 class 还挂着 is-live-border /
   * is-waiting 等高频状态, 不去重就是每秒好几次强制布局。 */
  try {
    var __stRaf = 0, __stKey = "";
    var __stageKey = function () {
      var p0 = panel();
      if (!p0) return "";
      return (p0.classList.contains("maximized") ? "M" : "-") +
             (p0.classList.contains("is-cssmv-fullscreen") ? "F" : "-") +
             (document.body.classList.contains("cssos-cinema-mode") ? "C" : "-");
    };
    __stKey = __stageKey();
    var __onStage = function () {
      if (__stRaf) return;
      __stRaf = requestAnimationFrame(function () {
        __stRaf = 0;
        var k = __stageKey();
        if (!k || k === __stKey) return;
        __stKey = k;
        armCurtain(true);
        try {
          if (typeof globalThis.cssosMarkMediaOrientation === "function") {
            globalThis.cssosMarkMediaOrientation();
          }
        } catch (_e) {}
        sync();
      });
    };
    var __wp0 = panel();
    if (__wp0) new MutationObserver(__onStage).observe(__wp0, { attributes: true, attributeFilter: ["class"] });
    if (document.body) new MutationObserver(__onStage).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  } catch (_e) {}

  /* 重放。这几个元素的位置被别的模块反复重写(bottomflow 每轮渲染写内联;
   * 右轨 buildRail 每轮重建子节点; 标题 anchor-* 会改 top/left), 所以不能只设一次。
   * 内联 !important 压得过样式表 !important, 但压不过【同为内联】的后来者 ——
   * 唯一可靠的办法是跟着那些重写之后再写一遍。
   * 这里照抄 face-crop 的 ringKeepAlive 做法(面板开着才跑, 关了就停), 不另造一套节拍。 */
  var timer = null;
  function start() {
    if (timer) return;
    timer = setInterval(function () {
      var p = panel();
      if (!p || p.classList.contains("hidden")) { stop(); sync(); return; }
      sync();
    }, 500);
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } }

  try {
    /* CSSOS_WAVE_2385 20261123 — 观察器必须 rAF 合并, 而且不要监听整篇文档。
     *
     * 原来的写法是「文档里任何一处 class 变动 → 【同步】跑一次 sync()」。
     * 而 sync() → placeOne() 要读 offsetWidth/offsetHeight = **强制同步布局**,
     * 中间还夹着写内联样式 → 读-写-读-写, 典型的布局抖动。
     * 启动和 For-You 渲染那几秒 class 变动每秒几百次, 手机上足以把页面卡死在启动画面
     * (Jing:「一直等待在 logo 呼吸那里, 无法进入平台。」)。
     *
     * **平台早就为同一件事付过一次学费**: app.has-class-bridge.js 的注释写着
     * W490k —— 文档级 :has() 每次 DOM 变动全文档重算, 把 iOS 渲染进程拖崩,
     * 修法就是 rAF 合并(「每帧最多 3 次 querySelector」)。我写这个观察器时没复用那条教训。
     *
     * 两处收紧:
     *   1. rAF 合并 —— 一帧最多跑一次, 照搬 has-class-bridge 的做法;
     *   2. 只盯 #watch-panel 自己的 class / data-media-rotated, 不再 subtree 全文档。
     *      面板还没生出来时才临时盯文档, 一旦拿到就立刻收窄。 */
    var moRaf = 0;
    function moTick() {
      moRaf = 0;
      var p = panel();
      if (p && !p.classList.contains("hidden")) start(); else { stop(); sync(); }
    }
    function moSchedule() {
      if (moRaf) return;
      try { moRaf = requestAnimationFrame(moTick); }
      catch (_e) { moRaf = setTimeout(moTick, 16); }
    }
    var mo = new MutationObserver(function () {
      moSchedule();
      /* 面板一出现就把观察范围从「整篇文档」收窄到「面板自己」。 */
      var p = panel();
      if (p && !mo.__narrowed) {
        mo.__narrowed = true;
        try {
          mo.disconnect();
          mo.observe(p, { attributes: true, attributeFilter: ["class", "data-media-rotated"] });
        } catch (_e) {}
      }
    });
    mo.observe(document.documentElement, {
      attributes: true, subtree: true,
      attributeFilter: ["class", "data-media-rotated"]
    });
  } catch (_e) {}

  /* ── W2492 出生即摆正 ─────────────────────────────────────────────────────
   *
   * Jing:「一旦系统在后台识别到媒体是横屏, 那么所有内容/按钮/搜索框等都必须和媒体一样,
   *        提前转好正确的显示状态, 等到显示的时候就自然而然地使用横屏显示,
   *        而不是先显示竖屏状态, 然后急急忙忙转为横屏显示, 让用户尴尬。」
   *
   * 幕布(W2377)只管【换作品那一刻已经在 DOM 里】的那些。可提示类的东西是【后来才生出来的】:
   * 「Tap for sound」「Resumed at 3:12」都是事发当场 createElement 出来的 ——
   * 它们出生时方向早就判定完了, 幕布已经揭过, 于是只能等 500ms 节拍的下一拍才被转过去。
   * **那半秒就是 Jing 说的尴尬。**
   *
   * 修法不是把节拍调快(那是全局代价), 是【在它出生的同一帧就摆正】:
   * MutationObserver 的回调是微任务, 跑在这一帧渲染【之前】——
   * 在回调里同步 placeOne, 浏览器根本没机会把竖屏那一版画出来。
   * 所以这里**刻意不做 rAF 合并**(与 W2385 那个相反): rAF 合并会推到下一帧, 等于白做。
   *
   * 代价控制住了, 不会重演 W2385:
   *   · subtree: false —— 只看三个容器的直接子节点, 不是整篇文档;
   *   · 先按 id 查表, 名单外的节点【一次布局都不读】, 回调直接返回;
   *   · 名单里的元素本来就极少、且几乎都是一次性的(提示条/蒙层/toast)。 */
  try {
    var __birthMo = new MutationObserver(function (recs) {
      if (rotFlag() !== "1") return;                 // 没转屏 → 什么都不用做
      var Lw = (sysL() ? window.innerWidth : window.innerHeight) || 0, Lh = (sysL() ? window.innerHeight : window.innerWidth) || 0;
      if (!(Lw > 0 && Lh > 0)) return;
      for (var i = 0; i < recs.length; i++) {
        var added = recs[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var n = added[j];
          if (!n || n.nodeType !== 1 || !n.id) continue;
          var spec = ITEM_IDS[n.id];
          if (!spec) continue;
          /* 同步摆正 —— 这一帧还没画, 用户看不到竖屏那一版。 */
          try { placeOne(n, spec, Lw, Lh); } catch (_e) {}
        }
      }
    });
    var __birthWatch = function () {
      try {
        if (document.body && !document.body.__cssosBirthMo) {
          document.body.__cssosBirthMo = 1;
          __birthMo.observe(document.body, { childList: true });
        }
        var p0 = panel();
        if (p0 && !p0.__cssosBirthMo) { p0.__cssosBirthMo = 1; __birthMo.observe(p0, { childList: true }); }
        var scr = document.querySelector("#watch-panel .watch-screen");
        if (scr && !scr.__cssosBirthMo) { scr.__cssosBirthMo = 1; __birthMo.observe(scr, { childList: true }); }
      } catch (_e) {}
    };
    __birthWatch();
    /* 面板/画面框可能比本模块晚出生 —— 跟着已有的 500ms 节拍补挂, 不另开计时器。 */
    var __birthOrigSync = sync;
    sync = function () { __birthWatch(); return __birthOrigSync.apply(this, arguments); };
    globalThis.cssosSyncMvChromeLandscape = sync;
  } catch (_e) {}

  /* W2538 — 搜索框的高度会变(从隐藏到显示、弹出结果列表)。等 500ms 那一拍才重摆, 中间它就按
   * 旧尺寸歪在一边, 看着像在横竖之间跳。尺寸一变就在同一帧里重摆。 */
  try {
    var __sb = null;
    var __sbRo = new ResizeObserver(function () { sync(); });
    var __sbWatch = function () {
      var el = document.getElementById("watch-search-box");
      if (el && el !== __sb) { if (__sb) __sbRo.unobserve(__sb); __sb = el; __sbRo.observe(el); }
    };
    __sbWatch();
    document.addEventListener("focusin", function () { __sbWatch(); sync(); }, true);
    window.addEventListener("cssos:work-id-changed", __sbWatch, { passive: true });
  } catch (_e) {}

  ["resize", "orientationchange"].forEach(function (ev) {
    try { window.addEventListener(ev, sync, { passive: true }); } catch (_e) {}
  });
  /* 换作品 = 方向重新未知 → 立刻拉幕, 别让上一首的方向先露一眼。
   * face-crop 在同一个事件上清旗标, 两边同一拍。 */
  /* 换作品 = 方向重新未知 → 强制重新拉幕(force), 并复位"已揭过"。
   * 这是唯一允许重新拉幕的入口 —— 别处再拉就会闪。 */
  try {
    window.addEventListener("cssos:work-id-changed", function () {
      curtainReleased = false;
      armCurtain(true);
      sync();
    }, { passive: true });
  } catch (_e) {}

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { sync(); start(); }, { once: true });
  } else { sync(); start(); }
})();
