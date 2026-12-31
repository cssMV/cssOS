// CSSOS_WAVE_1172 / W1227 / W1231 / W1232 — 首页: HBO Max 风格。
// 左侧 = 分类侧栏(Home/MV/歌剧/三部曲/短剧/电视剧/电影); 右侧主区:
//   顶部 = featured hero(10 部精选, 与 Apple Top Shelf 同一批, 21:9 大幅, 方向键左右可切 + 6s 自动轮播 + 圆点);
//   下面 = 多行 rails。选一首 → 进影院播放。

import SwiftUI
import Combine
import UIKit   // W1251 — UIApplication.isIdleTimerDisabled(禁屏保)
import AVFoundation   // W1358 — hero 焦点静音预览(AVPlayer)

// W1359 — 黑边可读性修饰: 透明底偶尔露出偏亮的系统窗口色(像白天)时, 白字会糊。
//   多层黑色阴影叠出"描边"效果(SwiftUI 无文字描边 API, 用四向短阴影模拟), 任何底色上都清晰。
extension View {
    func cssBlackEdge() -> some View {
        self
            .shadow(color: .black.opacity(0.85), radius: 1)
            .shadow(color: .black.opacity(0.7), radius: 3)
            .shadow(color: .black.opacity(0.5), radius: 6)
    }
}

/// W1232 — 左侧分类(映射 work_type)。
enum HomeCategory: String, CaseIterable, Identifiable {
    // W1562 — Jing 序: MV / 三部曲 / 歌剧 / 短剧 / 剧集 / 电影。
    case all, mv, trilogy, opera, shortplay, series, film
    var id: String { rawValue }
    /// LocalizedStringKey: SwiftUI Text 自动按 .strings 本地化, 英文默认, 绝不中文硬编码。
    var title: String {
        switch self {
        case .all: return "Home"
        case .mv: return "MV"
        case .opera: return "Opera"
        case .trilogy: return "Trilogy"
        case .shortplay: return "Short Drama"
        case .series: return "Series"
        case .film: return "Movies"   // W1561 — Jing: 对齐业界习惯(Movies 而非 Films)
        }
    }
    /// rail 标题用(纯英文 String, 供 CSSRail.title)。
    var railTitle: String {
        switch self {
        case .all: return "Home"
        case .mv: return "MV"
        case .opera: return "Operas"
        case .trilogy: return "Trilogies"
        case .shortplay: return "Short Dramas"
        case .series: return "Series"
        case .film: return "Movies"   // W1561
        }
    }
    var icon: String {
        switch self {
        case .all: return "house.fill"
        case .mv: return "music.note"
        case .opera: return "theatermasks.fill"
        case .trilogy: return "books.vertical.fill"
        case .shortplay: return "film.fill"
        case .series: return "tv.fill"
        case .film: return "film.stack.fill"
        }
    }
    /// 命中的 work_type(all = 不过滤)。
    var matches: [String] {
        switch self {
        case .all: return []
        case .mv: return ["single", "song", "mv"]
        case .opera: return ["opera"]
        case .trilogy: return ["triptych", "trilogy"]
        case .shortplay: return ["shortplay", "short-play", "drama"]
        case .series: return ["series"]
        case .film: return ["film", "movie"]
        }
    }
    /// W1561 — 该分类对应的创作戏路(尾卡/导演台锁定用)。
    var createFormat: String {
        switch self {
        case .all: return ""
        case .mv: return "single"
        case .opera: return "opera"
        case .trilogy: return "triptych"
        case .shortplay: return "shortplay"
        case .series: return "series"
        case .film: return "film"
        }
    }
}

// CSSOS_WAVE_1523 — 滚动偏移偏好键: 内容顶部相对 ScrollView 的 minY(顶部=0, 下滚变负)。
private struct CSSScrollOffsetKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = nextValue() }
}

struct ContentView: View {
    @State private var allWorks: [CSSWork] = []
    /// W1984g — 回到前台重拉作品列表用(见下方 .onChange(of: scenePhase))。
    @Environment(\.scenePhase) private var scenePhase
    // W1260 — Home 不再默认选中: pickedCategory=nil 时侧栏不高亮任何项, 内容仍按 .all(For You…)。
    @State private var pickedCategory: HomeCategory? = nil
    private var category: HomeCategory { pickedCategory ?? .all }
    @State private var loading = true
    // CSSOS_WAVE_1523 — Jing「循环列表播放」: 记住【整栏队列】+ 起始下标 → 播放器循环整栏。
    /* CSSOS_WAVE_2241 20260927 — 播放器改成 fullScreenCover(item:) 驱动。
     *
     * Jing:「每次播放第一首歌, 都显示这个无标题, 必须回退, 重新播放才行。」——【第三次报同一件事】。
     *
     * 上一轮(W2233b)我加了 .id(...) 想换掉视图身份。那是【治得不彻底的办法】:
     * SwiftUI 的 sheet / fullScreenCover 把内容托管在自己的 presentation host 里,
     * 内容上的 .id 不保证能换掉宿主身份 —— 所以 PlayerView 那个"先被空队列种死的 @State"
     * 依然可能活着。我当时为了"凌晨不动大面积"选了 .id, 这个取舍是错的:
     * 真机上按遥控器照样复现, 而我用 simctl openurl 走同一条 choose() 却过了 —— 
     * 【验证方式和用户的操作不等价, 于是得到了一个假绿灯】。
     *
     * 正解是让队列【跟着 presentation 一起传进去】: item 非空才 present, 内容闭包直接拿
     * r.queue / r.start, 根本没有"present 了但队列还没到"的中间态 —— 结构上不可能再出现空队列。
     * ContentView 里 createRef / ifilmRef / infoRef 本来就是这个写法, 这不是新发明, 是回到既有模式。
     */
    struct PlayRef: Identifiable {
        let id: String          // 每次播放都不同 → presentation 必是新身份
        let queue: [CSSWork]
        let start: Int
    }
    @State private var playRef: PlayRef?
    /* CSSOS_WAVE_2231 20260927 — 顶排「More Info」落点(csstv://info/<id>)。
     * 用 item: 而不是 isPresented: —— 深链带着 id 进来, 两者必须原子, 分成
     * 「先设 id、再翻开关」会在开关翻起来那一帧读到上一首的 id。 */
    @State private var infoRef: InfoRef?
    struct InfoRef: Identifiable { let id: String }
    // CSSOS_WAVE_1523 — Jing「侧栏滚过 hero 后隐藏」: 追踪滚动偏移, 滚过 hero 就藏侧栏(不挡下方栏目), 回滚再显。
    @State private var sidebarVisible = true
    // W1550 — 彻底修复进场焦点闪烁: 冷启动头 0.6s 侧栏【不可聚焦】, 让 hero 首帧起就独占默认焦点,
    //   不再与侧栏 logo 抢焦(抢焦→闪回 logo→用户一按就退出)。0.6s 后再放开侧栏。
    @State private var sidebarArmed = false
    @State private var heroFocusTick = 0                // W1552 — bump → FeaturedHero 把焦点确定性按回 hero
    // W1555 — 焦点驱动的侧栏显隐(确定性, 不靠滚动量): 焦点在下方栏目=藏; 在 hero/侧栏=显。
    @State private var railFocused = false
    // W1557 — hero↔侧栏【确定性跨越】: bump 即用 @FocusState 直接把焦点钉到对面(硬过 resetFocus 启发式)。
    @State private var sidebarFocusTick = 0
    @StateObject private var auth = CSSAuth()           // W1249 登录
    /* CSSOS_WAVE_2251 — i18n。body 里读一下 i18n.revision, 字典异步到货时这棵树自动重建。
     * 故意【不用 .id(revision)】: .id 是整棵拆了重建, tvOS 上焦点会被甩飞(冷启动那 0.6s
     * 侧栏抢焦的老毛病就是这么来的)。读 @Published 只触发 body 重算, 视图身份不变, 焦点留在原处。*/
    @ObservedObject private var i18n = I18n.shared
    @State private var showLogin = false
    @State private var showSearch = false               // W1277 搜索
    @State private var createRef: CreateRef? = nil       // W1564 — 导演台(item 携带锁定戏路, 原子呈现, 避免 isPresented 读到过期 seed)
    @State private var showActors = false               // W1560 — 数字演员目录(套用桌面端)
    @State private var ifilmRef: IFilmRef? = nil        // W1549 — 互动多线程电影播放屏(Slice 3)
    @Environment(\.resetFocus) private var resetFocus   // W1552 — 侧栏挂载后把焦点按回 hero
    @Namespace private var focusNS
    @Namespace private var sidebarNS   // W1283 — 侧栏独立焦点域(hero 往左 resetFocus 跳回)

    // W1367 — tvOS 纯欣赏: 直接进影院(无创作、无 gating)。
    // W1523 — Jing「循环列表」: 不再只传单个作品, 而是把【该作品所在的整栏列表】+ 起始下标交给播放器,
    //   播放器循环整栏(hydrate 逐个在播放器内做)。无论从哪个作品进, 都循环那一整栏。
    /* CSSOS_WAVE_2315 — 刚创作+作曲完的作品 → 直接开播(Jing:「生成成功就播放」)。
     *
     * 刻意与深链 csstv://work/<id> 走【同一条】路, 因为那条路已经为 W2233 付过学费:
     * 塞一个裸 id 的空作品进队列就开播, 播放器里显示 Untitled 且播不了, 必须退一步重播 ——
     * 根因是 hydrate 当时补不回来。所以这里也是【先 fetchWorkById 取全, 再开播放器】。
     * 取不到才退回裸 id(不比以前差), 由 PlayerView 自己 hydrate。
     *
     * 新作品刚落库, feed(allWorks)里还没有它, 所以不走 choose() 那条"在已有栏目里找"的路。 */
    private func openCreatedWork(_ workId: String) {
        Task {
            let w = await CSSBackend.fetchWorkById(workId)
            await MainActor.run {
                playRef = PlayRef(id: "\(workId)#created#\(Date().timeIntervalSince1970)",
                                  queue: [w ?? CSSWork(id: workId)], start: 0)
            }
        }
    }

    private func choose(_ w: CSSWork, in list: [CSSWork]) {
        guard !w.isComingSoon else { return }              // W1560 — 占位卡不可播放
        if w.isCreateCard {                                // W1561 — 尾卡 → 进导演台, 锁定该栏戏路(format 随 item 原子带入)
            createRef = CreateRef(format: w.createFormat ?? "")
            return
        }
        let lst = list.filter { !$0.isCreateCard && !$0.isComingSoon }   // 滤掉创作尾卡 + 占位卡(纯欣赏)
        let q = lst.isEmpty ? [w] : lst
        let si = q.firstIndex(where: { $0.id == w.id }) ?? 0
        playRef = PlayRef(id: "\(w.id)#\(si)#\(Date().timeIntervalSince1970)", queue: q, start: si)
    }

