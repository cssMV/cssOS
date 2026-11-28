/* CSSOS_WAVE_2394 20261128 — Jing「必须达到页面底部某个触发点,才能触发加载动作」
 *
 * 全平台列表(For You / 我的作品 / 搜索)触底加载的唯一真源。
 *
 * ── 旧写法为什么会「滚一下就加载 10 条」 ────────────────────────────────
 * 三处都是同一款在 scroll 事件里判【位置】的写法:
 *     if (el.scrollTop + el.clientHeight < el.scrollHeight - 120) return;
 *     ...然后加载下一页
 * 它判的是「我现在在不在底部附近」,而不是「我刚刚才到达底部」。后果:
 *   ① 没有闸(latch)。用户只要停在底部 120px 之内,【每一个】scroll 事件都会
 *      再触发一次加载 —— 往下滚 10px 触发一次,再 10px 又一次。
 *   ② 没有方向判断。在这个区间里【往上】滚也会触发加载。
 *   ③ 阈值是写死的 120px,而实测这些面板体只有 179px 高 —— 120/179 = 67%,
 *      "底部 120px 之内" 实际覆盖了三分之二个视口。于是几乎一滚就命中。
 *   ④ app.watch-search.js 那处连 150ms 节流都没有,是每个 scroll 事件裸触发。
 *
 * ── 新写法 ────────────────────────────────────────────────────────────
 * 在滚动容器末尾放一个哨兵元素,用 IntersectionObserver 盯它:
 *   · 哨兵【进入】视口 = 到达底部触发点 → 加载一次,然后【上闸】;
 *   · 只有哨兵【离开】视口(新内容把它顶下去了)才重新【开闸】;
 *   · 唯一的例外是「补满视口」: 加载完若哨兵仍可见【且内容确实变高了】,说明这一页
 *     不够一屏,继续补下一页 —— 直到够一屏、或内容不再变高(到头了)为止。
 *
 * scroll 事件【永远】不开闸,这是整个修复的要害。我第一版在 scroll 里加了
 * 「哨兵仍可见 + 用户又向下滚 → 重新开闸」想避免卡死,夹具一跑就现形: 它等于
 * 每次向下滚都开闸,把旧毛病原样搬了回来(20 次手势 20 次加载, 与旧写法分毫不差)。
 *
 * 「补满视口」这条例外是必须的,不是方便: 面板最大化/影院态下视口约 900px,而一页
 * 10 条卡片追加不到一屏,哨兵永远离不开视口 —— 只认"离开才开闸"会卡死加载不动。
 * 它与旧毛病的区别在于: 它由【一次触底】启动、以【内容不再变高】收敛、与 scroll
 * 事件数量无关; 旧写法是每个 scroll 事件都可能触发一次,永不收敛。
 *
 * 哨兵挂在【滚动容器】上,不挂在内层列表里 —— 这些列表靠 innerHTML 整刷重绘,
 * 挂在列表里会被刷掉。挂在容器上,内层怎么重绘都冲不掉它。
 *
 * 用法:
 *   cssosBindLoadMoreSentinel(scrollEl, onLoadMore, { key, margin })
 *     scrollEl   滚动容器(overflow-y:auto 的那个)
 *     onLoadMore () => void | Promise  真正去取下一页;返回 Promise 时会被等待
 *     key        幂等键,同一容器重复绑定只生效一次
 *     margin     提前量 px,默认 0 = 真正到底才触发。想"快到底就预取"可给个小正数。
 */
