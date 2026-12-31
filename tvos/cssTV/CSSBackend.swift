// CSSOS_WAVE_1172 — 后端桥接(复用现有 cssOS API)。骨架阶段: 拉一批公开作品 + 开箱即播旗舰。
// 只读公开接口, 无需鉴权。真机/模拟器都可直连。

import Foundation
import TVServices   // W2226 — topShelfContentDidChange()

enum CSSBackend {
    /// 线上后端。
    static let baseURL = "https://cssstudio.app"
    // W1575 — App Group 共享容器: app 主体(网络正常)把 Top Shelf 精选写进来, 扩展【直接读、零网络】。
    static let appGroupID = "group.CSSStudio.cssTV"
    /// 把前 10 个精选(id/title/cover/video)写进共享容器, 供 Top Shelf 扩展读取(绕开扩展进程网络限制)。
    /* CSSOS_WAVE_2222 20260927 — Jing:「顶排 App 上方会出现横幅广告…其实一直都还没有实现。」
     *
     * 【为什么以前没实现】三处各缺一块, 缺一块就全盘不成立:
     *   ① 扩展的 entitlements 是【空的】—— 没有 App Group 权限, 读也读不到(已补)。
     *   ② 扩展里写死了三张随包的《时间帝国》JPG, 根本没去读这份缓存(已改)。
     *   ③ 这份缓存只存了封面【URL】, 而扩展进程【没有网络】(本文件原注释自己写着
     *      「扩展直接读、零网络」)—— 给 URL 等于没给。
     *
     * ③ 才是真正的活: 封面必须【下成文件】放进 App Group 的共享【文件容器】,
     * 扩展拿到的是本地 file:// 路径, 零网络也能渲染。UserDefaults 只存清单(路径 + 标题 + id)。
     *
     * 顺带: 每次只保留本轮用到的图, 旧图删掉 —— 顶排就 10 张, 不清理迟早堆成垃圾场。
     */
    /// W2567 — 首页横幅与 Apple Top Shelf 共用这一个数(两边都取 feed 的前 N 部 = 同一批作品)。
    static let featuredCount = 10
    static func writeTopShelfCache(_ works: [CSSWork]) {
        Task.detached(priority: .utility) { await writeTopShelfCacheAsync(works) }
    }

    /// 真正干活的那一半(下载要时间, 绝不能卡住首页)。
    static func writeTopShelfCacheAsync(_ works: [CSSWork]) async {
        guard let ud = UserDefaults(suiteName: appGroupID),
              let container = FileManager.default
                .containerURL(forSecurityApplicationGroupIdentifier: appGroupID) else { return }
        /* CSSOS_WAVE_2224 20260927 — 路径必须在 Library/Caches 之下, 不能直接挂容器根目录。
         * tvOS 不允许 App 往 App Group 容器【根目录】写 —— 真机实测:
         *   NSCocoaErrorDomain 513 "You don't have permission to save the file "topshelf""
         *   / NSPOSIXErrorDomain 1 "Operation not permitted"
         * 苹果对 Apple TV 的本地持久存储有硬限制, 容器里可写的只有 Library/Caches
         * (拉回来的真机容器里也确实只有 Library/Preferences 与 Library/Caches 两处)。
         *
         * 【模拟器完全没有这条限制, 一路绿灯】—— 所以这个洞只有真机会暴露出来。
         *
         * Caches 可能被系统回收, 这里是可以接受的: App 每次拉完 feed 都会重写一遍,
         * 而且苹果本来就是让 tvOS 把这类可再生数据放 Caches。 */
        let dir = container
            .appendingPathComponent("Library/Caches", isDirectory: true)
            .appendingPathComponent("topshelf", isDirectory: true)
        /* CSSOS_WAVE_2224 20260927 — 这一段原来通篇 try?, 把每个错误都吞了。
         * 结果真机上出现了一个【本来不可能】的组合: 清单写成了 10 条, 而 topshelf 目录
         * 根本不存在 —— 因为 createDirectory 失败被吞、data.write 失败也被吞, 条目照样 append。
         * 排查时一点线索都没有。凡是"失败了还继续往下走"的地方, 必须把失败说出来。 */
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        } catch {
            print("[topshelf] 建目录失败 \(dir.path): \(error)")
            return
        }