    /// 当前分类下的作品。
    private func works(for cat: HomeCategory) -> [CSSWork] {
        if cat == .all { return allWorks }
        return allWorks.filter { cat.matches.contains(($0.workType ?? "").lowercased()) }
    }
    // W1576 — Jing: hero 尾部加回创作入口卡(与栏目尾卡一致, format 随分类锁定, 选中进导演台)。
    //   (W1367 曾为 App Store 3.1.1「对买闭嘴」移除; Jing 决定加回, 3.1.1「碰了再说」。)
    private var featured: [CSSWork] {
        // W2567 — Jing「和 Apple Top Shelf 一样设为 10」: 同一个数, 同一批, 见 CSSBackend.featuredCount。
        Array(works(for: category).prefix(CSSBackend.featuredCount)) + [CSSWork.createCard(category.createFormat)]
    }
    private var rails: [CSSRail] {
        if category == .all { return CSSBackend.buildRails(allWorks) }
        let f = works(for: category)
        // W1560/W1561 — 选中的空分类显示占位卡; 每栏末尾追加锁定该栏戏路的创作尾卡。
        let base = f.isEmpty ? [CSSWork.comingSoon("More coming soon")] : f
        return [CSSRail(id: category.rawValue, title: category.railTitle,
                        works: base + [CSSWork.createCard(category.createFormat)], icon: category.icon)]
    }

    // W1240 — 通栏: 内容(hero+rails)铺满整屏, 侧栏浮在其上。收起态侧栏宽度, 给 rails 让位。
    private let sidebarCollapsedW: CGFloat = 130

    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.clear.ignoresSafeArea()   // W1307 — tvOS 无 systemBackground 常量; 透明=直接显示苹果系统窗口背景色本身

            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if loading {
                        ProgressView().scaleEffect(1.6).frame(maxWidth: .infinity, minHeight: 500)
                    } else if featured.isEmpty && rails.isEmpty {
                        Text(tr("Nothing here yet"))
                            .font(.system(size: 28, weight: .medium))
                            .foregroundStyle(.white.opacity(0.6))
                            .frame(maxWidth: .infinity, minHeight: 500)
                    } else {
                        if !featured.isEmpty {
                            FeaturedHero(works: featured, focusNS: focusNS, sidebarNS: sidebarNS, onSelect: { choose($0, in: featured) }, focusTick: heroFocusTick, onHeroFocused: { if railFocused { withAnimation(.easeInOut(duration: 0.25)) { railFocused = false } } }, onCrossToSidebar: { sidebarFocusTick += 1 })
                            // W1278 — 默认焦点改由 hero 内第一个胶囊承担(.prefersDefaultFocus 在 capsuleSegment i==0)
                        }
                        VStack(alignment: .leading, spacing: 24) {
                            ForEach(rails) { rail in
                                RailRow(rail: rail, onSelect: { choose($0, in: rail.works) },
                                        onFocused: { if !railFocused { withAnimation(.easeInOut(duration: 0.25)) { railFocused = true } } })
                            }
                        }
                        // W1342 — Jing: 真通栏。侧栏竖列只到 Today's Picks, 卡片在其下方不会被盖 → 内容贴到最左,
                        //   只留一点安全区(防电视过扫描切边)。
                        .padding(.leading, 60)
                        .padding(.top, 28)
                        .ignoresSafeArea(.container, edges: .horizontal)
                    }
                }
                .padding(.bottom, 80)
                // W1523 — 报告内容相对 ScrollView 的顶部偏移(用于侧栏滚过 hero 后自动隐藏)。
                .background(GeometryReader { g in
                    Color.clear.preference(key: CSSScrollOffsetKey.self,
                                           value: g.frame(in: .named("cssScroll")).minY)
                })
            }
            .coordinateSpace(name: "cssScroll")
            .focusSection()
            .ignoresSafeArea(.container, edges: .top)   // W1308 — Jing: 整个滚动内容顶到屏顶, 不留任何顶部安全区
            // W1523 — 滚过 hero(≈21:9 高度的一半多) → 藏侧栏(不挡下方栏目); 回滚上来再显。
            .onPreferenceChange(CSSScrollOffsetKey.self) { minY in
                let scrolledDown = -minY
                let heroH = UIScreen.main.bounds.width / CSS_CINEMA_RATIO
                let show = scrolledDown < heroH * 0.55
                if show != sidebarVisible {
                    withAnimation(.easeInOut(duration: 0.25)) { sidebarVisible = show }
                }
            }
            // W1245 — ScrollView 正常遵守安全区: hero 内容与 For You 同基准(safe+leading)→ 对齐;
            //   hero 背景图在 .background{} 内单独 ignoresSafeArea 满铺通栏。

            // 侧栏浮层(压在 hero 之上)。
            // W1552 — 彻底修进场抢焦: 冷启动头 0.8s【根本不渲染侧栏】。不存在的视图绝无可能抢焦点 →
            //   此刻 hero 是屏上唯一可聚焦项 → 必然独占默认焦点(比 .disabled 硬得多; .disabled 在某些设备
            //   /时序下仍被焦点引擎纳入评估而抢走)。就绪后淡入, 挂载不会移动已在 hero 的焦点。
            if sidebarArmed {
                CategorySidebar(selected: $pickedCategory, auth: auth, onLoginTap: { showLogin = true }, onSearch: { showSearch = true }, onCreate: { createRef = CreateRef(format: "") }, onActors: { showActors = true }, onFocused: { if railFocused { withAnimation(.easeInOut(duration: 0.25)) { railFocused = false } } }, focusTick: sidebarFocusTick, onCrossToHero: { heroFocusTick += 1 }, focusNS: focusNS, sidebarNS: sidebarNS)
                    .focusScope(sidebarNS)   // W1283 — 侧栏自成焦点域, 供 hero 往左 resetFocus 跳回
                    .focusSection()
                    // W1555 — 焦点在下方栏目 → 藏侧栏(不挡内容); 焦点在 hero/侧栏 → 显。确定性, 不靠滚动量。
                    .opacity(railFocused ? 0 : 1)
                    .allowsHitTesting(!railFocused)
                    .transition(.opacity)
            }
        }
        .focusScope(focusNS)
        .ignoresSafeArea(.container, edges: .top)   // W1309 — 第四次: 整个界面延到屏顶, 顶部零安全区(hero 真正顶到头)
        .background(Color.clear.ignoresSafeArea())   // W1307 — 透明=苹果系统窗口背景色
        .onAppear {
            UIApplication.shared.isIdleTimerDisabled = true   // W1251 — cssTV 运行时禁屏保
            // W1552 — hero 独占焦点稳定后再挂载侧栏(0.8s 扛过慢设备如 Apple TV 4K 的焦点引擎就绪时序);
            //   挂载后再延一拍把焦点【按回 hero】(防慢设备上挂载瞬间被侧栏抢焦, 双保险)。
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
                withAnimation(.easeIn(duration: 0.3)) { sidebarArmed = true }
                // 挂载侧栏后连 bump 几拍 focusTick, 用确定性 @FocusState 把焦点强按回 hero(硬过慢设备上侧栏的抢焦)。
                for d in [0.05, 0.25, 0.6] {
                    DispatchQueue.main.asyncAfter(deadline: .now() + d) { heroFocusTick += 1 }
                }
            }
        }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false }
        /* W2241 — 队列【跟着 presentation 一起进来】。
         *
         * 病根(W2233b 查清但没治彻底): PlayerView 的 `@State work` 是在 init 里用构造参数种下的,
         * 而 @State 只认第一次。实测日志:
         *     [PlayerView.init] queue=0 …… title=【空队列】   ← SwiftUI 先用空队列建了一次
         *     [PlayerView.init] queue=1 …… title=鶴の恩返し    ← 后面都对, 但已经晚了
         * 于是 work 永远停在那个空作品上 → 标题 nil 显示 "Untitled"。
         * 退一步再进好使, 是因为弹窗销毁重建、拿到了新身份。
         *
         * 上一版用 .id(...) 想换身份 —— 不够: sheet/fullScreenCover 的内容托管在自己的
         * presentation host 里, 内容上的 .id 不保证换得掉宿主。
         * item: 则根本没有"已 present 但队列还没到"的中间态, 结构上装不下空队列。 */
        .fullScreenCover(item: $playRef) { ref in
            PlayerView(queue: ref.queue, startIndex: ref.start)
        }
        /* CSSOS_WAVE_2222 20260927 — 顶排横幅的深链: csstv://work/<id> → 直接开那一首。
         * 不这么做的话, 顶排选中只能把 App 拉起来、落在首页, 用户还得自己再找一遍 ——
         * 那就不算"选中顶排就看到并能进去"。
         *
         * feed 可能还没回来(冷启动点顶排最常见), 所以分两种情况:
         *   · feed 已有这一首 → 走 choose(), 与平常点卡片完全同一条路(队列/循环整栏一致);
         *   · feed 还没回来  → 用 id 造一条最小 CSSWork 直接进播放器, 由 PlayerView 自己
         *     hydrate(它本来就会 hydrate, W1523)。不等 feed = 不让用户盯着首页干等。 */
        .onOpenURL { url in
            guard url.scheme?.lowercased() == "csstv" else { return }
            /* csstv://work/<id> —— 顶排 Play(直接开播)
             * csstv://info/<id> —— 顶排 More Info(只看描述, 不播)   [W2231]
             * 两条深链【必须分流】。上一版 TopShelf 把 playAction 与 displayAction 赋了
             * 同一个 action, 所以两个按钮做同一件事 —— Jing 一眼就看出来了。 */
            let parts = url.pathComponents.filter { $0 != "/" }
            let host = url.host?.lowercased() ?? ""
            guard let wid = parts.last, !wid.isEmpty else { return }
            switch host {
            case "info":
                infoRef = InfoRef(id: wid)
            case "work":
                if let hit = allWorks.first(where: { $0.id == wid }) {
                    choose(hit, in: allWorks)
                } else {
                    /* CSSOS_WAVE_2233 20260927 — 冷启动深链(顶排 Play)必须【先把作品取全再开播放器】。
                     *
                     * Jing:「每次进入, 播放的时候, 不管是哪一首, 总是显示无标题, 无法播放,
                     *        必须退后一步, 重新播放才可以。」
                     *
                     * 原来这里直接塞一个【裸 id 的空作品】进队列就开播: 没有标题(显示 Untitled)、
                     * 没有任何可播地址。指望播放器里的 hydrate 去补 —— 而 hydrate 当时解析不出东西
                     * (信封形状对不上, 见 CSSBackend.WorkEnvelope 的 W2233 注释), 于是永远补不回来。
                     * 退回首页再播之所以好使, 是因为那时 feed 已经加载, 走的是字段齐全的市场行。
                     *
                     * 现在: 先取市场行(带音轨/子部/时长), 取到了再开播放器 —— 一次就能播。
                     * 万一取不到(网络断/作品已下架), 仍按老路开, 至少不比以前差。 */
                    Task {
                        let w = await CSSBackend.fetchWorkById(wid)
                        await MainActor.run {
                            playRef = PlayRef(id: "\(wid)#deeplink#\(Date().timeIntervalSince1970)",
                                              queue: [w ?? CSSWork(id: wid)], start: 0)
                        }
                    }
                }
            default:
                return
            }
        }
        // W2231 — 顶排 More Info: 作品简介屏(描述性文字), 看完可以直接 Play。
        .fullScreenCover(item: $infoRef) { ref in
            WorkInfoView(workId: ref.id,
                         known: allWorks.first(where: { $0.id == ref.id })) { w in
                choose(w, in: allWorks.contains(where: { $0.id == w.id }) ? allWorks : [w])
            }
        }
        .fullScreenCover(isPresented: $showLogin) {
            LoginView(auth: auth)
        }
        .fullScreenCover(isPresented: $showSearch) {
            SearchView(allWorks: allWorks) { w in showSearch = false; choose(w, in: allWorks) }
        }
        // W1547 — 恢复创作: Siri Remote 🎙 说「CSS, …」→ CreateView → /api/agent/chat。
        .fullScreenCover(item: $createRef) { ref in
            CreateView(auth: auth, defaultFormat: ref.format, onIFilm: { fid in
                // W1549 — 命中互动电影意图 → 关创作页, 稍后开播放屏(等 cover 收完再开, 免叠盖冲突)。
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { ifilmRef = IFilmRef(id: fid) }
            }, onPlayWork: { wid in
                createRef = nil
                openCreatedWork(wid)
            })
        }
        // W1560 — 数字演员目录(套用桌面端 /api/actors)。
        .fullScreenCover(isPresented: $showActors) {
            DigitalActorsView(auth: auth, onPlayWork: { wid in
                showActors = false
                openCreatedWork(wid)
            })
        }
        // W1549 — 互动多线程电影播放屏《时间帝国》。
        .fullScreenCover(item: $ifilmRef) { ref in
            IFilmPlayerView(ifilmId: ref.id)
        }
        // W1365 — TV 全免费: 删去付费门 alert(原引导站外 cssstudio.app 购买 = App Store 3.1.1 雷)。
        .task {
            // W2251 — i18n 字典与作品列表并行拉。字典走盘上缓存起步, 这一趟只是更新;
            //   拉不到就还是盘上那份/英文, 不阻塞首屏。
            async let dict: Void = I18n.shared.refresh()
            await auth.restore()
            allWorks = await CSSBackend.fetchFeed()
            await dict
            CSSBackend.writeTopShelfCache(allWorks)   // W1575 — 写共享容器, 供 Top Shelf 扩展直接读(零网络)
            loading = false
        }
        .onChange(of: auth.isSignedIn) { _, signed in
            if signed { Task { allWorks = await CSSBackend.fetchFeed() } }  // 登录后重拉 → 带 viewer_orders 解锁已购
        }
        /* CSSOS_WAVE_1984g 20260826 — Jing:「TV 版读的数据为什么不是最新的?」
         * 数据源没问题(cache-control: no-store), 是【从来没有在回到前台时重拉过】:
         * .task 只在视图首次出现时触发一次, tvOS 把 app 挂起后再切回来 → 还是上次那批。
         * 只有彻底退出重开才会刷新, 而遥控器上没人会这么做。
         * 补上 scenePhase: 每次回到 .active 重拉一次(no-store, 命中的一定是最新)。 */
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active else { return }
            Task {
                let fresh = await CSSBackend.fetchFeed()
                if !fresh.isEmpty {
                    allWorks = fresh
                    CSSBackend.writeTopShelfCache(fresh)
                }
            }
        }
        // W1564 — Jing「Menu 键应退回上一级, 而非退出平台」: 选中某分类时 Menu → 回 Home(清 pickedCategory);
        //   已在 Home(category==.all)则不接管 → 交系统默认(退出/回 tvOS 主屏)。
        .onExitCommand(perform: category == .all ? nil : {
            withAnimation(.easeInOut(duration: 0.25)) { pickedCategory = nil }
        })
    }
}

