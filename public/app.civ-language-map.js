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