        var items: [[String: String]] = []
        var keep = Set<String>()
        for w in works.prefix(featuredCount) {
            guard let cover = w.coverURL, !cover.isEmpty, let curl = URL(string: cover) else { continue }
            // 文件名用封面 URL 的哈希 —— 同一张图不重复下载, 不同图必不同名。
            let name = "ts-\(stableHash(cover)).img"
            keep.insert(name)
            let dest = dir.appendingPathComponent(name)
            if !FileManager.default.fileExists(atPath: dest.path) {
                guard let (data, _) = try? await URLSession.shared.data(from: curl), !data.isEmpty else {
                    print("[topshelf] 下载失败 \(cover)")
                    continue
                }
                do { try data.write(to: dest, options: .atomic) }
                catch { print("[topshelf] 落盘失败 \(dest.path): \(error)"); continue }
            }
            /* 清单里【只准出现真的存在的文件】。原来写失败也照样 append, 扩展拿到的就是
             * 一条死路径 —— 顶排那边只会静静地什么都不显示, 查不出所以然。 */
            guard FileManager.default.fileExists(atPath: dest.path) else {
                print("[topshelf] 落盘后文件仍不存在, 跳过: \(dest.path)")
                continue
            }
            var d: [String: String] = ["id": w.id, "title": w.title ?? "cssTV", "file": dest.path]
            if let v = w.bestVideo, !v.isEmpty { d["video"] = v }
            /* W2233 — 顶排轮播的真视频(苹果顶排: 先图, 停留片刻后接着放片)。
             * 只有【真视频】才给; 幻灯渲染的 mp4 不给 —— 见 displayPreviewVideo 的判据。
             * 这里给的是【远程 URL】: 播放由系统做, 不是扩展进程自己拉
             * (所以不受"扩展没有网络"的限制, 和封面必须落地成文件不是一回事)。
             * 也不落盘: 10 个视频几十上百 MB 塞进 tvOS 的 Caches, 换不来什么好处。 */
            // W2585 — a live concert film, when the first part has one, is the better preview.
            let lead = w.playbackParts.first ?? w
            let live = await fetchLiveFilms(workId: lead.id)?
                .first(where: { $0.fits(audioURL: lead.bestAudio ?? "", take: 1) })
            if let pv = live?.url ?? w.displayPreviewVideo, !pv.isEmpty { d["preview_video"] = pv }
            /* CSSOS_WAVE_2231 20260927 — 清单里补上【描述三件套】。
             * Jing:「苹果 TV 显示的是标题和概述说明描述文字, 我们是否也可以那样?」
             * 顶排 .details 样式本来就有 summary / genre / duration / creationDate 四个位,
             * 我们一直只填了 title —— 所以底下一直是空的。不是苹果不给, 是我们没给。
             * 扩展进程【没有网络】, 这些字必须和封面一样【现在就写进清单】, 那边零网络直接用。 */
            let sm = w.summaryText
            if !sm.isEmpty { d["summary"] = sm }
            // W2231b — 落子: 三部曲根行的 style 是空的, 曲风在各 part 身上。
            let gn = w.displayStyle
            if !gn.isEmpty { d["genre"] = gn }
            if let du = w.durationSecs, du > 0 { d["duration"] = String(du) }
            if let ca = w.createdAt, !ca.isEmpty { d["created"] = ca }
            if let on = w.ownerName, !on.isEmpty { d["owner"] = on }
            if let ls = w.availableLangs, !ls.isEmpty { d["langs"] = ls.joined(separator: ",") }
            items.append(d)
        }
        // 清掉本轮没用到的旧图。
        if let old = try? FileManager.default.contentsOfDirectory(atPath: dir.path) {
            for f in old where f.hasPrefix("ts-") && !keep.contains(f) {
                try? FileManager.default.removeItem(at: dir.appendingPathComponent(f))
            }
        }
        if let data = try? JSONSerialization.data(withJSONObject: items) {
            ud.set(data, forKey: "topshelf_items")
        }
        print("[topshelf] 写入完成: 清单 \(items.count) 条, 目录 \(dir.path)")
        /* CSSOS_WAVE_2226 20260927 — 写完必须【通知系统重新拉一次】。
         *
         * 这是整件事缺的第四块, 也是最隐蔽的一块: tvOS 会把 Top Shelf 的内容【缓存起来】,
         * 不会因为我们悄悄改了 App Group 里的文件就去重新问扩展。不通知的话, 顶排会
         * 一直显示上一次拿到的东西 —— 真机上的表现就是【还在放帝国时间那三张图, 而那三张
         * 早就不在包里了】(build 20 实测 0 张)。看着像"新版本没装上去", 其实是系统缓存。
         *
         * topShelfContentDidChange() 是类方法, App 侧调用即可(不需要持有扩展实例)。
         * 放在 ud.set 之后 —— 通知必须晚于数据落定, 早一步系统会拉到旧清单。 */
        TVTopShelfContentProvider.topShelfContentDidChange()
        print("[topshelf] 已通知系统刷新顶排")
    }

    /// 稳定哈希(Swift 的 hashValue 每次进程启动都变种子, 不能用来当文件名)。
    private static func stableHash(_ s: String) -> String {
        var h: UInt64 = 5381
        for b in s.utf8 { h = (h &* 33) &+ UInt64(b) }
        return String(h, radix: 36)
    }

    // MARK: - 开箱即播的旗舰样本(与 visionOS 骨架同一首《混沌の海》, 真实可播放地址)。
    static let flagship = CSSWork(
        id: "100fee69-4d74-4744-a4c0-f3dc88a4ea52",
        title: "混沌の海 · The Sea of Chaos",
        videoURL: "https://cdn.cssstudio.app/artifacts/mv/mv_1777776785412.mp4",
        audioURL: "https://cdn.cssstudio.app/artifacts/audio/aud_100fee69-4d74-4744-a4c0-f3dc88a4ea52.a1.m4a",
        coverURL: "https://cssstudio.app/api/cover-webp/898cabba840c128c6517821a233ac19b.webp",
        durationSecs: 307
    )

    /// 拉「为你创作 / 市场」一批公开作品做大屏网格。失败则退回旗舰单卡, 保证骨架永远有东西播。
    static func fetchFeed(limit: Int = 48) async -> [CSSWork] {   // W1287 — 拉多点, 确保新作(三部曲等)进来供 For You 按时间排
        guard let url = URL(string: "\(baseURL)/api/works/market?limit=\(limit)") else { return [flagship] }
        do {
            let (data, _) = try await URLSession.shared.data(from: url)
            let decoder = JSONDecoder()
            // 后端容错: { works: [...] } / { data: { works: [...] } } / 顶层数组。
            if let env = try? decoder.decode(FeedEnvelope.self, from: data), let list = env.resolved, !list.isEmpty {
                return list
            }
            if let arr = try? decoder.decode([CSSWork].self, from: data), !arr.isEmpty {
                return arr
            }
        } catch {
            print("[CSSBackend] fetchFeed failed:", error)
        }
        return [flagship]
    }

    // CSSOS_WAVE_1560 — 数字演员目录(套用桌面 /api/actors)。origin: synthetic(Original)/civilization(Legends)/real_person;
    //   premium=只看付费; owned=只看我建; archetype=戏路大类; search=名字/文明/人设。gender 在客户端过滤(后端无此参)。
    private struct ActorsEnvelope: Decodable {
        let data: Payload?
        struct Payload: Decodable { let actors: [CSSActor]? }
    }
    static func fetchActors(origin: String = "", premium: Bool = false, owned: Bool = false,
                            archetype: String = "", search: String = "", limit: Int = 200) async -> [CSSActor] {
        var comps = URLComponents(string: "\(baseURL)/api/actors")
        var items: [URLQueryItem] = [URLQueryItem(name: "limit", value: String(limit))]
        if !origin.isEmpty { items.append(URLQueryItem(name: "origin", value: origin)) }
        if premium { items.append(URLQueryItem(name: "premium", value: "1")) }
        if owned { items.append(URLQueryItem(name: "owned", value: "1")) }
        if !archetype.isEmpty { items.append(URLQueryItem(name: "archetype", value: archetype)) }
        if !search.isEmpty { items.append(URLQueryItem(name: "search", value: search)) }
        comps?.queryItems = items
        guard let url = comps?.url else { return [] }
        do {
            // URLSession.shared 的 HTTPCookieStorage 自动带上 cssos_session cookie(owned=1 才需登录; 公开浏览无需)。
            let (data, _) = try await URLSession.shared.data(from: url)
            if let env = try? JSONDecoder().decode(ActorsEnvelope.self, from: data), let list = env.data?.actors {
                return list
            }
        } catch { print("[CSSBackend] fetchActors failed:", error) }
        return []
    }

    // CSSOS_WAVE_1560 — 导演入口(套用桌面端): ✨起草标题+梗概 / 系统荐角。
    struct DirectorDraft: Decodable { let title: String?; let synopsis: String? }
    /// POST /api/director/synopsis {title,civilization} → {title,synopsis}(需登录)。
    static func directorDraft(title: String, civ: String) async -> DirectorDraft? {
        guard let url = URL(string: "\(baseURL)/api/director/synopsis") else { return nil }
        var req = URLRequest(url: url); req.httpMethod = "POST"
        /* CSSOS_WAVE_2310 — 必须显式给够时间。URLSession 默认只有 60s, 而这一趟后端要过一趟 LLM:
         * 线上实测 llm-router 的第一棒(KIE 上的 claude)【每次都挂死 45s 才回落到 gpt】,
         * 剩给真正生成的时间不到 15s → 客户端先超时 → catch → 返回 nil → 屏幕上只剩
         * 「请重试」, 而服务端其实还在正常干活。ifilmNext 早就是 300s, 这几个却漏了。 */
        req.timeoutInterval = 180
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["title": title, "civilization": civ])
        do {
            let (data, _) = try await URLSession.shared.data(for: req)
            return try? JSONDecoder().decode(DirectorDraft.self, from: data)
        } catch { print("[CSSBackend] directorDraft failed:", error); return nil }
    }

    struct CastSlot: Decodable, Identifiable {
        let role: String
        let alignment: String?
        let candidates: [CSSActor]
        var id: String { role }
    }
    private struct RecommendEnvelope: Decodable { let results: [CastSlot]? }
    /// POST /api/cast/recommend {format,civilization} → 每个角色槽的候选(同文明/戏路优先)。
    static func castRecommend(format: String, civ: String, needed: [[String: String]] = []) async -> [CastSlot] {
        guard let url = URL(string: "\(baseURL)/api/cast/recommend") else { return [] }
        var req = URLRequest(url: url); req.httpMethod = "POST"
        req.timeoutInterval = 120   // W2310 — 同上: 荐角也过 LLM, 60s 默认不够
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        // W1578 — 照搬桌面端: 明确告知每个待荐槽的 role+alignment(反派=evil, 配角=neutral), 否则后端返回通用池、反派荐成庄子。
        var body: [String: Any] = ["format": format, "civilization": civ]
        if !needed.isEmpty { body["needed"] = needed }
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        do {
            let (data, _) = try await URLSession.shared.data(for: req)
            return (try? JSONDecoder().decode(RecommendEnvelope.self, from: data))?.results ?? []
        } catch { print("[CSSBackend] castRecommend failed:", error); return [] }
    }

    /// W1279 — 全库搜索(后端 /api/works/market?q= 已支持: 标题/作者/风格/歌词 ILIKE)。
    static func searchWorks(_ q: String, limit: Int = 40) async -> [CSSWork] {
        let trimmed = q.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let enc = trimmed.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
              let url = URL(string: "\(baseURL)/api/works/market?q=\(enc)&limit=\(limit)") else { return [] }
        do {
            let (data, _) = try await URLSession.shared.data(from: url)
            let decoder = JSONDecoder()
            if let env = try? decoder.decode(FeedEnvelope.self, from: data), let list = env.resolved { return list }
            if let arr = try? decoder.decode([CSSWork].self, from: data) { return arr }
        } catch { print("[CSSBackend] searchWorks failed:", error) }
        return []
    }

    /// CSSOS_WAVE_1227 — 把一批作品分成 Apple TV 标准多行 rails(不再一堵扁平卡片墙)。
    /// For You(全部)/ Fresh(最新)/ 按 work_type(歌剧/电影/剧集/三部曲, 每类≥3才出)。
    static func buildRails(_ works: [CSSWork]) -> [CSSRail] {
        guard !works.isEmpty else { return [] }
        var rails: [CSSRail] = []
        // W1274 — Jing: Today's Picks 第一、For You 第二; 每栏标题带 SF Symbol 图标; 末尾追加创作尾卡。
        // W1561 — Jing「找回栏尾创作卡 + 联动」: 每栏末尾追加一张创作尾卡; 通用栏=自由选戏路,
        //   类型栏=锁定该栏戏路(在哪栏创作即该类型, 成品自动归入该栏)。
        func rail(_ id: String, _ title: String, _ icon: String, _ items: [CSSWork], min: Int = 1, create: String = "") {
            guard items.count >= min else { return }
            rails.append(CSSRail(id: id, title: title, works: items + [CSSWork.createCard(create)], icon: icon))
        }
        // ① Today's Picks = 系统推荐: 用后端原生序(置顶/活媒体/curation 在前), 这才是"算法推荐"。
        rail("today", "Today's Picks", "sparkles", works)
        // ② For You — W2567 (Jing「凡是有更新的都算新作品, 排在前面」): 直接用服务端顺序
        //   (置顶 → 最近更新)。客户端不再重排: 以前按 created_at 重排, 刚加了现场版的老作品会被埋掉。
        rail("foryou", "For You", "flame.fill", works)
        // ③ Most Played — 占位排序(后端暂无播放数; TODO 接 play_count)。
        rail("most-played", "Most Played", "chart.bar.fill", works.sorted { $0.id.hashValue > $1.id.hashValue })
        // CSSOS_WAVE_1560 — Jing「右栏 1:1 映射侧栏所有分类(除 Home), 哪怕只有一个预告片; 空分类
        //   也显示占位卡, 绝不隐藏」。侧栏顺序: 收藏 / MV / Opera / Trilogy / Short Drama / Series / Film。
        //   type-栏尾卡锁定该栏戏路(format); 空栏也带尾卡 → 可创作出该栏第一个作品。
        func categoryRail(_ key: String, _ title: String, _ icon: String, _ items: [CSSWork], format: String, empty: String) {
            let base = items.isEmpty ? [CSSWork.comingSoon(empty)] : items
            rails.append(CSSRail(id: "cat-\(key)", title: title, works: base + [CSSWork.createCard(format)], icon: icon))
        }
        func ofType(_ types: [String]) -> [CSSWork] {
            works.filter { types.contains(($0.workType ?? "").lowercased()) }
        }
        categoryRail("favorites", "My Favorites", "heart.fill",
                     works.filter { $0.isOwned }, format: "", empty: "Tap ♥ on any work to save it here")
        categoryRail("mv",        "MV",           "music.note",
                     ofType(["single", "song", "mv"]), format: "single", empty: "More coming soon")
        categoryRail("trilogy",   "Trilogies",    "books.vertical.fill",
                     ofType(["triptych", "trilogy"]), format: "triptych", empty: "More coming soon")
        categoryRail("opera",     "Operas",       "theatermasks.fill",
                     ofType(["opera"]), format: "opera", empty: "More coming soon")
        categoryRail("shortplay", "Short Dramas", "film.fill",
                     ofType(["shortplay", "short-play", "drama"]), format: "shortplay", empty: "More coming soon")
        categoryRail("series",    "Series",       "tv.fill",
                     ofType(["series"]), format: "series", empty: "More coming soon")
        categoryRail("film",      "Movies",       "film.stack.fill",
                     ofType(["film", "movie"]), format: "film", empty: "More coming soon")
        return rails
    }

    /// 拉单首作品的可播放地址(市场卡片常不带 final_mv_url → 用此端点补全)。失败则原样返回。
    static func hydrate(_ work: CSSWork) async -> CSSWork {
        // 已经有画面【和】声音 = 能播, 不必发网络。
        if work.bestVideo != nil, work.bestAudio != nil { return work }
        guard !work.id.isEmpty else { return work }

        /* CSSOS_WAVE_2233 20260927 — 补全【先问市场行】。
         *
         * 作品详情端点(302 → /api/works/public/<id>)实测【不返回 audio_track_1_url,
         * 也不返回 final_mv_url】, 只有 preview_video_url 和封面。拿它去补一个空作品,
         * 补完照样没有音轨 —— 还是播不了。
         * 市场行才是最全的一份: 音轨 / 子部 children / 时长 / 曲风全在
         * (实测 /api/works/market?q=<id> 按 ID 命中, W770 起就支持)。
         * 所以顺序是: 市场行优先, 详情端点兜底。 */
        if let m = await fetchWorkById(work.id),
           m.bestAudio != nil || m.bestVideo != nil || (m.children?.isEmpty == false) {
            var merged = m
            // 调用方手上若已有更好的字段(如首页那行的封面), 不要被覆盖掉。
            merged.title = merged.title ?? work.title
            merged.coverURL = merged.coverURL ?? work.coverURL
            return merged
        }
        if let d = await fetchWorkDetail(id: work.id) {
            var merged = work
            merged.title = merged.title ?? d.title
            merged.videoURL = merged.videoURL ?? d.videoURL
            merged.audioURL = merged.audioURL ?? d.audioURL
            merged.previewVideo = merged.previewVideo ?? d.previewVideo
            merged.previewAudio = merged.previewAudio ?? d.previewAudio
            merged.coverURL = merged.coverURL ?? d.coverURL
            merged.durationSecs = merged.durationSecs ?? d.durationSecs
            merged.style = merged.style ?? d.style
            merged.lyricsPreview = merged.lyricsPreview ?? d.lyricsPreview
            merged.ownerName = merged.ownerName ?? d.ownerName
            return merged
        }
        return work
    }

    /* CSSOS_WAVE_2233 — 按 ID 取【市场行】(最全的一份)。
     * 深链(顶排 Play / csstv://)冷启动时 allWorks 还是空的, 只能靠它把作品补齐。 */
    static func fetchWorkById(_ id: String) async -> CSSWork? {
        guard !id.isEmpty,
              let enc = id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
              let url = URL(string: "\(baseURL)/api/works/market?q=\(enc)&limit=1") else { return nil }
        do {
            let (data, _) = try await URLSession.shared.data(from: url)
            let decoder = JSONDecoder()
            if let env = try? decoder.decode(FeedEnvelope.self, from: data),
               let hit = env.resolved?.first(where: { $0.id == id }) ?? env.resolved?.first { return hit }
        } catch {
            print("[CSSBackend] fetchWorkById failed:", error)
        }
        return nil
    }

    // MARK: - W1247 逐字情绪字幕
    /// 选定语言的字幕(扁平到行)+ 主题 emoji。
    struct CSSSubtitleData {
        let lang: String
        let lines: [CSSSubLine]
        let themeEmoji: [String]
    }

    /// 拉某作品的逐字情绪字幕。language-tracks → subtitle JSON → 选语言(母语优先, 否则 token 最多的)。
    static func fetchSubtitles(workId: String) async -> CSSSubtitleData? {
        // 1) language-tracks 拿 subtitle JSON URL + 母语。
        guard let ltURL = URL(string: "\(baseURL)/api/works/\(workId)/language-tracks") else { return nil }
        var jsonURLStr: String?
        var originLang: String?
        do {
            let (data, _) = try await URLSession.shared.data(from: ltURL)
            let lt = try JSONDecoder().decode(LanguageTracksEnvelope.self, from: data)
            originLang = lt.origin_voice
            jsonURLStr = lt.tracks?.first(where: { $0.subtitle_take1_json_url != nil })?.subtitle_take1_json_url
        } catch { print("[CSSBackend] language-tracks failed:", error) }
        // 兜底: 直接拼 CDN 路径。
        let urlStr = jsonURLStr ?? "https://cdn.cssstudio.app/works/\(workId)/subtitle-take1.json"
        guard let jsonURL = URL(string: urlStr) else { return nil }
        // 2) 拉字幕 JSON。
        do {
            let (data, _) = try await URLSession.shared.data(from: jsonURL)
            let doc = try JSONDecoder().decode(CSSSubtitleDoc.self, from: data)
            guard !doc.languages.isEmpty else { return nil }
            // 3) 选语言: 母语优先, 否则 token 最多的那门。
            func tokenCount(_ l: CSSSubLanguage) -> Int {
                l.sections.reduce(0) { $0 + $1.lines.reduce(0) { $0 + ($1.tokens?.count ?? 0) } }
            }
            let chosen = doc.languages.first(where: { $0.lang == originLang })
                ?? doc.languages.max(by: { tokenCount($0) < tokenCount($1) })
                ?? doc.languages[0]
            // 扁平到行(带 tokens 的)。
            let lines = chosen.sections.flatMap { $0.lines }
            return CSSSubtitleData(lang: chosen.lang, lines: lines, themeEmoji: doc.themeEmoji ?? [])
        } catch { print("[CSSBackend] subtitle JSON failed:", error) }
        return nil
    }

    private struct LanguageTracksEnvelope: Codable {
        let origin_voice: String?
        let tracks: [Track]?
        struct Track: Codable { let lang: String?; let subtitle_take1_json_url: String? }
    }

    // MARK: - W1364 多语言/多声线
    /// 一条可播的语言×声线轨(只取 ready 且有音频的)。
    /// CSSOS_WAVE_2219 — 一条轨里的一个 ♪N。字幕/封面按版本走(W2175: 切到 ♪3 换第 3 张画面),
    /// 为 null 时回退作品级 —— 与桌面端同一套语义, 不另造。
    struct CSSTake: Identifiable {
        let take: Int             // 1-based, 就是 ♪N 的 N
        let label: String         // 给用户看的名字; 缺省 "♪N"
        let url: String
        let durationSecs: Double?
        let subtitleURL: String?
        let coverURL: String?
        var id: Int { take }
    }

    struct CSSLangTrack: Identifiable {
        let lang: String          // orig / zh / ja / en …
        let voice: String         // auto / 具体声线
        let audioURL: String
        let subtitleURL: String?
        let isDefault: Bool
        /// W2219 — 这条轨的全部 ♪N(后端已按 take 升序给)。空数组 = 后端没给, 回退 audioURL 单版。
        var takes: [CSSTake] = []
        var id: String { "\(lang)|\(voice)" }
        /* CSSOS_WAVE_2243 — 多声线胶囊上显示的名字。
         * 'auto' 是"这条语言的默认声线", 直接把 auto 摆给用户看没有意义 ——
         * 用户要认的是"哪一版是哪一版"(多声线胶囊的定义就是让人分得出)。 */
        var voiceLabel: String {
            let v = voice.trimmingCharacters(in: .whitespaces)
            if v.isEmpty || v.lowercased() == "auto" { return isDefault ? "Default" : "Voice" }
            return v.replacingOccurrences(of: "-", with: " ").capitalized
        }
        /// 胶囊显示名(母语锁定时给🔒)。i18n: 英文/语言原生缩写。
        var label: String {
            let base: String
            switch lang.lowercased() {
            case "orig": base = "Original"
            case "zh", "zh-cn", "zh-hans": base = "中文"
            case "ja": base = "日本語"
            case "en": base = "English"
            case "ko": base = "한국어"
            case "fr": base = "Français"
            case "es": base = "Español"
            case "de": base = "Deutsch"
            default: base = lang.uppercased()
            }
            return base
        }
    }

    private struct LangTracksFull: Codable {
        let origin_voice: String?
        let tracks: [T]?
        struct T: Codable {
            let lang: String?; let voice: String?; let status: String?
            let is_default: Bool?; let audio_url: String?; let subtitle_take1_json_url: String?
            // CSSOS_WAVE_2219 20260926 — ♪N。后端 /api/works/:id/language-tracks 从
            // W2116 起就【每条轨都挂 takes 数组】了(src/index.ts: loadWorkTakes),
            // 注释里还点名说"TV / Watch / Vision 仍在读老字段 audio_url, 所以老字段一个不动"。
            // TV 一直没解它 —— 于是一首歌只认 ♪1, 放完就跳下一首。这里把它解出来。
            let takes: [TK]?
            let n_takes: Int?
            struct TK: Codable {
                let take: Int?; let label: String?; let url: String?
                let duration_secs: Double?; let subtitle_url: String?; let cover_url: String?
            }
        }
    }

    // CSSOS_WAVE_2585 20261231 — live concert films on TV.
    // The website reads them from the version list; TV only knew final_mv_url, so it kept showing the
    // older video. Same pairing rule as app.watch-visual-pills.js: lang "live-take<N>@<audio hash>"
    // belongs to that one recording, plain "live-take<N>" to the N-th take.
    struct CSSLiveFilm: Equatable {
        let url: String
        let take: Int
        let audioHash: String
        func fits(audioURL: String, take t: Int) -> Bool {
            audioHash.isEmpty ? take == t : audioURL.contains("aud-" + audioHash)
        }
        init?(lang: String?, url: String?) {
            guard let l = lang, l.hasPrefix("live-take"), let u = url, !u.isEmpty else { return nil }
            let p = l.dropFirst("live-take".count).split(separator: "@", maxSplits: 1)
            guard let first = p.first, let n = Int(first), n > 0 else { return nil }
            self.url = u; take = n; audioHash = p.count > 1 ? String(p[1]) : ""
        }
    }

    private struct VersionsEnvelope: Codable {
        let versions: V?
        struct V: Codable { let video: [Row]? }
        struct Row: Codable { let lang: String?; let url: String? }
    }

    /// Live concert films of one song. nil = the request failed (ask again later), [] = there are none.
    static func fetchLiveFilms(workId: String) async -> [CSSLiveFilm]? {
        guard !workId.isEmpty,
              let url = URL(string: "\(baseURL)/api/works/\(workId)/versions") else { return [] }
        var req = URLRequest(url: url); req.timeoutInterval = 4
        guard let (data, _) = try? await URLSession.shared.data(for: req),
              let env = try? JSONDecoder().decode(VersionsEnvelope.self, from: data) else { return nil }
        return (env.versions?.video ?? []).compactMap { CSSLiveFilm(lang: $0.lang, url: $0.url) }
    }

    /// 拉作品的全部可播语言×声线轨(给影院语言胶囊)。
    static func fetchLanguageTracks(workId: String) async -> [CSSLangTrack] {
        guard let url = URL(string: "\(baseURL)/api/works/\(workId)/language-tracks") else { return [] }
        guard let (data, _) = try? await URLSession.shared.data(from: url),
              let env = try? JSONDecoder().decode(LangTracksFull.self, from: data),
              let ts = env.tracks else { return [] }
        return ts.compactMap { t in
            guard let lang = t.lang, let audio = t.audio_url, !audio.isEmpty,
                  (t.status ?? "ready") == "ready" else { return nil }
            // W2219 — 把 takes 解成结构; 没有 url 的条目丢掉(后端出口挂了也不能让播放端拿不到轨)。
            let tks: [CSSTake] = (t.takes ?? []).compactMap { k in
                guard let u = k.url, !u.isEmpty else { return nil }
                let n = k.take ?? 0
                return CSSTake(take: n, label: (k.label?.isEmpty == false ? k.label! : "\u{266A}\(n)"),
                               url: u, durationSecs: k.duration_secs,
                               subtitleURL: k.subtitle_url, coverURL: k.cover_url)
            }.sorted { $0.take < $1.take }
            return CSSLangTrack(lang: lang, voice: t.voice ?? "auto", audioURL: audio,
                                subtitleURL: t.subtitle_take1_json_url,
                                isDefault: t.is_default ?? false,
                                takes: tks)
        }
    }

    /// 按指定字幕 JSON URL + 语言码取该语言的逐字字幕(语言切换用)。
    static func fetchSubtitle(jsonURL urlStr: String?, lang: String) async -> CSSSubtitleData? {
        let s = urlStr ?? ""
        guard let url = URL(string: s.isEmpty ? "x" : s) else { return nil }
        guard let (data, _) = try? await URLSession.shared.data(from: url),
              let doc = try? JSONDecoder().decode(CSSSubtitleDoc.self, from: data),
              !doc.languages.isEmpty else { return nil }
        let chosen = doc.languages.first(where: { $0.lang == lang })
            ?? doc.languages[0]
        let lines = chosen.sections.flatMap { $0.lines }
        return CSSSubtitleData(lang: chosen.lang, lines: lines, themeEmoji: doc.themeEmoji ?? [])
    }

    // W1259 — 创作台: 把提示词发给后端 AI 助理(开始创作)。返回是否成功送达。
    /// W1548 — 创作意念 → agent。返回 { ok, intent }。intent=="ifilm" → 打开互动电影播放屏(Slice 3)。
    /* CSSOS_WAVE_2310 — 失败时必须带【为什么】。
     *
     * Jing:「每一个生成作品的地方都提示, 请重试。就是系统无法生成。」—— 屏幕上只有
     * 「请重试」, 于是看起来像"系统坏了", 而真因在客户端 60s 默认超时上, 服务端其实还在干活。
     * 「请重试」这种无信息的文案把一个可定位的故障变成了一个不可定位的故障, 这本身是缺陷。
     * 所以 failure 分三类, 文案也分三类: 超时 / 没登录 / 服务端拒绝。 */
    enum CastFailure { case none, timedOut, unauthorized, serverRefused(Int), transport(String) }
    /* CSSOS_WAVE_2315 — work_cards 必须接住。
     *
     * 后端 /api/agent/chat 的响应里本来就有 work_cards(create_work 产出的作品), 网页端
     * 靠它渲染作品卡 + 「生成音乐」按钮。cssTV 以前整个丢掉了 —— 于是即便作品真建出来了,
     * 电视也不知道自己刚创作了什么, 当然也就无从播放。
     * 「生成成功就播放」的第一步, 是先知道【生成的是哪一首】。 */
    /* CSSOS_WAVE_2320 — 多部作品(三部曲/歌剧/短剧…)的卡片带着【根】和【序号】。
     *
     * 后端 create_work 对多部作品返回的是【N 个分部卡片】, 每张带 root_work_id +
     * sequence_index; 根作品本身不单独出卡(它是容器, 没有自己的歌词/音频)。
     * 不接住这两个字段的后果很具体: 创作完只会打开【第一部】, 而不是整部三部曲 ——
     * 直接违反「三部曲必须 1→2→3 连播, 中途不得插入别的作品」那条播放铁律。 */
    struct CastWorkCard {
        let workId: String
        let title: String
        let rootWorkId: String      // 多部作品的根; 单曲为空
        let sequenceIndex: Int      // 分部序号(1,2,3…); 单曲为 0
        /* CSSOS_WAVE_2323 — structure_role: root / act(幕) / scene(场) / part / episode…
         * 歌剧是【三层树】: root → act → scene(实测库里 structure_role 就是这三种)。
         * 不接住它会埋一个坑: 作曲要等的是【叶子】(场, 有歌词有音频),
         * 而【幕只是容器、永远不会有音频】—— 把幕也算进去等, 必然一直等到超时。 */
        let structureRole: String
        /* CSSOS_WAVE_2324 — parent_work_id: 场归属于哪一幕。
         *
         * 【今天后端不返回这个字段】—— create_work 产出的是扁平结构
         * (partParentId = rootId, 注释原文 "other flat multi-part types stay 'part'"),
         * 所以歌剧此刻只有 N 个 part, 没有 act/scene 两层。
         * 这里先把字段接住: 哪天后端真建出幕→场(另立一波), 客户端不用再改一次就能分组显示。
         * 取不到时为空串, 下面的分组逻辑自然退回"只显示幕数"。 */
        let parentWorkId: String
        /* CSSOS_WAVE_2325 — 幕自己报的场数(acts_plan.scene_count)。
         * 为什么不只数 scene 卡片: 一幕的场若一张都没进响应(截断/建行失败),
         * 数出来是 0, 屏幕上那一幕就"没有场"——而库里其实有。幕自己的数是权威。
         * 非幕卡片为 0。 */
        var declaredSceneCount: Int = 0
        /// 播放时该打开谁: 多部打开【根】(播放器按 children 顺序连播), 单曲打开自己。
        var playTargetId: String { rootWorkId.isEmpty ? workId : rootWorkId }
        /// 容器(根/幕)不产出音频, 作曲与等待都要跳过它们。
        var isContainer: Bool { structureRole == "root" || structureRole == "act" }
    }
    struct CastResult {
        let ok: Bool; let intent: String?; let ifilmId: String?; let reply: String?
        var failure: CastFailure = .none
        var workCards: [CastWorkCard] = []
        /* CSSOS_WAVE_2325 — 多部作品的【根标题】。
         * 树型时 workCards.first 是【第一幕】, 拿它的 title 当作品名, 屏幕上会写成
         * 「正在为《第一幕 · 吴宫春晓》作曲」—— 那是幕名不是作品名。 */
        var rootTitle: String = ""
        /* 后端引擎已经在作曲了(multipart_cinema 这条路会自己点火
         * enqueueMultipartPartsGeneration)。客户端这时【绝不能再调 generate-audio】——
         * 那是第二次下单, 会重复计费。只许盯着音频出现。 */
        var backendDriven: Bool = false
        /// 形状: true = 树(parts_plan 里是"场", 幕在 acts_plan)。按字段读, 不按戏路猜。
        var isTree: Bool = false
    }
    static func castMV(prompt: String, cast: [[String: String]] = []) async -> CastResult {
        guard let url = URL(string: "\(baseURL)/api/agent/chat") else {
            return CastResult(ok: false, intent: nil, ifilmId: nil, reply: nil, failure: .transport("bad url"))
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        /* W2310 — 300s, 与 ifilmNext 一致。这一趟是【起一部作品】: 后端要过 LLM 定戏路/写梗概/
         * 排角色再落库。60s 默认根本不够 —— 线上 llm-router 的第一棒每次先挂死 45s。
         *
         * CSSOS_WAVE_2328 — 300 → 900, 与服务端对齐(nginx 实测 /api/ 是 proxy_read_timeout 900s)。
         * 为什么必须对齐: 300s 比服务端【短】, 于是大戏路(歌剧/连续剧/电影: 规划 + 逐场歌词
         * + 逐场封面, 实测已经跑到 240s)会出现【电视放弃了、服务端还在建】——
         * 屏幕上说"可能还在跑", 用户再按一次, 服务端就真的再建一部。
         * 今晚实测就是这样同时冒出两部作品(nginx 日志里那条 499 是电视先断的证据)。
         * 客户端的耐心不该比服务端短 —— 短了就等于鼓励用户重复下单。 */
        req.timeoutInterval = 900
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        // W1578 — 从数字演员选角进来时带上 cast → 后端 create_work 封面锁脸(演员本人形象)。空则不影响。
        var payload: [String: Any] = ["message": prompt, "source": "csstv"]
        if !cast.isEmpty { payload["cast"] = cast }
        req.httpBody = try? JSONSerialization.data(withJSONObject: payload)
        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let ok = (200...299).contains(code)
            let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            if !ok { print("[CSSBackend] castMV HTTP \(code):", String(data: data.prefix(300), encoding: .utf8) ?? "") }
            // W2315 — work_cards: [{work_id,title,…}]。没有创作发生时后端给 []。
            let cards: [CastWorkCard] = ((j?["work_cards"] as? [[String: Any]]) ?? []).compactMap { c in
                let wid = String(describing: c["work_id"] ?? "").trimmingCharacters(in: .whitespaces)
                guard !wid.isEmpty, wid != "<null>" else { return nil }
                let root = (c["root_work_id"] as? String)?.trimmingCharacters(in: .whitespaces) ?? ""
                return CastWorkCard(workId: wid, title: (c["title"] as? String) ?? "",
                                    rootWorkId: root,
                                    sequenceIndex: (c["sequence_index"] as? Int) ?? 0,
                                    structureRole: ((c["structure_role"] as? String) ?? "")
                                        .trimmingCharacters(in: .whitespaces).lowercased(),
                                    parentWorkId: ((c["parent_work_id"] as? String) ?? "")
                                        .trimmingCharacters(in: .whitespaces))
            }
            /* W2320 — 按分部序号排序。后端是按序 push 的, 但顺序是【铁律】不是巧合
             * (1→2→3 连播), 不该依赖数组恰好有序 —— 我们要作曲和开播都认第一部。 */
            .sorted { $0.sequenceIndex < $1.sequenceIndex }

            /* CSSOS_WAVE_2325 — multipart_cinema 必须接住, 否则【所有多部作品在电视上都等于没生成】。
             *
             * 这是今晚最实的一处: 线上 CSSOS_MULTIPART_CINEMA=1, 于是 create_work 对
             * 三部曲/歌剧/短剧/连续剧/电影【根本不返回 work_cards】—— 它改走"后端引擎 + 前端订阅"
             * 那条路, 响应是 { multipart_cinema: {…, parts_plan: […] } }, work_cards 是空数组。
             * cssTV 只读 work_cards → 一张卡都没有 → 落到 W2315 那句
             * 「助理只回了文字没真创作」。**作品其实已经建好了, 引擎也已经在作曲了。**
             * 这正是 Jing 那部《西施三部曲》在屏幕上失败的样子。
             *
             * 两层(歌剧/连续剧/电影)在这里还原成 幕卡 + 场卡, 场挂到自己的幕上 ——
             * 进度条的「第一幕 · 4 场」就是从这里来的。 */
            var allCards = cards
            var rootTitle = ""
            var backendDriven = false
            var isTree = false
            if let mc = j?["multipart_cinema"] as? [String: Any] {
                let root = (mc["root_work_id"] as? String)?.trimmingCharacters(in: .whitespaces) ?? ""
                rootTitle = (mc["root_title"] as? String) ?? ""
                backendDriven = true
                isTree = (mc["tree"] as? Bool) ?? false
                var tree: [CastWorkCard] = []
                // 幕(容器, 永远没有音频)。acts_plan 为空 → 扁平多部, 这一段不产出任何卡。
                for a in (mc["acts_plan"] as? [[String: Any]]) ?? [] {
                    let aid = (a["id"] as? String)?.trimmingCharacters(in: .whitespaces) ?? ""
                    guard !aid.isEmpty else { continue }
                    tree.append(CastWorkCard(workId: aid, title: (a["title"] as? String) ?? "",
                                             rootWorkId: root,
                                             sequenceIndex: (a["sequence_index"] as? Int) ?? 0,
                                             structureRole: "act", parentWorkId: root,
                                             declaredSceneCount: (a["scene_count"] as? Int) ?? 0))
                }
                // 叶子: 树型是"场"(带 parent_id 指向幕), 扁平是"部"。role 由后端给, 不猜。
                for p in (mc["parts_plan"] as? [[String: Any]]) ?? [] {
                    let pid = (p["id"] as? String)?.trimmingCharacters(in: .whitespaces) ?? ""
                    guard !pid.isEmpty else { continue }
                    tree.append(CastWorkCard(workId: pid, title: (p["title"] as? String) ?? "",
                                             rootWorkId: root,
                                             sequenceIndex: (p["sequence_index"] as? Int) ?? 0,
                                             structureRole: ((p["role"] as? String) ?? "part")
                                                 .trimmingCharacters(in: .whitespaces).lowercased(),
                                             parentWorkId: (p["parent_id"] as? String) ?? root))
                }
                /* 幕排在它自己的场【前面】: 幕 n 的 sequence_index 与场的全局序号不是同一把尺子
                 * (幕 1..N, 场 1..M), 直接混在一起排会把幕插到别人的场中间。
                 * 所以分两段排, 不要一次 sort —— 这种"两套序号混排"的坑栽过(W2320)。 */
                allCards = tree.filter { $0.structureRole == "act" }.sorted { $0.sequenceIndex < $1.sequenceIndex }
                    + tree.filter { $0.structureRole != "act" }.sorted { $0.sequenceIndex < $1.sequenceIndex }
            } else if !cards.isEmpty {
                /* 开关关掉时 create_work 走旧路: 返回 work_cards, 树型的幕卡带 children(场)。
                 * 把 children 摊平 —— 不然歌剧只剩几张幕卡, 一个叶子都没有, 作曲无从等起。 */
                var flat: [CastWorkCard] = []
                for c in ((j?["work_cards"] as? [[String: Any]]) ?? []) {
                    for ch in (c["children"] as? [[String: Any]]) ?? [] {
                        let cid = (ch["work_id"] as? String)?.trimmingCharacters(in: .whitespaces) ?? ""
                        guard !cid.isEmpty else { continue }
                        flat.append(CastWorkCard(workId: cid, title: (ch["title"] as? String) ?? "",
                                                 rootWorkId: (ch["root_work_id"] as? String) ?? "",
                                                 sequenceIndex: (ch["sequence_index"] as? Int) ?? 0,
                                                 structureRole: ((ch["structure_role"] as? String) ?? "scene")
                                                     .trimmingCharacters(in: .whitespaces).lowercased(),
                                                 parentWorkId: (c["work_id"] as? String) ?? ""))
                    }
                }
                if !flat.isEmpty {
                    isTree = true
                    allCards = cards + flat.sorted { $0.sequenceIndex < $1.sequenceIndex }
                }
            }
            return CastResult(ok: ok,
                              intent: j?["intent"] as? String,
                              ifilmId: j?["ifilm_id"] as? String,
                              reply: j?["reply"] as? String,
                              failure: ok ? .none : (code == 401 || code == 403 ? .unauthorized : .serverRefused(code)),
                              workCards: allCards,
                              rootTitle: rootTitle,
                              backendDriven: backendDriven,
                              isTree: isTree)
        } catch {
            print("[CSSBackend] castMV failed:", error)
            let timedOut = (error as NSError).code == NSURLErrorTimedOut
            return CastResult(ok: false, intent: nil, ifilmId: nil, reply: nil,
                              failure: timedOut ? .timedOut : .transport((error as NSError).localizedDescription))
        }
    }

    /* CSSOS_WAVE_2329 20261115 — Jing:「我要求的是一边生成一边播放。」
     *
     * 我上一波(W2328)做错的地方: 把「等 castMV 这一趟 HTTP 返回, 再去等第一首音频」
     * 当成了"生成就播放"。那两件事不是一件 ——
     * 电视【必须等整趟 HTTP 回来才知道作品 id】, 在那之前它只能干等。
     * 实测这一部歌剧: 服务端 02:43:31 就把 3 幕 6 场建好了, 第一场 02:44:13 就有音频,
     * 而电视那会儿还在等 castMV。更糟的是我还把超时从 300s 提到 900s ——
     * 等于让它【更耐心地干等】。Jing 看到的「没完整显示的提示」就是那段干等。
     *
     * 真正的边生成边播放: 不等那趟 HTTP。按下按钮之后【并行盯库】,
     * 一旦出现一部"新的、已经有音频的"作品, 立刻开播; castMV 继续在后台跑完就好。
     *
     * 不另造端点 —— /api/works/my-latest-multipart 本来就是为这件事造的
     * (返回最新的根 + has_audio + generating)。
     *
     * 关键的正确性细节是【基线】: 必须先记下按按钮之前的最新根 id, 只认与它不同的那个。
     * 不记基线, 第一次轮询就会把上一部作品(《時代を売らない》)当成"刚生成的"直接开播。 */
    struct LatestRoot {
        let rootWorkId: String
        let title: String
        let total: Int
        let generating: Bool
        let hasAudio: Bool
    }
    static func latestMultipartRoot() async -> LatestRoot? {
        guard let url = URL(string: "\(baseURL)/api/works/my-latest-multipart") else { return nil }
        var req = URLRequest(url: url)
        req.timeoutInterval = 20
        do {
            let (data, _) = try await URLSession.shared.data(for: req)
            guard let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  let r = j["root"] as? [String: Any],
                  let rid = (r["root_work_id"] as? String), !rid.isEmpty else { return nil }
            return LatestRoot(rootWorkId: rid,
                              title: (r["title"] as? String) ?? "",
                              total: (r["total"] as? Int) ?? 0,
                              generating: (r["generating"] as? Bool) ?? false,
                              hasAudio: (r["has_audio"] as? Bool) ?? false)
        } catch { return nil }
    }

    /* 并行盯库: 出现【新的且已有音频】的多部作品就回调它的 root id。
     * 6 秒一次 —— 这不是厂商接口, 是我们自己的一条索引查询, 查密一点换来的是开播更早。
     * baseline 为空也成立(用户第一次创作, 库里本来没有多部作品)。 */
    static func watchForNewPlayableRoot(baselineRootId: String,
                                        maxWaitSeconds: Int = 900) async -> String? {
        let deadline = Date().addingTimeInterval(TimeInterval(maxWaitSeconds))
        while Date() < deadline {
            if Task.isCancelled { return nil }
            if let r = await latestMultipartRoot(),
               r.rootWorkId != baselineRootId,      // 必须是【新】的, 否则会播上一部
               r.hasAudio {                          // 已经有一首能放了 —— 其余边播边出
                return r.rootWorkId
            }
            try? await Task.sleep(nanoseconds: 6_000_000_000)
        }
        return nil
    }

    /* CSSOS_WAVE_2315 — 给刚创作出来的作品作曲(Jing:「生成成功就播放」)。
     *
     * 为什么电视必须多走这一步: create_work 按平台设计【只出歌词+封面】, 音乐是后续一步 ——
     * 网页端是作品卡上那个「生成音乐」按钮, 而电视上根本没有那个按钮。
     * 所以从 cssTV 创作出来的作品一直是"有词有封面、听不了", 自然也就谈不上"生成成功就播放"。
     *
     * 不另造管线: 直接调网页端那个按钮调的同一个端点
     * POST /api/agent/work/<id>/generate-audio —— 它自己校验归属、扣费、落 R2、
     * 写回 user_works.preview_audio_url。两个现成的好性质:
     *   · 幂等 —— 已经有音频就直接返回 {cached:true}, 重按不会重做也不会重扣;
     *   · 服务端有 per-work in-flight 锁, 并发重复提交被 409 挡掉(W451 防双计费)。
     *
     * 超时给够: Suno 作一首歌是【分钟级】。URLSession 默认 60s 在这里毫无意义 ——
     * 这正是 W2310 那一课, 不要再犯第二次。 */
    struct AudioResult { let ok: Bool; let audioURL: String?; let cached: Bool; let code: Int; let error: String? }
    static func generateAudio(workId: String) async -> AudioResult {
        guard !workId.isEmpty,
              let url = URL(string: "\(baseURL)/api/agent/work/\(workId)/generate-audio") else {
            return AudioResult(ok: false, audioURL: nil, cached: false, code: 0, error: "bad_work_id")
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 900          // 作曲是分钟级; nginx 那边 /api/ 是 900s
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = Data("{}".utf8)
        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let ok = (200...299).contains(code) && (j?["ok"] as? Bool ?? false)
            if !ok { print("[CSSBackend] generateAudio HTTP \(code):", String(data: data.prefix(240), encoding: .utf8) ?? "") }
            return AudioResult(ok: ok,
                               audioURL: j?["audio_url"] as? String,
                               cached: (j?["cached"] as? Bool) ?? false,
                               code: code,
                               error: j?["error"] as? String)
        } catch {
            print("[CSSBackend] generateAudio failed:", error)
            return AudioResult(ok: false, audioURL: nil, cached: false,
                               code: (error as NSError).code == NSURLErrorTimedOut ? -1 : 0,
                               error: (error as NSError).localizedDescription)
        }
    }

    /* CSSOS_WAVE_2316 — Jing:「生成就播放, 不然用户还在猜是否生成了。」
     *
     * 光有 generateAudio 还不够: 作曲是【分钟级】的, 这期间连接很容易先断
     * (客户端超时 / Wi-Fi 抖一下 / App 被系统回收一拍), 而服务端其实还在作。
     * 这时候如果就地放弃并打印一句"没做完, 去 For You 找", 用户又回到了猜 ——
     * 这正是 Jing 要消灭的那个状态。
     *
     * 所以第一棒失败【不等于结束】, 要分清两种失败:
     *   · 402 钱包不够 —— 等下去也不会变好, 立刻说清楚;
     *   · 409 duplicate_in_flight / 超时 / 传输错 / 5xx —— 服务端很可能【正在作】
     *     (409 更是明确告诉我们"这首正在生成"), 那就盯着作品看, 音频一出现就开播。
     *
     * 盯的方式是查作品行而不是重按生成: generate-audio 虽然幂等, 但反复按会和
     * 服务端那把 per-work in-flight 锁互相打架, 也看不出进度。查作品行是只读的。 */
    enum ComposeOutcome {
        case ready                 // 音频已就位 → 可以开播
        case needsTopUp            // 402: 钱包不够
        case gaveUp(String)        // 等到上限仍然没出来(作品仍在, 只是还没音乐)
    }

    /* 作曲 + 盯到音频出现为止。onWaiting 在"转入等待"时回调一次, 供界面换文案。
     *
     * CSSOS_WAVE_2320 — 收【一组】作品 id, 不是一个。
     *
     * 多部作品(三部曲/歌剧/短剧)的播放铁律是 1→2→3 连播, 中途不得插入别的作品。
     * 只等第一部就开播, 用户会听完第一部然后【断在那里】—— 那不是一部三部曲。
     * 服务端那条四轨链(W2319)本来就在给每一部作曲, 这里要做的只是【等齐】。
     *
     * 第一部多调一次 generateAudio 是有意的: 服务端若已经在作, 它会回 409
     * duplicate_in_flight(不会重复扣费), 我们照样转入等待; 服务端若因故没起,
     * 这一调就把它点着了。幂等 + 有锁, 两种情况都安全。 */
    /* W2323 — 传进来的必须是【叶子】的 id(场/集/部), 不能含根与幕:
     * 容器不产出音频, 等它等于必然超时。调用方用 CastWorkCard.isContainer 过滤。 */
    static func composeAndWait(workIds: [String],
                               maxWaitSeconds: Int = 1800,
                               kickFirst: Bool = true,
                               onWaiting: @MainActor @escaping () -> Void) async -> ComposeOutcome {
        guard let first = workIds.first else { return .gaveUp("no_work") }
        /* CSSOS_WAVE_2325 — kickFirst=false 时【一个字都不许下单】。
         *
         * 多部作品走 multipart_cinema 那条路时, 后端自己已经点火
         * enqueueMultipartPartsGeneration(逐部作曲 + 幻灯 + 情绪字幕, 跑在服务进程里)。
         * 客户端再调一次 generate-audio 就是【第二次下单】——
         * 那个端点确实幂等于"已有音频就 cached", 但此刻音频还没出来, 它会真的再作一首,
         * 也就真的再扣一次钱。所以这里只许【盯着音频出现】。 */
        if kickFirst {
            let a = await generateAudio(workId: first)
            if a.code == 402 { return .needsTopUp }
            // 单曲且一次就成 → 直接可播, 不必轮询。
            if a.ok && workIds.count == 1 { return .ready }
        }

        await onWaiting()
        /* CSSOS_WAVE_2328 — 判据从【每一部都有音频】改成【第一部有音频就开播】。
         *
         * Jing:「请确保, 从单曲到电影都要求生成就播放。」等齐所有叶子, 这件事对
         * 大戏路【根本做不到】, 有两个硬原因:
         *   ① MAX_SYNC=6: 超过 6 个叶子的作品, 其余叶子只落一行 "[seed]" 占位歌词,
         *      而引擎【明确跳过 seed 叶子】(等 W612 词工先补词)。所以一部 20 集的连续剧
         *      "等齐"就是等一个这一轮永远不会到的状态 → 必然超时 → 永远播不了。
         *   ② 一部 20 集的剧等齐再播, 本身就不是用户要的 —— 第一集好了就该能看。
         *
         * 改成第一部就开播是安全的, 因为两件事同时成立:
         *   · 生成快于播放(一首约 40s 出, 一首歌放 3 分钟), 播第一部的时间足够出第二部;
         *   · gotoNext() 在 parts 用尽那一刻会【回头再问服务端】(W2328), 新的部出来了
         *     就接着播本作品 —— 播放顺序铁律 1→2→3 不会被打断。
         *     这两半缺一半都不能改: 只改这里会让三部曲播完第一部就跳走别的歌。
         *
         * 按【序号顺序】认第一部, 不是"任意一部先好就算" —— 铁律要的是从第一部开始。 */
        let ordered = workIds
        var pending = Set(workIds)
        /* 等多久: 跟叶子数走, 不写死。第一部通常 1-2 分钟内就好, 但大作品的引擎是
         * 串行的(铁律: 不并发), 第一部前面可能排着别的活。地板 10 分钟, 每叶 +2 分钟。 */
        let budget = max(maxWaitSeconds, 600 + 120 * workIds.count)
        let deadline = Date().addingTimeInterval(TimeInterval(budget))
        while Date() < deadline {
            try? await Task.sleep(nanoseconds: 10_000_000_000)
            if Task.isCancelled { return .gaveUp("cancelled") }
            for wid in pending {
                if let w = await fetchWorkById(wid), w.bestAudio != nil { pending.remove(wid) }
            }
            // 第一部(按序)好了就够 —— 其余的边播边出。
            if let first = ordered.first, !pending.contains(first) { return .ready }
            if pending.isEmpty { return .ready }
        }
        return .gaveUp("还差 \(pending.count)/\(workIds.count) 部")
    }

    // MARK: - W1549 Slice 3 — 互动多线程电影(ifilm)客户端
    // 只读/公开(ifilm 端点无鉴权); /next 会触发生成(LLM 写 beat + TTS 声音 + seedance 视频备料),
    // 故播放屏用「▶ 开拍」显式起头, 用户按了才开始花钱(尊重「先不开拍」)。

    struct IFilmSession: Codable {
        var beats: [String]; var step: Int; var tension: Double; var seed: Int
        static let start = IFilmSession(beats: [], step: 0, tension: 0, seed: 0)
    }
    struct IFilmBeatOut: Codable { let thread: String?; let speaker: String?; let line: String?; let synopsis: String?; let video_prompt: String? }
    struct IFilmBeatVideo: Codable { let status: String?; let video_url: String? }
    struct IFilmNext: Codable {
        let ok: Bool?
        let beat: IFilmBeatOut?
        let reaction: String?
        let tension: Double?
        let converged: Bool?
        let ending_id: String?
        let ending_label: String?
        let voice_url: String?
        let beat_video: IFilmBeatVideo?
        let session: IFilmSession?
    }

    /// 推进一拍。gaze/gesture/utterance = 用户此刻的【微影响】(遥控方向/语音)。分钟级 → 长超时。
    static func ifilmNext(id: String, session: IFilmSession,
                          gaze: String? = nil, gesture: String? = nil, utterance: String? = nil) async -> IFilmNext? {
        guard let url = URL(string: "\(baseURL)/api/ifilm/\(id)/next") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 300
        var payload: [String: Any] = ["beats": session.beats, "step": session.step, "tension": session.tension, "seed": session.seed]
        if let g = gaze { payload["gaze"] = g }
        if let ge = gesture { payload["gesture"] = ge }
        if let u = utterance { payload["utterance"] = u }
        req.httpBody = try? JSONSerialization.data(withJSONObject: payload)
        do {
            let (data, _) = try await URLSession.shared.data(for: req)
            return try? JSONDecoder().decode(IFilmNext.self, from: data)
        } catch { print("[CSSBackend] ifilmNext failed:", error); return nil }
    }

    /// 轮询 beat 视频到 ready(懒渲染, seedance 分钟级)。返回可播 video_url;超时返回 nil(用封面/台词兜底)。
    static func ifilmBeatVideoReady(id: String, videoPrompt: String, tries: Int = 45) async -> String? {
        guard !videoPrompt.isEmpty, let url = URL(string: "\(baseURL)/api/ifilm/\(id)/beat-video") else { return nil }
        for _ in 0..<tries {
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: ["video_prompt": videoPrompt])
            if let (data, _) = try? await URLSession.shared.data(for: req),
               let v = try? JSONDecoder().decode(IFilmBeatVideo.self, from: data),
               (v.status ?? "") == "ready", let u = v.video_url, !u.isEmpty {
                return u
            }
            try? await Task.sleep(nanoseconds: 4_000_000_000)  // 4s
        }
        return nil
    }

    private struct FeedEnvelope: Codable {
        let works: [CSSWork]?
        let data: DataField?
        struct DataField: Codable { let works: [CSSWork]? }
        var resolved: [CSSWork]? { works ?? data?.works }
    }
    /* CSSOS_WAVE_2231 20260927 — 拉单首作品的【完整行】(简介屏用)。
     *
     * 与 hydrate 的区别不是风格问题, 是【会不会拉】的问题: hydrate 第一句就是
     *   guard work.videoURL == nil || work.audioURL == nil
     * —— 媒体地址齐了就【直接原样返回, 一次网络都不发】。那对它的用途(补播放地址)是对的,
     * 对简介屏是致命的: 顶排卡片的媒体地址本来就是齐的, 于是 style / lyrics_preview /
     * owner_name 一个都补不回来, 简介屏永远空着。所以这里另起一个【无条件拉全行】的口子。
     */
    static func fetchWorkDetail(id: String) async -> CSSWork? {
        guard !id.isEmpty, let url = URL(string: "\(baseURL)/api/works/\(id)") else { return nil }
        do {
            let (data, _) = try await URLSession.shared.data(from: url)
            let decoder = JSONDecoder()
            if let env = try? decoder.decode(WorkEnvelope.self, from: data), let w = env.resolved { return w }
            if let w = try? decoder.decode(CSSWork.self, from: data) { return w }
        } catch {
            print("[CSSBackend] fetchWorkDetail failed:", error)
        }
        return nil
    }

    /* CSSOS_WAVE_2233 20260927 — 这份信封原来【永远解析不出东西】。
     *
     * Jing:「cssTV 每次进入, 播放的时候, 不管是哪一首, 总是显示无标题, 无法播放,
     *        必须退后一步, 重新播放才可以。」
     *
     * 实测线上: GET /api/works/<id> 会 302 到 /api/works/public/<id>,
     * 返回的是 { ok, data: {...作品字段直接摊在这里...} } ——
     * 既不是 { work }, 也不是 { data: { work } }。旧的 resolved 只认那两种, 所以恒为 nil。
     *
     * 后果链: 顶排 Play(csstv://work/<id>) 冷启动时 allWorks 还空着 → 队列里只有
     * 一个【裸 id 的空作品】→ hydrate 解析失败, 什么都补不回来 → 标题 nil 显示
     * "Untitled"、没有任何可播地址 → "无法播放"。退回首页(feed 已加载)再播走的是
     * 市场行, 字段齐全 → 正常。这就是"必须退后一步"的全部原因。
     *
     * 三种形状都认: { work } / { data: { work } } / { data: 作品本身 }。 */
    private struct WorkEnvelope: Decodable {
        let resolved: CSSWork?
        private enum K: String, CodingKey { case work, data }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: K.self)
            if let w = try? c.decode(CSSWork.self, forKey: .work) { resolved = w; return }
            if let nested = try? c.nestedContainer(keyedBy: K.self, forKey: .data),
               let w = try? nested.decode(CSSWork.self, forKey: .work) { resolved = w; return }
            if let w = try? c.decode(CSSWork.self, forKey: .data) { resolved = w; return }
            resolved = nil
        }
    }
}