/// W1240 — 扁平按钮风格: 去掉 tvOS 默认白色焦点底。焦点态由我们自己用品牌绿变色表达。
struct FlatButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.contentShape(Rectangle())
    }
}

/// W1252 — 平台招牌【选中爆 emoji】效果(可复用): 选中元素背后随机大 emoji + 字心不断爆小 emoji 烟花。
///   用于侧栏选中项、激活胶囊。active=false 时完全不渲染(零开销)。
struct EmojiBurstEffect: View {
    var active: Bool
    var seed: Int = 0
    var bigEmojiSize: CGFloat = 80     // 背景大 emoji
    var bigPeriod: Double = 0          // W1276 — 0 = 选中【爆一次即停】; >0 = 每隔此秒重爆(便宜 1s tick 触发)
    var smallSize: CGFloat = 22
    var smallSpread: CGFloat = 72
    var smallN: Int = 12
    var rightBias: Bool = false
    var leftBias: Bool = false   // W1314 — 向左半边爆(最后一位胶囊用, 与激活的右甩对冲)
    private let pool = CSSFx.petals
    private let bigLife: Double = 1.8
    private let window: Double = 3.0   // W1576 — 缩到粒子实际寿命(3.0s), 少重绘空帧更省 CPU (越短越省)
    @State private var playing = false
    @State private var startT: Double = 0
    @State private var fireSeed: Int = 0
    @State private var fireToken = 0
    @State private var lastFire = -999.0
    private let tick = Timer.publish(every: 1.0, on: .main, in: .common).autoconnect()

    var body: some View {
        ZStack {
            if active && playing {
                // 只在一次爆的 3.6s 窗口内跑(7fps); 爆完即停, 空闲不再重绘。
                TimelineView(.periodic(from: .now, by: 0.18)) { ctx in   // W1576 — 7fps→~5.5fps, 几乎看不出, 全局省 CPU
                    let t = max(0, ctx.date.timeIntervalSinceReferenceDate - startT)
                    ZStack {
                        bigPop(t)
                        ForEach(0..<smallN, id: \.self) { spark($0, t) }
                    }
                    .allowsHitTesting(false)
                }
            }
        }
        .onAppear { if active { fire() } }
        .onChange(of: active) { _, a in if a { fire() } else { playing = false } }
        .onReceive(tick) { _ in
            guard active, bigPeriod > 0 else { return }
            if Date().timeIntervalSinceReferenceDate - lastFire >= bigPeriod { fire() }   // 周期重爆
        }
    }

    private func fire() {
        fireToken += 1
        let tok = fireToken
        startT = Date().timeIntervalSinceReferenceDate
        lastFire = startT
        fireSeed = seed &+ Int(startT.truncatingRemainder(dividingBy: 100000))   // 每次爆重随机
        playing = true
        DispatchQueue.main.asyncAfter(deadline: .now() + window) {
            if fireToken == tok { playing = false }                              // 窗口结束 → 停
        }
    }

    /// 大 emoji: 一次弹入→停留→淡出(bigLife 内), 然后消失。
    @ViewBuilder
    private func bigPop(_ t: Double) -> some View {
        if t < bigLife {
            let s = CSSFx.centerPop(t / bigLife)
            Text(pool[abs(fireSeed) % pool.count])
                .font(.system(size: bigEmojiSize))
                .scaleEffect(CGFloat(s.scale))
                .opacity(s.opacity * 0.82)
        }
    }

    /// 小 emoji: 每颗【时长随机(1.7~3.0s)】→ 错开淡出(不同时淡); 冲出→冻结→原地淡。
    private func spark(_ i: Int, _ t: Double) -> some View {
        let dur = 1.7 + CSSFx.rnd(i, fireSeed) * 1.3
        let p = min(1.0, t / dur)
        let r1 = CSSFx.rnd(i, fireSeed &+ 3)
        let r2 = CSSFx.rnd(i, fireSeed &+ 5)
        let r3 = CSSFx.rnd(i, fireSeed &+ 9)
        let r4 = CSSFx.rnd(i, fireSeed &+ 13)
        let ang: Double = leftBias ? (r1 * 1.55 - 0.775) * .pi + .pi   // 左半边(右半镜像 180°)
            : rightBias ? (r1 * 1.55 - 0.775) * .pi                    // 右半边
            : r1 * 2 * .pi                                             // 全向
        let dist: CGFloat = CGFloat((7 + r2 * 22) / 29) * smallSpread
        let emoji = pool[Int(r3 * Double(pool.count)) % pool.count]
        let fontVar: CGFloat = 0.6 + CGFloat(r4) * 0.9
        let s = CSSFx.sparkOut(p)
        let halo = CSSFx.haloColor(i &+ fireSeed)
        return Text(emoji)
            .font(.system(size: smallSize * fontVar))
            .scaleEffect(CGFloat(s.scale))
            .offset(x: CGFloat(cos(ang)) * dist * CGFloat(s.travel),
                    y: CGFloat(sin(ang)) * dist * CGFloat(s.travel))
            .shadow(color: halo.opacity(0.85), radius: 7)
            .opacity(s.opacity)
    }
}

/// W1235 — 侧栏焦点项(用于折叠/展开判定)。
enum SidebarItem: Hashable {
    case avatar, favorites, search, create, actors, category(HomeCategory)
}

/// W1549 — 互动电影 fullScreenCover(item:) 的 Identifiable 载体(id = ifilm 图谱 id)。
struct IFilmRef: Identifiable { let id: String }
/// W1564 — 导演台呈现载体: 锁定戏路随 item 原子带入(""=自由选)。
struct CreateRef: Identifiable { let id = UUID(); let format: String }

