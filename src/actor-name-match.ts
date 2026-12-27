/* W2494 — 从标题/提示词里认演员名字的规则(纯函数, 不碰数据库)。
 *
 * 唯一用途: src/index.ts 的「人物声部联动」(W1925)。认出人物 → 按这位演员的性别和
 * 声线唱。认错的代价是整首歌唱错性别, 认不出的代价只是引擎自己选声线 —— 所以宁缺勿错。
 *
 * 两条规矩:
 *   ① 只认已公开的演员。这一条在查询里(visibility = 'public'), 不在这个文件。
 *   ② 下面两张表里的写法不参加自动识别。它们同时是日常词、地名、常见人名, 或者两个字
 *      恰好嵌在别的词里(「历史进程」含「史进」、「紫罗兰」含「罗兰」)。
 *      只挡表里这一个写法, 同一位演员的其他写法(全名、外文名)照常能认。
 *      用户手动选角走 actor_id, 不经过这里, 不受影响。
 *
 * 新增演员前, 名字若是日常词, 往表里加一个即可。 */

const words = (s: string): string[] => s.trim().split(/\s+/);

/** 中文写法: 日常词, 或者容易嵌在别的词里。 */
const AMBIGUOUS_ZH = words(`
  奶奶 阿娘 美女 小青 小红 小春 小翠 小谢 娜娜 琳达 保罗 南希 艾玛 阿宝 孙子 隐身人 老实人 矮胖子
  魔王 野兽 剪影 火鸟 黑骑士 白魔 金床 金图 山精 雪女 三女巫 稻草人 牛头 马面 千里眼 顺风耳 试金石
  激昂 高明 成名 王朝 房子 红娘 侠女 干将 拾得 束发 施恩 善施 难降 翩翩 袭人 连城 沉香 胭脂 红线
  晚霞 云霄 碧霄 明月 清风 青鸟 青梅 青娥 竹青 红莲 莲香 凤仙 夕颜 藤壶 浮舟 鸳鸯 雪雁 寒山 细柳
  瑞云 紫玉 红玉 香玉 素秋 秋容 雨墨 珠儿 平儿 织成
  华盛顿 欧罗巴 江城 里根 波林 图尔 希尔 哈根 海拉 赛特 达能 维达 萨姆 列文 西农
  共工 坚战 持国 塔内 高文 温达 西多 林月 路得 贞信 马欢 娘美 罗兰 王建
  余元 余化 乐和 乐进 史进 何进 范进 周进 周通 李云 李忠 张俊 张显 张让 张松 王英 王平 王佐
  法正 施全 石秀 石生 叶生 要离 方相 应龙 夫差 列子 关兴 关平 关胜 胜车 女英 女丑 白胜 白起
  比然 钟会 黄信 田丰 花荣 华雄 智化 春军 无种 高觉 金重 十八公
  亚当 亚伯 雅各 约瑟 以撒 扫罗 撒拉 拉结 亚伦 约拿 约书亚 诺亚 摩西 所罗门 哈曼 玛丽亚 克拉克 小拇指 班西 维伊 天狗
  maría ольга вій հայկ
`);

/** 拉丁字母写法: 日常词(含音乐制作用语)、品牌、地名、常见人名。一律小写。 */
const AMBIGUOUS_LATIN = words(`
  set pan echo roland atlas baron grandma belle nut eve eros psyche soma nemesis echidna gun pearl
  viola touchstone come-and-go pantalone mignon perdita feste sinon io
  sido nero linda mari pele geb bs nt heer rata bue bes boni mem hel tane sina ra kai panini
  nike mercédès griffin maui europa orlando madri osan
  paul jason nancy olivia emilia miranda angelica marcela edgar hermann lotte gerda kay tara pip
  nanna norris brewer margot virginie vali tur
  adam abel cain noah abraham sarah isaac rebekah jacob rachel joseph moses aaron miriam joshua gideon naomi
  solomon elijah jonah daniel samuel job saul boto krak kappa viy
`);

const AMBIGUOUS = new Set<string>([...AMBIGUOUS_ZH, ...AMBIGUOUS_LATIN]);

/** 这个写法是不是太容易误认(→ 不参加自动识别)。 */
export function isAmbiguousActorName(name: string): boolean {
  return AMBIGUOUS.has(String(name || "").trim().toLowerCase());
}

/** 一位演员所有可用于识别的写法: 去掉 1 个字的和容易误认的。 */
export function recognizableActorNames(a: Record<string, unknown>): string[] {
  const raw: string[] = [];
  for (const k of ["name_zh", "name_en", "name_native", "name_latin"]) raw.push(String(a[k] || ""));
  // name_variants 可能是 text[] 也可能是逗号串, 两种都吃。
  const nv = a.name_variants;
  if (Array.isArray(nv)) for (const v of nv) raw.push(String(v || ""));
  else if (typeof nv === "string") raw.push(...nv.split(/[,、|]/));
  return raw.map((n) => n.trim()).filter((n) => n.length >= 2 && !isAmbiguousActorName(n));
}

/** 在文本里找第一个命中的名字。lexicon 必须已按名字长度从长到短排好。 */
export function matchActorName<T extends { name: string }>(lexicon: readonly T[], text: string): T | null {
  const hay = String(text || "");
  if (hay.length < 2) return null;
  const lowHay = hay.toLowerCase();
  for (const row of lexicon) {
    if (/^[\x00-\x7F]+$/.test(row.name)) {
      // 拉丁名走词边界, 免得 "Li Bai" 命中 "Li Bailey" 之类。
      const re = new RegExp("(^|[^A-Za-z])" + row.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^A-Za-z]|$)");
      if (re.test(lowHay)) return row;
    } else if (hay.includes(row.name)) {
      return row;
    }
  }
  return null;
}
