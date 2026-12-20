-- W2460 20261219 — 「仅庄重用途、禁演反派」标记(Jing 撤下清单第八节 · 第三部分)
--
-- 线上已于 2026-12-19 手工执行(同一事务里给 38 位打了标), 这里补进 migrations,
-- 免得新环境缺这一列。IF NOT EXISTS → 在线上重复跑无副作用。
--
-- 语义: solemn_only = true 的演员不能被选成反派, 不用于搞笑/恐怖/色情/暴力/酒与赌博场景,
-- 价格固定 $1.99(永不 $2.99, 不打折, 不免费)。
-- 前端反派按钮变灰 + 选角接口拒绝反派 —— 代码改动另做, 不在本文件。
ALTER TABLE digital_actors ADD COLUMN IF NOT EXISTS solemn_only BOOLEAN NOT NULL DEFAULT false;