/// W1232 / W1235 — 左侧分类侧栏(HBO 左导航), 可折叠/展开:
///   收起 = 只显图标(窄); 焦点进入侧栏任一项 = 展开显图标+标签(宽)。标签全英文(i18n)。
struct CategorySidebar: View {
    /* W2251 — i18n 订阅点。@ObservedObject 只要【声明】就订阅了 objectWillChange,
     * 不要求 body 里读到它(那是 @Observable 宏的规矩, 不是 ObservableObject 的)。
     * 每个用 tr() 的 View 都要有这一行: 字典是异步到货的, 父 body 重算时子视图
     * 属性没变 → SwiftUI 跳过子 body → 那一屏永远停在英文(W2251 实测栽过)。
     * 【不用 private】: 私有存储属性会把 memberwise init 降级, 带参构造的视图会编不过。*/
    @ObservedObject var i18n = I18n.shared
    @Binding var selected: HomeCategory?       // W1260 — nil = 不高亮(Home 不默认)
    @ObservedObject var auth: CSSAuth          // W1249 登录态
    var onLoginTap: () -> Void
    var onSearch: () -> Void                   // W1277 搜索入口
    var onCreate: () -> Void                   // W1547 — 创作入口(恢复)
    var onActors: () -> Void = {}              // W1560 — 数字演员入口(套用桌面端)
    var onFocused: () -> Void = {}             // W1555 — 侧栏获焦 → 通知宿主(保持侧栏显示)
    var focusTick: Int = 0                     // W1557 — 宿主 bump → 确定性把焦点钉到侧栏(落 Favorites, 绝不 logo)
    var onCrossToHero: () -> Void = {}         // W1557 — 侧栏按右 → 请求宿主把焦点钉回 hero
    var focusNS: Namespace.ID                   // W1278 — 右键跳 hero 第一个胶囊用
    var sidebarNS: Namespace.ID                 // W1283 — 本侧栏焦点域(hero 往左跳回的默认目标在此)
    @Environment(\.resetFocus) private var resetFocus   // W1278 — 主动把焦点送到默认目标
    @FocusState private var focus: SidebarItem?
    @State private var expanded = false        // W1236 — 防抖: 焦点项间跳动的 nil 闪烁不立即收起
    @State private var avatarTick = 0          // W1274 — 每次聚焦头像 → 立即重爆一次

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            // logo/头像合体徽章(整套 logo)。W1274: 未登录点=登录; 已登录点=【切换账号】(登出+重新登录)。
            Button {
                if auth.isSignedIn { Task { await auth.signOut(); onLoginTap() } }
                else { onLoginTap() }
            } label: {
                HStack(spacing: 12) {
                    LogoAvatarBadge(loggedIn: auth.isSignedIn, avatarURL: auth.user?.avatar, burstTick: avatarTick)
                        /* W2252 — Jing:「logo 向左移动一点, 与左侧栏在同一条线上」「应该中心线对齐」。
                         * 判据是【量出来的】, 不是推出来的: 1920×1080 截图里 logo 亮斑中轴 x=144.0,
                         * 行图标中轴 x=119.5 → 差 24.5。补满 24.5 即两条中心线重合。
                         * (别照 112 宽 vs .frame(width:34) 去推 (56-17)=39 —— 那是假设两者左沿齐平
                         *  才成立, 实际不齐, 推出来的数比真差值大了 15。量, 不要推。)
                         * 用 offset 不用 padding: offset 不参与布局, 展开态那行文字不会跟着被拖走。*/
                        .offset(x: -24.5)
                    if expanded {
                        Text(auth.isSignedIn ? (auth.user?.name ?? auth.user?.email ?? tr("Account")) : tr("Sign in"))
                            .font(.system(size: 19, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.85))
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)   // W1252 — 完整显示, 哪怕溢出压到视频上
                            .shadow(color: .black.opacity(0.8), radius: 3)
                        Spacer()
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .scaleEffect(focus == .avatar ? 1.06 : 1.0)
            }
            .buttonStyle(FlatButtonStyle())
            .focused($focus, equals: .avatar)
            .onMoveCommand { handleMove($0) }   // W1275 — 头像也接管方向键(左/右收标签, 上下导航)
            .padding(.bottom, 10)

            // W1561 — Jing 侧栏新序: logo / Home / 收藏 / 导演入口 / 数字演员 / 搜索 / (其余分类)。
            //   Home 与 收藏 之间不再留 HBO 空行。
            row(icon: HomeCategory.all.icon, label: tr(HomeCategory.all.title), item: .category(.all), active: selected == .all) {
                selected = .all
            }
            row(icon: "heart.fill", label: tr("Favorites"), item: .favorites) { }
            // W1556 — 导演入口(原 Create 升级): 选戏路 + 开拍。按住 🎙 说「CSS, …」。
            row(icon: "megaphone.fill", label: tr("Direct"), item: .create) { onCreate() }
            // W1560 — 数字演员入口(套用桌面端目录)。图标用双人像, 与 Opera 的戏剧面具区分。
            row(icon: "person.2.fill", label: tr("Actors"), item: .actors) { onActors() }
            row(icon: "magnifyingglass", label: tr("Search"), item: .search) { onSearch() }

            ForEach(HomeCategory.allCases.filter { $0 != .all }) { cat in
                row(icon: cat.icon, label: tr(cat.title), item: .category(cat), active: selected == cat) {
                    selected = cat
                }
                // W1552 — 删掉侧栏的 prefersDefaultFocus(Home): 它在挂载时与 hero 争默认焦点, 慢设备(4K)上
                //   侧栏赢 → 焦点落 logo。删掉后侧栏不再声称默认目标, hero 的 prefersDefaultFocus 独赢。
            }
            Spacer()
        }
        /* W2252 — Jing:「左侧栏整体再往上一点点, 不要让最后一个图标掉在框框外」。
         * 实测: 末项图标 y 799..822, 绿框底边 y=802 → 跨出 20。上移 24 后末项 775..798, 整个进框。
         * 代价说清楚: 60 是 tvOS 标准安全区顶部(W1312), 36 已进安全区内 24。本机(4K)实测不裁,
         * 但老电视开 overscan 有可能啃到 logo 顶。若真机上看到被裁, 改走"压行距"那条路
         * (spacing 6→4 + logo .padding(.bottom,10)→0 也能省出 26), 顶边就能留在 60。*/
        .padding(.top, 36)
        .padding(.horizontal, expanded ? 24 : 18)
        .frame(width: expanded ? 360 : 130)   // W1277 — 加宽, 让 Short Drama 等长标签放得下(略压卡片可接受)
        .frame(maxHeight: .infinity)
        // W1245 — Jing: 内容右移对齐 For You 后不再和侧栏打架, 侧栏背景【直接透明】(无底)。
        // W1557 — 宿主请求跨到侧栏: 确定性把焦点钉到【Favorites】(第一项, 绝不 logo → 不会一按就退)。
        .onChange(of: focusTick) { _, _ in focus = .favorites }
        .onChange(of: focus) { _, newValue in
            if newValue == .avatar { avatarTick += 1 }   // W1274 — 聚焦头像即重爆一次
            if newValue != nil {
                onFocused()   // W1555 — 侧栏获焦 → 保持侧栏显示(反藏)
                if !expanded { withAnimation(.easeInOut(duration: 0.22)) { expanded = true } }
            } else {
                // 焦点离开: 延迟 0.2s 再收起; 期间焦点回到侧栏任一项就不收(消除项间跳动抖动)。
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                    if focus == nil { withAnimation(.easeInOut(duration: 0.22)) { expanded = false } }
                }
            }
        }
    }

    private func row(icon: String, label: String, item: SidebarItem,
                     active: Bool = false, action: @escaping () -> Void) -> some View {
        let hot = active || focus == item     // 选中或聚焦
        return Button(action: action) {
            HStack(spacing: 16) {
                Image(systemName: icon)
                    .font(.system(size: 24, weight: hot ? .heavy : .semibold))   // 选中: 图标加粗
                    .frame(width: 34)
                    // W1274 — 遥控器卡死根治: 菜单改回【选中(active)才爆】, 导航(聚焦)时不再每项 spin 一个
                    //   TimelineView 饿死焦点输入; 选中(按下)才爆。Home 默认不选中→不爆。
                    .background(
                        EmojiBurstEffect(active: active, seed: abs(String(describing: item).hashValue),
                                         bigEmojiSize: 64, bigPeriod: 0, smallSize: 16, smallSpread: 175,
                                         smallN: 18, rightBias: true)   // W1276 — 选中爆一次即停
                            .frame(width: 180, height: 120).allowsHitTesting(false)
                    )
                if expanded {
                    Text(label)
                        .font(.system(size: 22, weight: hot ? .bold : .medium))   // 选中: 文字加粗
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)   // W1277 — 完整显示(如 Short Drama), 不截断
                    Spacer(minLength: 0)
                }
            }
            // W1237/1240 — 无白底框: 聚焦/选中都【变品牌绿】, 像 Home; 其余半透白。
            .foregroundStyle(hot ? Color.green : Color.white.opacity(0.72))
            .padding(.vertical, 12).padding(.horizontal, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(FlatButtonStyle())
        .focused($focus, equals: item)
        .onMoveCommand { handleMove($0) }   // W1275 — 接管方向键: 左/右收标签, 上下手动导航
    }

    // W1275 — 侧栏可聚焦项的视觉顺序(手动导航用)。
    private var orderedItems: [SidebarItem] {
        // W1561 — 与新视觉序一致: logo / Home / 收藏 / 导演 / 演员 / 搜索 / (其余分类)。
        var arr: [SidebarItem] = [.avatar, .category(.all), .favorites, .create, .actors, .search]
        for cat in HomeCategory.allCases where cat != .all {
            arr.append(.category(cat))
        }
        return arr
    }
    private func moveFocus(_ delta: Int) {
        guard let cur = focus, let idx = orderedItems.firstIndex(of: cur) else { return }
        let ni = idx + delta
        if ni >= 0 && ni < orderedItems.count { focus = orderedItems[ni] }
    }
    // W1275 — Jing 铁律: 左侧菜单【无论往左还是往右, 文字标签都收起】; 往右还离开侧栏进内容。
    private func handleMove(_ dir: MoveCommandDirection) {
        switch dir {
        // W1551 — 上下【交给 tvOS 原生焦点引擎】。此前手动 moveFocus(±1) 会和原生同帧叠加 = 每按一次跳两格
        //   → 相邻/隔一个的栏目永远选不中(收藏/新建/MV/三部曲/系列)。去掉手动上下移动即修。
        case .up, .down: break
        case .left:  withAnimation(.easeInOut(duration: 0.22)) { expanded = false }
        case .right:
            withAnimation(.easeInOut(duration: 0.22)) { expanded = false }
            focus = nil
            // W1557 — 确定性跨到 hero: 请宿主 bump heroFocusTick → FeaturedHero 用 @FocusState 直接钉 focusedCap=0。
            //   不再用 resetFocus(启发式, 慢设备被原生顶回来 = "过不去"根因)。
            onCrossToHero()
        @unknown default: break
        }
    }
}

/// W1234c — 魔镜合体徽章(环 + 中心金球 两层, 分离图)。
///  · 未登录 = 完整 logo: 自转的环 + 中心金球。
///  · 登录后 = 环照常自转; 中心【金球 ↔ 用户头像】每 8s 淡入淡出切换。
/// 切换周期 = orbAvatarFlipSeconds(8s, 沉稳)。环自转 14s/圈。
struct LogoAvatarBadge: View {
    var loggedIn: Bool = false                       // W1249 登录后传 true
    var avatarURL: String? = nil                     // W1249 用户头像
    var burstTick: Int = 0                           // W1274 — 变化即重爆(聚焦头像时)
    private let orbAvatarFlipSeconds = 8.0

