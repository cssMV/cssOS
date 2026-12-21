/* CSSOS_WAVE_1674 — civilization / era 显示层 i18n (方案 A, Jing 批准)。
 *
 * 数据库里 person_profiles / digital_actors 的 civilization、era 中英文混存
 * (如 "近现代科学"、"20世纪"), 卡片直接显示原值 → 英文界面下西方人物顶着中文
 * ("冒充中国人")。这里在【显示层】按 UI 语言映射: 英文界面 → 英文; 中文界面 → 原样中文。
 * 存储值与依赖 civilization 的逻辑(语言路由/外貌映射/MV 参数)全部不动 → 零风险。
 *
 * 补齐一个一直被调用却从未定义的全局: civMetaText([civ, era], _opt, sep)。
 * app.person-mv-panel.js / app.agent-chat.js 早就在调它, 缺定义时回落到原始中文拼接 ——
 * 这正是人物市场卡片露中文的根因。同时导出 cssosCivDisplay / cssosEraDisplay 供他处复用。
 */
(function () {
  "use strict";

  // 文明 zh→en (person_profiles + digital_actors 全量 39 种)。
  var CIV_EN = {
    "中华文明": "Chinese", "中华神话": "Chinese Myth", "中华民间": "Chinese Folk", "中华佛教神话": "Chinese Buddhist Myth",
    "佛教神话": "Buddhist Myth", "北欧神话": "Norse Myth", "印加文明": "Inca", "印度教神话": "Hindu Myth", "印度文明": "Indian",
    "古典主义欧洲": "Classical Europe", "古印度文明": "Ancient India", "古埃及文明": "Ancient Egypt", "古埃及神话": "Egyptian Myth",
    "古希腊文明": "Ancient Greece", "古希腊神话": "Greek Myth", "古罗马文明": "Ancient Rome", "启蒙欧洲": "Enlightenment Europe",
    "巴洛克欧洲": "Baroque Europe", "当代": "Contemporary", "拜占庭文明": "Byzantine", "文艺复兴欧洲": "Renaissance Europe",
    "日本古典": "Classical Japan", "朝鲜古典": "Classical Korea", "欧洲文明": "European", "波斯文明": "Persian",
    "浪漫主义欧洲": "Romantic Europe", "现代北欧": "Modern Nordic", "现代印度": "Modern India", "现代非洲": "Modern Africa",
    "美索不达米亚文明": "Mesopotamia", "美索不达米亚神话": "Mesopotamian Myth", "莫卧儿印度": "Mughal India", "藏文明": "Tibetan",
    "西方文明": "Western", "近代欧洲": "Early Modern Europe", "近现代北美": "Modern North America",
    "近现代欧洲": "Modern Europe", "近现代科学": "Modern Science", "斯拉夫神话": "Slavic Myth",
    /* W2472 — 第一批 139 位新演员用到的文明标签。其中 阿散蒂/约鲁巴文明/马里帝国/埃塞俄比亚/阿拉伯文明/
     * 安第斯/巴西/越南/蒙古/阿兹特克文明/玛雅文明/奥斯曼/毛利/凯尔特文明 是现有演员也在用的旧标签,
     * 此前英文界面下显示中文原值; 补上后它们一并显示英文(只改显示, 存储值不动)。 */
    "豪萨": "Hausa", "贝宁王国": "Kingdom of Benin", "阿散蒂": "Asante", "约鲁巴文明": "Yoruba",
    "达荷美": "Dahomey", "松海帝国": "Songhai Empire", "马里帝国": "Mali Empire", "恩东戈": "Ndongo",
    "刚果王国": "Kingdom of Kongo", "尼扬加": "Nyanga", "库施王国": "Kingdom of Kush", "埃塞俄比亚": "Ethiopia",
    "吉里亚马": "Giriama", "卢旺达": "Rwanda", "绍纳": "Shona", "巴索托": "Basotho", "恩德贝莱": "Ndebele",
    "马达加斯加": "Madagascar", "柏柏尔": "Amazigh", "阿拉伯文明": "Arab", "中世纪法兰西": "Medieval France",
    "北美原住民·肖尼": "Shawnee", "北美原住民·切罗基": "Cherokee", "北美原住民·内兹佩尔塞": "Nez Perce",
    "北美原住民·肖肖尼": "Shoshone", "北美原住民·豪德诺索尼": "Haudenosaunee", "北美原住民·渥太华族": "Odawa",
    "北美原住民·拉科塔": "Lakota", "北美原住民·阿帕奇": "Apache", "北美原住民·普韦布洛": "Pueblo",
    "西语美洲": "Spanish America", "海地": "Haiti", "泰诺": "Taíno", "安第斯": "Andean", "巴西": "Brazil",
    "越南": "Vietnam", "蒙古": "Mongol", "帖木儿帝国": "Timurid Empire", "斯基泰": "Scythia", "匈人": "Huns",
    "柯尔克孜": "Kyrgyz", "格鲁吉亚": "Georgia", "亚美尼亚": "Armenia", "阿兹特克文明": "Aztec",
    "玛雅文明": "Maya", "奥斯曼": "Ottoman", "斯里兰卡": "Sri Lanka", "尼瓦尔": "Nepal (Newar)",
    "夏威夷": "Hawaii", "毛利": "Māori", "萨摩亚": "Samoa", "斐济": "Fiji", "因纽特": "Inuit",
    "迦太基": "Carthage", "法兰克": "Frankish Kingdom", "中世纪英格兰": "Medieval England",
    "中世纪卡斯蒂利亚": "Medieval Castile", "西班牙黄金时代": "Spanish Golden Age", "凯尔特文明": "Celtic",
    /* W2476 — 第二批 260 位用到的文明标签(含 日本神话/希伯来文明/泰国/印尼爪哇/高棉吴哥/菲律宾/马来 等现有旧标签,
     * 此前英文界面下显示中文原值; 只改显示, 存储值不动)。 */
    "朱罗王朝": "Chola Empire", "马拉塔": "Maratha", "孟加拉": "Bengal", "日本神话": "Japanese Mythology",
    "近代法兰西": "Early Modern France", "近代英格兰": "Early Modern England", "维多利亚英格兰": "Victorian England",
    "近代西班牙": "Early Modern Spain", "威尼斯共和国": "Republic of Venice", "中世纪意大利": "Medieval Italy",
    "德意志": "Germany", "普鲁士": "Prussia", "德意志传说": "Germanic Legend", "爱尔兰": "Ireland",
    "苏格兰": "Scotland", "荷兰黄金时代": "Dutch Golden Age", "荷兰": "Netherlands", "古罗斯": "Kievan Rus'",
    "俄罗斯帝国": "Russian Empire", "波兰": "Poland", "波希米亚": "Bohemia", "库尔德": "Kurdish",
    "帕尔米拉": "Palmyra", "萨珊波斯": "Sasanian Persia", "希伯来文明": "Hebrew", "泰国": "Thailand",
    "印尼爪哇": "Java (Indonesia)", "高棉吴哥": "Khmer (Angkor)", "缅甸东吁": "Toungoo Burma", "宿务": "Cebu",
    "菲律宾": "Philippines", "马来": "Malay", "美国": "United States",
    /* W2481 — 第三批新文明标签 */
    "毗奢耶那伽罗": "Vijayanagara Empire", "奥地利": "Austria", "亚瑟王传说": "Arthurian Legend",
    "盎格鲁-撒克逊": "Anglo-Saxon England", "高卢": "Gaul", "丹麦": "Denmark", "芬兰": "Finland",
    "爱沙尼亚": "Estonia", "阿尔巴尼亚": "Albania", "摩尔达维亚": "Moldavia", "阿塞拜疆": "Azerbaijan",
    "波斯神话": "Persian Mythology", "卡涅姆-博尔努": "Kanem-Bornu", "老挝": "Laos (Lan Xang)",
    "拉帕努伊": "Rapa Nui", "中华文明·彝族": "Chinese · Yi", "中华文明·壮族": "Chinese · Zhuang", "中华文明·蒙古族": "Chinese · Mongol", "中华文明·土家族": "Chinese · Tujia",
  "中华文明·苗族": "Chinese · Miao", "中华文明·维吾尔族": "Chinese · Uyghur", "中华文明·藏族": "Chinese · Tibetan", "中华文明·满族": "Chinese · Manchu", "中华文明·侗族": "Chinese · Dong", "中华文明·瑶族": "Chinese · Yao", "中华文明·白族": "Chinese · Bai", "中华文明·黎族": "Chinese · Li", "中华文明·哈萨克族": "Chinese · Kazakh", "中华文明·傣族": "Chinese · Dai", "中华文明·拉祜族": "Chinese · Lahu", "中华文明·佤族": "Chinese · Wa", "中华文明·水族": "Chinese · Shui", "中华文明·纳西族": "Chinese · Naxi", "中华文明·羌族": "Chinese · Qiang", "中华文明·土族": "Chinese · Monguor (Tu)", "中华文明·锡伯族": "Chinese · Xibe", "中华文明·柯尔克孜族": "Chinese · Kyrgyz", "中华文明·景颇族": "Chinese · Jingpo", "中华文明·撒拉族": "Chinese · Salar", "中华文明·布朗族": "Chinese · Blang", "中华文明·塔吉克族": "Chinese · Tajik", "中华文明·阿昌族": "Chinese · Achang", "中华文明·京族": "Chinese · Gin (Jing)", "中华文明·基诺族": "Chinese · Jino", "中华文明·裕固族": "Chinese · Yugur", "中华文明·鄂伦春族": "Chinese · Oroqen", "中华文明·赫哲族": "Chinese · Hezhen", "中华文明·珞巴族": "Chinese · Lhoba", "中华文明·东乡族": "Chinese · Dongxiang", "中华文明·鄂温克族": "Chinese · Ewenki", "中华文明·独龙族": "Chinese · Derung", "中华文明·回族": "Chinese · Hui", "中华文明·畲族": "Chinese · She", "中华文明·仡佬族": "Chinese · Gelao",
    "切尔克斯": "Circassia", "奥塞梯": "Ossetia", "塔塔尔": "Tatar", "萨哈": "Sakha (Yakutia)",
    "阿伊努": "Ainu", "巴斯克": "Basque Country", "萨米": "Sámi", "布干达": "Buganda",
    /* W2477 — 特斯拉的文明标签 */
    "塞尔维亚": "Serbia",
    /* W2478 — 库里有、两份英文表都没有的 9 个文明标签(图鉴对英文用户露中文) */
    "巴西文明": "Brazilian", "托勒密埃及": "Ptolemaic Egypt", "斯瓦希里": "Swahili", "澳洲原住民": "Aboriginal Australian",
    "祖鲁": "Zulu", "缅甸蒲甘": "Pagan Burma", "腓尼基": "Phoenicia", "葡萄牙文明": "Portuguese", "近现代葡萄牙": "Modern Portugal",
    "苏美尔": "Sumer",   // 原先只在 ERA_EN 里, 当文明用时 civEn 查不到
  };

  // 时代 zh→en (具名朝代 / 时期; 纯"N世纪"类由下方 eraPattern 处理)。
  var ERA_EN = {
    "上古": "Antiquity", "上古 · 后羿时代": "Antiquity · Age of Houyi", "东晋": "Eastern Jin", "中世纪": "Medieval",
    "伊丽莎白时代": "Elizabethan", "佛教神系": "Buddhist pantheon", "共和末期": "Late Republic", "北宋": "Northern Song",
    "北朝乐府以来": "Since the Northern Dynasties Yuefu", "印加": "Inca", "古典": "Classical", "古典时期": "Classical period",
    "古典浪漫": "Classical–Romantic", "古典—浪漫之交": "Classical–Romantic transition", "古巴比伦": "Old Babylonian",
    "古王国": "Old Kingdom", "古王国—": "Old Kingdom", "古王国 · 第四王朝": "Old Kingdom · 4th Dynasty",
    "后印象派": "Post-Impressionist", "吐蕃": "Tibetan Empire", "吠陀以来": "Since the Vedic era", "吠陀—史诗": "Vedic–Epic",
    "启蒙": "Enlightenment", "唐": "Tang", "唐 / 神话时代": "Tang / Mythic age", "奥古斯都时期": "Augustan",
    "奥林匹斯神系": "Olympian pantheon", "孔雀王朝": "Maurya", "宋以来民间传说": "Folklore since the Song",
    "工业革命": "Industrial Revolution", "巴洛克": "Baroque", "希腊化": "Hellenistic", "希腊化时期": "Hellenistic period",
    "帝国早期": "Early Empire", "平安": "Heian", "开天辟地": "Primordial creation", "战国": "Warring States",
    "战国—江户": "Warring States–Edo", "战国-秦": "Warring States–Qin", "托勒密末期": "Late Ptolemaic", "拜占庭": "Byzantine",
    "文艺复兴": "Renaissance", "文艺复兴早期": "Early Renaissance", "文艺复兴盛期": "High Renaissance", "新巴比伦": "Neo-Babylonian",
    "新王国": "New Kingdom", "明": "Ming", "春秋": "Spring and Autumn", "未来佛": "Future Buddha",
    "汉以来民间传说": "Folklore since the Han", "汉末三国": "Late Han–Three Kingdoms", "江户": "Edo", "波旁王朝": "Bourbon dynasty",
    "浪漫": "Romantic", "清": "Qing", "清初": "Early Qing", "清末—民国—中华人民共和国": "Late Qing–Republic–PRC",
    "特洛伊战争后": "After the Trojan War", "现代": "Modern", "盛唐": "High Tang", "盛唐—中唐": "High–Mid Tang",
    "科学革命": "Scientific Revolution", "秦": "Qin", "维也纳古典": "Viennese Classical", "维京": "Viking",
    "罗马共和末期": "Late Roman Republic", "罗马帝国": "Roman Empire", "罗马帝国 · 弗拉维王朝": "Roman Empire · Flavian",
    "罗马帝国 · 朱里亚-克劳狄王朝": "Roman Empire · Julio-Claudian", "苏美尔": "Sumerian", "莫卧儿": "Mughal",
    "西汉": "Western Han", "近代": "Early Modern", "道教神系": "Daoist pantheon", "阿卡德": "Akkadian", "阿契美尼德": "Achaemenid",
    // W1677 — "当代" 既是 civ 也是 era; 只挂在 CIV_EN 时 cssosEraDisplay() 单独调用会回落原文。
    "当代": "Contemporary",
  };

  function isZhUI() {
    try { return (typeof globalThis.loginCopy === "function" && globalThis.loginCopy("en", "zh") === "zh"); }
    catch (_e) { return false; }
  }
  function ordinal(n) { n = +n; var s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  // 世纪类: "19世纪"→19th century · "19-20世纪"→19th–20th century · "前 6 世纪"→6th century BC · "约前 2 世纪"→c. 2nd century BC
  function eraPattern(s) {
    s = String(s || "").trim();
    var circa = /^约/.test(s); if (circa) s = s.replace(/^约\s*/, "");
    // W1677 — 跨纪元复合式: "前 2 世纪—后 4 世纪" → "2nd century BC – 4th century AD"。
    //   必须先于下面的同纪元分支匹配, 否则 "前…—后…" 会被误当作单纪元区间。
    var span = s.match(/^(?:公元)?前\s*([0-9]+)\s*世纪\s*[-–—]\s*后\s*([0-9]+)\s*世纪$/);
    if (span) return (circa ? "c. " : "") + ordinal(span[1]) + " century BC – " + ordinal(span[2]) + " century AD";
    var bc = false;
    s = s.replace(/^(?:公元)?前\s*/, function () { bc = true; return ""; });
    var m = s.match(/^([0-9]+)\s*[-–—]\s*([0-9]+)\s*世纪$/);
    if (m) return (circa ? "c. " : "") + ordinal(m[1]) + "–" + ordinal(m[2]) + " century" + (bc ? " BC" : "");
    m = s.match(/^([0-9]+)\s*世纪$/);
    if (m) return (circa ? "c. " : "") + ordinal(m[1]) + " century" + (bc ? " BC" : "");
    return null;
  }
  function civEn(v) { var s = String(v || "").trim(); return CIV_EN[s] || s; }
  function eraEn(v) { var s = String(v || "").trim(); return ERA_EN[s] || eraPattern(s) || s; }
  function mapPart(v) { var s = String(v || "").trim(); return CIV_EN[s] || ERA_EN[s] || eraPattern(s) || s; }

  // 英文界面 → 映射英文; 中文界面 → 原样。未命中 → 原样回落。
  globalThis.cssosCivDisplay = function (civ) { return isZhUI() ? String(civ || "") : civEn(civ); };
  globalThis.cssosEraDisplay = function (era) { return isZhUI() ? String(era || "") : eraEn(era); };
  globalThis.civMetaText = function (parts, _opt, sep) {
    sep = (typeof sep === "string") ? sep : " · ";
    var arr = Array.isArray(parts) ? parts : [parts];
    var zh = isZhUI();
    return arr.filter(Boolean).map(function (v) { return zh ? String(v) : mapPart(v); }).join(sep);
  };
})();
