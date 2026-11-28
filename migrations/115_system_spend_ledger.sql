-- CSSOS_WAVE_1814 20260810 — Jing: 系统运营开销独立账本。
--
-- 病灶: 系统媒体/音频回填的花费一直记在 credit_events 里, user_id 写死成
-- ff6d32ab-fc93-4971-9c28-9b9f8c195cbb —— 那不是一个合成的系统账号, 那是 Jing 本人的账号
-- (它同时是 610 个系统作品的 owner, 见 CSSOS_FLAGSHIP_OWNER 处的注释)。
-- 于是【平台的运营开销】被记进了【一个真人的个人信用流水】, 而且有两个用户可见的出口:
--   · GET 信用历史(最近 20 条) —— 个人页面上混进 system_media_backfill 之类的条目;
--   · 个人数据导出 credits.json —— 导出的"我的信用记录"里含平台基建开销。
-- W1813 把这件事放大了: 从"每次付费生成 1 行"变成"预占 + 结算 2 行", 连免费生成也留一对
-- 净额为 0 的行。夜间批次一轮就能塞进上百行噪音。
--
-- 修法: 系统开销搬进本表。它不是用户信用事件, 不该长在用户信用账本上。
-- delta_cents 沿用同一套符号约定: 负 = 花掉/预占, 正 = 预占未用完退回池子。
--
-- 【一次性影响, 部署当天】本表从空开始, 不搬运 credit_events 里的历史行:
--   · 搬过来会造成两张表重复计数, 而删掉原行是在动审计数据, 不该由这一波顺手决定;
--   · 代价仅仅是"部署当天的日预算池忘记了当天已花的部分", 最多多花一个 $15 上限, 一次性且有界。
-- 历史行留在 credit_events 里不动(审计完整性), 因此旧日期的系统开销仍会出现在个人历史里 ——
-- 要不要清理是单独的决定。
CREATE TABLE IF NOT EXISTS system_spend_ledger (
  id           bigserial   PRIMARY KEY,
  reason       text        NOT NULL,
  delta_cents  integer     NOT NULL,
  payload      jsonb       NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- 日预算池每次读写都是"今天 + 这些 reason"的合计, 这条索引让它恒定廉价。
CREATE INDEX IF NOT EXISTS system_spend_ledger_day_idx
  ON system_spend_ledger (created_at, reason);
