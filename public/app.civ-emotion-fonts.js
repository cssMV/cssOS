/* CSSOS_WAVE_2540 20261227 — 情绪字幕 × 文明智能联动: 每种文字用【它自己文明】的字体。
 *
 * Jing 2026-12-27:「是否可以根据文明不同而文明智能联动使用该文明的文字的最流行的字体呢？…试试看。」
 *
 * W1763 早有「语言 → 特色字体」表, 但只接在传统字幕上; 情绪字幕逐字抽字体时, Google 的
 * 中日韩字体因为名字全是英文字母被归进拉丁池, 中日韩的字于是一直落到系统黑体。
 *
 * 规则:
 *   非拉丁文字 → 只在该文字的字体里抽(别的字体没有这些字形, 抽了也白抽);
 *   拉丁文字   → 该文明有传统字体时约 55% 用它, 其余照旧在那 92 款里随机(比例沿用 W1763)。
 * 全部来自 Google Fonts(开源授权), 每组按 Google 的流行度与书写传统挑选, 第一个最有代表性。
 * 用到哪种文字才下载哪种; 手机每种文字最多 2 款(W1763 的内存纪律)。 */
(function () {
  "use strict";
  if (globalThis.cssosPickEmotionFont) return;

  var BY_LANG = {
    zh: ["Ma Shan Zheng", "Long Cang", "Zhi Mang Xing", "ZCOOL XiaoWei", "Liu Jian Mao Cao"],
    "zh-hant": ["LXGW WenKai TC", "Iansui", "Cactus Classical Serif"],
    ja: ["Yuji Syuku", "Dela Gothic One", "Yuji Mai", "Potta One", "Reggae One"],
    ko: ["Nanum Brush Script", "Black Han Sans", "Song Myung", "Gugi"],
    ar: ["Aref Ruqaa", "Rakkas", "Amiri", "Katibeh"],
    fa: ["Lalezar", "Gulzar", "Mirza"],
    ur: ["Noto Nastaliq Urdu", "Gulzar"],
    hi: ["Yatra One", "Rozha One", "Kalam", "Tillana"],
    sa: ["Tiro Devanagari Sanskrit", "Yatra One", "Jaini"],
    mr: ["Modak", "Yatra One", "Kalam"],
    ru: ["Ruslan Display", "Yeseva One", "Marck Script", "Russo One"],
    // 拉丁文字: 只收真有书写传统可依的文明, 其余照旧随机。
    la: ["Cinzel", "Cinzel Decorative"],
    it: ["Italianno", "Cinzel Decorative"],
    fr: ["Parisienne", "Tangerine", "Playfair Display"],
    de: ["UnifrakturMaguntia", "Grenze Gotisch", "Pirata One"],
    en: ["IM Fell English", "Pinyon Script"],
    ga: ["Uncial Antiqua"], cy: ["Uncial Antiqua"], sco: ["Uncial Antiqua"],
    is: ["Metamorphous", "New Rocker"], sv: ["Metamorphous"], nb: ["Metamorphous"], da: ["Metamorphous"],
    yo: ["Agbalumo"],
    vi: ["Charm", "Lobster", "Dancing Script"]
  };
  // [文字区间, 该文字的字体, 可由语言进一步细分的语言]
  var SCRIPTS = [
    [/[\u3040-\u30ff\uff66-\uff9f]/, BY_LANG.ja],
    [/[\uac00-\ud7af\u1100-\u11ff]/, BY_LANG.ko],
    [/[\u3400-\u9fff\uf900-\ufaff]/, BY_LANG.zh, ["zh", "zh-hant", "ja", "ko"]],
    [/[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/, BY_LANG.ar, ["ar", "fa", "ur"]],
    [/[\u0900-\u097f]/, BY_LANG.hi, ["hi", "sa", "mr"]],
    [/[\u0980-\u09ff]/, ["Galada", "Atma", "Baloo Da 2"]],
    [/[\u0a00-\u0a7f]/, ["Baloo Paaji 2", "Langar"]],
    [/[\u0a80-\u0aff]/, ["Shrikhand", "Mogra", "Farsan"]],
    [/[\u0b00-\u0b7f]/, ["Baloo Bhaina 2", "Alkatra"]],
    [/[\u0b80-\u0bff]/, ["Arima", "Baloo Thambi 2", "Kavivanar"]],
    [/[\u0c00-\u0c7f]/, ["Ramabhadra", "Dhurjati", "Akaya Telivigala"]],
    [/[\u0c80-\u0cff]/, ["Akaya Kanadaka", "Baloo Tamma 2"]],
    [/[\u0d00-\u0d7f]/, ["Chilanka", "Manjari", "Baloo Chettan 2"]],
    [/[\u0d80-\u0dff]/, ["Abhaya Libre", "Stick No Bills", "Yaldevi"]],
    [/[\u0e00-\u0e7f]/, ["Charmonman", "Itim", "Chonburi", "Sriracha"]],
    [/[\u0e80-\u0eff]/, ["Phetsarath", "Noto Serif Lao"]],
    [/[\u0f00-\u0fff]/, ["Uchen", "Jomolhari"]],
    [/[\u1000-\u109f]/, ["Padauk", "Noto Serif Myanmar"]],
    [/[\u1780-\u17ff]/, ["Moul", "Angkor", "Freehand"]],
    [/[\u0590-\u05ff]/, ["Suez One", "Amatic SC", "Frank Ruhl Libre"]],
    [/[\u0370-\u03ff\u1f00-\u1fff]/, ["GFS Didot", "Caudex", "Mynerve"]],
    [/[\u0400-\u052f]/, ["Yeseva One", "Marck Script", "Lobster"], ["ru"]],
    [/[\u10a0-\u10ff]/, ["Noto Serif Georgian"]],
    [/[\u0530-\u058f]/, ["Noto Serif Armenian"]],
    [/[\u1200-\u139f]/, ["Agbalumo", "Noto Serif Ethiopic"]],
    [/[\u13a0-\u13ff\uab70-\uabbf]/, ["Noto Sans Cherokee"]],
    [/[\u1400-\u167f]/, ["Noto Sans Canadian Aboriginal"]],
    [/[\u1800-\u18af]/, ["Noto Sans Mongolian"]],
    [/[\u0780-\u07bf]/, ["Noto Sans Thaana"]],
    [/[\u0700-\u074f]/, ["Idiqlat", "Noto Sans Syriac"]],
    [/[\u2d30-\u2d7f]/, ["Akatab", "Noto Sans Tifinagh"]],
    [/[\ua000-\ua4cf]/, ["Nuosu SIL"]],
    [/[\ua980-\ua9df]/, ["Noto Sans Javanese"]],
    [/[\u{103a0}-\u{103df}]/u, ["Noto Sans Old Persian"]]
  ];

  function norm(code) {
    var c = String(code || "").trim().toLowerCase().replace(/_/g, "-");
    if (/^(orig|auto)/.test(c)) return "";                     // 占位标记, 不是语言
    if (/^zh-(hant|tw|hk|mo)/.test(c)) return "zh-hant";
    return c.split("-")[0];
  }
  function playingLang() {                                      // 正在唱的那条轨(真源: work-id-binding)
    try {
      var a = document.getElementById("watch-audio-preview") || document.querySelector("#watch-panel audio");
      var c = a && globalThis.cssosAssetCoord && globalThis.cssosAssetCoord("audio", a.currentSrc || a.src || "");
      return norm(c && c.lang);
    } catch (_e) { return ""; }
  }
  var ctx = null, ctxAt = -1e9;
  function context() {                                          // 逐字调用, 每秒最多查一次
    var now = Date.now();
    if (ctx && now - ctxAt < 1000) return ctx;
    ctxAt = now;
    var w = globalThis.currentWatchPreviewWork || {}, civ = "";
    try { civ = norm(globalThis.civToLanguageModule && globalThis.civToLanguageModule(w.civilization || w.civ || "")); } catch (_e) {}
    ctx = { lang: playingLang() || norm(w.language || w.lang) || civ, civ: civ };
    return ctx;
  }
  var small = false;
  try { small = matchMedia("(pointer: coarse)").matches || innerWidth <= 720; } catch (_e) {}

  function draw(list) {
    var l = small ? list.slice(0, 2) : list;
    var fam = l[(Math.random() * l.length) | 0];
    try { globalThis.cssosEnsureFontLoaded(fam); } catch (_e) {}
    return "'" + fam + "', sans-serif";
  }

  // 本身就是特粗的字体, 再被浏览器人工加粗(爆字是 800)笔画会糊成一团 → 用它自己的字重。
  var HEAVY = /Dela Gothic|Potta|Reggae|Black Han|Rakkas|Lalezar|Modak|Moul|Shrikhand|Mogra|Russo/;
  globalThis.cssosEmotionFontIsHeavy = function (fam) { return HEAVY.test(String(fam || "")); };

  globalThis.cssosPickEmotionFont = function (text) {
    var t = String(text || ""), c = context();
    for (var i = 0; i < SCRIPTS.length; i++) {
      var s = SCRIPTS[i];
      if (!s[0].test(t)) continue;
      var by = s[2] || [];
      var lang = by.indexOf(c.lang) >= 0 ? c.lang : by.indexOf(c.civ) >= 0 ? c.civ : "";
      return draw(lang ? BY_LANG[lang] : s[1]);
    }
    var own = /[A-Za-z\u00c0-\u024f\u1e00-\u1eff]/.test(t) && !/^(zh|zh-hant|ja|ko|ar|fa|ur|hi|sa|mr|ru)$/.test(c.lang) && BY_LANG[c.lang];
    if (own && (c.lang === "vi" || Math.random() < 0.55)) return draw(own);   // 越南语声调字形多数花体没有
    return typeof globalThis.cssosPickFontForChar === "function" ? globalThis.cssosPickFontForChar(t) : "";
  };

  /* Jing 2026-12-27:「像一般封面画面的标题那样，重要的关键词字号大，副词小。
   *   比如 The Lord of the Rings, 其中的 the, of 字号小, 其他关键词字号大。」
   * 只收冠词/介词/连词/助词/助动词这类虚词。否定词(not / 不 / 没)往往正是重音, 不缩。
   * 同一个拼写在不同语言里意思不同(die), 所以按正在唱的语言查表; 查不到语言按英语。 */
  var SMALL = {
    en: "a an the of in on at to for by with from and or but nor as if than that is am are was were be been do does did has have had will would shall into onto upon",
    fr: "le la les l un une des du de d et ou où à au aux en dans sur par pour avec que qui ne est sont se ce",
    de: "der die das den dem des ein eine einen einem einer und oder aber in im an am auf zu zum zur von vom mit für bei aus als ist sind war",
    es: "el la los las un una unos unas de del y e o u a al en con por para que se es son lo su",
    pt: "o a os as um uma uns umas de do da dos das e ou em no na nos nas com por para que se é são ao à",
    it: "il lo la i gli le un uno una di del della dei delle da dal dalla e ed o a al alla in nel nella con per su sul che si è l d",
    nl: "de het een en of van in op aan te ter voor met bij uit door is zijn was dat die",
    sv: "en ett den det och eller i på av till för med som är var att om",
    la: "et in ad de ex ab cum per ut est sunt",
    ru: "и а но в во на с со к ко о об от до из за по у для же ли бы то",
    uk: "і й та а але в у на з із до від за по о об для же",
    el: "ο η το οι τα του της των τον την ένα μια και ή σε στο στη στην με για από που να θα",
    ar: "و في من على إلى عن مع أن أو ثم",
    fa: "و در از به با که را تا یا",
    he: "של את על אל עם או כי גם",
    hi: "का के की को में से पर और या है हैं ने तो ही भी",
    tr: "ve ile bir de da ki için ya",
    vi: "và của là thì mà ở trong với cho những các một",
    zh: "的了着過过得地与與和在于於之乎者也而且则則吗嗎呢吧啊呀哦把被就又",
    ja: "はがをにへとものでやかねよ"
  }, sets = {};
  function smallSet(lang) {
    if (!sets[lang]) sets[lang] = new Set(/^(zh|ja)$/.test(lang) ? Array.from(SMALL[lang]) : SMALL[lang].split(" "));
    return sets[lang];
  }
  globalThis.cssosIsSmallWord = function (text, prev) {
    var t = String(text || "").trim().toLowerCase().replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "");
    if (!t) return false;
    // 日语助词只有接在实词后面才是助词(桜の花 ✓ · のぞみ ✗)。
    if (/^[\u3040-\u309f]$/.test(t)) return smallSet("ja").has(t) && /[\u30a0-\u30ff\u3400-\u9fff]$/.test(String(prev || "").trim());
    if (/^[\uac00-\ud7af]$/.test(t)) return false;            // 单个韩文字分不清助词还是词干, 宁可不缩
    if (/[\u3400-\u9fff]/.test(t)) return t.length === 1 && context().lang !== "ja" && smallSet("zh").has(t);
    var l = context().lang;
    return smallSet(SMALL[l] && !/^(zh|ja)$/.test(l) ? l : "en").has(t);
  };
})();