    @State private var showOrb = true
    private let flip = Timer.publish(every: 8, on: .main, in: .common).autoconnect()

    var body: some View {
        // W1576 — 魔镜改【图层级无限旋转】: CABasicAnimation 跑在渲染合成器 → 主线程 ~0 CPU, 满 60fps 丝滑;
        //   免疫 SwiftUI withAnimation 掐断 + 前台恢复自动重挂 → 彻底躲开 W1250「登录后停转」。头像正立(不转)。
        ZStack {
            SpinningImage(imageName: (!loggedIn || showOrb) ? "MirrorFull" : "MirrorRing", period: 30.0)   // W1576 — 30s/圈
                .frame(width: 112, height: 112)

            // 登录头像态: 环孔放用户头像(正立不转)。
            if loggedIn && !showOrb {
                Group {
                    if let a = avatarURL, let url = URL(string: a) {
                        AsyncImage(url: url) { img in
                            img.resizable().scaledToFill()
                        } placeholder: {
                            Image(systemName: "person.crop.circle.fill").resizable().scaledToFit()
                                .foregroundStyle(.white)
                        }
                    } else {
                        Image(systemName: "person.crop.circle.fill").resizable().scaledToFit()
                            .foregroundStyle(.white)
                    }
                }
                .frame(width: 58, height: 58)
                .clipShape(Circle())
                .transition(.opacity)
            }
        }
        .frame(width: 112, height: 112)
        // logo/头像中心: 进场 + 聚焦(burstTick 变)时爆一次; bigPeriod 0 = 无常驻自动重爆。
        .background(
            EmojiBurstEffect(active: true, seed: 42, bigEmojiSize: 92, bigPeriod: 0,
                             smallSize: 22, smallSpread: 240, smallN: 18, rightBias: true)
                .frame(width: 200, height: 200).allowsHitTesting(false)
                .id(burstTick)
        )
        .onReceive(flip) { _ in
            guard loggedIn else { return }            // 未登录: 永远完整 logo, 不切头像
            withAnimation(.easeInOut(duration: 0.6)) { showOrb.toggle() }
        }
    }
}

/// W1576 — 图层级无限旋转: CABasicAnimation 跑在渲染服务(合成器), 主线程 ~0 CPU, 满 60fps。
///   免疫 SwiftUI withAnimation(不碰 UIKit 层动画); 前台恢复时自动重挂(CA 在后台会移除动画) → 躲开 W1250。
struct SpinningImage: UIViewRepresentable {
    var imageName: String
    var period: Double   // 一圈秒数

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> UIImageView {
        let iv = UIImageView(image: UIImage(named: imageName))
        iv.contentMode = .scaleAspectFit
        context.coordinator.imageView = iv
        context.coordinator.period = period
        context.coordinator.startObserving()
        context.coordinator.applySpin()
        return iv
    }

    func updateUIView(_ iv: UIImageView, context: Context) {
        if let img = UIImage(named: imageName), iv.image !== img { iv.image = img }
        context.coordinator.period = period
        context.coordinator.applySpin()   // 动画若被移除则重挂
    }

    // W1576 — 关键: 勒住尺寸(否则 UIImageView 按图片原始大小几百 px 撑开 → 巨型 logo)。
    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIImageView, context: Context) -> CGSize? {
        CGSize(width: proposal.width ?? 112, height: proposal.height ?? 112)
    }

    static func dismantleUIView(_ iv: UIImageView, coordinator: Coordinator) {
        coordinator.stopObserving()
    }

    final class Coordinator {
        weak var imageView: UIImageView?
        var period: Double = 14

        func startObserving() {
            NotificationCenter.default.addObserver(self, selector: #selector(reapply),
                                                   name: UIApplication.didBecomeActiveNotification, object: nil)
        }
        func stopObserving() { NotificationCenter.default.removeObserver(self) }
        @objc private func reapply() { applySpin() }

        func applySpin() {
            guard let layer = imageView?.layer, layer.animation(forKey: "spin") == nil else { return }
            let a = CABasicAnimation(keyPath: "transform.rotation.z")
            a.fromValue = 0.0
            a.toValue = 2.0 * Double.pi
            a.duration = period
            a.repeatCount = .infinity
            a.isRemovedOnCompletion = false
            layer.add(a, forKey: "spin")
        }
    }
}

/// CSSOS_WAVE_1231 / W1232 — HBO Max 顶部 featured hero。
/// CSS_CINEMA_RATIO 大幅背景 + 渐变压暗 + 标题/▶Play/♪时长 + 圆点。方向键 ←→ 手动切, 6s 自动轮播。
/// ▶Play 按钮为焦点目标: Select 即播当前; 在其上 ←→ 切精选, ↓ 进下面 rails。
struct FeaturedHero: View {
    /* W2251 — i18n 订阅点。@ObservedObject 只要【声明】就订阅了 objectWillChange,
     * 不要求 body 里读到它(那是 @Observable 宏的规矩, 不是 ObservableObject 的)。
     * 每个用 tr() 的 View 都要有这一行: 字典是异步到货的, 父 body 重算时子视图
     * 属性没变 → SwiftUI 跳过子 body → 那一屏永远停在英文(W2251 实测栽过)。
     * 【不用 private】: 私有存储属性会把 memberwise init 降级, 带参构造的视图会编不过。*/
    @ObservedObject var i18n = I18n.shared
    let works: [CSSWork]
    var focusNS: Namespace.ID                         // W1278 — 第一个胶囊 = 焦点域默认目标(侧栏右键跳来)
    var sidebarNS: Namespace.ID                       // W1283 — 往左跳回侧栏用
    let onSelect: (CSSWork) -> Void
    var focusTick: Int = 0                            // W1552 — 宿主每 bump 一次 → 用【确定性 @FocusState 赋值】
                                                      //   把焦点强按回本 hero 第一个胶囊(挂载侧栏后调用, 硬过 resetFocus 启发式)
    var onHeroFocused: () -> Void = {}                // W1555 — hero 获焦 → 通知宿主(显示侧栏)
    var onCrossToSidebar: () -> Void = {}             // W1557 — hero 最左胶囊按左 → 请求宿主把焦点钉到侧栏

    @Environment(\.resetFocus) private var resetFocus // W1283 — 往左把焦点送回侧栏
    @State private var index = 0
    @State private var pauseAutoUntil: Date? = nil   // W1241 — 用户干预后暂停自动轮播到此刻
    @State private var progFocus = true              // W1558 — 本次 focusedCap 变化是【编程性】(进场/跨越/轮播跟随)
                                                     //   → 不算用户干预, 不暂停轮播。用户真移胶囊时=false → 暂停 10s。
    @FocusState private var playFocused: Bool        // W1244 — Play(=hero)是否聚焦
    @FocusState private var focusedCap: Int?         // W1250 — 当前聚焦的胶囊(遥控器可操作)
    @State private var breathe = false               // W1284 — 下一个胶囊边框呼吸
    @State private var didInitFocus = false           // W1347 — 启动只强制一次初始焦点(绝不反复踢侧栏)
    @State private var kenBurns = false               // W1357 — 聚焦 hero 时封面缓慢推拉(Ken Burns)
    // W1358 — 焦点静音预览(HBO 顶部那条): 聚焦停留 1.2s → 该 MV 静音循环; 失焦/换枝即销毁。
    @State private var previewPlayer: AVPlayer?
    @State private var previewWorkId: String?
    @State private var previewLoopObs: NSObjectProtocol?
    @State private var dwellWork: DispatchWorkItem?

    // W1357 — Apple/HBO 式焦点渐显: hero 被"hover"(=Play 或任一胶囊聚焦)即视为选中态。
    //   焦点在 hero → 元信息渐显 + Ken Burns 推拉 + 压暗加深; 焦点移到 rails/侧栏 → 全部收起。
    private var heroFocused: Bool { playFocused || focusedCap != nil }
    /// 焦点渐显的副信息行(平时藏, 聚焦才浮): 类型 · 分部数 · 时长。
    private var heroMetaLine: String {
        var parts: [String] = []
        if current.isMultiPart {
            let n = current.children?.count ?? 0
            parts.append(n > 0 ? tr("{badge} · {n} parts", ["badge": tr(current.typeBadge), "n": "\(n)"]) : tr(current.typeBadge))
        }
        if !current.durationLabel.isEmpty { parts.append(current.durationLabel) }
        return parts.joined(separator: "   ·   ")
    }

