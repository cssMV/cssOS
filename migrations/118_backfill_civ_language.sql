-- CSSOS_WAVE_1908b 20260824 — 回填存量的 civilization / language
--
-- W1908 的触发器只管【新写入】。存量实测: 223 首能靠标题匹配到人物文明, 1129 首语言为空。
-- 回填只填 NULL/空, 绝不覆盖已有值 —— 与触发器同一条原则(用户干预优先)。
--
-- 顺带修一个字符变体坑(实测发现): 作品标题写「徳川家康」(日文汉字 徳),
-- 人物档案写「德川家康」(中文 德) —— 差一个字, 匹配不上。
-- 归一表只列【实际撞到的】那几个, 不做全量异体字映射(那是另一个工程, 且容易误伤)。

CREATE OR REPLACE FUNCTION cssos_norm_name(t text) RETURNS text AS $$
  SELECT translate(coalesce($1,''),
    '徳沢桜髙﨑',   -- 日文/异体
    '德泽樱高崎');  -- 中文常用
$$ LANGUAGE sql IMMUTABLE;

-- ① civilization 回填(标题匹配人物, 最长名优先)
--
-- CSSOS_WAVE_2438 20261202 — 这一句【从写下那天起就是语法错的】, 从没成功执行过。
--
--   原写法:  UPDATE user_works w ... FROM LATERAL (… w.title …) p
--   报错:    invalid reference to FROM-clause entry for table "w"
--
-- PostgreSQL 的 UPDATE…FROM 里, FROM 项【看不见 UPDATE 目标表的别名】——
-- LATERAL 的横向引用只能向左看 FROM 列表里的项, 目标表不在那个列表里。
-- 这不是版本差异, 是标准行为, 所以它一次都没跑通过。
--
-- 代价远不止这一条回填没做成: runMigrations() 是 for 循环 + 一个 await,
-- 它一抛, 119~129 全部不再执行, 而且 start() 里【整个启动后台块】被 catch 吞掉
-- (「continuing in degraded mode」)—— W414 语言轨转存、W458/W2423 封面转存、
-- 断点续传、派款轮询, 全都从未启动过。实测 7 天日志里 [cover-rehost] 零次。
-- 真正的结构性修法在 src/db/migrate.ts(一个文件失败不再拖垮其余), 见那边 W2438。
--
-- 改写: 相关子查询放进 SET, 目标行用 EXISTS 筛。语义与原意一字不差,
-- 且只填【确实匹配到人物】的行 —— 匹配不到的保持原值, 不会被写成 NULL。
-- 落地前实测: ① 0 行 ② 0 行(这三个月里这两列已被别的波补齐), 故这次修复是纯结构,
-- 不改任何数据。
UPDATE user_works w
   SET civilization = (
        SELECT pp.civilization
          FROM person_profiles pp
         WHERE pp.civilization IS NOT NULL AND btrim(pp.civilization) <> ''
           AND ( (length(coalesce(pp.name_zh,'')) >= 2
                  AND cssos_norm_name(w.title) LIKE '%'||cssos_norm_name(pp.name_zh)||'%')
              OR (length(coalesce(pp.name_en,'')) >= 4
                  AND w.title ILIKE '%'||pp.name_en||'%') )
         ORDER BY length(coalesce(pp.name_zh, pp.name_en)) DESC
         LIMIT 1)
 WHERE w.status <> 'deleted'
   AND (w.civilization IS NULL OR btrim(w.civilization) = '')
   AND EXISTS (
        SELECT 1
          FROM person_profiles pp
         WHERE pp.civilization IS NOT NULL AND btrim(pp.civilization) <> ''
           AND ( (length(coalesce(pp.name_zh,'')) >= 2
                  AND cssos_norm_name(w.title) LIKE '%'||cssos_norm_name(pp.name_zh)||'%')
              OR (length(coalesce(pp.name_en,'')) >= 4
                  AND w.title ILIKE '%'||pp.name_en||'%') ));

-- ② language 回填(书写系统判据, 假名必须排在汉字之前)
UPDATE user_works
   SET language = CASE
     WHEN probe ~ '[ぁ-んァ-ヶ]'  THEN 'ja'
     WHEN probe ~ '[가-힣]'       THEN 'ko'
     WHEN probe ~ '[А-Яа-яЁё]'   THEN 'ru'
     WHEN probe ~ '[؀-ۿ]'        THEN 'ar'
     WHEN probe ~ '[֐-׿]'        THEN 'he'
     WHEN probe ~ '[ऀ-ॿ]'        THEN 'hi'
     WHEN probe ~ '[ก-๛]'        THEN 'th'
     WHEN probe ~ '[Ͱ-Ͽἀ-ᾯ]'    THEN 'el'
     WHEN probe ~ '[一-龥]'       THEN 'zh'
     WHEN probe ~ '[A-Za-z]'      THEN 'en'
     ELSE NULL
   END
  FROM (SELECT id AS wid,
               left(coalesce(NULLIF(btrim(lyrics_preview),''), title, ''), 400) AS probe
          FROM user_works) src
 WHERE user_works.id = src.wid
   AND user_works.status <> 'deleted'
   AND (user_works.language IS NULL OR btrim(user_works.language) = '');
