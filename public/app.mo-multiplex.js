/* CSSOS_WAVE_2428 20261202 — MutationObserver 多路复用垫片(Jing 明确同意)
 *
 * ── 为什么要这个 ────────────────────────────────────────────────────────────
 * Safari 的 WebContent 在播放时以 11~44 MB/s 单调增长, 到 8 GB 被系统杀掉。
 * 原生侧三次开刀(heap -s)只有一项在涨: non-object 小块, 按尺寸分三档
 *     256 B : 32 B : 16 B  =  1 : 0.87 : 1.53
 * 这正是一条 MutationRecord + 它的 addedNodes / removedNodes 两个 StaticNodeList 的形状。
 * 对账(2026-12-01 实测):
 *     11.6 MB/s ÷ 308 B = 每秒 3.95 万条记录 ; 同期页面每秒 2147 次 DOM 变更
 *     → 每条变更扇出 18 倍。按 24~44 MB/s 的几页反推是 36~66 倍。
 * 审计出的扇出来源: 全站 83 个 MutationObserver, 70 个 subtree:true,
 * 其中 48 个直接盯 document / documentElement / body —— 页面上任何一处变动,
 * 引擎都要给这 48 个各造一份记录。
 *
 * 泄漏速率 = 每秒变更数 × 每条变更的观察器扇出 × 308 字节。
 * W2426/W2427 砍的是第一个乘数(2147 → 755, −65%)。本文件砍第二个: 48 → 1。
 *
 * 注: Chromium 跑同一负载只涨到 1041 MB 就停住 —— 这些记录它回收得掉。
 * 所以这不是"用法错误", 是 WebKit 在这个量级下的行为; 我们能做的是别制造那么多。
 *
 * ── 只接管【根是 document / documentElement / body】的那些 ──────────────────
 * 这三个根永远挂在文档里, 不会被摘下来。别的根(某个面板、某个列表)一律【原样放行】,
 * 走真正的原生观察器。
 *
 * 为什么划这条线: 原生观察器即使根被摘出文档, 仍会报告根内部的变更; 而复用的那个
 * 全局观察器挂在 documentElement 上, 根一旦脱离文档就再也看不见里面的动静。
 * 对 document/html/body 这三个根不可能发生, 对别的根完全可能 —— 那就是静默失效,
 * 最难查的一类 bug。宁可少收敛几个, 不赌这个。
 * (被接管的正是审计出的那 48 个, 占扇出的绝大部分, 所以这条保守线不影响收益。)
 *
 * ── 语义上必须逐条复刻的东西 ────────────────────────────────────────────────
 *   childList / attributes / characterData 三种类型各自的开关
 *   attributeFilter(只要名单里的属性)
 *   subtree(关: 只认 target === root; 开: 认 root.contains(target))
 *   takeRecords()(要先把全局观察器里还没派发的记录抽出来分完, 再返回并清空本订阅的队列)
 *   disconnect() / 重复 observe 同一个根(替换该根的选项, 与原生一致)
 *   回调抛异常不能影响别的订阅方(原生就是各自隔离的)
 *
 * 刻意【不】复刻的一点, 写在这里备查:
 *   没要 attributeOldValue / characterDataOldValue 的订阅方, 也会拿到 oldValue
 *   (全局观察器是按并集采的)。这是【多给】不是【少给】, 读到它的代码只会更准,
 *   不会更错。要做到严格一致就得给每条记录每个订阅方各包一层对象 —— 那等于把刚砍掉的
 *   扇出又在 JS 侧造一遍, 得不偿失。
 *
 * 自检: globalThis.__cssosMoStats() 返回 {订阅数, 放行数, 已派发记录数, 省下的记录数}。
 */