    // W1358 — 焦点静音预览: 防抖 1.2s 后启动, 失焦/换枝/离场即彻底销毁(避开旧 TimelineView 抢焦点+内存坑:
    //   这里用 AVPlayerLayer 直出, 不跑逐帧 SwiftUI; 且只在真有视频(bestVideo)时启, 幻灯片作品不启)。
    private func cancelHeroPreview() {
        dwellWork?.cancel(); dwellWork = nil
        if let o = previewLoopObs { NotificationCenter.default.removeObserver(o); previewLoopObs = nil }
        previewPlayer?.pause()
        previewPlayer = nil
        previewWorkId = nil
    }
    private func scheduleHeroPreview() {
        cancelHeroPreview()
        guard !current.isCreateCard, let v = current.bestVideo, let url = URL(string: v) else { return }
        let wid = current.id
        let work = DispatchWorkItem {
            guard heroFocused, current.id == wid else { return }   // 1.2s 后仍聚焦同一枝才启
            let p = AVPlayer(url: url)
            p.isMuted = true                                       // 画音分层: 预览只放静音视觉
            previewLoopObs = NotificationCenter.default.addObserver(
                forName: .AVPlayerItemDidPlayToEndTime, object: p.currentItem, queue: .main) { _ in
                    p.seek(to: .zero); p.play()                    // 循环
                }
            previewPlayer = p
            previewWorkId = wid
            p.play()
        }
        dwellWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2, execute: work)
    }
    private let timer = Timer.publish(every: 30, on: .main, in: .common).autoconnect()   // W1576 — hero 自动轮播 8s→30s(切换太频繁; 每次切换才爆一次)

    // W1244 — 聚焦 hero 时往里散发品牌绿描边辉光(参照桌面 MV 视频框绿边, 向内发光)。
    private let brandGreen = Color(red: 0.0, green: 0.96, blue: 0.63)   // #00f5a0
    private var focusGlow: some View {
        ZStack {
            Rectangle().stroke(brandGreen, lineWidth: 5)
            Rectangle().stroke(brandGreen.opacity(0.85), lineWidth: 26).blur(radius: 24)
        }
        .allowsHitTesting(false)
    }

    private var current: CSSWork { works[min(index, works.count - 1)] }
    private var n: Int { max(works.count, 1) }
    private func go(_ delta: Int) { withAnimation { index = (index + delta + n) % n } }

    private let capH: CGFloat = 46
    private var capR: CGFloat { capH / 2 }

    // W1250 — 胶囊宪法【凹凸镶嵌】+ 遥控器可操作: 固定顺序, 每段可聚焦。激活段(=index)两端圆(凸);
    //   左侧段凹右、右侧段凹左, 都朝激活咬合。聚焦哪段 → 它即激活(绿)、hero 跟着换。
    private var capsuleTrack: some View {
        // W1527 — Jing「侧栏抢焦 + 过不到 hero」根治: 删掉左侧隐形"桥"。
        //   旧桥(一落焦就 resetFocus 回侧栏)= 侧栏按右 resetFocus(focusNS) 因 prefersDefaultFocus
        //   深嵌 ForEach 失效 → 落到首个 focusable(=桥)→ 被桥立刻弹回侧栏 → 永远过不去。
        //   现在: 无桥; 侧栏→右 resetFocus 落到真胶囊; hero→左 由 onMoveCommand 显式送回侧栏(不误伤胶囊间导航)。
        HStack(spacing: -capR) {
            // W1284 — 旋转胶囊宪法: 激活恒在第一位; 其余按原序排在右; 轮换时滑动重排(下一个边框呼吸)。
            ForEach(rotatedOrder, id: \.self) { i in
                capsuleSegment(i)
                    .zIndex(i == index ? Double(works.count + 1) : Double(works.count - positionInOrder(i)))
            }
        }
        .animation(.easeInOut(duration: 0.5), value: index)   // 重排滑动
        .frame(height: capH)
        .fixedSize(horizontal: true, vertical: false)
        // W1527 — hero 最左胶囊(=激活, positionInOrder 0)按左 → 送回侧栏; 其余左/右=胶囊间导航照旧。
        .onMoveCommand { dir in
            // W1557 — 确定性跨回侧栏: 最左(=激活)胶囊按左 → 请宿主把焦点钉到侧栏 Favorites(与 sidebar→hero 对称)。
            if dir == .left, focusedCap == index { onCrossToSidebar() }
        }
        // W1523 — 默认焦点落 hero 激活胶囊(非 logo): 深嵌 prefersDefaultFocus 失效 → 用 defaultFocus 钉死。
        .defaultFocus($focusedCap, 0)
        .prefersDefaultFocus(true, in: focusNS)   // W1527 — 让 resetFocus(in: focusNS) 可靠落到本胶囊轨(非深嵌, 生效)
    }

    // W1284 — 显示顺序: 把 index(激活)转到第一位, 其后按 work 原序绕回。
    private var rotatedOrder: [Int] { (0..<n).map { (index + $0) % n } }
    private func positionInOrder(_ i: Int) -> Int { ((i - index) % n + n) % n }   // 0=第一位
    /// W2567 — 这一枚写不写标题。枚数少时全写; 多了只写前四枚, 创作卡没有封面所以永远写。
    private func showsTitle(_ i: Int) -> Bool { n <= 7 || positionInOrder(i) < 4 || works[i].isCreateCard }
    /// 下一个等待者(第二位): 边框呼吸提示"时间到我上位"。
    private func isNextWaiting(_ i: Int) -> Bool { n > 1 && positionInOrder(i) == 1 }

    @ViewBuilder
    private func capsuleSegment(_ i: Int) -> some View {
        let active = (i == index)
        let focused = (focusedCap == i)
        // W1284 — 激活恒在第一位, 其余全在它右侧 → 一律凹左(朝左咬合)。
        let side: ConcavePill.Side = active ? .none : .left
        let waiting = isNextWaiting(i)   // 第二位: 边框呼吸
        Button { onSelect(works[i]) } label: {
            capsuleLabel(i, active: active, side: side, waiting: waiting, focused: focused)
        }
        .buttonStyle(FlatButtonStyle())
        .focused($focusedCap, equals: i)
        // W1527 — 默认焦点改由 capsuleTrack 容器级 prefersDefaultFocus 承担(深嵌 ForEach 这层不可靠, 移除)。
    }

    // W1284 — 拆出胶囊内容(给编译器减负, 避免单表达式类型检查超时)。
    @ViewBuilder
    private func capsuleLabel(_ i: Int, active: Bool, side: ConcavePill.Side, waiting: Bool, focused: Bool) -> some View {
        // W1285 — 下一个等待者改【内呼吸】: 仅内部填充色在淡白↔淡绿之间轻微脉动, 不加粗边框。
        let breathingFill: Color = active
            ? Color.green.opacity(0.95)
            : (waiting && !focused ? brandGreen.opacity(breathe ? 0.26 : 0.10) : Color.white.opacity(0.12))
        HStack(spacing: 8) {
            thumb(works[i].coverURL)
                .frame(width: 56, height: 56 / CSS_CINEMA_RATIO)
                .clipShape(RoundedRectangle(cornerRadius: 5))
                .background(
                    // W1310(重加 W1289): 激活(第一位)的小 emoji 特别向右、铺满整条轨道(像甩向最后一位的余晖); 其余常规。
                    EmojiBurstEffect(active: active, seed: i, bigEmojiSize: 60,
                                     bigPeriod: 0,   // W1576 — 取消常驻自动重爆; 聚焦/选中时爆一次即停
                                     smallSize: 16,
                                     smallSpread: active ? 560 : 185,
                                     smallN: active ? 30 : 18,
                                     rightBias: true)
                        .frame(width: 140, height: 90).allowsHitTesting(false)
                )
                .background(
                    // W1313 — Jing: 被甩到【最后一位】的胶囊, 到位后再补几颗小 emoji → 错觉"从第一位带过来的余晖落在这"。
                    EmojiBurstEffect(active: n > 1 && positionInOrder(i) == n - 1,
                                     seed: i &+ 777, bigEmojiSize: 0, bigPeriod: 0,
                                     smallSize: 14, smallSpread: 95, smallN: 8, leftBias: true)   // W1314 — 反向左爆, 与右甩对冲
                        .frame(width: 120, height: 80).allowsHitTesting(false)
                )
            // W2567 — 横幅从 5 部加到 10 部(+创作卡 = 11 枚): 全写标题会冲出屏幕两侧。
            //   前四枚(激活 + 接下来三枚)写标题并限宽, 后面的只留缩略图 → 10 部始终都看得见。
            if showsTitle(i) {
                Text(works[i].isCreateCard ? tr("✨ Create") : (works[i].title ?? tr("Untitled")))
                    .font(.system(size: 16, weight: active ? .bold : .medium))
                    .lineLimit(1)
                    .frame(maxWidth: n > 7 ? (active ? 260 : 120) : nil)
            }
        }
        .foregroundStyle(active ? Color.white : Color.white.opacity(0.72))
        .padding(.leading, active ? 16 : capR + 10)
        .padding(.trailing, side == .right ? capR + 10 : 16)
        .frame(height: capH)
        .background(ConcavePill(side: side).fill(breathingFill))   // W1285 — 内呼吸(填充色微脉动)
        .overlay(ConcavePill(side: side).stroke(active ? Color.clear : Color.white.opacity(0.10), lineWidth: active ? 0 : 1))
        // W1350 — Jing: 删去聚焦时的额外绿描边。聚焦胶囊永远=激活胶囊(已绿填充), 轨道本身有边框, 再描一圈纯属重复。
        //   聚焦反馈仅靠放大即可。
        .scaleEffect(focused ? 1.08 : 1.0)
    }

    @ViewBuilder
    private func thumb(_ cover: String?) -> some View {
        // W1562 — 胶囊缩略图按缩略尺寸降采样(原来每枚都解全尺寸位图 → 5 枚全尺寸=大内存浪费)。
        CSSPosterImage(urlString: cover, targetSize: CGSize(width: 56, height: 56 / CSS_CINEMA_RATIO))
    }

    // W1245 — For You 用 contentLeading(safe 基准); hero 满铺基准多补偿一个安全区(~92pt)落同一左缘。
    static let contentLeading: CGFloat = 210

    var body: some View {
        // W1245 — 关键: hero 内容【遵守安全区】(和 For You 同基准 → 左缘绝对对齐);
        //   只把背景图/渐变/聚焦绿边放进 .background{} 单独【满铺】(ignoresSafeArea), 图仍通栏。
        // W1246 — Jing: 标题/Play/胶囊全部【水平居中】, 彻底不与左侧侧栏打架。
        VStack(alignment: .center, spacing: 14) {
            Spacer()
            Text(current.isCreateCard ? tr("Want an MV like this?") : (current.title ?? tr("Untitled")))
                .font(.system(size: 54, weight: .heavy))
                .foregroundStyle(.white)
                .lineLimit(2)
                .multilineTextAlignment(.center)
                .shadow(radius: 12)
            // W1357 — 焦点渐显的元信息行(Apple/HBO 式): 聚焦 hero 才浮现, 失焦淡出。
            if !current.isCreateCard && !heroMetaLine.isEmpty {
                Text(heroMetaLine)
                    .font(.system(size: 22, weight: .medium))
                    .foregroundStyle(.white.opacity(0.82))
                    .shadow(radius: 6)
                    .opacity(heroFocused ? 1 : 0)
                    .offset(y: heroFocused ? 0 : 8)
                    .animation(.easeInOut(duration: 0.3), value: heroFocused)
            }
            HStack(spacing: 24) {
                Button { onSelect(current) } label: {
                    Label(current.isCreateCard ? tr("Create ✨") : tr("Play"),
                          systemImage: current.isCreateCard ? "wand.and.stars" : "play.fill")
                        .font(.system(size: 24, weight: .bold))
                        .padding(.vertical, 14).padding(.horizontal, 30)
                }
                .buttonStyle(.card)
                .focused($playFocused)
                if !current.durationLabel.isEmpty {
                    Text(current.durationLabel)
                        .font(.system(size: 22, weight: .medium))
                        .foregroundStyle(.white.opacity(0.85))
                }
            }
            capsuleTrack
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 60)
        .padding(.top, 60)
        .padding(.bottom, 14)          // W1250 — Jing: 胶囊再下来一半(30→14), 更贴底
        .frame(height: UIScreen.main.bounds.width / CSS_CINEMA_RATIO, alignment: .bottom)   // W1311 — 画幅铁律: 严格 21:9 超宽屏(满宽到顶)
        .background(alignment: .bottomLeading) {
            ZStack {
                GeometryReader { geo in
                    Group {
                        if current.isCreateCard {
                            // W1259 — 创作卡 hero: 品牌渐变 + 招牌大爆(中央)。
                            ZStack {
                                LinearGradient(colors: [Color(red: 0.02, green: 0.12, blue: 0.08),
                                                        Color(red: 0.0, green: 0.05, blue: 0.04)],
                                               startPoint: .top, endPoint: .bottom)
                                // W1269 — Create 卡无封面: 用一个大 emoji 当封面图(常驻), 招牌爆点缀其上。
                                Text("✨").font(.system(size: 260)).opacity(0.9)
                                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                                // W1272 — Jing「Create hero 卡为何要等」: 改 immediate, 轮到它当 hero 时立即爆(和它的胶囊同时), 不再按 seed 延后。
                                EmojiBurstEffect(active: true, seed: 99, bigEmojiSize: 220, bigPeriod: 0,
                                                 smallSize: 28, smallSpread: 470, smallN: 20).allowsHitTesting(false)   // W1276 周期 12s
                            }
                        } else if let c = current.coverURL {
                            // W1562 — 只加载当前轮播枝的大图, 按屏幕尺寸降采样; 换枝(.id(current.id))即释放旧图。
                            CSSPosterImage(urlString: c, targetSize: geo.size)
                        } else {
                            Color.white.opacity(0.06)
                        }
                    }
                    .frame(width: geo.size.width, height: geo.size.height)
                    .clipped()
                    // W1357 — Ken Burns: 封面极缓推拉(8s 一来回, 常驻一次性点火), 营造"活着"的呼吸感。
                    .scaleEffect(kenBurns ? 1.05 : 1.0)
                    .animation(.easeInOut(duration: 8).repeatForever(autoreverses: true), value: kenBurns)
                    // W1358 — 焦点静音预览: 启动后盖在封面上(仅当前枝), 失焦/换枝即销毁回封面。
                    .overlay {
                        if let pp = previewPlayer, previewWorkId == current.id {
                            VideoSurface(player: pp)
                                .frame(width: geo.size.width, height: geo.size.height)
                                .clipped()
                                .transition(.opacity)
                                .allowsHitTesting(false)
                        }
                    }
                }
                .id(current.id)
                .transition(.opacity)

                // W1357 — 压暗: 聚焦 hero 时渐变加深(标题/元信息更跳); 失焦回浅。
                LinearGradient(
                    colors: [.black.opacity(heroFocused ? 0.92 : 0.78),
                             .black.opacity(heroFocused ? 0.4 : 0.22), .clear],
                    startPoint: .bottomLeading, endPoint: .topTrailing
                )
                .animation(.easeInOut(duration: 0.4), value: heroFocused)

                // CSSOS_WAVE_1464 — 短剧/连续剧/电影目前只有【预告片】: 右上角标明"预告 · 正片 Coming soon",
                // 不让用户以为是正片(资金到位才做正片)。
                if ["shortplay", "short-play", "drama", "series", "film", "movie"]
                    .contains((current.workType ?? "").lowercased()) {
                    VStack(alignment: .trailing, spacing: 6) {
                        Text(tr("TRAILER")).font(.system(size: 22, weight: .heavy))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 16).padding(.vertical, 7)
                            .background(Capsule().fill(Color.red.opacity(0.88)))
                        Text(tr("Full feature coming soon")).font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.85))
                    }
                    .padding(44)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                    .allowsHitTesting(false)
                }

                if playFocused || focusedCap != nil { focusGlow }   // W1244/1250 — Play 或任一胶囊聚焦 → 绿辉光
            }
            .clipped()
            .ignoresSafeArea(.container, edges: [.horizontal, .top])   // W1306 — 大图顶到屏顶(含上边), 不留顶部跑马场
        }
        .ignoresSafeArea(.container, edges: .horizontal)       // W1245 — hero 内容也满铺基准, 与 rails(同满铺)同 leading → 对齐
        .animation(.easeInOut(duration: 0.2), value: playFocused)
        .animation(.easeInOut(duration: 0.6), value: index)
        // W1250 — 遥控器聚焦胶囊 → index 跟随, 并暂停自动轮播 10s(用户干预最高优先级)。
        .onChange(of: focusedCap) { _, f in
            if let f { withAnimation(.easeInOut(duration: 0.4)) { index = f } }
            // W1558 — 编程性变化(进场/跨越/轮播跟随)不暂停; 用户真移胶囊才暂停 10s(干预最高优先)。
            if progFocus { progFocus = false }
            else if f != nil { pauseAutoUntil = Date().addingTimeInterval(10) }
        }
        // W1358 — 焦点静音预览生命周期: 聚焦 hero → 防抖启动; 失焦 → 立即销毁。
        .onChange(of: heroFocused) { _, f in
            if f { scheduleHeroPreview(); onHeroFocused() } else { cancelHeroPreview() }
        }
        // 换枝(聚焦切胶囊 / 自动轮播)→ 先销毁旧预览, 若仍聚焦再为新枝防抖启动。
        .onChange(of: index) { _, _ in
            cancelHeroPreview()
            if heroFocused { scheduleHeroPreview() }
        }
        // W1552 — 宿主挂载侧栏后 bump focusTick → 用确定性 @FocusState 赋值把焦点强按回第一个胶囊(慢设备 4K 也稳)。
        .onChange(of: focusTick) { _, _ in progFocus = true; focusedCap = 0; DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { progFocus = false } }
        .onDisappear { cancelHeroPreview() }
        .onReceive(timer) { _ in
            // W1558 — 进场默认聚焦 hero 后仍要自动轮播(之前 focusedCap!=nil 就 return → 永不轮播 = 割肉)。
            //   现在只在【用户真干预后 10s 内】暂停; 否则照常切, 且【焦点跟随激活胶囊】(编程性, 不触发暂停)。
            if let until = pauseAutoUntil, Date() < until { return }
            pauseAutoUntil = nil
            let wasHeroFocused = (focusedCap != nil)
            let ni = (index + 1) % max(n, 1)
            withAnimation(.easeInOut(duration: 0.5)) { index = ni }
            // W1558 — 轮播会 reshuffle 胶囊、动画中途丢焦 → 焦点被引擎逃到侧栏。故在动画【结束后】(下一拍)
            //   用确定性 @FocusState 把焦点重钉到新激活胶囊, 且标记 progFocus 不触发暂停。仅当轮播前焦点在 hero 时。
            if wasHeroFocused {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.55) {
                    progFocus = true; focusedCap = ni
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { progFocus = false }
                }
            }
        }
        // W1282 — Jing: 进入平台默认焦点 = 第一个胶囊(按确认即播放), 绝不落 logo(一按就退出/登录)。
        .defaultFocus($focusedCap, 0)
        // W1284 — 启动边框呼吸(下一个等待者), 1.1s 一呼一吸。
        .onAppear {
            withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) { breathe = true }
            kenBurns = true   // W1357 — 点火 Ken Burns 推拉(动画在 scaleEffect 上声明)
            // W1347 — Jing: 进入平台默认焦点必须落在第一个激活胶囊(确认即播放), 绝不落侧栏 logo(一按就退出登录)。
            //   .defaultFocus 在多焦点域(侧栏 + hero)下被 logo 抢; 这里启动一次性强制矫正, didInitFocus 守护只跑一次, 不反复踢。
            if !didInitFocus {
                didInitFocus = true
                // W1550 — 侧栏冷启动头 0.6s 已【不可聚焦】(见 ContentView sidebarArmed), hero 独占默认焦点 →
                //   不再需要多档重试硬抢(那正是闪烁根源)。单次 async 钉一下 hero 第一个胶囊即可。
                DispatchQueue.main.async {
                    focusedCap = 0
                    resetFocus(in: focusNS)
                }
            }
        }
    }
}

