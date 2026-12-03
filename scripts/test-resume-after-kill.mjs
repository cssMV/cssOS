/* W2441 回归 — Jing:「请让崩溃恢复后自动从 post_mortem.now_playing 的
 * work_id + t 接着播, 原因: 现在音乐停了就永远不动(今天 0/6)。」
 *
 * 为什么它三个月没人发现: 续播模块(W2419)【早就存在, index.html 也加载了】——
 * 0/6 不是缺功能, 是五道安全闸里有一道把它关着, 而每一道都是静默 `return`。
 * 「没资格续播」和「续播坏了」在事后看起来完全一样。
 *
 * 本测试两头都判:
 *   正向 — 四条改动都在(正面证据优先 / 入口等待 / 每条路径留话 / 音频优先 + 权威 seek)
 *   反向 — 五道安全闸必须【原样还在】(它们每一条都是防这个模块自己闯祸的)
 * 校准: CALIBRATE=1 读【修复前那一版】(3a2e15d4^), 期望失败。
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
/* 校准读的是【修复之前那一版】, 不是 HEAD。
 * 本波提交后 HEAD 里已经是新代码 —— 照抄别处的 `git show HEAD:` 会【假通过】,
 * 而一份自己都校准不了的测试, 比没有测试更坏(「校验器必须报自己的漏」)。
 * 默认取本波修复提交的父提交(3a2e15d4^), 它永远指向改动前那一刻;
 * 需要换基准时传 CALIBRATE_REF。 */
const CAL = process.env.CALIBRATE === "1";
const REF = process.env.CALIBRATE_REF || "3a2e15d4^";
const read = (f) => CAL ? execSync(`git show ${REF}:${f}`, { encoding: "utf8", maxBuffer: 1 << 28 })
                        : readFileSync(f, "utf8");
let pass = 0, fail = 0;
const ok = (n, c, h) => { if (c) { pass++; console.log("  ✅ " + n); }
                          else { fail++; console.log("  ❌ " + n + (h ? "\n       " + h : "")); } };
/* 剥注释 —— 本波的说明文字里逐字引用了所有判据关键词(cssosSeekBy / post_mortem /
 * primaryMedia …)。不剥, 每一条都会被我自己的注释"满足", 整份测试变成假通过。
 * 这是平台已经栽过的坑:「判据取材里混进散文」。 */
const strip = (s) => s.split("\n").filter((l) => !/^\s*(\*|\/\*|\/\/)/.test(l)).join("\n");

const R    = strip(read("public/app.resume-after-kill.js"));
const P    = strip(read("public/app.memory-probe.js"));
const HTML = read("public/index.html");

console.log("── 正向: 四条改动 ──");