// MARK: - CSSOS_WAVE_2220 《问道》 — 与数字演员第一人称对话(tvOS 原生)
/*
 * 契约照搬桌面端 app.actor-gallery.js 的 wireWendao, 一个字段都不改:
 *
 *   POST /api/actors/:id/ask      Accept: text/event-stream
 *     body { mode, uiLocale, messages:[{role,content}], summary, want_summary }
 *     mode: "native" = 母语古风 / "modern" = 现代 + UI 语言
 *   SSE 帧(每帧 "data: {...}\n\n"):
 *     { delta: "…" }   逐块追加 —— 平台视觉签名一「流流流」就是它
 *     { reset: true }  上游静默/失败, 四级兜底链重来 → 把已显示的全部清掉重新流
 *     { error: "…" }   失败
 *     { done: true, full, emotion, summary, lang, name, billing }
 *
 *   POST /api/actors/:id/say  { text, emotion } → { data: { voice_url, tokens, billing } }
 *     或 { code: "RATE_LIMIT" } —— 每小时成本闸命中, 桌面端的做法是【关掉自动朗读】并提示一次。
 *
 * 为什么不自己造一套精简协议: 抄一份就是造一份。这条流后端有四级引擎兜底 + reset 语义,
 * 自拟协议等于把那些兜底全丢掉(W1828 记过一次「回复 0 字节」的账)。
 */
