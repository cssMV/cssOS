-- CSSOS_WAVE_1812 20260810 — Jing: 付费媒体【预扣未结算】的兜底账本。
--
-- 背景: W1807/W1809 给 ifilm + 平台 3D 上了「先占钱再干活」——点火那一刻用 debitCredits
-- 原子扣住天花板, 干完活按真实成本多退少补, 干砸了原路全退。这解决了并发白嫖, 但留下一个
-- 窗口: 预扣【已经落库】之后、结算【还没发生】之前, 如果进程被 kill / OOM / 部署重启,
-- 那笔预扣就永远停在用户账上 —— 用户凭空少钱, 而且没有任何地方记得该退给他。
--   · 点火型(beat-video / avatar / 3d-ensure / avatar-3d): 窗口 = 整个渲染时长, 分钟级;
--   · 内容型(next / touch / direct / threads / constitution): 窗口 = 一次请求, 秒级。
-- 分钟级的那个在一次部署重启里被撞上是完全现实的。
--
-- 修法: 每笔预扣在这里留一行 status='open'; 结算/退款时原子改成 'settled'; 一个周期性的
-- 清扫器把【超时仍 open】的行退款并改成 'recovered'。
--
-- 为什么另起一张表而不是从 credit_events 推导: 结算金额与预扣相等时(比如 beat-video 锁死
-- seedance、时长固定, 实际必等于预扣)不会产生任何流水行, 于是「已结算」和「崩在半路」在
-- credit_events 里长得一模一样, 推导不出来。状态必须显式存。
--
-- status 取值: open(已预扣待结算) / settled(正常走完) / recovered(超时被清扫器退回)。
CREATE TABLE IF NOT EXISTS paid_media_reservations (
  id              bigserial PRIMARY KEY,
  user_id         uuid        NOT NULL,
  route           text        NOT NULL,
  reserved_cents  integer     NOT NULL,
  status          text        NOT NULL DEFAULT 'open',
  created_at      timestamptz NOT NULL DEFAULT now(),
  settled_at      timestamptz
);

-- 清扫器只扫 open 行, 用部分索引让它恒定廉价(正常情况下 open 行只有个位数)。
CREATE INDEX IF NOT EXISTS paid_media_reservations_open_idx
  ON paid_media_reservations (created_at)
  WHERE status = 'open';

-- 事后对账/排查用: 按用户查他今天的预扣与去向。
CREATE INDEX IF NOT EXISTS paid_media_reservations_user_idx
  ON paid_media_reservations (user_id, created_at DESC);
