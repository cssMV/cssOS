/* CSSOS W2403 —— 合成面 X 光片。在【正要崩的那个状态】下, 浏览器控制台直接粘贴运行。
 *
 * 回答一个问题: 此刻有几个【满屏】合成层同时存在, 分别是谁。
 *
 * 为什么是这个问题: 2026-11-29 对照两条临死快照与健康中位数 ——
 *   图片 19/21 vs 22、视频 3 vs 3、音频 2 vs 2、DOM 3100 vs 3057、堆 23MB
 *   —— 播放器死时攥着的东西和健康时一模一样, 没有任何东西在累积。
 *   变的只有: 合成层 30→48(+50%), 合成面 55→420MB(×8)。
 *   不是层变多, 是【层变大】。一个满屏层 = 宽×高×dpr²×4, 1680×1050@dpr2 = 26.9MB,
 *   420MB ≈ 16 个满屏层。所以要数的是满屏层, 不是微调某个滤镜。
 */
(function () {
  var dpr = Math.max(1, window.devicePixelRatio || 1);
  var vw = innerWidth, vh = innerHeight, vArea = vw * vh;
  var IDENT = /^matrix\(1,\s*0,\s*0,\s*1,\s*0,\s*0\)$/;
  var rows = [], total = 0, hidden = 0;

  document.querySelectorAll('*').forEach(function (el) {
    var cs; try { cs = getComputedStyle(el); } catch (e) { return; }
    if (!cs || cs.display === 'none') return;
    if (cs.contentVisibility && cs.contentVisibility !== 'visible') return;
    var f  = cs.filter && cs.filter !== 'none';
    var bf = cs.backdropFilter && cs.backdropFilter !== 'none';
    var wc = cs.willChange && cs.willChange !== 'auto';
    var tr = cs.transform && cs.transform !== 'none' && !IDENT.test(cs.transform);
    var media = /^(VIDEO|CANVAS|IFRAME)$/.test(el.tagName);
    if (!(f || bf || wc || tr || media)) return;
    var r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    var w = r.width, h = r.height, blur = 0;
    (( (cs.filter || '') + ' ' + (cs.backdropFilter || '') )
      .match(/(?:blur|drop-shadow)\([^)]*/g) || []).forEach(function (x) {
        var n = parseFloat((x.match(/([\d.]+)px/) || [])[1] || 0); if (n > blur) blur = n; });
    if (blur) { w += blur * 4; h += blur * 4; }     // 模糊按包围盒外扩算面
    var mb = (w * h * dpr * dpr * 4) / 1048576;
    var off = r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw;
    var inv = Number(cs.opacity) === 0 || cs.visibility === 'hidden' || off;
    total += mb; if (inv) hidden += mb;
    var sel = el.tagName.toLowerCase();
    if (el.id) sel += '#' + el.id;
    var c = String(el.className || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
    if (c.length) sel += '.' + c.join('.');
    rows.push({
      元素: sel,
      MB: +mb.toFixed(1),
      占屏: Math.round((r.width * r.height) / vArea * 100) + '%',
      尺寸: Math.round(r.width) + 'x' + Math.round(r.height),
      看得见: !inv,
      提升原因: [f && 'filter', bf && 'backdrop', wc && 'will-change',
                 tr && 'transform', media && el.tagName.toLowerCase()].filter(Boolean).join('+'),
      在MV面板: !!(el.closest && el.closest('#watch-panel'))
    });
  });
  rows.sort(function (a, b) { return b.MB - a.MB; });

  var fullCost = (vw * vh * dpr * dpr * 4) / 1048576;
  console.log('%c══ 合成面 X 光片 ══', 'font-weight:bold;font-size:14px');
  console.log('视口 ' + vw + 'x' + vh + ' @dpr' + dpr +
              ' | 一个满屏层 = ' + fullCost.toFixed(1) + 'MB');
  console.log('合成面合计 ' + total.toFixed(0) + 'MB' +
              ' | 其中看不见却付费 ' + hidden.toFixed(0) + 'MB' +
              ' | 层数 ' + rows.length +
              ' | 折合满屏层 ' + (total / fullCost).toFixed(1) + ' 个');
  console.table(rows.slice(0, 20));
  console.log('清单 ' + rows.length + ' 层, 上表只显示前 20 —— 完整结果在返回值 .all 里');
  return { 合计MB: +total.toFixed(0), 看不见MB: +hidden.toFixed(0),
           层数: rows.length, 满屏层代价MB: +fullCost.toFixed(1),
           折合满屏层: +(total / fullCost).toFixed(1), all: rows };
})();