extension CSSBackend {

    struct AskMessage: Codable { let role: String; let content: String }

    /// 一次问道。逐块回调在主线程上;调用方只管把 delta 追加到屏幕上。
    /// - onReset: 必须把【已经显示的全部内容】清空重来 —— 不是"再来一段"。
    @MainActor
    static func askStream(actorId: String,
                          mode: String,
                          uiLocale: String,
                          messages: [AskMessage],
                          summary: String,
                          wantSummary: Bool,
                          onDelta: @escaping (String) -> Void,
                          onReset: @escaping () -> Void,
                          onDone: @escaping (_ full: String, _ emotion: String, _ summary: String) -> Void,
                          onError: @escaping (String) -> Void) async {
        guard let url = URL(string: "\(baseURL)/api/actors/\(actorId)/ask") else { onError("bad_url"); return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        // W2220 — 实测首块要等 43-53s(问道走的是慢档 LLM)。90s 太紧: 一次慢一点就被
        // 客户端自己掐断, 用户看到的是"失败", 其实答案正在路上。
        req.timeoutInterval = 120
        let body: [String: Any] = [
            "mode": mode, "uiLocale": uiLocale,
            "messages": messages.map { ["role": $0.role, "content": $0.content] },
            "summary": summary, "want_summary": wantSummary,
        ]
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)

        do {
            let (bytes, resp) = try await URLSession.shared.bytes(for: req)
            if let http = resp as? HTTPURLResponse, http.statusCode >= 400 {
                onError("http_\(http.statusCode)"); return
            }
            var sawDone = false
            // SSE: 一帧一行 "data: {...}"。URLSession.bytes.lines 已按行切好, 空行即帧边界。
            for try await line in bytes.lines {
                guard line.hasPrefix("data:") else { continue }
                let js = String(line.dropFirst(5)).trimmingCharacters(in: .whitespaces)
                guard !js.isEmpty, let d = js.data(using: .utf8),
                      let ev = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { continue }
                if let delta = ev["delta"] as? String, !delta.isEmpty { onDelta(delta); continue }
                if (ev["reset"] as? Bool) == true { onReset(); continue }
                if let err = ev["error"] as? String { onError(err); return }
                if (ev["done"] as? Bool) == true {
                    sawDone = true
                    onDone(String(describing: ev["full"] as? String ?? ""),
                           (ev["emotion"] as? String) ?? "",
                           (ev["summary"] as? String) ?? "")
                    return
                }
            }
            // 流断了却没见 done —— 后端明写「绝不发空 done」, 所以走到这里就是真断了。
            if !sawDone { onError("stream_ended") }
        } catch {
            onError(String(describing: error).prefix(120).description)
        }
    }