(function () {
  "use strict";
  var Native = globalThis.MutationObserver;
  if (!Native || globalThis.__cssosMoMultiplexed) return;
  globalThis.__cssosMoMultiplexed = true;

  var subs = [];            // 被接管的订阅: {cb, obs, regs:[{root, o}], queue:[]}
  var globalObs = null;     // 唯一的那个真观察器
  var stat = { passthrough: 0, dispatched: 0, saved: 0 };

  var SUPERSET = {
    childList: true, subtree: true,
    attributes: true, attributeOldValue: true,
    characterData: true, characterDataOldValue: true
  };

  function isWideRoot(n) {
    return n === document || n === document.documentElement || n === document.body;
  }

  /* 这条订阅要不要这条记录 */
  function wants(reg, r) {
    var o = reg.o;
    if (r.type === "childList") { if (!o.childList) return false; }
    else if (r.type === "attributes") {
      if (!o.attributes && !o.attributeFilter) return false;
      if (o.attributeFilter && o.attributeFilter.indexOf(r.attributeName) < 0) return false;
    } else if (r.type === "characterData") { if (!o.characterData) return false; }
    else return false;

    var root = reg.root, t = r.target;
    if (o.subtree) {
      if (root === document) return true;             // 整篇文档
      try { return root === t || root.contains(t); } catch (_e) { return false; }
    }
    return root === t;
  }

  function ensureGlobal() {
    if (globalObs) return;
    globalObs = new Native(function (records) { deliver(records); });
    globalObs.observe(document.documentElement, SUPERSET);
  }

  /* 把一批原生记录分到各订阅的队列里 */
  function fanOut(records) {
    if (!records || !records.length) return;
    for (var i = 0; i < records.length; i++) {
      var r = records[i], hit = 0;
      for (var j = 0; j < subs.length; j++) {
        var s = subs[j], take = 0;
        for (var k = 0; k < s.regs.length; k++) {
          if (wants(s.regs[k], r)) { take = 1; break; }   // 同一订阅多个根只收一次, 与原生一致
        }
        if (take) { s.queue.push(r); hit++; }
      }
      stat.dispatched++;
      if (hit > 1) stat.saved += (hit - 1);   // 原生会造 hit 份, 我们只造了 1 份
    }
  }

  function deliver(records) {
    fanOut(records);
    // 先把队列整体取走再回调 —— 回调里可能 observe/disconnect, 不能边派发边改表。
    var snapshot = subs.slice();
    for (var i = 0; i < snapshot.length; i++) {
      var s = snapshot[i];
      if (!s.queue.length) continue;
      var batch = s.queue;
      s.queue = [];
      try { s.cb.call(s.obs, batch, s.obs); } catch (_e) { /* 与原生一致: 各自隔离 */ }
    }
  }

  function CssosMutationObserver(cb) {
    if (typeof cb !== "function") throw new TypeError("MutationObserver: callback required");
    this.__cb = cb;
    this.__native = null;     // 放行时用
    this.__sub = null;        // 被接管时用
  }

  CssosMutationObserver.prototype.observe = function (root, options) {
    var o = options || {};
    if (!o.childList && !o.attributes && !o.characterData && !o.attributeFilter) {
      throw new TypeError("MutationObserver.observe: need at least one of childList/attributes/characterData");
    }
    if (o.attributeFilter && !o.attributes) o = Object.assign({}, o, { attributes: true });

    if (!isWideRoot(root)) {
      // 原样放行: 用真正的原生观察器, 语义 100% 不变。
      if (!this.__native) this.__native = new Native(this.__cb);
      stat.passthrough++;
      return this.__native.observe(root, options);
    }

    ensureGlobal();
    if (!this.__sub) {
      this.__sub = { cb: this.__cb, obs: this, regs: [], queue: [] };
      subs.push(this.__sub);
    }
    var regs = this.__sub.regs;
    for (var i = 0; i < regs.length; i++) {
      if (regs[i].root === root) { regs[i].o = o; return; }   // 与原生一致: 同一节点再 observe = 替换选项
    }
    regs.push({ root: root, o: o });
  };

  CssosMutationObserver.prototype.disconnect = function () {
    if (this.__native) { try { this.__native.disconnect(); } catch (_e) {} }
    var s = this.__sub;
    if (s) {
      s.regs.length = 0; s.queue.length = 0;
      var i = subs.indexOf(s);
      if (i >= 0) subs.splice(i, 1);
      this.__sub = null;
      if (!subs.length && globalObs) { try { globalObs.disconnect(); } catch (_e) {} globalObs = null; }
    }
  };

  CssosMutationObserver.prototype.takeRecords = function () {
    var out = [];
    if (this.__native) { try { out = this.__native.takeRecords() || []; } catch (_e) {} }
    var s = this.__sub;
    if (s) {
      // 全局观察器里可能还压着没派发的记录, 先分完再回答, 否则会漏报。
      if (globalObs) { try { fanOut(globalObs.takeRecords()); } catch (_e) {} }
      if (s.queue.length) { out = out.concat(s.queue); s.queue = []; }
    }
    return out;
  };

  CssosMutationObserver.prototype.constructor = CssosMutationObserver;
  // instanceof MutationObserver 仍然成立, 省得哪里做类型判断时踩空。
  try { Object.setPrototypeOf(CssosMutationObserver.prototype, Native.prototype); } catch (_e) {}

  globalThis.MutationObserver = CssosMutationObserver;
  globalThis.__cssosNativeMutationObserver = Native;

  globalThis.__cssosMoStats = function () {
    return {
      订阅数: subs.length,
      放行数: stat.passthrough,
      已派发记录数: stat.dispatched,
      省下的记录数: stat.saved,
      平均扇出: stat.dispatched ? +(1 + stat.saved / stat.dispatched).toFixed(2) : 0
    };
  };
})();
