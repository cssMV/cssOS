/* CSSOS_WAVE_1923 20260824 — 独播器(Jing:「请按照 id, 从数据库读取唯一真源,
 * 把所有播放器全部删除, 新建一个播放器只读取从数据库得到的唯一真源,
 * 只播放一个, 其他全部杀掉。」)
 *
 * ── 为什么要有它 ────────────────────────────────────────────────────────────
 * 实测面: 54 个模块碰同一对 <video>/<audio>, 15 处直接写 src, 76 处直接 play()。
 * 谁先跑到谁说了算 —— 这就是"标题李白/画面唐伯虎/几首歌一起放"的真相。
 * 数据库里每个 id 的内容都是唯一且正确的, 乱的是前端有太多张嘴。
 *
 * ── 三条铁规矩 ──────────────────────────────────────────────────────────────
 *  ① 真源只有一个: 永远按 workId 去 /api/works/public/{id} 取, 【不信任】任何
 *     队列 item、缓存对象、别的模块传进来的 URL。它们正是污染源。
 *  ② 只播一个: 一次只有 #watch-video + #watch-audio-preview 这一对在响,
 *     其余【所有】媒体元素(含 new Audio() 的游离元素)一律 pause + 清空。
 *  ③ 世代号: 每次换歌 seq+1, 异步结果回来对不上就丢弃 —— 治赛跑的通用解。
 *
 * ── 为什么不是"删掉别的模块" ────────────────────────────────────────────────
 * 那 54 个模块里绝大多数是情绪字幕/卡拉OK/人脸裁切/交易条这些【功能】,
 * 删了平台就没了。要杀的是它们【碰媒体元素】这件事, 不是模块本身。
 * 所以做法是: 独播器持续巡逻, 谁碰了就改回来、谁出声就掐掉 ——
 * 效果等同"只剩一个播放器", 而功能一个不丢。
 */