/// W1239 — 凹凸镶嵌胶囊形状(胶囊宪法核心)。
///   .none = 两端圆(激活/凸); .left = 右端圆、左端半圆凹; .right = 左端圆、右端半圆凹。
struct ConcavePill: Shape {
    enum Side { case none, left, right }
    var side: Side = .none

    func path(in rect: CGRect) -> Path {
        let w = rect.width, h = rect.height, r = h / 2
        var p = Path()
        switch side {
        case .none:
            p.addRoundedRect(in: rect, cornerSize: CGSize(width: r, height: r), style: .circular)
        case .left:
            // 右端凸圆, 左端半圆凹(向 +x 内凹, 嵌邻段圆头)。
            p.move(to: CGPoint(x: 0, y: 0))
            p.addLine(to: CGPoint(x: w - r, y: 0))
            p.addArc(center: CGPoint(x: w - r, y: r), radius: r,
                     startAngle: .degrees(-90), endAngle: .degrees(90), clockwise: false)
            p.addLine(to: CGPoint(x: 0, y: h))
            p.addArc(center: CGPoint(x: 0, y: r), radius: r,
                     startAngle: .degrees(90), endAngle: .degrees(-90), clockwise: true)
            p.closeSubpath()
        case .right:
            // 左端凸圆, 右端半圆凹(向 -x 内凹)。
            p.move(to: CGPoint(x: w, y: 0))
            p.addLine(to: CGPoint(x: r, y: 0))
            p.addArc(center: CGPoint(x: r, y: r), radius: r,
                     startAngle: .degrees(-90), endAngle: .degrees(-270), clockwise: true)
            p.addLine(to: CGPoint(x: w, y: h))
            p.addArc(center: CGPoint(x: w, y: r), radius: r,
                     startAngle: .degrees(90), endAngle: .degrees(270), clockwise: false)
            p.closeSubpath()
        }
        return p
    }
}

/// CSSOS_WAVE_1227 — 一行 rail: 标题 + 横向滚动卡片(tvOS 焦点引擎天然处理左右选中)。
struct RailRow: View {
    /* W2251 — i18n 订阅点。@ObservedObject 只要【声明】就订阅了 objectWillChange,
     * 不要求 body 里读到它(那是 @Observable 宏的规矩, 不是 ObservableObject 的)。
     * 每个用 tr() 的 View 都要有这一行: 字典是异步到货的, 父 body 重算时子视图
     * 属性没变 → SwiftUI 跳过子 body → 那一屏永远停在英文(W2251 实测栽过)。
     * 【不用 private】: 私有存储属性会把 memberwise init 降级, 带参构造的视图会编不过。*/
    @ObservedObject var i18n = I18n.shared
    let rail: CSSRail
    let onSelect: (CSSWork) -> Void
    var onFocused: () -> Void = {}   // W1555 — 本栏任一卡获焦 → 通知宿主"焦点在下方栏目"(藏侧栏)
    // CSSOS_WAVE_1523 — Jing「栏目激活跟随」: 本栏任一卡聚焦 → 栏目=激活态(标题变品牌绿加粗),
    //   焦点离开本栏即收回。与 hero/卡片同一套绿语言, 用户一眼看出"我在哪一栏、要放哪张"。
    @FocusState private var focusedWork: String?
    private let brandGreen = Color(red: 0.0, green: 0.96, blue: 0.63)
    private var railActive: Bool { focusedWork != nil }