(function () {
  "use strict";
  if (globalThis.cssosBindLoadMoreSentinel) return;

  var BOUND = "__cssosLoadMoreBound";

  function makeSentinel() {
    var s = document.createElement("div");
    s.className = "cssos-loadmore-sentinel";
    s.setAttribute("aria-hidden", "true");
    /* 1px 高、不占视觉、不吃点击。不能用 height:0 —— 零高元素在部分浏览器里
     * 不会被 IntersectionObserver 判为 intersecting。 */
    s.style.cssText =
      "height:1px;width:100%;margin:0;padding:0;flex:0 0 auto;pointer-events:none;opacity:0;";
    return s;
  }

  globalThis.cssosBindLoadMoreSentinel = function (scrollEl, onLoadMore, opts) {
    if (!(scrollEl instanceof HTMLElement) || typeof onLoadMore !== "function") return null;
    var o = opts || {};
    var key = BOUND + (o.key ? "_" + o.key : "");
    if (scrollEl[key]) return scrollEl[key];

    var margin = Number(o.margin);
    if (!isFinite(margin) || margin < 0) margin = 0;

    var sentinel = makeSentinel();
    var armed = true;     // 开闸中 = 下一次触底会加载
    var busy = false;     // 正在加载
    var io = null;

    /* 列表整刷会把哨兵之后的兄弟节点换掉,也可能连哨兵一起带走(容器被整刷时)。
     * 每次要用之前确认它还在容器里、且仍是最后一个孩子。
     *
     * 两种容器结构都要照顾:
     *   · 容器 > 内层列表(For You / 我的作品 / 搜索): 内层 innerHTML 整刷冲不到哨兵;
     *   · 内容直接挂在滚动容器上(引擎选择器 paintKiePage 整刷 innerHTML、
     *     作品选择弹窗 pl.appendChild): 哨兵会被冲掉或被新行顶到中间。
     * IntersectionObserver 盯的是【元素】不是位置, 所以把同一个节点挂回去即可,
     * 不需要重新 observe。 */
    function ensureAttached() {
      if (sentinel.parentNode !== scrollEl || scrollEl.lastChild !== sentinel) {
        try { scrollEl.appendChild(sentinel); } catch (_e) { return false; }
      }
      return true;
    }

    /* 哨兵被整刷掉后要【立刻】挂回去, 不能等下一次 scroll —— 否则整刷到下一次滚动
     * 之间哨兵是游离的, 这段时间内到达底部不会被发现。
     * 自己 appendChild 也会再触发一次本回调, 但那次 ensureAttached 条件不成立,
     * 所以最多多跑一轮, 不会自激。 */
    var mo = null;
    if (typeof MutationObserver !== "undefined") {
      mo = new MutationObserver(function () { ensureAttached(); });
      try { mo.observe(scrollEl, { childList: true }); } catch (_e) { mo = null; }
    }

    /* 「补满视口」的连补次数上限。一页补不满一屏时才会连补, 正常只需 1-3 次。
     * 设上限纯粹是护栏: 万一某个列表的 onLoadMore 让 scrollHeight 变高却不是
     * 真内容(骨架屏之类), 不至于无限补下去。 */
    var MAX_FILL = 12;

    function sentinelVisible() {
      var sr = sentinel.getBoundingClientRect();
      var cr = scrollEl.getBoundingClientRect();
      return sr.top <= cr.bottom + margin && sr.bottom >= cr.top;
    }

    function fire(fillRun) {
      if (busy) return;
      if (!fillRun && !armed) return;
      armed = false;
      busy = true;
      var heightBefore = scrollEl.scrollHeight;
      var run = fillRun || 1;
      var done = function () {
        busy = false;
        var grew = scrollEl.scrollHeight > heightBefore;
        /* 重新 observe: 让 IO 按【新】布局再发一次当前可见性 —— 哨兵被顶出视口
         * 就走 leave 分支开闸。 */
        try {
          if (io && ensureAttached()) { io.unobserve(sentinel); io.observe(sentinel); }
        } catch (_e) {}
        /* 补满视口: 这一页没把哨兵顶出视口, 但内容确实变高了 = 一页不够一屏,
         * 继续补。内容没变高 = 到头了或这次加载是空转 → 停, 绝不空转重试。 */
        if (grew && run < MAX_FILL && ensureAttached() && sentinelVisible()) {
          fire(run + 1);
        }
      };
      var r;
      try { r = onLoadMore(); } catch (_e) { done(); return; }
      if (r && typeof r.then === "function") r.then(done, done);
      else done();
    }

    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        function (entries) {
          for (var i = 0; i < entries.length; i++) {
            var e = entries[i];
            if (!e.isIntersecting) {
              /* 离开视口 → 开闸, 但只认【位置已 settle】时的离开。
               *
               * 有一类容器(作品选择弹窗 pl.appendChild / 引擎列表整刷)把新行直接插在
               * 滚动容器上, 新行会落到哨兵【之后】, 哨兵一瞬间变成"列表中间"→ IO 报一次
               * 离开 → 误以为用户滚开了 → 开闸 → 同一次滑动里多加载几批。实测这种结构下
               * 新逻辑一次滑动跑了 3 次(旧写法只有 1 次), 比不改还糟。
               * 判据: 哨兵只有仍是容器最后一个孩子时, 它的"离开"才是真的离开。 */
              if (sentinel.parentNode === scrollEl && scrollEl.lastChild === sentinel) armed = true;
              else ensureAttached();
              continue;
            }
            fire();
          }
        },
        { root: scrollEl, rootMargin: margin ? margin + "px 0px" : "0px", threshold: 0 },
      );
      ensureAttached();
      io.observe(sentinel);
    }

    /* 有 IntersectionObserver 时,这个 scroll 只干一件事: 列表整刷后把哨兵挂回去。
     * 它【绝不】判"到没到底部",也【绝不】开闸 —— 开闸只认 IO 的"离开视口"。
     * 这正是第一版栽的地方,别再往这里加触发逻辑。
     *
     * 没有 IntersectionObserver 的浏览器(Safari < 12.1)才用 rect 自己判一次,
     * 语义与 IO 完全相同: 不可见 → 开闸; 可见且开闸中 → 触发一次然后上闸。
     * fire() 自己查 armed,所以可见期间后续的 scroll 事件不会再次触发。 */
    var lastTop = scrollEl.scrollTop;
    scrollEl.addEventListener(
      "scroll",
      function () {
        var top = scrollEl.scrollTop;
        var movedDown = top > lastTop;
        lastTop = top;
        if (!ensureAttached()) return;
        if (io) return;
        var sr = sentinel.getBoundingClientRect();
        var cr = scrollEl.getBoundingClientRect();
        var visible = sr.top <= cr.bottom + margin && sr.bottom >= cr.top;
        if (!visible) { armed = true; return; }
        if (movedDown) fire();   // 往上滚不触发
      },
      { passive: true },
    );

    var api = {
      sentinel: sentinel,
      rearm: function () { armed = true; },
      destroy: function () {
        try { if (io) io.disconnect(); } catch (_e) {}
        try { if (mo) mo.disconnect(); } catch (_e) {}
        try { sentinel.remove(); } catch (_e) {}
        scrollEl[key] = null;
      },
    };
    scrollEl[key] = api;
    return api;
  };
})();