(function () {
  "use strict";
  if (globalThis.cssosSoloPlayer) return;

  var V = "watch-video", A = "watch-audio-preview";
  var EXEMPT = { "mic-capture-audio": 1 };          // 麦克风是输入, 不是播放
  var st = { id: "", data: null, seq: 0, v: "", a: "", on: false };
  /* 所有 play() 过的元素(含游离)。
   *
   * ── CSSOS_WAVE_2416 20261130 · 它曾是只增不减的强引用牢笼 ─────────────────────
   * 这是个 Set, 持【强】引用。凡 play() 过的游离 new Audio() 一旦进来就永远出不去:
   * 调用方那头只是 `audio = null`(app.actor-gallery.js 四处都是这个写法), 以为
   * 丢掉了, 其实这里还抓着 → 元素连同它的原生 media player 永不回收。
   * 用户听得越久, 每轮巡逻要走的尸体越多, 每具尸体还各占一份原生内存。
   *
   * 不能换 WeakSet: 那个不可迭代, 而"把游离元素也掐掉"正是靠 registry.forEach。
   * 所以做法是每轮巡逻顺手抬出已经死透的: 判据三样全中才算死 ——
   *   ① 不在 DOM(isConnected 假)· ② 没有任何源(属性 / currentSrc / srcObject 全空)
   *   · ③ paused。
   * 三样全中 = 它再也不可能出声, 留着纯粹是泄漏。少一样都不剔:
   * 正在播的游离 Audio 有源, DOM 里的元素 isConnected 为真, 摄像头流挂 srcObject。 */
  var registry = new Set();
  var REG_WARN_AT = 64, _regWarned = false;          // 规模异常时吼一声, 留线索(不自动清)

  /* 「这个元素还挂着源吗」—— 全平台唯一判据。
   *
   * ── CSSOS_WAVE_2416 · currentSrc 是第二把坏尺子 ─────────────────────────────
   * 实测(线上现成的证据): 一个游离 new Audio() 播过之后 removeAttribute("src") + load(),
   *   networkState → 0 (NETWORK_EMPTY)   readyState → 0 (HAVE_NOTHING)   元素已彻底卸载
   *   currentSrc   → 【仍是那个旧 URL, 永不清空】
   * 所以 `!e.currentSrc` 读不出"没有源"。拿它当判据的后果与 W2415 那个 `.src` 陷阱
   * 一模一样: 守卫永不成立 → 每轮都去 removeAttribute + load() → 又是一台永动机,
   * 只是这一台只碰【播过的游离元素】(DOM 里的元素 load() 后 currentSrc 会被清, 实测
   * foryou-thumb-video 从 1.008 次/秒 降到 0.028, W2415 在它身上是生效的)。
   *
   * networkState 才是权威: 0 EMPTY / 3 NO_SOURCE 都是"没有可用源",
   * 1 IDLE / 2 LOADING 才算有。属性原文、<source> 子元素、srcObject 另算。 */
  function hasSource(e) {
    try {
      if (!e) return false;
      if (e.srcObject) return true;                                 // 摄像头/麦克风流
      var a = null; try { a = e.getAttribute("src"); } catch (_g) { return true; }
      if (a) return true;                                           // 属性原文有东西
      try { if (e.querySelector && e.querySelector("source")) return true; } catch (_q) {}
      var ns = e.networkState;                                      // 1 IDLE / 2 LOADING = 有源
      return ns === 1 || ns === 2;
    } catch (_x) { return false; }
  }

  /* 已经死透了吗 —— 三样全中才算。宁可留着不剔, 不可剔掉还能响的。 */
  function isDead(e) {
    try {
      if (!e || e.isConnected) return false;                        // 还在 DOM 里 → 不是尸体
      if (!e.paused) return false;                                  // 还在响
      return !hasSource(e);                                         // 没有任何源 → 死透
    } catch (_x) { return false; }
  }

  /* W2550 — 创作画面(app.mv-pipeline-panel.js)正在放的那【一个】元素。它开口时会把主对停住,
   * 所以仍然只有一个声音, 只是这段时间说话的是它(StagePicture 是配它的静音画面)。不认它的话, 边生成边播放永远是哑的。 */
  function isStageSpeaker(e) { return !!e && (e === globalThis.__cssosStageSpeaker || e === globalThis.__cssosStagePicture); }

  function el(id) { return document.getElementById(id); }
  function fileOf(u) { try { return String(u || "").split("?")[0].split("/").pop() || ""; } catch (_e) { return ""; } }
  function ok(u) { u = String(u || "").trim(); return (u && u.indexOf("?") < 0 && /^https?:\/\//i.test(u)) ? u : ""; }

  /* ① 真源: 只从数据库接口取, 不接受任何人递过来的 URL。 */
  async function fetchTruth(id) {
    var r = await fetch("/api/works/public/" + encodeURIComponent(id), { credentials: "omit" });
    if (!r.ok) throw new Error("truth " + r.status);
    var j = await r.json();
    var d = (j && (j.data || j)) || {};
    return d.work || d;
  }

  /* ② 杀掉除主对之外的一切声音 —— 游离元素也在登记表里, 跑不掉。
   *
   * ── CSSOS_WAVE_2415 20261130 · 这里曾是一台永动机 ───────────────────────────
   * 原来两行:
   *     if (e.paused && !e.currentSrc && !e.src) return;              // 守卫
   *     ... { e.removeAttribute("src"); e.src = ""; e.load(); }        // 卸载
   *
   * 坏在【`.src` 这个 getter 不是「属性原文」】。实测(Safari / Chrome 一致):
   *     removeAttribute("src")  →  el.src === ""              ← 没有属性, 返回空串
   *     el.src = ""             →  el.src === location.href   ← 空串被当【相对 URL】
   *                                                              解析成了当前文档地址
   * 于是卸载的最后一笔把守卫自己打死了: 下一轮 `!e.src` 为假 → 不 return →
   * 再 removeAttribute + src="" + **load()** → 再把守卫打死…… 2 秒一轮的巡逻里
   * consider 对同一元素跑两遍(querySelectorAll 那遍 + registry 那遍),
   * 实测正好 **1.00 次/秒**, 与线上采到的节拍一个小数位都不差。
   *
   * 代价不在 JS 里, 所以查了六轮都没查到: 每次 load() 都让 WebKit 新建一个原生
   * media player 去把【首页那份 HTML】当媒体解析、失败、销毁。那笔账在原生侧 ——
   * JS 堆 / 合成面 / 图层数 / DOM 节点数 **四样全看不见**, 而它就是把页面挤死的东西。
   *
   * 规模还会随时间长大: `registry` 是只增不减的 Set, 凡 play() 过的游离
   * new Audio() 永久留在里面(actor-gallery 用完只是 audio = null, 清不掉)。
   * 它们的属性正是 "" → 全部守卫破掉 → 听得越久, 每秒被反复 load() 的元素越多。
   *
   * 两处改动, 都只为「让守卫说真话」:
   *  · 守卫读 getAttribute("src")(属性原文, "" 就是 ""), 不读会做 URL 解析的 .src;
   *  · 卸载只 removeAttribute + load() —— 这本来就是规范里卸载媒体的正道,
   *    多余那句 `e.src = ""` 删掉。
   * 别把它加回来: 「顺手补一句清空」正是这台永动机的全部成因。 */
  function killOthers() {
    var killed = 0;
    function consider(e) {
      try {
        if (!e || e.id === V || e.id === A || EXEMPT[e.id] || isStageSpeaker(e)) return;
        /* W2416 — 两句都走 hasSource()。原来读 e.currentSrc, 那个值【永不清空】,
         * 守卫在播过的游离元素上永不成立 → 每轮照样 load()。见 hasSource 上面那段。 */
        var src = hasSource(e);
        if (e.paused && !src) return;
        if (!e.paused) { e.pause(); killed++; }
        if (src) { try { e.removeAttribute("src"); e.load && e.load(); } catch (_x) {} }
      } catch (_x) {}
    }
    [].slice.call(document.querySelectorAll("audio,video")).forEach(function (e) { registry.add(e); consider(e); });
    /* W2416 — 同一遍里把尸体抬出去。先收集再删, 不在 forEach 里改 Set。 */
    var dead = null;
    registry.forEach(function (e) {
      if (isDead(e)) { (dead || (dead = [])).push(e); return; }      // 死透的不必再 consider
      consider(e);
    });
    if (dead) { for (var i = 0; i < dead.length; i++) registry.delete(dead[i]); }
    if (!_regWarned && registry.size >= REG_WARN_AT) {
      _regWarned = true;
      try { console.warn("[W2416] 登记表涨到 " + registry.size + " 个媒体元素 —— 有人在批量造带源的元素, 查一下"); } catch (_e) {}
    }
    if (killed) { try { console.warn("[W1923] 掐掉并发音源 x" + killed); } catch (_e) {} }
    return killed;
  }

  /* ③ 把主对拉回真源。别人改过就改回来 —— 不抢先, 只纠正。 */
  function assert_(mySeq) {
    if (mySeq !== st.seq || !st.on) return;
    var v = el(V), a = el(A);
    /* W2558 — 用户在胶囊里换了画面版本 / 换 ♪ 自动配的画面, 也是真源(同一作品 id 才认)。 */
    var wantV = st.v;
    try { wantV = (typeof globalThis.cssosVisualWant === "function" && globalThis.cssosVisualWant(st.id)) || st.v; } catch (_e) {}
    if (v && st.v && fileOf(v.currentSrc || v.getAttribute("src")) !== fileOf(wantV)) {
      v.src = wantV; try { v.load && v.load(); } catch (_e) {}
      try { var p = v.play && v.play(); if (p && p.catch) p.catch(function () {}); } catch (_e) {}
      try { console.warn("[W1923] 画面被别人改过, 拉回真源"); } catch (_e) {}
    }
    /* W2581 — same for sound: a chosen ♪ or voice is the truth, not always ♪1. */
    var wantA = st.a;
    try { wantA = (typeof globalThis.cssosWantedAudio === "function" && globalThis.cssosWantedAudio(st.id)) || st.a; } catch (_e) {}
    if (a && st.a && fileOf(a.currentSrc || a.getAttribute("src")) !== fileOf(wantA)) {
      a.src = wantA; try { a.load && a.load(); } catch (_e) {}
      try { console.warn("[W1923] 音乐被别人改过, 拉回真源"); } catch (_e) {}
    }
    killOthers();
  }

  /* 唯一换歌入口。任何路径最终都经过它 —— 它按 id 重新取真源, 不信旧数据。 */
  async function switchTo(workId) {
    var id = String(workId || "").trim();
    if (!id) return;
    st.seq += 1; var mySeq = st.seq;
    st.id = id; st.on = true;
    try {
      var w = await fetchTruth(id);
      if (mySeq !== st.seq) return;                  // 世代过期 → 丢弃, 不覆盖新的
      st.data = w;
      st.v = ok(w.final_mv_url || w.preview_video_url);
      st.a = ok(w.audio_track_1_url || w.preview_audio_url);
      killOthers();
      /* 三次纠正: 立刻 / 1.5s(常规装载完成)/ 4s(慢网、懒加载)。
       * 都带世代号, 期间换歌自动作废 —— 绝不会拿旧目标覆盖新的。 */
      assert_(mySeq);
      setTimeout(function () { assert_(mySeq); }, 1500);
      setTimeout(function () { assert_(mySeq); }, 4000);
    } catch (e) {
      try { console.warn("[W1923] 取真源失败:", (e && e.message) || e); } catch (_e) {}
    }
  }

  /* 接管 play(): 登记 + 立刻掐掉别的。游离 new Audio() 也必须经过这里。 */
  var P = HTMLMediaElement.prototype.play;
  if (!HTMLMediaElement.prototype.__cssosSoloHooked) {
    HTMLMediaElement.prototype.__cssosSoloHooked = true;
    HTMLMediaElement.prototype.play = function () {
      try {
        registry.add(this);
        if (st.on && this.id !== V && this.id !== A && !EXEMPT[this.id] && !isStageSpeaker(this) && !this.muted) {
          try { console.warn("[W1923] 拦下非主音源起播:", this.id || "(游离)", String(this.src || "").slice(-28)); } catch (_e) {}
          try { this.pause(); } catch (_e) {}
          return Promise.resolve();                  // 不让它响
        }
      } catch (_e) {}
      return P.apply(this, arguments);
    };
  }

  /* 广播是所有切歌路径的唯一收口(W1886)。独播器挂在这里, 谁换歌都逃不掉。 */
  window.addEventListener("cssos:work-id-changed", function (ev) {
    try {
      var d = (ev && ev.detail) || {};
      var id = String(d.workId || "").trim();        // 按【作品 id】取真源, 不用 partId
      if (id) switchTo(id);
    } catch (_e) {}
  }, { passive: true });

  /* 常驻巡逻: 2 秒一次。只在真的偏离时动手, 平时零打扰。 */
  /* ─────────────────────────────────────────────────────────────────────────
   * CSSOS_WAVE_1932 20260824 — Jing:「用户进来就是这么一个黑屏, 什么都没有」。
   *
   * 实测: 落地后 #watch-video 已经 readyState=4(全解码就绪)、muted=true, 却
   * paused=true —— 我手动调一次 play() 就放了。也就是【根本没人去调 play()】。
   * 浏览器对【静音】自动播放是放行的(带声才需要手势), 所以这一帧不该白等。
   *
   * 只做画面, 不碰声音: 静音视频自动起播 → 用户一进来就看到画面在动;
   * 声音仍然等用户点"Tap for sound"(W1890 的胶囊), 不违反浏览器策略、也不吓人。
   *
   * 三条约束:
   *  · 每个作品只尝试一次(按 seq 记), 用户自己按暂停后不再违背他的意愿反复起播;
   *  · 只碰主视频 #watch-video, 音频一个字都不动(它归 Tap-for-sound 管);
   *  · iOS-like 跳过 —— W490h 当初为崩溃把移动端落地自动播关掉了, 这里不推翻那个决定。 */
  var __autoTried = -1;
  function nudgeMutedVideo() {
    try {
      if (__autoTried === st.seq) return;                       // 本作品已试过
      if (typeof globalThis.__cssosIsIOSLike === "function" && globalThis.__cssosIsIOSLike()) return;
      var v = document.getElementById(V);
      if (!v || !(v.currentSrc || v.src)) return;
      if (!v.paused) { __autoTried = st.seq; return; }           // 已经在放
      if (v.readyState < 2) return;                              // 还没解码到能播, 下一轮再说
      __autoTried = st.seq;
      v.muted = true;                                            // 只有静音才被允许
      var pr = v.play();
      if (pr && pr.catch) pr.catch(function () { /* 被拒就算了, 不打扰用户 */ });
    } catch (_e) {}
  }

  setInterval(function () { try { assert_(st.seq); } catch (_e) {} try { nudgeMutedVideo(); } catch (_e) {} }, 2000);

  globalThis.cssosSoloPlayer = {
    switchTo: switchTo,
    current: function () { return { id: st.id, video: st.v, audio: st.a, seq: st.seq }; },
    /** 诊断: 此刻在响的所有音源(含游离) */
    audible: function () {
      var out = [];
      registry.forEach(function (e) {
        try { if (!e.paused && !e.muted && (e.currentSrc || e.src)) out.push((e.id || "(游离)") + " " + String(e.currentSrc || e.src).slice(-26)); } catch (_x) {}
      });
      return out;
    },
    /** 诊断 · W2416: 登记表规模与成分 —— 验证尸体有没有被抬出去 */
    registryStats: function () {
      var live = 0, dead = 0, floating = 0, withSrc = 0;
      registry.forEach(function (e) {
        try {
          if (isDead(e)) { dead++; return; }
          live++;
          if (!e.isConnected) floating++;
          if (hasSource(e)) withSrc++;
        } catch (_x) {}
      });
      return { 总数: registry.size, 活: live, 尸体未清: dead, 游离但还活: floating, 还挂着源: withSrc };
    },
    /** 诊断: 主对是否与真源一致 */
    coherent: function () {
      var v = el(V), a = el(A);
      return { id: st.id.slice(0, 8),
        画面: !st.v || fileOf(v && v.currentSrc) === fileOf(st.v),
        音乐: !st.a || fileOf(a && a.currentSrc) === fileOf(st.a),
        并发音源: globalThis.cssosSoloPlayer.audible().length };
    },
  };
})();