    var body: some View {
        // W1245 — rail 标题与卡片左缘由父级 contentLeading 提供, 这里不再加 horizontal padding,
        //   与 hero 标题/Play/胶囊对齐; 卡片右侧可横滑出框。
        VStack(alignment: .leading, spacing: 14) {
            // W1274 — 栏目标题带图标。W1523 — 本栏激活时标题变品牌绿加粗。
            Label(tr(rail.title), systemImage: rail.icon)
                .font(.system(size: 30, weight: railActive ? .heavy : .bold))
                .foregroundStyle(railActive ? brandGreen : .white.opacity(0.95))
                .cssBlackEdge()   // W1359 — 透明底偏亮(像白天)时白字仍可读
                .animation(.easeInOut(duration: 0.2), value: railActive)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 36) {
                    ForEach(rail.works) { w in
                        Button { onSelect(w) } label: { WorkCard(work: w) }
                            .buttonStyle(.card)
                            .focused($focusedWork, equals: w.id)   // W1523 — 追踪本栏哪张卡聚焦
                    }
                }
                .padding(.vertical, 24)   // 给焦点放大留出空间, 不被相邻行裁切
                .padding(.trailing, 80)
            }
        }
        .padding(.bottom, 18)
        .onChange(of: focusedWork) { _, v in if v != nil { onFocused() } }   // W1555 — 卡获焦 → 藏侧栏
    }
}

struct WorkCard: View {
    /* W2251 — i18n 订阅点。@ObservedObject 只要【声明】就订阅了 objectWillChange,
     * 不要求 body 里读到它(那是 @Observable 宏的规矩, 不是 ObservableObject 的)。
     * 每个用 tr() 的 View 都要有这一行: 字典是异步到货的, 父 body 重算时子视图
     * 属性没变 → SwiftUI 跳过子 body → 那一屏永远停在英文(W2251 实测栽过)。
     * 【不用 private】: 私有存储属性会把 memberwise init 降级, 带参构造的视图会编不过。*/
    @ObservedObject var i18n = I18n.shared
    let work: CSSWork
    // CSSOS_WAVE_1523 — Jing「栏目激活跟随」: 聚焦哪张卡 → 它即"激活态"(品牌绿边框+绿光晕+标题绿),
    //   和 hero 激活胶囊同一套绿语言。Select 即播。@Environment(\.isFocused) 读本卡(=Button)是否聚焦。
    @Environment(\.isFocused) private var focused: Bool
    // CSSOS_WAVE_1228 — 画幅铁律: 横屏一律 21:9 电影宽银幕, 绝不 16:9。卡片 480 宽 → 201 高。
    private let cardWidth: CGFloat = 480
    private let cinemaRatio: CGFloat = CSS_CINEMA_RATIO

    private let brandGreen = Color(red: 0.0, green: 0.96, blue: 0.63)

    private var coverH: CGFloat { cardWidth / cinemaRatio }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            // W1326 — 多部作品: 主封面后面垫两张错位卡 = 叠卡(一眼看出是多部) + 右上类型徽章。
            ZStack(alignment: .topTrailing) {
                if work.isMultiPart {
                    RoundedRectangle(cornerRadius: 16).fill(Color.white.opacity(0.12))
                        .frame(width: cardWidth, height: coverH).offset(x: 16, y: -16)
                    RoundedRectangle(cornerRadius: 16).fill(Color.white.opacity(0.20))
                        .frame(width: cardWidth, height: coverH).offset(x: 8, y: -8)
                }
            // W1524/W1526 — 封面裁剪对准人脸: Layer 2 检测出焦点则锚到脸(coverAlignment),
            //   无脸/未检测回落 .top(人物头通常在上, 顶部对齐防削头)。scaledToFill 溢出朝反向裁。
            ZStack(alignment: work.coverAlignment) {
                if work.isCreateCard {
                    // W1259 — 创作尾卡: 品牌渐变 + 招牌大爆 + ✨Create。
                    LinearGradient(colors: [Color(red: 0.03, green: 0.16, blue: 0.10),
                                            Color(red: 0.0, green: 0.06, blue: 0.05)],
                                   startPoint: .top, endPoint: .bottom)
                    // W1269 — 大 emoji 当封面图(常驻)。
                    Text("✨").font(.system(size: 110)).opacity(0.9)
                    EmojiBurstEffect(active: focused, seed: abs(work.id.hashValue) % 97,
                                     bigEmojiSize: 88, bigPeriod: 0, smallSize: 18, smallSpread: 135,
                                     smallN: 16)   // W1576 — 聚焦(滑到)才爆一次; 失焦即停+释放
                        .allowsHitTesting(false)
                    Label(tr("Create"), systemImage: "wand.and.stars")
                        .font(.system(size: 22, weight: .heavy)).foregroundStyle(brandGreen)
                        .shadow(color: .black.opacity(0.6), radius: 4)
                        .offset(y: 54)
                } else if work.isComingSoon {
                    // W1560 — 空分类占位卡: 素净渐变 + 沙漏, 暗示"敬请期待"(不喧宾夺主)。
                    LinearGradient(colors: [Color.white.opacity(0.07), Color.white.opacity(0.02)],
                                   startPoint: .top, endPoint: .bottom)
                    Image(systemName: "hourglass").font(.system(size: 54, weight: .regular))
                        .foregroundStyle(.white.opacity(0.42))
                } else if let c = work.coverURL, let url = URL(string: c) {
                    AsyncImage(url: url) { img in
                        img.resizable().scaledToFill()
                    } placeholder: {
                        Color.white.opacity(0.08)
                    }
                } else {
                    Color.white.opacity(0.08)
                }
            }
            .frame(width: cardWidth, height: coverH)
            // W1350 — Jing: 卡片封面只圆【上边】两角, 下边方角(下方紧接标题/时长等内容, 圆角会割裂)。
            .clipShape(UnevenRoundedRectangle(topLeadingRadius: 16, bottomLeadingRadius: 0, bottomTrailingRadius: 0, topTrailingRadius: 16))
            .overlay(work.isCreateCard
                ? UnevenRoundedRectangle(topLeadingRadius: 16, bottomLeadingRadius: 0, bottomTrailingRadius: 0, topTrailingRadius: 16).stroke(brandGreen.opacity(0.5), lineWidth: 2) : nil)

                // W1326 — 右上类型徽章(多部才显)。
                if work.isMultiPart {
                    Text(tr(work.typeBadge))
                        .font(.system(size: 16, weight: .heavy))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12).padding(.vertical, 5)
                        .background(Capsule().fill(brandGreen.opacity(0.92)))
                        .padding(10)
                }
            }
            .frame(width: cardWidth, height: coverH)
            // W1523 — 聚焦即激活: 品牌绿描边(上圆角同封面) + 向外绿光晕。失焦零渲染。
            .overlay(
                UnevenRoundedRectangle(topLeadingRadius: 16, bottomLeadingRadius: 0, bottomTrailingRadius: 0, topTrailingRadius: 16)
                    .stroke(brandGreen, lineWidth: focused ? 5 : 0)
            )
            .shadow(color: focused ? brandGreen.opacity(0.75) : .clear, radius: focused ? 22 : 0)

            // W1526 — Jing「标题/时长别那么靠边, 有些被截断」: 加左右内衬 + 尾部截断留 padding, 不贴边。
            // 只有【创作尾卡 / 占位卡】的标题是 UI 文案; 真作品的 title 是【内容】, 绝不翻译。
            Text(work.isCreateCard ? tr(work.createTitle)
                 : work.isComingSoon ? tr(work.title ?? "Coming soon")
                 : (work.title ?? tr("Untitled")))
                .font(.system(size: 24, weight: .semibold))
                .foregroundStyle(work.isCreateCard ? brandGreen
                                 : work.isComingSoon ? .white.opacity(0.5)
                                 : (focused ? brandGreen : .white))
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 6)
                .cssBlackEdge()   // W1359
            if !work.isCreateCard && !work.durationLabel.isEmpty {
                Text(work.durationLabel)
                    .font(.system(size: 19, weight: .medium))
                    .foregroundStyle(.white.opacity(0.8))
                    .padding(.horizontal, 6)
                    .cssBlackEdge()   // W1359
            }
            // W1526 — next-up 多部卡: 底行点名【即将播的那一枝】(照 [[next_up_multipart_card_design]])。
            if work.isMultiPart, let first = work.children?.first(where: { ($0.audioURL ?? $0.previewAudio) != nil }) ?? work.children?.first {
                Text("▶ " + (first.title ?? tr("Pt 1")))
                    .font(.system(size: 16, weight: .medium))
                    .foregroundStyle(brandGreen.opacity(0.85))
                    .lineLimit(1)
                    .padding(.horizontal, 6)
                    .cssBlackEdge()
            }
        }
        .frame(width: cardWidth, alignment: .leading)
    }
}

/// W1249 — 登录页(设备码流): 显示 cssstudio.app/tv + 6 位码, 后台轮询, 授权后自动关闭。
struct LoginView: View {
    /* W2251 — i18n 订阅点。@ObservedObject 只要【声明】就订阅了 objectWillChange,
     * 不要求 body 里读到它(那是 @Observable 宏的规矩, 不是 ObservableObject 的)。
     * 每个用 tr() 的 View 都要有这一行: 字典是异步到货的, 父 body 重算时子视图
     * 属性没变 → SwiftUI 跳过子 body → 那一屏永远停在英文(W2251 实测栽过)。
     * 【不用 private】: 私有存储属性会把 memberwise init 降级, 带参构造的视图会编不过。*/
    @ObservedObject var i18n = I18n.shared
    @ObservedObject var auth: CSSAuth
    @Environment(\.dismiss) private var dismiss
    private let brandGreen = Color(red: 0.0, green: 0.96, blue: 0.63)

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            VStack(spacing: 26) {
                Image("MirrorFull").resizable().scaledToFit().frame(width: 120, height: 120)
                Text(tr("Sign in to cssTV"))
                    .font(.system(size: 46, weight: .heavy)).foregroundStyle(.white)
                Text(tr("On your phone or computer, open"))
                    .font(.system(size: 24)).foregroundStyle(.white.opacity(0.8))
                Text("cssstudio.app/tv")
                    .font(.system(size: 38, weight: .bold)).foregroundStyle(brandGreen)
                Text(tr("and enter this code:"))
                    .font(.system(size: 24)).foregroundStyle(.white.opacity(0.8))
                if let code = auth.deviceUserCode {
                    Text(code)
                        .font(.system(size: 78, weight: .black, design: .monospaced))
                        .tracking(10).foregroundStyle(.white)
                        .padding(.vertical, 10).padding(.horizontal, 40)
                        .background(RoundedRectangle(cornerRadius: 18).stroke(brandGreen.opacity(0.5), lineWidth: 2))
                } else {
                    ProgressView().scaleEffect(1.6).padding(.vertical, 30)
                }
                Button(tr("Cancel")) { auth.cancelLogin(); dismiss() }
                    .padding(.top, 18)
            }
            .padding(60)
        }
        .onAppear { Task { await auth.startDeviceLogin() } }
        .onChange(of: auth.isSignedIn) { _, signed in if signed { dismiss() } }
    }
}