// ① 真源优先 post_mortem, 且【正面证据压过推论】
ok("真源读探针的 post_mortem",
   /cssmemProbe\.postMortem\s*===\s*["']function["']/.test(R) &&
   /cssmemProbe\.postMortem\(\)/.test(R),
   "Jing 点名的那条路; 它是【被杀的正面证据】");
ok("post_mortem 的 now_playing 取 work_id + t",
   /prev\.now_playing/.test(R) && /np\.work_id/.test(R) && /np\.t\s*>\s*0/.test(R));
ok("盖了章【但有崩溃判定】时仍然续播(正面证据压过推论)",
   /if\s*\(stamped\s*&&\s*!cand\.verdict\)/.test(R),
   "原来是裸 `if (stamped) return;` —— 一旦 pagehide 意外触发(iOS 切后台就会), 续播被永久否决");
ok("自己那份 sessionStorage 降为 fallback, 没被删掉",
   /src:\s*["']own_snapshot["']/.test(R) && /src:\s*["']post_mortem["']/.test(R),
   "它粒度 2 秒比探针 tick 密, 位置更准; 只是不带'是否被杀'的判定");

// ② 入口不在就等, 不是放弃
ok("入口不在就等(waitEntryThen)", /function waitEntryThen\(/.test(R));
ok("不再有『入口不在就直接 return』",
   !/typeof globalThis\.cssosOpenWorkById !== ["']function["']\)\s*return;/.test(R),
   "cssosOpenWorkById 在 bundle 里; 崩溃重载那一刻页面正在冷启动, 最容易赶不上");

// ③ 每条退出路径都留话 —— 这是 0/6 查不出原因的根子
ok("有 note() 这个留话入口", /function note\(stage, detail\)/.test(R));
ok("note 同时写全局和 localStorage",
   /globalThis\.__cssosResumeOutcome = rec/.test(R) &&
   /localStorage\.setItem\(OUTCOME/.test(R),
   "全局供黑匣子零成本带走; localStorage 活过崩溃与重启");
{
  const body = (R.match(/function tryResume\(\)[\s\S]*?\n  \}\n/) || [""])[0];
  const lines = body.split("\n");
  const bare = lines.filter((l, i) =>
    /(^|\s)return;/.test(l) && !/note\(/.test(l) && !/note\(/.test(lines[i - 1] || ""));
  ok("tryResume 里没有任何【不留话】的 return", bare.length === 0,
     "静默 return = 事后无法区分『没资格』与『坏了』。还剩: " + JSON.stringify(bare.map((s) => s.trim())));
  ok("tryResume 里确实有多条退出路径被留话",
     (body.match(/note\(/g) || []).length >= 5);
}
ok("面板一直不开那一支也留话(它不是 bug, 但必须说出来)",
   /note\(["']不续播·面板一直没开/.test(R),
   "「『失败』与『没有』分开」");
ok("outcome 随探针黑匣子落进 post_mortem.prev.resume",
   /resume:\s*globalThis\.__cssosResumeOutcome \|\| null/.test(P),
   "读一个全局, 零成本、不动数据库列");

// ④ 位置真源是【出声的那一轨】, seek 走平台权威的绝对返回值
ok("有 audio-first 的 primaryMedia()",
   /function primaryMedia\(\)/.test(R) &&
   /primaryMedia[\s\S]{0,260}?watch-audio-preview[\s\S]{0,160}?watch-video/.test(R),
   "四轨分离: 视频永远静音, 声音在 <audio#watch-audio-preview>");
ok("记录位置用的是 primaryMedia(), 不是视频优先的 liveMedia()",
   /var el = primaryMedia\(\) \|\| liveMedia\(\);/.test(R),
   "拿视频的时间记下来, 续播就会把歌对到错的地方");
ok("seek 先问权威『你现在在哪』再算(不自己猜主轨)",
   /cssosSeekBy\(0\)/.test(R) && /cssosSeekBy\(targetS - cur\)/.test(R),
   "cssosSeekBy 内部自己再挑一次主轨 —— 两次挑轨挑的不是同一个, 实测偏移稳定 +10.3 秒");
ok("权威没挂上时的兜底把【两轨都】对齐",
   /via === ["']fallback["']/.test(R) && /usableMedia\(other\)/.test(R),
   "只动一个就是音画分家(W2139 治过一次)");
ok("设完会回读纠正, 且次数有界", /function settleTo\(targetS, triesLeft\)/.test(R)
   && /settleTo\(targetS, triesLeft - 1\)/.test(R) && /settleTo\(targetS, 3\)/.test(R),
   "平台有多个控制器会回抢位置, 设一次就走是赌帧");
ok("成功的判据来自【测量】两轨的 currentTime, 不是意图",
   /a\.currentTime/.test(R) && /v\.currentTime/.test(R) &&
   /audio_t:/.test(R) && /video_t:/.test(R),
   "第一版报了 target=263 而音频在第 11 秒 —— 报告本身是假的");
ok("能报出『成功但音画分家』这种中间态", /成功·但音画分家/.test(R));

/* W2441b — 位置对了不等于出声了。usableMedia() 不看 paused, 所以一个【停着】的
 * 音轨停在正确位置上, 旧代码判它「成功·已接上」—— 而那恰恰是自动播放被拦的样子。
 * 续播第一次真触发时, 我们会拿到一份假报告。 */
ok("判成功会读【出声那一轨】的 paused", /sndPaused\s*=\s*sndEl \? !!sndEl\.paused/.test(R),
   "只看 currentTime = 停着的音轨也算成功");
ok("能报出『成功但没出声(自动播放被拦)』", /成功·但没出声\(自动播放被拦\)/.test(R));
ok("muted 只在出声那一轨【真是 <audio>】时才算静音",
   /sndEl === a && !!sndMuted/.test(R),
   "平台视频按四轨分离永远 muted; 算进来的话, 没有音轨的作品每次都误报没出声");
{
  /* 先确认两个判语【都在】, 再比先后 —— 不加这一步, indexOf 缺失时返回 -1,
   * 而 -1 < 任何正数都是 true: 一份【根本没有这个功能】的代码会判通过。
   * (本波自查时真的中了: 这条断言在昨晚那一版上是绿的。
   *  「空集合/未初始化被当成结论」—— 同一个模式的第六次。) */
  const iS = R.indexOf("成功·但没出声"), iX = R.indexOf("成功·但音画分家");
  ok("没出声排在音画分家【之前】", iS >= 0 && iX >= 0 && iS < iX,
     `完全听不到比音画差 6 秒更严重。实测位置: 没出声=${iS} 音画分家=${iX}` +
     (iS < 0 ? " (没出声这个判语根本不存在)" : ""));
}
ok("paused / muted 随黑匣子带走", /paused:\s*sndPaused,\s*muted:\s*sndMuted/.test(R));

// ⑤ play_index 不参与定位
ok("play_index 只作诊断, 不用来定位",
   /play_index:/.test(R) && !/currentTime\s*=\s*[^;]*play_index/.test(R) &&
   !/play_index[^\n]*(seek|target\s*=)/.test(R),
   "真源是 _playCount(切歌【次数】计数器), 不是队列下标");

console.log("── 反向: 五道安全闸必须原样还在 ──");

ok("① pagehide 盖章仍在", /addEventListener\("pagehide", stamp/.test(R));
ok("② 60 秒内只试一次(防无限重启循环)",
   /RETRY_LOCK_MS = 60 \* 1000/.test(R) && /Date\.now\(\) - last < RETRY_LOCK_MS/.test(R));
/* ③ 这道闸的【职责】是不变的: 太旧的记录不用。变的只有阈值
 * (W2441c: 10 分钟 → 24 小时, 为了让过夜/重启也能续播)。
 * 所以分两条判: 比较必须在(闸没被拆), 且阈值是写死的那个数(改它是有意为之, 不是手滑)。 */
ok("③ 过期闸还在(比较没被拆掉)", /Date\.now\(\) - cand\.at > STALE_MS/.test(R));
ok("③ 阈值钉在 24 小时", /STALE_MS = 24 \* 60 \* 60 \* 1000/.test(R),
   "W2441c 起是 24 小时(覆盖过夜+一个工作日)。要改先问 Jing —— 这个数直接决定" +
   "【机器重启/过夜/出门一趟】这三类断口闭不闭合");
ok("③ 过期那一支仍然留话", /note\(["']不续播·记录过期/.test(R),
   "不留话 = 这个阈值定得对不对永远看不出来");
ok("④ 一个字都不碰静音状态",
   !/\.muted\s*=/.test(R) && !/\.volume\s*=/.test(R),
   "浏览器策略本就不允许, 而且突然出声会吓人; 声音交给 Tap-for-sound(W1890)");
ok("⑤ 暂停态不记(不把『用户按了暂停』也续播回去)",
   /if \(!liveMedia\(\)\) return;/.test(R));
ok("绝不自己开面板, 等 autoplay-feed 开",
   /function waitPanelThenResume\(/.test(R) && /function panelOpen\(\)/.test(R)
   && !/classList\.remove\("hidden"\)/.test(R),
   "W1891: 自己开面板 = 多一条第二入口, 两首歌互相抢音频");
ok("不跟降级逻辑抢视频(尊重 cssosW2392Paused)",
   /cssosW2392Paused === ["']1["']/.test(R),
   "W2417 刚把这条契约补全, 本模块更不能带头破例");

console.log("── 加载与缓存 ──");
ok("index.html 两个脚本的 ?v= 都已 bump",
   /app\.resume-after-kill\.js\?v=20261203-w2441c/.test(HTML) &&
   /app\.memory-probe\.js\?v=20261202-w2441/.test(HTML),
   "独立 <script src?v=> 改内容不 bump = 浏览器照旧跑旧文件");
{
  const pi = HTML.indexOf("app.memory-probe.js");
  const ri = HTML.indexOf("app.resume-after-kill.js");
  ok("加载顺序: probe 在 resume 之前", pi > 0 && ri > 0 && pi < ri,
     "resume 要读 cssmemProbe.postMortem()");
}

console.log(`\n${fail ? "❌" : "✅"} ${pass} 通过 / ${fail} 失败` +
            (CAL ? `   (CALIBRATE: 读的是 ${REF}, 本应失败)` : ""));
process.exit(fail ? 1 : 0);