    struct SayResult { let voiceURL: String?; let rateLimited: Bool }

    /// 朗读一段回复。RATE_LIMIT = 每小时成本闸命中(桌面端据此关掉自动朗读)。
    static func say(actorId: String, text: String, emotion: String) async -> SayResult {
        guard let url = URL(string: "\(baseURL)/api/actors/\(actorId)/say") else { return SayResult(voiceURL: nil, rateLimited: false) }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 60
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["text": text, "emotion": emotion])
        guard let (data, _) = try? await URLSession.shared.data(for: req),
              let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return SayResult(voiceURL: nil, rateLimited: false)
        }
        if (j["code"] as? String) == "RATE_LIMIT" { return SayResult(voiceURL: nil, rateLimited: true) }
        let d = j["data"] as? [String: Any]
        let u = d?["voice_url"] as? String
        return SayResult(voiceURL: (u?.isEmpty == false) ? u : nil, rateLimited: false)
    }
}

// MARK: - CSSOS_WAVE_2221 三段试戏(自我介绍 / 正派 / 反派)
/*
 * 契约: GET /api/actors/:id/showcase
 *   → { ok, data: { showcase: { lang, voice_gender, generated_at,
 *                               clips: { intro|hero|villain: {text, text_en, voice_url, subtitle{tokens[]}} } } } }
 *
 * 【与直觉不同的一点, 写在这里免得以后有人按错的前提改】——
 * 这三段【不是视频】。实测抽查 12 位演员: 已生成试戏的 5 位共 15 段,
 * 有 voice_url 的 15 段, 有 video_url 的【0 段】。
 * 桌面端注释也写着「不再每点必烧对口型视频(omnihuman 不稳/贵): 视频=已生成缓存才播」。
 * 所以试戏屏的主体是【母语配音 + 逐字卡拉OK字幕 + 英文译文】, 视频只是将来有了就用的分支。
 *
 * subtitle.tokens 的字段与平台情绪字幕【完全同形】(char / t_start / t_end 毫秒 /
 * emotion / emotion_intensity), 所以直接复用 CSSSubToken, 不另造一套 ——
 * 字幕 JSON 的字段名不许猜, 这是查出来的。
 */
