/* CSSOS_WAVE_196 20260516 — Jing
 *
 * "人物MV的文明智能联动：歌词必须跟随人物的母语。中华文明 → 中文,
 *  古埃及 → 埃及语言, 日本 → 日语…以此类推。系统 UI 语言无关。"
 *
 * Civilization → lyric language (ISO 639-1 / -3) lookup. Used by the
 * person-MV seed builder so the lyrics LLM call gets the right
 * language regardless of what the UI is set to. Falls back to "en"
 * when the civilization is unknown / missing.
 *
 * Keys cover both Chinese and English civilization labels used across
 * the codex / landmark data. Matching is case-insensitive substring
 * for robustness against minor naming variations
 * (e.g. "Chinese Civilization" vs "Chinese Mythology" both → zh).
 */
(function () {
  "use strict";
  if (globalThis.civToLanguageModule) return;

  /* Ordered entries — first matching substring wins. Order matters
   * when one keyword is a substring of another (e.g. 古印度 vs 印度
   * — list more specific first). */
  /* CSSOS_WAVE_197 20260516 — Jing
   *
   * Earlier this map returned exotic ancestral languages for many civs
   * (Latin for ancient Rome, Sanskrit for Vedic India, Old Norse for
   * Norse myth, etc.). Two problems with that in practice:
   *   1. Small lyric LLMs (cerebras / groq llama-3.1-8b) can't write
   *      credible lyrics in these languages, so they silently fall
   *      back to Chinese, producing the exact bug the user reported.
   *   2. Even where the LLM can write the language, the user's UI is
   *      typically English; getting Latin lyrics out of an English UI
   *      is jarring.
   *
   * New policy — TWO TIERS:
   *   • MAINSTREAM languages: keep them. LLMs write these well and
   *     users browsing in these UIs expect native lyrics.
   *     (zh, en, ja, ko, es, fr, de, it, pt, ru, hi, ar, tr)
   *   • EVERYTHING ELSE: route to "" (let caller fall back to UI / "en").
   *     Returning "" means seedLang gets dropped → state.language picks
   *     up creationState.language → UI primary → "en". The user gets
   *     English lyrics, never Chinese.
   *
   * If the lyrics LLM can't fulfill an explicit user-chosen mainstream
   * language, the SYSTEM PROMPT now instructs: "fall back to English,
   * NEVER to Chinese." */
  /* CSSOS_WAVE_360 20260522 — Jing「文明智能联动·铁律升级」:
   * "人物母语是什么语言就用什么语言. 我不相信 openAI/Claude 无法输出该人物的母语."
   * W197 当年把大量文明降级成 ""(英文) 是因为【小模型】写不了那些语言会偷偷出中文.
   * 现在两件事变了: (1) 歌词系统提示已加硬约束 —— 主题只当语义种子, 正文严格用
   * 目标语言, 非中文目标【绝不出现中文】(W358); (2) 写不出母语时 W209 premium 升级
   * 自动调 OpenAI/Anthropic. 所以恢复真实母语: 波斯→fa、古希腊→el、古罗马→la、
   * 文艺复兴→it、启蒙→fr、巴洛克/古典/浪漫→de、北欧神话→is、现代北欧→sv 等等.
   * 兜底次序仍是: 母语 → (写不出) 英文 → 永不中文(除非本就是中华). */
  const ENTRIES = [
    // W2568 第十二批: 自己有本族语(或名字里含别国国名)、会被国名条目先吃掉的标签 —— 必须排在国名之前。前后端逐字同步。
    { match: ["加拿大·米克马克"], lang: "mic" },
    { match: ["加拿大·奇佩维安"], lang: "chp" },
    { match: ["菲律宾·马京达瑙"], lang: "mdh" },
    { match: ["菲律宾·希利盖农"], lang: "hil" },
    { match: ["德干苏丹国"], lang: "ur" },
    // W2554 第十一批: 自己有本族语、却会被国名条目先吃掉的标签 —— 必须排在国名之前。前后端逐字同步。
    { match: ["加拿大·克里"], lang: "cr" },
    { match: ["加拿大·黑脚"], lang: "bla" },
    { match: ["缅甸·孟"], lang: "mnw" },
    { match: ["缅甸·掸"], lang: "shn" },
    { match: ["菲律宾·伊富高"], lang: "ifk" },
    { match: ["菲律宾·马拉瑙"], lang: "mrw" },
    { match: ["印尼·亚齐"], lang: "ace" },
    { match: ["印尼·布吉"], lang: "bug" },
    { match: ["印尼·巴塔克"], lang: "bbc" },
    { match: ["印尼·巴厘"], lang: "ban" },
    { match: ["刚果(金)·库巴"], lang: "buf" },
    { match: ["刚果(金)·隆达"], lang: "rnd" },
    // W2488 第五批补遗(查证后补进的吉布提/圣卢西亚) —— 前后端逐字同步。
    { match: ["吉布提·阿法尔"], lang: "aa" },
    { match: ["圣卢西亚"], lang: "acf" },
    // W2492 第六批: 挪威(培尔·金特/娜拉/易卜生等) —— 前后端逐字同步。
    { match: ["挪威", "Norway", "Norwegian"], lang: "nb" },
    // W2496 第八批: 伊乔(奥齐迪) —— 前后端逐字同步。
    { match: ["伊乔", "Ijaw", "Izon"], lang: "ijc" },
    // W2486 第五批(联合国成员国补齐) —— 标签一律「<国名>」或「<国名>·<民族>」, 母语按人物本人。
    // 排在整张表最前、长标签在前: 「几内亚」是「赤道几内亚/几内亚比绍/巴布亚新几内亚」的子串, 「刚果(布)」是「刚果(布)·刚果」的子串。前后端逐字同步。
    { match: ["毛里求斯·马达加斯加裔"], lang: "mg" },
    { match: ["巴布亚新几内亚·基瓦伊"], lang: "kjd" },
    { match: ["几内亚比绍·比热戈斯"], lang: "bjg" },
    { match: ["巴布亚新几内亚·莫图"], lang: "meu" },
    { match: ["圣文森特和格林纳丁斯"], lang: "cab" },
    { match: ["几内亚比绍·曼丁卡"], lang: "mnk" },
    { match: ["玻利维亚·艾马拉"], lang: "ay" },
    { match: ["刚果(布)·刚果"], lang: "kg" },
    { match: ["科特迪瓦·迪尤拉"], lang: "dyu" },
    { match: ["刚果(金)·卢巴"], lang: "lu" },
    { match: ["厄瓜多尔·克丘亚"], lang: "qu" },
    { match: ["萨尔瓦多·皮皮尔"], lang: "ppl" },
    { match: ["莫桑比克·马库阿"], lang: "vmw" },
    { match: ["纳米比亚·赫雷罗"], lang: "hz" },
    { match: ["尼日尔·图阿雷格"], lang: "taq" },
    { match: ["巴基斯坦·旁遮普"], lang: "pa" },
    { match: ["圣多美和普林西比"], lang: "pt" },
    { match: ["特立尼达和多巴哥"], lang: "en" },
    { match: ["阿富汗·普什图"], lang: "ps" },
    { match: ["安提瓜和巴布达"], lang: "en" },
    { match: ["比利时·佛兰德"], lang: "nl" },
    { match: ["喀麦隆·杜阿拉"], lang: "dua" },
    { match: ["加拿大·梅蒂斯"], lang: "fr" },
    { match: ["乍得·巴吉尔米"], lang: "bmi" },
    { match: ["赤道几内亚·芳"], lang: "fan" },
    { match: ["格林纳达·法裔"], lang: "fr" },
    { match: ["利比里亚·瓦伊"], lang: "vai" },
    { match: ["巴基斯坦·信德"], lang: "sd" },
    { match: ["巴拿马·恩戈贝"], lang: "gym" },
    { match: ["巴布亚新几内亚"], lang: "tpi" },
    { match: ["巴拉圭·瓜拉尼"], lang: "gn" },
    { match: ["圣基茨和尼维斯"], lang: "en" },
    { match: ["塞拉利昂·门德"], lang: "men" },
    { match: ["塞拉利昂·滕内"], lang: "tem" },
    { match: ["所罗门群岛·劳"], lang: "lgl" },
    { match: ["南苏丹·希卢克"], lang: "shk" },
    { match: ["乌干达·尼奥罗"], lang: "nyo" },
    { match: ["赞比亚·恩戈尼"], lang: "ny" },
    { match: ["比利时·瓦隆"], lang: "fr" },
    { match: ["伯利兹·玛雅"], lang: "yua" },
    { match: ["喀麦隆·巴蒙"], lang: "bax" },
    { match: ["喀麦隆·布卢"], lang: "bum" },
    { match: ["乍得·卡努里"], lang: "kr" },
    { match: ["智利·马普切"], lang: "arn" },
    { match: ["冈比亚·富拉"], lang: "ff" },
    { match: ["几内亚·富塔"], lang: "fuf" },
    { match: ["吉尔吉斯斯坦"], lang: "ky" },
    { match: ["利比亚·罗马"], lang: "la" },
    { match: ["利比亚·希腊"], lang: "el" },
    { match: ["密克罗尼西亚"], lang: "pon" },
    { match: ["塞舌尔·法裔"], lang: "fr" },
    { match: ["新加坡·闽南"], lang: "nan" },
    { match: ["南苏丹·丁卡"], lang: "din" },
    { match: ["南苏丹·努尔"], lang: "nus" },
    { match: ["苏里南·马龙"], lang: "srn" },
    { match: ["赞比亚·本巴"], lang: "bem" },
    { match: ["布基纳法索"], lang: "mos" },
    { match: ["刚果(布)"], lang: "tek" },
    { match: ["哥斯达黎加"], lang: "es" },
    { match: ["赤道几内亚"], lang: "bvb" },
    { match: ["厄立特里亚"], lang: "ti" },
    { match: ["几内亚比绍"], lang: "pov" },
    { match: ["哈萨克斯坦"], lang: "kk" },
    { match: ["列支敦士登"], lang: "de" },
    { match: ["马绍尔群岛"], lang: "mh" },
    { match: ["毛里塔尼亚"], lang: "ar" },
    { match: ["斯洛文尼亚"], lang: "sl" },
    { match: ["所罗门群岛"], lang: "pis" },
    { match: ["塔吉克斯坦"], lang: "tg" },
    { match: ["土库曼斯坦"], lang: "tk" },
    { match: ["中非·巴亚"], lang: "gba" },
    { match: ["澳大利亚"], lang: "en" },
    { match: ["孟加拉国"], lang: "bn" },
    { match: ["巴巴多斯"], lang: "en" },
    { match: ["白俄罗斯"], lang: "be" },
    { match: ["博茨瓦纳"], lang: "tn" },
    { match: ["保加利亚"], lang: "bg" },
    { match: ["哥伦比亚"], lang: "es" },
    { match: ["科特迪瓦"], lang: "bci" },
    { match: ["克罗地亚"], lang: "hr" },
    { match: ["塞浦路斯"], lang: "el" },
    { match: ["多米尼克"], lang: "acf" },
    { match: ["多米尼加"], lang: "es" },
    { match: ["厄瓜多尔"], lang: "es" },
    { match: ["萨尔瓦多"], lang: "es" },
    { match: ["斯威士兰"], lang: "ss" },
    { match: ["加蓬·芳"], lang: "fan" },
    { match: ["格林纳达"], lang: "en" },
    { match: ["危地马拉"], lang: "quc" },
    { match: ["洪都拉斯"], lang: "es" },
    { match: ["基里巴斯"], lang: "gil" },
    { match: ["拉脱维亚"], lang: "lv" },
    { match: ["利比里亚"], lang: "en" },
    { match: ["马尔代夫"], lang: "dv" },
    { match: ["毛里求斯"], lang: "fr" },
    { match: ["莫桑比克"], lang: "ts" },
    { match: ["纳米比亚"], lang: "naq" },
    { match: ["尼加拉瓜"], lang: "es" },
    { match: ["北马其顿"], lang: "mk" },
    { match: ["摩尔多瓦"], lang: "ro" },
    { match: ["罗马尼亚"], lang: "ro" },
    { match: ["圣马力诺"], lang: "it" },
    { match: ["塞内加尔"], lang: "wo" },
    { match: ["斯洛伐克"], lang: "sk" },
    { match: ["瓦努阿图"], lang: "bi" },
    { match: ["委内瑞拉"], lang: "es" },
    { match: ["坦桑尼亚"], lang: "sw" },
    { match: ["阿富汗"], lang: "prs" },
    { match: ["安道尔"], lang: "ca" },
    { match: ["安哥拉"], lang: "kj" },
    { match: ["阿根廷"], lang: "es" },
    { match: ["巴哈马"], lang: "en" },
    { match: ["伯利兹"], lang: "en" },
    { match: ["布隆迪"], lang: "rn" },
    { match: ["佛得角"], lang: "kea" },
    { match: ["加拿大"], lang: "en" },
    { match: ["科摩罗"], lang: "zdj" },
    { match: ["冈比亚"], lang: "mnk" },
    { match: ["几内亚"], lang: "emk" },
    { match: ["圭亚那"], lang: "en" },
    { match: ["匈牙利"], lang: "hu" },
    { match: ["牙买加"], lang: "en" },
    { match: ["科威特"], lang: "ar" },
    { match: ["黎巴嫩"], lang: "ar" },
    { match: ["莱索托"], lang: "st" },
    { match: ["利比亚"], lang: "ar" },
    { match: ["立陶宛"], lang: "lt" },
    { match: ["卢森堡"], lang: "lb" },
    { match: ["马拉维"], lang: "ny" },
    { match: ["马耳他"], lang: "mt" },
    { match: ["摩纳哥"], lang: "fr" },
    { match: ["尼日尔"], lang: "ha" },
    { match: ["巴拿马"], lang: "es" },
    { match: ["巴拉圭"], lang: "es" },
    { match: ["卡塔尔"], lang: "ar" },
    { match: ["塞舌尔"], lang: "crs" },
    { match: ["新加坡"], lang: "ms" },
    { match: ["索马里"], lang: "so" },
    { match: ["苏里南"], lang: "nl" },
    { match: ["叙利亚"], lang: "ar" },
    { match: ["东帝汶"], lang: "tet" },
    { match: ["突尼斯"], lang: "ar" },
    { match: ["图瓦卢"], lang: "tvl" },
    { match: ["乌干达"], lang: "lg" },
    { match: ["乌克兰"], lang: "uk" },
    { match: ["阿联酋"], lang: "ar" },
    { match: ["乌拉圭"], lang: "es" },
    { match: ["赞比亚"], lang: "loz" },
    { match: ["巴林"], lang: "ar" },
    { match: ["不丹"], lang: "dz" },
    { match: ["波黑"], lang: "bs" },
    { match: ["文莱"], lang: "ms" },
    { match: ["古巴"], lang: "es" },
    { match: ["捷克"], lang: "cs" },
    { match: ["加蓬"], lang: "mye" },
    { match: ["冰岛"], lang: "is" },
    { match: ["约旦"], lang: "ar" },
    { match: ["黑山"], lang: "cnr" },
    { match: ["瑙鲁"], lang: "na" },
    { match: ["阿曼"], lang: "ar" },
    { match: ["帕劳"], lang: "pau" },
    { match: ["瑞典"], lang: "sv" },
    { match: ["瑞士"], lang: "de" },
    { match: ["多哥"], lang: "ee" },
    { match: ["汤加"], lang: "to" },
    { match: ["也门"], lang: "ar" },
    { match: ["中非"], lang: "sg" },
    // W2481 (Jing「可以分级标记『中华文明-民族名』」) —— 中国少数民族一律写「中华文明·<民族>」。
    // 必须排在下面的 "中华" 之前, 否则整条被 "中华" 先吃掉成中文; 汉语为母语的民族(如土家族)不必列, 自然落到 zh。
    { match: ["彝族", "Nuosu"], lang: "ii" },
    { match: ["壮族", "Zhuang"], lang: "za" },
    { match: ["蒙古族"], lang: "mn" },
    { match: ["苗族"], lang: "hmn" },
    { match: ["维吾尔族"], lang: "ug" },
    { match: ["藏族"], lang: "bo" },
    { match: ["满族"], lang: "mnc" },
    { match: ["侗族"], lang: "kmc" },
    { match: ["瑶族"], lang: "ium" },
    { match: ["白族"], lang: "bca" },
    { match: ["黎族"], lang: "lic" },
    { match: ["哈萨克族"], lang: "kk" },
    { match: ["傣族"], lang: "khb" },
    { match: ["拉祜族"], lang: "lhu" },
    { match: ["佤族"], lang: "wbm" },
    { match: ["水族"], lang: "swi" },
    { match: ["纳西族"], lang: "nxq" },
    { match: ["羌族"], lang: "qxs" },
    { match: ["土族"], lang: "mjg" },
    { match: ["锡伯族"], lang: "sjo" },
    { match: ["柯尔克孜族"], lang: "ky" },
    { match: ["景颇族"], lang: "kac" },
    { match: ["撒拉族"], lang: "slr" },
    { match: ["布朗族"], lang: "blr" },
    { match: ["塔吉克族"], lang: "srh" },
    { match: ["阿昌族"], lang: "acn" },
    { match: ["京族"], lang: "vi" },
    { match: ["基诺族"], lang: "jiu" },
    { match: ["裕固族"], lang: "ybe" },
    { match: ["鄂伦春族"], lang: "orh" },
    { match: ["赫哲族"], lang: "gld" },
    { match: ["珞巴族"], lang: "adi" },
    { match: ["东乡族"], lang: "sce" },
    { match: ["鄂温克族"], lang: "evn" },
    { match: ["独龙族"], lang: "duu" },
    // ── Chinese-language civilizations ──
    { match: ["中华", "Chinese", "Confucian", "Daoist", "Taoist"],       lang: "zh" },
    // ── East Asian ──
    { match: ["日本", "Japan", "Japanese"],                               lang: "ja" },
    { match: ["朝鲜", "韩国", "高丽", "Korean", "Korea", "Goryeo", "Joseon"], lang: "ko" },
    { match: ["越南", "Vietnam", "Vietnamese"],                           lang: "vi" },
    { match: ["藏文明", "西藏", "Tibet", "Tibetan"],                     lang: "bo" },
    // ── Indian subcontinent ──
    { match: ["莫卧儿", "Mughal"],                                        lang: "ur" },
    { match: ["古印度", "印度教神话", "Vedic", "Hindu Myth"],            lang: "sa" },
    { match: ["佛教神话", "Buddhist Myth"],                              lang: "sa" },
    { match: ["现代印度", "Modern India"],                                lang: "hi" },
    { match: ["印度", "India", "Indian"],                                lang: "hi" },
    // ── Persian / Iranian ──
    // CSSOS_WAVE_433 20260525 — 阿契美尼德 (Achaemenid) → Old Persian (peo).
    // Cyrus/Darius/Xerxes used cuneiform 𐎤𐎢𐎽𐎢𐏁, not modern Farsi.
    // Must be listed BEFORE the generic 波斯/Persia entry (first match wins).
    { match: ["阿契美尼德", "Achaemenid", "居鲁士", "Cyrus", "Darius", "大流士", "薛西斯", "Xerxes"], lang: "peo" },
    { match: ["波斯", "Persia", "Persian", "Iran", "Iranian"],            lang: "fa" },
    /* CSSOS_WAVE_229 — 古埃及→ar (当代受众期待阿拉伯语). */
    /* CSSOS_WAVE_1797 (Jing) — 克丽奥帕特拉是【托勒密希腊人】, 母语通用希腊语,
     * 她还是第一个学会埃及语的托勒密。此前落在 古埃及→ar, 会让她唱阿拉伯语。
     * 单开一条更具体的 civ, 排在 古埃及 之前 —— 零波及其余 14 位埃及人物。 */
    { match: ["托勒密", "Ptolemaic"],                                  lang: "el" },
    { match: ["古埃及", "Ancient Egypt", "Egyptian Myth"], lang: "ar" },
    { match: ["美索不达米亚", "Mesopotam"],                              lang: "ar" },
    { match: ["奥斯曼", "Ottoman", "Turkic"],                            lang: "tr" },
    { match: ["阿拉伯", "Arab"],                                          lang: "ar" },
    // ── Greek / Hellenic / Byzantine ──
    { match: ["古希腊", "Ancient Greek", "Hellenic", "Greek Myth"],       lang: "el" },
    { match: ["拜占庭", "Byzantine"],                                     lang: "el" },
    // ── Latin (ancient Rome) ──
    { match: ["古罗马", "Ancient Roman", "Roman Empire"],                 lang: "la" },
    // ── European epochs → that era's tongue ──
    { match: ["文艺复兴", "Renaissance"],                                 lang: "it" },
    { match: ["启蒙", "Enlightenment"],                                   lang: "fr" },
    { match: ["巴洛克", "Baroque"],                                       lang: "de" },
    { match: ["古典主义", "Classical Europe"],                            lang: "de" },
    { match: ["浪漫主义", "Romantic Europe"],                             lang: "de" },
    { match: ["维多利亚", "Victorian"],                                   lang: "en" },
    { match: ["近现代欧洲", "近代欧洲", "Modern Europe", "Early Modern Europe"], lang: "en" },
    // ── Norse / Nordic ──
    { match: ["北欧神话", "Norse Mythology"],                            lang: "is" },
    { match: ["现代北欧", "Modern Nordic"],                              lang: "sv" },
    // ── New World ──
    { match: ["印加", "Inca"],                                            lang: "es" },
    { match: ["美国", "近现代北美", "Modern North America", "United States", "American"], lang: "en" },
    // ── Africa ──
    { match: ["现代非洲", "Modern Africa"],                              lang: "sw" },
    /* CSSOS_WAVE_1796 (Jing「必须文明智能联动」) — 与后端 CIV_LANGUAGE_ENTRIES 对齐。
     * 这 7 个文明此前两端都没有条目 → 返回 "" → 歌词跟 UI 语言走而非人物母语。
     * 库里已有 27 位上线演员命中这个洞(凯尔特/斯拉夫神话/波利尼西亚/玛雅/约鲁巴)。
     * 按 W360 现行政策给真母语, 不降级英文。两端必须同步改, 少改一端就是半个联动。 */
    { match: ["希伯来", "Hebrew"],                                       lang: "he" },
    { match: ["凯尔特", "Celtic"],                                       lang: "cy" },
    { match: ["斯拉夫", "Slavic"],                                       lang: "ru" },
    { match: ["阿兹特克", "Aztec", "Nahua"],                             lang: "nah" },
    { match: ["玛雅", "Maya"],                                           lang: "yua" },
    /* W1868 补漏: 这一条【后端一直有、前端一直没有】—— 前后端两份表长期不同步,
     * 结果是葡萄牙/巴西人物在前端拿不到母语(后端却给对了)。同步问题只能靠比对发现,
     * 所以这次改完做了条目数校验, 才把它揪出来。 */
    { match: ["葡萄牙", "巴西", "Portug", "Brazil", "Lusophone", "Lusitan"], lang: "pt" },
    { match: ["约鲁巴", "Yoruba"],                                       lang: "yo" },
    { match: ["波利尼西亚", "Polynesia", "Hawaii"],                      lang: "haw" },
    /* CSSOS_WAVE_1868 (Jing:「东南亚 0 位、非洲只有约鲁巴… 都补上」) —— 补文明【之前】先补映射。
     * 顺序不能反: 先有语言映射, 新演员一上线就带正确母语; 反过来则是"一上线就是死的",
     * 等于把 W1867 刚清掉的 12 个无映射标签重新造一批出来。
     * 语言一律给【真母语】(W360 政策), 不降级成英文。 */
    { match: ["泰国", "暹罗", "Thai", "Siam"],                                 lang: "th" },
    { match: ["印尼", "爪哇", "满者伯夷", "Indonesia", "Javanese", "Majapahit"], lang: "id" },
    { match: ["高棉", "吴哥", "柬埔寨", "Khmer", "Angkor", "Cambodia"],         lang: "km" },
    { match: ["缅甸", "蒲甘", "Burm", "Myanmar", "Bagan"],                      lang: "my" },
    { match: ["菲律宾", "他加禄", "Philippin", "Tagalog"],                      lang: "tl" },
    { match: ["马来", "Malay"],                                                lang: "ms" },
    { match: ["埃塞俄比亚", "阿克苏姆", "Ethiopia", "Aksum", "Abyssinia"],       lang: "am" },
    { match: ["祖鲁", "南非", "Zulu", "South Africa"],                          lang: "zu" },
    { match: ["阿散蒂", "加纳", "Ashanti", "Asante", "Ghana", "Akan"],          lang: "ak" },
    { match: ["马里帝国", "曼丁哥", "松海", "Mali Empire", "Mandinka", "Songhai"], lang: "bm" },
    { match: ["斯瓦希里", "桑给巴尔", "Swahili", "Zanzibar"],                    lang: "sw" },
    { match: ["毛利", "新西兰", "Maori", "M\u0101ori", "Aotearoa"],             lang: "mi" },
    { match: ["澳洲原住民", "Aboriginal", "Dreamtime"],                         lang: "en" },
    { match: ["苏美尔", "Sumer", "Akkad", "阿卡德"],                            lang: "ar" },
    { match: ["腓尼基", "迦太基", "Phoenic", "Carthag"],                        lang: "he" },
    { match: ["蒙古", "Mongol"],                                               lang: "mn" },
    { match: ["安第斯", "Andean", "Quechua", "克丘亚"],                         lang: "qu" },
    // ── Fictional / catch-all Western ──
    /* W2472 (Jing「请继续扩展数字演员」) —— 与后端 CIV_LANGUAGE_ENTRIES 同号条目逐字同步。
     * 第一批 139 位新演员里有 30 多个文明此前没有母语映射; 先补映射、再上线演员(W1868)。
     * 不放 "Edo" / "Fon" / "Saka" / "Georgia": 子串匹配会误伤 Macedonia、Edo Period、Osaka、佐治亚州、乔治时代。 */
    { match: ["豪萨", "Hausa", "扎扎乌", "Zazzau"],                              lang: "ha" },
    { match: ["贝宁王国", "Benin Kingdom"],                                     lang: "bin" },
    { match: ["达荷美", "Dahomey"],                                             lang: "fon" },
    { match: ["恩东戈", "Ndongo", "Matamba", "Mbundu"],                         lang: "kmb" },
    { match: ["尼扬加", "Nyanga"],                                              lang: "sw" },
    { match: ["刚果", "Kongo"],                                                 lang: "kg" },
    { match: ["库施", "努比亚", "麦罗埃", "Kush", "Nubia", "Meroe"],              lang: "ar" },
    { match: ["吉里亚马", "肯尼亚", "Giriama", "Kenya"],                         lang: "sw" },
    { match: ["卢旺达", "Rwanda"],                                              lang: "rw" },
    { match: ["绍纳", "津巴布韦", "Shona", "Zimbabwe"],                          lang: "sn" },
    { match: ["巴索托", "莱索托", "Basotho", "Lesotho", "Sotho"],                lang: "st" },
    { match: ["恩德贝莱", "Ndebele"],                                           lang: "nd" },
    { match: ["马达加斯加", "梅里纳", "Madagascar", "Malagasy", "Merina"],       lang: "mg" },
    { match: ["柏柏尔", "努米底亚", "Amazigh", "Berber", "Numidia"],             lang: "ber" },
    { match: ["肖肖尼", "Shoshone"],                                            lang: "shh" },   // 必须在「肖尼」之前: 肖肖尼 含 肖尼
    { match: ["肖尼", "Shawnee"],                                               lang: "sjw" },
    { match: ["切罗基", "Cherokee"],                                            lang: "chr" },
    { match: ["内兹佩尔塞", "Nez Perce", "Nimiipuu"],                            lang: "nez" },
    { match: ["豪德诺索尼", "易洛魁", "Haudenosaunee", "Iroquois"],               lang: "moh" },
    { match: ["渥太华族", "Odawa", "Ottawa people"],                             lang: "otw" },
    { match: ["拉科塔", "Lakota"],                                              lang: "lkt" },
    { match: ["阿帕奇", "Apache"],                                              lang: "apm" },
    { match: ["普韦布洛", "Pueblo", "Tewa"],                                    lang: "tew" },
    { match: ["海地", "Haiti", "Haitian"],                                      lang: "ht" },
    { match: ["西语美洲", "泰诺", "卡斯蒂利亚", "西班牙", "Hispanic America", "Taino", "Castile", "Spain", "Spanish"], lang: "es" },
    { match: ["法兰西", "法兰克", "France", "Frankish", "Francia"],              lang: "fr" },
    { match: ["英格兰", "England", "English"],                                  lang: "en" },
    { match: ["帖木儿", "察合台", "Timurid", "Chagatai"],                        lang: "uz" },
    { match: ["斯基泰", "马萨革泰", "Scythia", "Massagetae"],                    lang: "fa" },
    { match: ["匈人", "Hunnic", "Huns"],                                        lang: "hu" },
    { match: ["柯尔克孜", "吉尔吉斯", "Kyrgyz"],                                 lang: "ky" },
    { match: ["格鲁吉亚", "Kartli", "Sakartvelo"],                              lang: "ka" },
    { match: ["亚美尼亚", "Armenia", "Armenian"],                               lang: "hy" },
    { match: ["斯里兰卡", "僧伽罗", "Sri Lanka", "Sinhala", "Lanka"],             lang: "si" },
    // 不放 "尼泊尔"/"Nepal": 会把地标「珠穆朗玛峰」(藏族/尼泊尔文明)从界面语言改成尼泊尔语, 不在本次范围。
    { match: ["尼瓦尔", "Newar", "李查维", "Licchavi"],                         lang: "ne" },
    { match: ["夏威夷"],                                                        lang: "haw" },
    { match: ["萨摩亚", "Samoa"],                                               lang: "sm" },
    { match: ["斐济", "Fiji"],                                                  lang: "fj" },
    { match: ["因纽特", "Inuit", "Arctic"],                                     lang: "iu" },
    /* W2476 (Jing「第二批约 250 位，现在可以开始」) —— 第二批 260 位用到的新文明标签。前后端同号条目逐字同步。
     * 刻意避开的子串: "巴洛克"/"文艺复兴" 在上面已映射 de/it, 所以维瓦尔第写「威尼斯共和国」、丢勒写「德意志」,
     * 不写「巴洛克意大利」「文艺复兴德意志」; 不放裸 "Rus"(会命中 Prussia)。 */
    { match: ["意大利", "威尼斯", "Italy", "Venice", "Venetian"],                lang: "it" },
    { match: ["德意志", "普鲁士", "Germany", "Prussia"],                        lang: "de" },
    { match: ["俄罗斯", "古罗斯", "Russia", "Kievan Rus"],                       lang: "ru" },
    { match: ["波兰", "Poland", "Polish"],                                     lang: "pl" },
    { match: ["波希米亚", "捷克", "Bohemia", "Czech"],                           lang: "cs" },
    // W2477 (Jing「修近现代欧洲那 7 位的文明映射」) —— 特斯拉的母语。前后端同号条目逐字同步。
    { match: ["塞尔维亚", "Serbia", "Serbian"],                                 lang: "sr" },
    { match: ["荷兰", "Netherlands", "Dutch"],                                 lang: "nl" },
    { match: ["爱尔兰", "Ireland", "Irish"],                                   lang: "ga" },
    { match: ["苏格兰", "Scotland", "Scottish"],                               lang: "sco" },
    { match: ["维京", "Viking"],                                              lang: "is" },
    { match: ["库尔德", "Kurd"],                                              lang: "ku" },
    { match: ["帕尔米拉", "Palmyra"],                                          lang: "arc" },
    { match: ["朱罗", "Chola"],                                               lang: "ta" },
    { match: ["马拉塔", "Maratha"],                                            lang: "mr" },
    { match: ["孟加拉", "Bengal"],                                             lang: "bn" },
    // W2481 (Jing「上限 1,500 积分」第三批) —— 第三批新文明标签。前后端同号条目逐字同步。
    // 英文子串一律写全称(不写裸 "Yi"/"Lao"/"Sami", 太短会误中别的标签)。
    { match: ["毗奢耶那伽罗", "Vijayanagara"], lang: "te" },
    { match: ["奥地利", "Austria"], lang: "de" },
    { match: ["亚瑟王", "Arthurian"], lang: "en" },
    { match: ["盎格鲁-撒克逊", "Anglo-Saxon"], lang: "en" },
    { match: ["高卢", "Gaul"], lang: "fr" },
    { match: ["丹麦", "Denmark", "Danish"], lang: "da" },
    { match: ["芬兰", "Finland", "Finnish"], lang: "fi" },
    { match: ["爱沙尼亚", "Estonia"], lang: "et" },
    { match: ["阿尔巴尼亚", "Albania"], lang: "sq" },
    { match: ["摩尔达维亚", "Moldavia"], lang: "ro" },
    { match: ["阿塞拜疆", "Azerbaijan"], lang: "az" },
    { match: ["卡涅姆", "博尔努", "Kanem", "Bornu"], lang: "kr" },
    { match: ["老挝", "Laos", "Lan Xang"], lang: "lo" },
    { match: ["拉帕努伊", "Rapa Nui"], lang: "rap" },
    { match: ["切尔克斯", "Circassia", "Adyghe"], lang: "ady" },
    { match: ["奥塞梯", "Ossetia"], lang: "os" },
    { match: ["塔塔尔", "Tatar"], lang: "tt" },
    { match: ["萨哈", "Sakha", "Yakut"], lang: "sah" },
    { match: ["阿伊努", "Ainu"], lang: "ain" },
    { match: ["巴斯克", "Basque"], lang: "eu" },
    { match: ["萨米", "Sámi"], lang: "se" },
    { match: ["布干达", "Buganda"], lang: "lg" },
    { match: ["宿务", "Cebu"],                                                lang: "ceb" },
    { match: ["中土世界", "Middle-earth"],                                lang: "en" },
    { match: ["欧洲", "European", "西方", "Western"],                     lang: "en" },
    // ── Generic modern / contemporary ──
    { match: ["现代文学", "Modern Literature"],                          lang: "en" },
    { match: ["现代科学", "近现代科学", "Modern Science"],               lang: "en" },
    { match: ["当代", "Contemporary"],                                    lang: "en" },
    /* W2554 第十一批(Jing「请现在给这些缺母语的新文明补上母语对应」) —— 前后端逐字同步。
     * 一律排在表尾: 只接住原来一条都没命中的标签, 已有映射一个不变。
     * 已消亡的语言取最近的现存语言或当年通行的书写语言(照 古埃及→ar、匈人→hu 的先例):
     * 赫梯→tr, 埃兰/帕提亚→fa, 可萨→he(约瑟夫的信是希伯来文), 波瓦坦→en, 穆伊斯卡→es。
     * 不放裸「尼泊尔」: 会改动地标珠穆朗玛峰(藏族/尼泊尔文明), 所以人物标签写「尼泊尔·廓尔喀」。 */
    { match: ["赫梯"], lang: "tr" },
    { match: ["乌拉尔图"], lang: "hy" },
    { match: ["埃兰"], lang: "fa" },
    { match: ["米坦尼"], lang: "ku" },
    { match: ["亚述"], lang: "syr" },
    { match: ["吕底亚"], lang: "el" },
    { match: ["卡里亚"], lang: "el" },
    { match: ["本都"], lang: "el" },
    { match: ["帕提亚"], lang: "fa" },
    { match: ["伊特鲁里亚"], lang: "la" },
    { match: ["色雷斯"], lang: "el" },
    { match: ["伊比利亚"], lang: "pt" },
    { match: ["马萨格泰"], lang: "fa" },
    { match: ["贵霜"], lang: "prs" },
    { match: ["粟特"], lang: "tg" },
    { match: ["可萨"], lang: "he" },
    { match: ["保加尔"], lang: "bg" },
    { match: ["金帐汗国"], lang: "tt" },
    { match: ["巴什基尔"], lang: "ba" },
    { match: ["布里亚特"], lang: "bua" },
    { match: ["阿尔泰"], lang: "alt" },
    { match: ["诺盖"], lang: "nog" },
    { match: ["卡拉卡尔帕克"], lang: "kaa" },
    { match: ["俾路支"], lang: "bal" },
    { match: ["克什米尔"], lang: "ks" },
    { match: ["阿布哈兹"], lang: "ab" },
    { match: ["达吉斯坦·阿瓦尔"], lang: "av" },
    { match: ["伊博"], lang: "ig" },
    { match: ["伊加拉"], lang: "igl" },
    { match: ["努佩"], lang: "nup" },
    { match: ["吉库尤"], lang: "ki" },
    { match: ["卡伦津·南迪"], lang: "niq" },
    { match: ["马赛"], lang: "mas" },
    { match: ["尼亚姆韦齐"], lang: "nym" },
    { match: ["阿乔利"], lang: "ach" },
    { match: ["科伊科伊"], lang: "naq" },
    { match: ["科萨"], lang: "xh" },
    { match: ["佩迪"], lang: "nso" },
    { match: ["摩洛哥"], lang: "ar" },
    { match: ["苏丹"], lang: "ar" },
    { match: ["埃维"], lang: "ee" },
    { match: ["北美原住民·夏延"], lang: "chy" },
    { match: ["北美原住民·科曼奇"], lang: "com" },
    { match: ["北美原住民·塞米诺尔"], lang: "mus" },
    { match: ["北美原住民·索克"], lang: "sac" },
    { match: ["北美原住民·乌鸦"], lang: "cro" },
    { match: ["北美原住民·派尤特"], lang: "pao" },
    { match: ["北美原住民·莫霍克"], lang: "moh" },
    { match: ["北美原住民·庞卡"], lang: "oma" },
    { match: ["北美原住民·波瓦坦"], lang: "en" },
    { match: ["北美原住民·万帕诺亚格"], lang: "wam" },
    { match: ["格陵兰"], lang: "kl" },
    { match: ["米斯特克"], lang: "mix" },
    { match: ["萨波特克"], lang: "zap" },
    { match: ["普雷佩查"], lang: "tsz" },
    { match: ["穆伊斯卡"], lang: "es" },
    { match: ["占婆"], lang: "cjm" },
    { match: ["伊班"], lang: "iba" },
    { match: ["廓尔喀"], lang: "ne" },
    { match: ["阿洪"], lang: "as" },
    { match: ["曼尼普尔"], lang: "mni" },
    { match: ["桑塔尔"], lang: "sat" },
    { match: ["泰米尔"], lang: "ta" },
    { match: ["卡纳塔克"], lang: "kn" },
    { match: ["塔希提"], lang: "ty" },
    { match: ["新喀里多尼亚·卡纳克"], lang: "ane" },
    { match: ["加泰罗尼亚"], lang: "ca" },
    { match: ["布列塔尼"], lang: "br" },
    { match: ["威尔士"], lang: "cy" },
    { match: ["康沃尔"], lang: "kw" },
    { match: ["马恩岛"], lang: "gv" },
    { match: ["法罗"], lang: "fo" },
    { match: ["弗里斯兰"], lang: "fy" },
    { match: ["索布"], lang: "hsb" },
    { match: ["卡累利阿"], lang: "krl" },
    { match: ["撒丁"], lang: "sc" },
    { match: ["科西嘉"], lang: "co" },
    { match: ["东哥特"], lang: "got" },
    { match: ["西哥特"], lang: "got" },
    { match: ["汪达尔"], lang: "got" },
    { match: ["伦巴第"], lang: "it" },
    /* W2555 (Jing「请把这些旧标签的语言和英文名也一起补上」) —— 前后端逐字同步, 同样排在表尾, 不碰已有映射。
     * 乌古斯→tr: 《先祖库尔库特书》的书面语; 纳巴泰→ar。Global / Original / 未来 不是文明, 刻意不配, 仍跟随界面语言。 */
    { match: ["乌兹别克"], lang: "uz" },
    { match: ["乌古斯"], lang: "tr" },
    { match: ["乍得"], lang: "ar" },
    { match: ["卢奥"], lang: "luo" },
    { match: ["智利"], lang: "es" },
    { match: ["贝宁"], lang: "fon" },
    { match: ["法国"], lang: "fr" },
    { match: ["犹太"], lang: "he" },
    { match: ["纳巴泰"], lang: "ar" },
    { match: ["伊斯兰", "Islamic"], lang: "ar" },
    { match: ["中美洲"], lang: "nah" },
    { match: ["马里曼丁", "Mali Mande"], lang: "bm" },
    /* W2568 第十二批 225 位的新文明 —— 前后端逐字同步。同样排在表尾, 只接住原来没命中的标签, 已有映射一个不变。
     * 已消亡的语言取最近的现存语言或当年通行的书写语言: 乌加里特/萨巴→ar, 弗里吉亚→el, 达契亚→ro, 钦察→kk,
     * 奇穆/莫切/兰巴耶克→es, 通瓦/尼科莱尼奥→en, 诺曼/勃艮第→fr, 安达卢斯→ar。 */
    { match: ["乌加里特"], lang: "ar" },
    { match: ["弗里吉亚"], lang: "el" },
    { match: ["萨巴"], lang: "ar" },
    { match: ["巴克特里亚"], lang: "prs" },
    { match: ["达契亚"], lang: "ro" },
    { match: ["厌哒"], lang: "prs" },
    { match: ["钦察"], lang: "kk" },
    { match: ["卡尔梅克"], lang: "xal" },
    { match: ["楚瓦什"], lang: "cv" },
    { match: ["乌德穆尔特"], lang: "udm" },
    { match: ["埃尔齐亚"], lang: "myv" },
    { match: ["科米"], lang: "kv" },
    { match: ["涅涅茨"], lang: "yrk" },
    { match: ["埃文基"], lang: "evn" },
    { match: ["克里米亚鞑靼"], lang: "crh" },
    { match: ["列兹金"], lang: "lez" },
    { match: ["达吉斯坦·凯塔格"], lang: "dar" },
    { match: ["瓦加杜"], lang: "snk" },
    { match: ["本巴拉"], lang: "bm" },
    { match: ["富拉"], lang: "ff" },
    { match: ["登基拉"], lang: "ak" },
    { match: ["芒贝图"], lang: "mdj" },
    { match: ["赞德"], lang: "zne" },
    { match: ["查加"], lang: "vun" },
    { match: ["桑巴"], lang: "ksb" },
    { match: ["坎巴"], lang: "kam" },
    { match: ["文达"], lang: "ve" },
    { match: ["贝贾"], lang: "bej" },
    { match: ["奥罗莫"], lang: "om" },
    { match: ["西达玛"], lang: "sid" },
    { match: ["阿尔及利亚·卡比尔"], lang: "kab" },
    { match: ["图阿雷格"], lang: "thv" },
    { match: ["北美原住民·奥吉布瓦"], lang: "oj" },
    { match: ["北美原住民·奥马哈"], lang: "oma" },
    { match: ["北美原住民·莫多克"], lang: "kla" },
    { match: ["北美原住民·亚卡马"], lang: "yak" },
    { match: ["北美原住民·杜瓦米什"], lang: "lut" },
    { match: ["北美原住民·特林吉特"], lang: "tli" },
    { match: ["北美原住民·纳瓦霍"], lang: "nv" },
    { match: ["北美原住民·乔克托"], lang: "cho" },
    { match: ["北美原住民·马斯科吉"], lang: "mus" },
    { match: ["北美原住民·莱纳佩"], lang: "unm" },
    { match: ["北美原住民·温达特"], lang: "wya" },
    { match: ["北美原住民·塞内卡"], lang: "see" },
    { match: ["北美原住民·奥奈达"], lang: "one" },
    { match: ["北美原住民·通瓦"], lang: "en" },
    { match: ["北美原住民·尼科莱尼奥"], lang: "en" },
    { match: ["北美原住民·曼丹"], lang: "mhq" },
    { match: ["北美原住民·阿拉帕霍"], lang: "arp" },
    { match: ["北美原住民·基奥瓦"], lang: "kio" },
    { match: ["北美原住民·尤特"], lang: "ute" },
    { match: ["雅基"], lang: "yaq" },
    { match: ["特拉斯卡拉"], lang: "nah" },
    { match: ["托尔特克"], lang: "nah" },
    { match: ["卡斯坎"], lang: "nah" },
    { match: ["墨西哥·非裔"], lang: "es" },
    { match: ["奇穆"], lang: "es" },
    { match: ["莫切"], lang: "es" },
    { match: ["兰巴耶克"], lang: "es" },
    { match: ["特维尔切"], lang: "teh" },
    { match: ["秘鲁"], lang: "es" },
    { match: ["卡卡提亚"], lang: "te" },
    { match: ["曷萨拉"], lang: "kn" },
    { match: ["遮娄其"], lang: "kn" },
    { match: ["安得拉"], lang: "te" },
    { match: ["图卢"], lang: "tcy" },
    { match: ["喀拉拉"], lang: "ml" },
    { match: ["贡德"], lang: "gon" },
    { match: ["羯陵伽"], lang: "or" },
    { match: ["卡西"], lang: "kha" },
    { match: ["古吉拉特"], lang: "gu" },
    { match: ["哈利班超"], lang: "mnw" },
    { match: ["兰纳"], lang: "nod" },
    { match: ["北大年"], lang: "mfa" },
    { match: ["巽他"], lang: "su" },
    { match: ["龙目·萨萨克"], lang: "sas" },
    { match: ["望加锡"], lang: "mak" },
    { match: ["特尔纳特"], lang: "tft" },
    { match: ["蒂多雷"], lang: "tvo" },
    { match: ["马鲁古"], lang: "abs" },
    { match: ["米南加保"], lang: "min" },
    { match: ["卡达山杜顺"], lang: "dtp" },
    { match: ["琉球"], lang: "ryu" },
    { match: ["查莫罗"], lang: "ch" },
    { match: ["库克群岛"], lang: "rar" },
    { match: ["诺曼"], lang: "fr" },
    { match: ["西西里"], lang: "scn" },
    { match: ["热那亚"], lang: "lij" },
    { match: ["奥克西塔尼亚"], lang: "oc" },
    { match: ["勃艮第"], lang: "fr" },
    { match: ["加利西亚"], lang: "gl" },
    { match: ["阿斯图里亚斯"], lang: "ast" },
    { match: ["莱昂"], lang: "es" },
    { match: ["安达卢斯"], lang: "ar" },
    { match: ["胡楚尔"], lang: "uk" },
  ];

  function civToLanguageModule(civilization) {
    const s = String(civilization || "").trim();
    if (!s) return "";
    const lower = s.toLowerCase();
    for (const e of ENTRIES) {
      for (const key of e.match) {
        if (lower.indexOf(key.toLowerCase()) !== -1) return e.lang;
      }
    }
    return ""; // unknown → caller falls back to UI default
  }

  // ---------------------------------------------------------------------------
  // civDisplayName(civ, locale) — returns a human-readable English (or locale)
  // display name for a civilization string. Used wherever the raw Chinese
  // civilization label needs to appear in the UI.
  // ---------------------------------------------------------------------------
  var CIV_DISPLAY_NAMES = {
    /* W2554 — 第十一批演员的文明英文名 */
    "加拿大·克里": "Canada · Cree", "加拿大·黑脚": "Canada · Blackfoot", "缅甸·孟": "Myanmar · Mon", "缅甸·掸": "Myanmar · Shan", "菲律宾·伊富高": "Philippines · Ifugao", "菲律宾·马拉瑙": "Philippines · Maranao", "印尼·亚齐": "Indonesia · Aceh", "印尼·布吉": "Indonesia · Bugis", "印尼·巴塔克": "Indonesia · Batak", "印尼·巴厘": "Indonesia · Bali", "刚果(金)·库巴": "DR Congo · Kuba", "刚果(金)·隆达": "DR Congo · Lunda", "赫梯": "Hittite Empire", "乌拉尔图": "Urartu", "埃兰": "Elam", "米坦尼": "Mitanni", "亚述": "Assyria", "吕底亚": "Lydia", "卡里亚": "Caria", "本都": "Pontus", "帕提亚": "Parthia", "伊特鲁里亚": "Etruria", "色雷斯": "Thrace", "伊比利亚": "Ancient Iberia", "马萨格泰": "Massagetae", "贵霜": "Kushan Empire", "粟特": "Sogdia", "可萨": "Khazaria", "保加尔": "Old Great Bulgaria", "金帐汗国": "Golden Horde", "巴什基尔": "Bashkir", "布里亚特": "Buryat", "阿尔泰": "Altai", "诺盖": "Nogai", "卡拉卡尔帕克": "Karakalpak", "俾路支": "Baloch", "克什米尔": "Kashmir", "阿布哈兹": "Abkhazia", "达吉斯坦·阿瓦尔": "Dagestan · Avar", "伊博": "Igbo", "伊加拉": "Igala", "努佩": "Nupe", "吉库尤": "Kikuyu", "卡伦津·南迪": "Kalenjin · Nandi", "马赛": "Maasai", "尼亚姆韦齐": "Nyamwezi", "阿乔利": "Acholi", "科伊科伊": "Khoikhoi", "科萨": "Xhosa", "佩迪": "Pedi", "摩洛哥": "Morocco", "苏丹": "Sudan", "埃维": "Ewe", "北美原住民·夏延": "Cheyenne", "北美原住民·科曼奇": "Comanche", "北美原住民·塞米诺尔": "Seminole", "北美原住民·索克": "Sauk", "北美原住民·乌鸦": "Crow (Apsáalooke)", "北美原住民·派尤特": "Northern Paiute", "北美原住民·莫霍克": "Mohawk", "北美原住民·庞卡": "Ponca", "北美原住民·波瓦坦": "Powhatan", "北美原住民·万帕诺亚格": "Wampanoag", "格陵兰": "Greenland", "米斯特克": "Mixtec", "萨波特克": "Zapotec", "普雷佩查": "Purépecha", "穆伊斯卡": "Muisca", "占婆": "Champa", "伊班": "Iban", "津巴布韦·罗兹维": "Zimbabwe · Rozvi", "尼泊尔·廓尔喀": "Nepal · Gorkha", "阿洪": "Ahom (Assam)", "曼尼普尔": "Manipur", "桑塔尔": "Santal", "泰米尔": "Tamil", "卡纳塔克": "Karnataka", "塔希提": "Tahiti", "新喀里多尼亚·卡纳克": "New Caledonia · Kanak", "加泰罗尼亚": "Catalonia", "布列塔尼": "Brittany", "威尔士": "Wales", "康沃尔": "Cornwall", "马恩岛": "Isle of Man", "法罗": "Faroe Islands", "弗里斯兰": "Frisia", "索布": "Sorbian Lusatia", "卡累利阿": "Karelia", "撒丁": "Sardinia", "科西嘉": "Corsica", "东哥特": "Ostrogoths", "西哥特": "Visigoths", "汪达尔": "Vandals", "伦巴第": "Lombards", "中华文明·契丹": "Khitan (Liao)", "中华文明·党项": "Tangut (Western Xia)", "中华文明·鲜卑": "Xianbei", "中华文明·柔然": "Rouran", "中华文明·匈奴": "Xiongnu", "中华文明·突厥": "Göktürk", "中华文明·南诏": "Nanzhao", "中华文明·滇国": "Dian Kingdom", "中华文明·于阗": "Khotan", "中华文明·高昌": "Gaochang", "中华文明·楼兰": "Loulan",
    // Chinese
    "中华文明":    "Chinese Civilization",
    "中国古代":    "Ancient China",
    "中华民国":    "Republic of China",
    "中华人民共和国": "People's Republic of China",
    "先秦":       "Pre-Qin China",
    "秦朝":       "Qin Dynasty",
    "汉朝":       "Han Dynasty",
    "三国":       "Three Kingdoms",
    "唐朝":       "Tang Dynasty",
    "宋朝":       "Song Dynasty",
    "元朝":       "Yuan Dynasty",
    "明朝":       "Ming Dynasty",
    "清朝":       "Qing Dynasty",
    "近代中国":    "Modern China",
    "中华神话":    "Chinese Mythology",
    "中华佛教神话": "Chinese Buddhist Mythology",
    "中华民间":    "Chinese Folklore",
    "佛教神话":    "Buddhist Mythology",
    "北欧神话":    "Norse Mythology",
    "美索不达米亚文明": "Mesopotamian Civilization",
    "美索不达米亚神话": "Mesopotamian Mythology",
    "古典主义欧洲": "Neoclassical Europe",
    "启蒙欧洲":    "Enlightenment Europe",
    "巴洛克欧洲":  "Baroque Europe",
    "浪漫主义欧洲": "Romantic Europe",
    "欧洲文明":    "European Civilization",
    "近现代欧洲":  "Early Modern Europe",
    "近现代北美":  "Early Modern North America",
    "近现代科学":  "Modern Science",
    "藏文明":      "Tibetan Civilization",
    // Japan
    "日本古典":    "Classical Japan",
    "日本":       "Japan",
    "日本近代":    "Modern Japan",
    "江户时代":    "Edo Period",
    "明治时代":    "Meiji Era",
    // Other Asia
    "朝鲜":       "Korea",
    "韩国":       "Korea",
    "越南":       "Vietnam",
    "印度":       "India",
    "印度文明":    "Indian Civilization",
    "印度古典":    "Classical India",
    "波斯":       "Persia",
    "奥斯曼":     "Ottoman Empire",
    "阿拉伯":     "Arab Civilization",
    "蒙古":       "Mongol Empire",
    "藏族":       "Tibetan",
    "藏族文明":    "Tibetan Civilization",
    "古罗马文明":  "Ancient Roman Civilization",
    // Western
    "古希腊":      "Ancient Greece",
    "古希腊文明":  "Ancient Greek Civilization",
    "古罗马":      "Ancient Rome",
    "古埃及":      "Ancient Egypt",
    "古埃及文明":  "Ancient Egyptian Civilization",
    "拜占庭":      "Byzantine Empire",
    "中世纪欧洲":  "Medieval Europe",
    "文艺复兴":    "Renaissance",
    "近代欧洲":    "Modern Europe",
    "英国":        "Britain",
    "法国":        "France",
    "德国":        "Germany",
    "美国":        "United States",
    "俄国":        "Russia",
    "苏联":        "Soviet Union",
    // Africa & Americas
    "非洲":        "Africa",
    "玛雅":        "Maya Civilization",
    "阿兹特克":    "Aztec Empire",
    "印加":        "Inca Empire",
    // Generic
    /* W2472 — 第一批 139 位新演员用到的文明标签(英文是唯一源语言, 界面上不能露中文标签) */
    "豪萨":        "Hausa",
    "贝宁王国":    "Kingdom of Benin",
    "达荷美":      "Kingdom of Dahomey",
    "松海帝国":    "Songhai Empire",
    "恩东戈":      "Kingdom of Ndongo",
    "刚果王国":    "Kingdom of Kongo",
    "尼扬加":      "Nyanga",
    "库施王国":    "Kingdom of Kush",
    "吉里亚马":    "Giriama",
    "卢旺达":      "Rwanda",
    "绍纳":        "Shona",
    "巴索托":      "Basotho",
    "恩德贝莱":    "Ndebele",
    "马达加斯加":  "Madagascar",
    "柏柏尔":      "Amazigh (Berber)",
    "北美原住民·肖肖尼":     "Shoshone",
    /* W2476 — 第二批新文明标签 */
    "朱罗王朝": "Chola Empire", "马拉塔": "Maratha", "孟加拉": "Bengal", "威尼斯共和国": "Republic of Venice",
    "中世纪意大利": "Medieval Italy", "德意志": "Germany", "普鲁士": "Prussia", "德意志传说": "Germanic Legend",
    "爱尔兰": "Ireland", "苏格兰": "Scotland", "荷兰黄金时代": "Dutch Golden Age", "荷兰": "Netherlands",
    "古罗斯": "Kievan Rus'", "俄罗斯帝国": "Russian Empire", "波兰": "Poland", "波希米亚": "Bohemia",
    "库尔德": "Kurdish", "帕尔米拉": "Palmyra", "宿务": "Cebu",
    /* W2481 — 第三批新文明标签 */
    "毗奢耶那伽罗": "Vijayanagara Empire", "奥地利": "Austria", "亚瑟王传说": "Arthurian Legend",
    "盎格鲁-撒克逊": "Anglo-Saxon England", "高卢": "Gaul", "丹麦": "Denmark", "芬兰": "Finland",
    "爱沙尼亚": "Estonia", "阿尔巴尼亚": "Albania", "摩尔达维亚": "Moldavia", "阿塞拜疆": "Azerbaijan",
    "波斯神话": "Persian Mythology", "卡涅姆-博尔努": "Kanem-Bornu", "老挝": "Laos (Lan Xang)",
    "拉帕努伊": "Rapa Nui", "中华文明·彝族": "Chinese · Yi", "中华文明·壮族": "Chinese · Zhuang", "中华文明·蒙古族": "Chinese · Mongol", "中华文明·土家族": "Chinese · Tujia",
    "中华文明·苗族": "Chinese · Miao", "中华文明·维吾尔族": "Chinese · Uyghur", "中华文明·藏族": "Chinese · Tibetan", "中华文明·满族": "Chinese · Manchu", "中华文明·侗族": "Chinese · Dong", "中华文明·瑶族": "Chinese · Yao", "中华文明·白族": "Chinese · Bai", "中华文明·黎族": "Chinese · Li", "中华文明·哈萨克族": "Chinese · Kazakh", "中华文明·傣族": "Chinese · Dai", "中华文明·拉祜族": "Chinese · Lahu", "中华文明·佤族": "Chinese · Wa", "中华文明·水族": "Chinese · Shui", "中华文明·纳西族": "Chinese · Naxi", "中华文明·羌族": "Chinese · Qiang", "中华文明·土族": "Chinese · Monguor (Tu)", "中华文明·锡伯族": "Chinese · Xibe", "中华文明·柯尔克孜族": "Chinese · Kyrgyz", "中华文明·景颇族": "Chinese · Jingpo", "中华文明·撒拉族": "Chinese · Salar", "中华文明·布朗族": "Chinese · Blang", "中华文明·塔吉克族": "Chinese · Tajik", "中华文明·阿昌族": "Chinese · Achang", "中华文明·京族": "Chinese · Gin (Jing)", "中华文明·基诺族": "Chinese · Jino", "中华文明·裕固族": "Chinese · Yugur", "中华文明·鄂伦春族": "Chinese · Oroqen", "中华文明·赫哲族": "Chinese · Hezhen", "中华文明·珞巴族": "Chinese · Lhoba", "中华文明·东乡族": "Chinese · Dongxiang", "中华文明·鄂温克族": "Chinese · Ewenki", "中华文明·独龙族": "Chinese · Derung", "中华文明·回族": "Chinese · Hui", "中华文明·畲族": "Chinese · She", "中华文明·仡佬族": "Chinese · Gelao",
    // W2486 第五批(联合国成员国补齐)
    "毛里求斯·马达加斯加裔": "Mauritius · Malagasy", "尼日利亚·伊乔": "Nigeria · Ijaw", "巴布亚新几内亚·基瓦伊": "Papua New Guinea · Kiwai", "几内亚比绍·比热戈斯": "Guinea-Bissau · Bijagós", "巴布亚新几内亚·莫图": "Papua New Guinea · Motu", "圣文森特和格林纳丁斯": "Saint Vincent and the Grenadines", "几内亚比绍·曼丁卡": "Guinea-Bissau · Mandinka", "玻利维亚·艾马拉": "Bolivia · Aymara", "刚果(布)·刚果": "Congo-Brazzaville · Kongo", "科特迪瓦·迪尤拉": "Côte d'Ivoire · Dyula", "刚果(金)·卢巴": "DR Congo · Luba", "厄瓜多尔·克丘亚": "Ecuador · Quechua", "萨尔瓦多·皮皮尔": "El Salvador · Pipil", "莫桑比克·马库阿": "Mozambique · Makua", "纳米比亚·赫雷罗": "Namibia · Herero", "尼日尔·图阿雷格": "Niger · Tuareg", "巴基斯坦·旁遮普": "Pakistan · Punjabi", "圣多美和普林西比": "São Tomé and Príncipe", "特立尼达和多巴哥": "Trinidad and Tobago", "阿富汗·普什图": "Afghanistan · Pashtun", "安提瓜和巴布达": "Antigua and Barbuda", "比利时·佛兰德": "Belgium · Flanders", "喀麦隆·杜阿拉": "Cameroon · Duala", "加拿大·梅蒂斯": "Canada · Métis", "乍得·巴吉尔米": "Chad · Baguirmi", "赤道几内亚·芳": "Equatorial Guinea · Fang", "格林纳达·法裔": "Grenada · French", "利比里亚·瓦伊": "Liberia · Vai", "巴基斯坦·信德": "Pakistan · Sindhi", "巴拿马·恩戈贝": "Panama · Ngäbe", "巴布亚新几内亚": "Papua New Guinea", "巴拉圭·瓜拉尼": "Paraguay · Guaraní", "圣基茨和尼维斯": "Saint Kitts and Nevis", "塞拉利昂·门德": "Sierra Leone · Mende", "塞拉利昂·滕内": "Sierra Leone · Temne", "所罗门群岛·劳": "Solomon Islands · Lau", "南苏丹·希卢克": "South Sudan · Shilluk", "乌干达·尼奥罗": "Uganda · Nyoro", "赞比亚·恩戈尼": "Zambia · Ngoni", "比利时·瓦隆": "Belgium · Wallonia", "伯利兹·玛雅": "Belize · Maya", "喀麦隆·巴蒙": "Cameroon · Bamum", "喀麦隆·布卢": "Cameroon · Bulu", "乍得·卡努里": "Chad · Kanuri", "智利·马普切": "Chile · Mapuche", "冈比亚·富拉": "Gambia · Fula", "几内亚·富塔": "Guinea · Futa Jallon", "吉尔吉斯斯坦": "Kyrgyzstan", "利比亚·罗马": "Libya · Roman", "利比亚·希腊": "Libya · Greek", "密克罗尼西亚": "Micronesia", "塞舌尔·法裔": "Seychelles · French", "新加坡·闽南": "Singapore · Hokkien", "南苏丹·丁卡": "South Sudan · Dinka", "南苏丹·努尔": "South Sudan · Nuer", "苏里南·马龙": "Suriname · Maroon", "赞比亚·本巴": "Zambia · Bemba", "布基纳法索": "Burkina Faso", "刚果(布)": "Congo-Brazzaville", "哥斯达黎加": "Costa Rica", "赤道几内亚": "Equatorial Guinea", "厄立特里亚": "Eritrea", "几内亚比绍": "Guinea-Bissau", "哈萨克斯坦": "Kazakhstan", "列支敦士登": "Liechtenstein", "马绍尔群岛": "Marshall Islands", "毛里塔尼亚": "Mauritania", "斯洛文尼亚": "Slovenia", "所罗门群岛": "Solomon Islands", "塔吉克斯坦": "Tajikistan", "土库曼斯坦": "Turkmenistan", "中非·巴亚": "Central African Republic · Gbaya", "澳大利亚": "Australia", "孟加拉国": "Bangladesh", "巴巴多斯": "Barbados", "白俄罗斯": "Belarus", "博茨瓦纳": "Botswana", "保加利亚": "Bulgaria", "哥伦比亚": "Colombia", "科特迪瓦": "Côte d'Ivoire", "克罗地亚": "Croatia", "塞浦路斯": "Cyprus", "多米尼克": "Dominica", "多米尼加": "Dominican Republic", "厄瓜多尔": "Ecuador", "萨尔瓦多": "El Salvador", "斯威士兰": "Eswatini", "加蓬·芳": "Gabon · Fang", "格林纳达": "Grenada", "危地马拉": "Guatemala", "洪都拉斯": "Honduras", "基里巴斯": "Kiribati", "拉脱维亚": "Latvia", "利比里亚": "Liberia", "马尔代夫": "Maldives", "毛里求斯": "Mauritius", "莫桑比克": "Mozambique", "纳米比亚": "Namibia", "尼加拉瓜": "Nicaragua", "北马其顿": "North Macedonia", "摩尔多瓦": "Moldova", "罗马尼亚": "Romania", "圣马力诺": "San Marino", "塞内加尔": "Senegal", "斯洛伐克": "Slovakia", "瓦努阿图": "Vanuatu", "委内瑞拉": "Venezuela", "坦桑尼亚": "Tanzania", "阿富汗": "Afghanistan", "安道尔": "Andorra", "安哥拉": "Angola", "阿根廷": "Argentina", "巴哈马": "Bahamas", "伯利兹": "Belize", "布隆迪": "Burundi", "佛得角": "Cabo Verde", "加拿大": "Canada", "科摩罗": "Comoros", "冈比亚": "Gambia", "几内亚": "Guinea", "圭亚那": "Guyana", "匈牙利": "Hungary", "牙买加": "Jamaica", "科威特": "Kuwait", "黎巴嫩": "Lebanon", "莱索托": "Lesotho", "利比亚": "Libya", "立陶宛": "Lithuania", "卢森堡": "Luxembourg", "马拉维": "Malawi", "马耳他": "Malta", "摩纳哥": "Monaco", "尼日尔": "Niger", "巴拿马": "Panama", "巴拉圭": "Paraguay", "卡塔尔": "Qatar", "塞舌尔": "Seychelles", "新加坡": "Singapore", "索马里": "Somalia", "苏里南": "Suriname", "叙利亚": "Syria", "东帝汶": "Timor-Leste", "突尼斯": "Tunisia", "图瓦卢": "Tuvalu", "乌干达": "Uganda", "乌克兰": "Ukraine", "阿联酋": "United Arab Emirates", "乌拉圭": "Uruguay", "赞比亚": "Zambia", "巴林": "Bahrain", "不丹": "Bhutan", "波黑": "Bosnia and Herzegovina", "文莱": "Brunei", "古巴": "Cuba", "捷克": "Czechia", "加蓬": "Gabon", "冰岛": "Iceland", "约旦": "Jordan", "黑山": "Montenegro", "瑙鲁": "Nauru", "阿曼": "Oman", "帕劳": "Palau", "瑞典": "Sweden", "瑞士": "Switzerland", "多哥": "Togo", "汤加": "Tonga", "也门": "Yemen", "中非": "Central African Republic", "吉布提·阿法尔": "Djibouti · Afar", "圣卢西亚": "Saint Lucia", "挪威": "Norway",
    "切尔克斯": "Circassia", "奥塞梯": "Ossetia", "塔塔尔": "Tatar", "萨哈": "Sakha (Yakutia)",
    "阿伊努": "Ainu", "巴斯克": "Basque Country", "萨米": "Sámi", "布干达": "Buganda",
    /* W2477 — 近现代欧洲 7 位改文明后用到的标签 */
    "近代法兰西": "Early Modern France", "塞尔维亚": "Serbia",
    "北美原住民·肖尼":       "Shawnee",
    "北美原住民·切罗基":     "Cherokee",
    "北美原住民·内兹佩尔塞": "Nez Perce",
    "北美原住民·豪德诺索尼": "Haudenosaunee",
    "北美原住民·渥太华族":   "Odawa",
    "北美原住民·拉科塔":     "Lakota",
    "北美原住民·阿帕奇":     "Apache",
    "北美原住民·普韦布洛":   "Pueblo",
    "西语美洲":    "Spanish America",
    "海地":        "Haiti",
    "泰诺":        "Taíno",
    "帖木儿帝国":  "Timurid Empire",
    "斯基泰":      "Scythia",
    "匈人":        "Huns",
    "柯尔克孜":    "Kyrgyz",
    "格鲁吉亚":    "Georgia",
    "亚美尼亚":    "Armenia",
    "斯里兰卡":    "Sri Lanka",
    "尼瓦尔":      "Nepal (Newar)",
    "夏威夷":      "Hawaii",
    "萨摩亚":      "Samoa",
    "斐济":        "Fiji",
    "因纽特":      "Inuit",
    "迦太基":      "Carthage",
    "法兰克":      "Frankish Kingdom",
    "中世纪法兰西": "Medieval France",
    "中世纪英格兰": "Medieval England",
    "中世纪卡斯蒂利亚": "Medieval Castile",
    "西班牙黄金时代": "Spanish Golden Age",
    "现代":        "Modern Era",
    "当代":        "Contemporary",
    "古代":        "Ancient",
    /* W2555 — 旧标签的英文名(排在表尾, 不影响上面的子串匹配) */
    "中华": "China", "中华文学": "Chinese Literature", "中土世界": "Middle-earth", "中美洲文明": "Mesoamerican Civilization", "乌兹别克": "Uzbek", "乌古斯": "Oghuz Turks", "乍得": "Chad", "伊斯兰文明": "Islamic Civilization", "凯尔特 Celtic": "Celtic", "凯尔特/前凯尔特文明": "Celtic and Pre-Celtic", "凯尔特文明": "Celtic Civilization", "北欧维京 Norse": "Norse", "卢奥": "Luo", "印尼爪哇": "Java, Indonesia", "史前欧洲": "Prehistoric Europe", "埃塞俄比亚": "Ethiopia", "安第斯": "Andes", "尼泊尔": "Nepal", "巴西": "Brazil", "巴西文明": "Brazil", "希伯来文明": "Hebrew Civilization", "意大利": "Italy", "托勒密埃及": "Ptolemaic Egypt", "斯拉夫神话": "Slavic Mythology", "斯瓦希里": "Swahili Coast", "智利": "Chile", "未来": "Future", "柬埔寨": "Cambodia", "毛利": "Māori", "毛利 Maori": "Māori", "波利尼西亚文明": "Polynesian Civilization", "泰国": "Thailand", "澳洲原住民": "Aboriginal Australia", "爪哇佛教文明": "Javanese Buddhist Civilization", "犹太文明": "Jewish Civilization", "祖鲁": "Zulu", "祖鲁 Zulu": "Zulu", "约鲁巴 Yoruba": "Yoruba", "约鲁巴文明": "Yoruba Civilization", "纳巴泰文明": "Nabataean Civilization", "维京": "Viking Age", "维多利亚文学": "Victorian Literature", "维多利亚英格兰": "Victorian England", "缅甸": "Myanmar", "缅甸东吁": "Toungoo Burma", "缅甸蒲甘": "Pagan, Burma", "腓尼基": "Phoenicia", "苏美尔": "Sumer", "苏美尔/两河 Mesopotamia": "Sumer and Mesopotamia", "菲律宾": "Philippines", "葡萄牙文明": "Portugal", "西方文明": "Western Civilization", "贝宁": "Benin", "近代英格兰": "Early Modern England", "近代西班牙": "Early Modern Spain", "阿克苏姆 Aksum": "Kingdom of Aksum", "阿散蒂": "Ashanti", "马来": "Malay World", "马里帝国": "Mali Empire", "马里曼丁 Mali Mande": "Mande (Mali)", "高棉吴哥": "Khmer Angkor", "高棉文明": "Khmer Civilization",
    /* W2568 — 第十二批演员的文明英文名(精确匹配; 排在表尾, 不影响上面的子串匹配) */
    "加拿大·米克马克": "Canada · Mi'kmaq", "加拿大·奇佩维安": "Canada · Chipewyan (Dene)", "菲律宾·马京达瑙": "Philippines · Maguindanao", "菲律宾·希利盖农": "Philippines · Hiligaynon", "德干苏丹国": "Deccan Sultanates", "加拿大·贝奥图克": "Canada · Beothuk", "阿克苏姆": "Aksum", "满者伯夷": "Majapahit", "塞内加尔·沃洛夫": "Senegal · Wolof", "印度-希腊": "Indo-Greek Kingdom", "中华文明·吐谷浑": "Tuyuhun", "中华文明·龟兹": "Kucha", "中华文明·乌孙": "Wusun", "中华文明·鄯善": "Shanshan", "中华文明·南越": "Nanyue", "中华文明·闽越": "Minyue", "中华文明·古蜀": "Ancient Shu", "中华文明·巴国": "State of Ba", "中华文明·羯": "Jie", "中华文明·氐": "Di", "中华文明·回鹘": "Uyghur Khaganate", "中华文明·沙陀": "Shatuo", "中华文明·女真": "Jurchen (Jin)", "中华文明·吐蕃": "Tibetan Empire", "乌加里特": "Ugarit", "弗里吉亚": "Phrygia", "萨巴": "Saba (Sheba)", "巴克特里亚": "Bactria", "达契亚": "Dacia", "厌哒": "Hephthalites", "钦察": "Kipchak", "卡尔梅克": "Kalmyk", "楚瓦什": "Chuvash", "乌德穆尔特": "Udmurt", "埃尔齐亚": "Erzya", "科米": "Komi", "涅涅茨": "Nenets", "埃文基": "Evenki", "克里米亚鞑靼": "Crimean Tatar", "列兹金": "Lezgin", "达吉斯坦·凯塔格": "Dagestan · Kaitag", "瓦加杜": "Wagadu (Soninke)", "本巴拉": "Bambara", "富拉": "Fulani", "登基拉": "Denkyira", "芒贝图": "Mangbetu", "赞德": "Zande", "查加": "Chagga", "桑巴": "Shambaa", "坎巴": "Kamba", "文达": "Venda", "贝贾": "Beja", "奥罗莫": "Oromo", "西达玛": "Sidama", "阿尔及利亚·卡比尔": "Algeria · Kabyle", "图阿雷格": "Tuareg", "北美原住民·奥吉布瓦": "Ojibwe", "北美原住民·奥马哈": "Omaha", "北美原住民·莫多克": "Modoc", "北美原住民·亚卡马": "Yakama", "北美原住民·杜瓦米什": "Duwamish", "北美原住民·特林吉特": "Tlingit", "北美原住民·纳瓦霍": "Navajo (Diné)", "北美原住民·乔克托": "Choctaw", "北美原住民·马斯科吉": "Muscogee (Creek)", "北美原住民·莱纳佩": "Lenape", "北美原住民·温达特": "Wendat", "北美原住民·塞内卡": "Seneca", "北美原住民·奥奈达": "Oneida", "北美原住民·通瓦": "Tongva", "北美原住民·尼科莱尼奥": "Nicoleño", "北美原住民·曼丹": "Mandan", "北美原住民·阿拉帕霍": "Arapaho", "北美原住民·基奥瓦": "Kiowa", "北美原住民·尤特": "Ute", "雅基": "Yaqui", "特拉斯卡拉": "Tlaxcala", "托尔特克": "Toltec", "卡斯坎": "Caxcan", "墨西哥·非裔": "Afro-Mexican", "奇穆": "Chimú", "莫切": "Moche", "兰巴耶克": "Lambayeque", "特维尔切": "Tehuelche", "秘鲁": "Peru", "卡卡提亚": "Kakatiya", "曷萨拉": "Hoysala", "遮娄其": "Chalukya", "安得拉": "Andhra", "图卢": "Tulu Nadu", "喀拉拉": "Kerala", "贡德": "Gond", "羯陵伽": "Kalinga", "卡西": "Khasi", "古吉拉特": "Gujarat", "哈利班超": "Haripunchai", "兰纳": "Lanna", "北大年": "Patani", "巽他": "Sunda", "龙目·萨萨克": "Lombok · Sasak", "望加锡": "Makassar", "特尔纳特": "Ternate", "蒂多雷": "Tidore", "马鲁古": "Maluku", "米南加保": "Minangkabau", "卡达山杜顺": "Kadazan-Dusun", "琉球": "Ryukyu", "查莫罗": "Chamorro (Guam)", "库克群岛": "Cook Islands", "诺曼": "Normandy", "西西里": "Sicily", "热那亚": "Genoa", "奥克西塔尼亚": "Occitania", "勃艮第": "Burgundy", "加利西亚": "Galicia", "阿斯图里亚斯": "Asturias", "莱昂": "León", "安达卢斯": "al-Andalus", "胡楚尔": "Hutsul",
  };

  /**
   * Returns an English display name for a civilization string.
   * Falls back to the original string if no mapping found.
   * @param {string} civ  - raw civilization string (e.g. "日本古典")
   * @param {string} [locale] - optional locale; if "zh" returns civ as-is
   */
  function civDisplayName(civ, locale) {
    if (!civ) return "";
    if (locale && locale.startsWith("zh")) return civ;
    // exact match
    if (CIV_DISPLAY_NAMES[civ]) return CIV_DISPLAY_NAMES[civ];
    // substring match (e.g. "中华文明-汉朝" → "Han Dynasty" via "汉朝")
    for (var k in CIV_DISPLAY_NAMES) {
      if (civ.indexOf(k) !== -1) return CIV_DISPLAY_NAMES[k];
    }
    // if no Chinese characters found, return as-is (already English)
    if (!/[一-鿿]/.test(civ)) return civ;
    // last resort: return as-is (unknown Chinese civ)
    return civ;
  }

  // CSSOS_WAVE_593 — 共享: 把一组 meta 字段(civilization/era/location/dynasty…)逐个本地化后用分隔符拼接。
  // 每个元素过 civDisplayName(覆盖文明 + 朝代/era; 未知词原样返回), locale 默认取文档语言 →
  // 非中文用户绝不看到"印度文明/唐朝"等中文(回退英文)。彻底替代散落各处的 [a,b,c].join(" · ")。
  function civMetaText(parts, locale, sep) {
    if (!Array.isArray(parts)) parts = [parts];
    locale = locale || (function () {
      try { return document.documentElement.lang || navigator.language || ""; } catch (_e) { return ""; }
    })();
    sep = (sep == null) ? " · " : sep;
    return parts.filter(Boolean).map(function (x) { return civDisplayName(String(x), locale); }).join(sep);
  }

  Object.assign(globalThis, {
    civToLanguageModule,
    civToLanguage: civToLanguageModule,
    civDisplayName,
    civMetaText,
  });
})();