extension CSSBackend {

    struct CSSClip {
        let key: String              // intro / hero / villain
        let text: String             // 母语台词
        let textEn: String           // 英文译文
        let voiceURL: String
        let videoURL: String?        // 目前全库为空; 有了就地放, 不用改别处
        let tokens: [CSSSubToken]
    }
    struct CSSShowcase {
        let lang: String             // 母语码(如 de)
        let voiceGender: String
        let clips: [CSSClip]         // 按 intro → hero → villain 排好
    }

    private struct ShowcaseEnvelope: Codable {
        let ok: Bool?
        let data: D?
        struct D: Codable { let showcase: S? }
        struct S: Codable {
            let lang: String?; let voice_gender: String?
            let clips: [String: C]?
            struct C: Codable {
                let text: String?; let text_en: String?
                let voice_url: String?; let video_url: String?
                let subtitle: Sub?
                struct Sub: Codable { let tokens: [CSSSubToken]? }
            }
        }
    }

    /// 拉某演员的三段试戏。没生成过 → nil(调用方显示"尚未试戏")。
    static func fetchShowcase(actorId: String) async -> CSSShowcase? {
        guard let url = URL(string: "\(baseURL)/api/actors/\(actorId)/showcase") else { return nil }
        var req = URLRequest(url: url)
        req.timeoutInterval = 60
        guard let (data, _) = try? await URLSession.shared.data(for: req),
              let env = try? JSONDecoder().decode(ShowcaseEnvelope.self, from: data),
              let s = env.data?.showcase, let raw = s.clips, !raw.isEmpty else { return nil }
        // 顺序固定 intro → hero → villain(桌面端按钮顺序), 而不是字典的随机序。
        let order = ["intro", "hero", "villain"]
        let clips: [CSSClip] = order.compactMap { k in
            guard let c = raw[k], let v = c.voice_url, !v.isEmpty else { return nil }
            return CSSClip(key: k,
                           text: c.text ?? "",
                           textEn: c.text_en ?? "",
                           voiceURL: v,
                           videoURL: (c.video_url?.isEmpty == false) ? c.video_url : nil,
                           tokens: c.subtitle?.tokens ?? [])
        }
        guard !clips.isEmpty else { return nil }
        return CSSShowcase(lang: s.lang ?? "", voiceGender: s.voice_gender ?? "", clips: clips)
    }
    // MARK: - CSSOS_WAVE_2253 演员典故
    /// GET /api/actors/:id/codex → { data: { actor, mvs, related_actors, counts } }
    /// 拉不到一律返回 nil, 由界面退回"只有列表那点字段"的旧详情 —— 不留空屏。
    static func fetchActorCodex(_ actorId: String) async -> CSSActorCodex? {
        guard let enc = actorId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: "\(baseURL)/api/actors/\(enc)/codex") else { return nil }
        var req = URLRequest(url: url); req.timeoutInterval = 20
        guard let (d, resp) = try? await URLSession.shared.data(for: req),
              (resp as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        struct Env: Decodable { let data: CSSActorCodex? }
        return (try? JSONDecoder().decode(Env.self, from: d))?.data
    }

    // MARK: - CSSOS_WAVE_2254 演播厅
    /// GET /api/actors/:id/stage → { data: { stage } }。拿不到返回 nil, 界面退回纯黑底。
    static func fetchActorStage(_ actorId: String) async -> CSSStageRig? {
        guard let enc = actorId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: "\(baseURL)/api/actors/\(enc)/stage") else { return nil }
        var req = URLRequest(url: url); req.timeoutInterval = 15
        guard let (d, resp) = try? await URLSession.shared.data(for: req),
              (resp as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        struct Env: Decodable { struct D: Decodable { let stage: CSSStageRig? }; let data: D? }
        return (try? JSONDecoder().decode(Env.self, from: d))?.data?.stage
    }

    // MARK: - CSSOS_WAVE_2257 评论(只读) + 分享
    /// GET /api/actors/:id/comments → { comments: [...] }。拿不到返回空数组, 界面不渲染这一栏。
    static func fetchActorComments(_ actorId: String) async -> [CSSActorComment] {
        guard let enc = actorId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: "\(baseURL)/api/actors/\(enc)/comments") else { return [] }
        var req = URLRequest(url: url); req.timeoutInterval = 15
        guard let (d, resp) = try? await URLSession.shared.data(for: req),
              (resp as? HTTPURLResponse)?.statusCode == 200 else { return [] }
        struct Env: Decodable { let comments: [CSSActorComment]? }
        return (try? JSONDecoder().decode(Env.self, from: d))?.comments ?? []
    }

    /// 分享深链。**必须带 ?cssADS=** —— 平台铁律: 对外发的链接一律带来源参数, 绝不发裸 URL
    /// (既为归因, 也为跳过落地页那道「要不要看 MV」的问询门)。
    static func actorShareURL(_ actorId: String) -> String {
        "\(baseURL)/?actor=\(actorId)&cssADS=csstv-share"
    }

    /// POST /api/actors/:id/share —— 只是计数 ping, 失败无所谓(不该因为统计失败就不让人分享)。
    static func pingActorShare(_ actorId: String) async {
        guard let enc = actorId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: "\(baseURL)/api/actors/\(enc)/share") else { return }
        var req = URLRequest(url: url); req.httpMethod = "POST"; req.timeoutInterval = 10
        _ = try? await URLSession.shared.data(for: req)
    }

}
