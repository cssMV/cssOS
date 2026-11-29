#!/usr/bin/env bash
# CSSOS W2401 —— 内存/合成面现场报告
#
# 由来: Safari「This webpage was reloaded because it was using significant memory」。
# W2392 查明真自变量是【合成面】不是 JS 堆(临死 340~420MB vs 健康 55MB, 而 DOM 与
# 堆纹丝不动)。但当时的快照【只有总数、没有名单】, 排查只能在开发机的小窗格里猜 ——
# 那个窗格未登录、视口小, 根本到不了 420MB 的状态, 于是连着两轮把"早已修好的东西"
# 报成"最大的一块"。
#
# W2400 起, 探针把【占面前 6 名】写进 telemetry_memory_samples.surface.top,
# 也就随 post_mortem.prev 留在临死现场。本脚本就是把那份名单读出来。
#
# 用法(Mac 上直接跑即可, 会自动走 ssh):
#   bash scripts/mem-surface-report.sh              # 最近 7 天
#   bash scripts/mem-surface-report.sh --days 30
#   bash scripts/mem-surface-report.sh --limit 10
#   CSSOS_SSH_HOST=api-vm bash scripts/mem-surface-report.sh
set -uo pipefail

DAYS=7
LIMIT=5
while [ $# -gt 0 ]; do
  case "$1" in
    --days)  DAYS="${2:-7}"; shift 2 ;;
    --limit) LIMIT="${2:-5}"; shift 2 ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "未知参数: $1(-h 看用法)" >&2; exit 2 ;;
  esac
done

SSH_HOST="${CSSOS_SSH_HOST:-api-vm}"
DB_PASS="${CSSOS_DB_PASS:-Au#20016}"

# 本机能直连 127.0.0.1 的库就直连(在 api-vm 上跑的情形), 否则走 ssh。
# ⚠ 这里【不能】给 ssh 加 -n: -n 会把 stdin 接到 /dev/null, 而 SQL 正是走 stdin 送进去的。
#   (防 `while read` 被 ssh 吃掉 stdin 时才需要 -n —— 两种场合正好相反, 别混。)
#   第一版就是栽在这上面: 整个报告静默输出空白, 连小节标题都没有。
run_sql() {
  local sql="$1" out rc
  if command -v psql >/dev/null 2>&1 &&
     PGPASSWORD="$DB_PASS" psql -h 127.0.0.1 -U cssstudio -d cssstudio -c '\q' >/dev/null 2>&1; then
    out="$(printf '%s' "$sql" | PGPASSWORD="$DB_PASS" psql -q -h 127.0.0.1 -U cssstudio -d cssstudio -v ON_ERROR_STOP=1 -f - 2>&1)"; rc=$?
  else
    out="$(printf '%s' "$sql" | ssh "$SSH_HOST" "PGPASSWORD='$DB_PASS' psql -q -h 127.0.0.1 -U cssstudio -d cssstudio -v ON_ERROR_STOP=1 -f -" 2>&1)"; rc=$?
  fi
  printf '%s\n' "$out"
  # 查询失败必须吼出来, 不许让空白冒充"没有数据"—— 见 [[audit-must-report-its-own-gaps]]
  if [ "$rc" -ne 0 ] || [ -z "${out//[[:space:]]/}" ]; then
    echo "‼ 查询失败或零输出(退出码 $rc) —— 这【不等于】没有数据, 请排查连库。" >&2
    return 1
  fi
}

echo "══════════ cssOS 合成面现场报告 · 最近 ${DAYS} 天 ══════════"
echo

run_sql "
\\pset border 2
\\echo '── ① 临死现场(post_mortem): 页面被外力终止前的最后一份快照 ──'
SELECT
  to_char(created_at, 'MM-DD HH24:MI')                   AS 时间,
  post_mortem->>'verdict'                                AS 判决,
  (post_mortem->>'gap_s')::int                           AS 间隔s,
  (post_mortem->'prev'->'surface'->>'surface_mb')::int   AS 合成面MB,
  (post_mortem->'prev'->'surface'->>'hidden_mb')::int    AS 看不见MB,
  (post_mortem->'prev'->'surface'->>'layers')::int       AS 层数,
  (post_mortem->'prev'->>'uptime_s')::int                AS 存活s,
  (post_mortem->'prev'->>'dom_nodes')::int               AS DOM,
  substring(coalesce(platform,'') from 1 for 10)         AS 平台
FROM telemetry_memory_samples
WHERE post_mortem IS NOT NULL
  AND created_at > now() - interval '${DAYS} days'
ORDER BY created_at DESC LIMIT ${LIMIT};

\\echo ''
\\echo '── ①b 死在【哪一首】的第几秒(W2404 起才有) ──'
SELECT
  to_char(created_at,'MM-DD HH24:MI')                              AS 时间,
  post_mortem->'prev'->'now_playing'->>'title'                     AS 曲目,
  substring(post_mortem->'prev'->'now_playing'->>'work_id' for 8)  AS work_id,
  (post_mortem->'prev'->'now_playing'->>'t')::int                  AS 放到第几秒,
  (post_mortem->'prev'->'now_playing'->>'dur')::int                AS 总长s,
  post_mortem->'prev'->'now_playing'->>'kind'                      AS 画面类型,
  (post_mortem->'prev'->'now_playing'->>'play_index')::int         AS 第几首
FROM telemetry_memory_samples
WHERE post_mortem IS NOT NULL
  AND post_mortem->'prev'->'now_playing' IS NOT NULL
  AND created_at > now() - interval '${DAYS} days'
ORDER BY created_at DESC LIMIT ${LIMIT};

\\echo ''
\\echo '── ②【是谁在占面】: 上面每条现场的前 6 名(W2400 起才有) ──'
SELECT
  to_char(t.created_at, 'MM-DD HH24:MI') AS 时间,
  e->>'sel'                              AS 元素,
  (e->>'mb')::numeric                    AS MB
FROM telemetry_memory_samples t
CROSS JOIN LATERAL jsonb_array_elements(t.post_mortem->'prev'->'surface'->'top') e
WHERE t.post_mortem IS NOT NULL
  AND t.created_at > now() - interval '${DAYS} days'
  AND jsonb_typeof(t.post_mortem->'prev'->'surface'->'top') = 'array'
ORDER BY t.created_at DESC, (e->>'mb')::numeric DESC
LIMIT ${LIMIT} * 6;

\\echo ''
\\echo '── ②b【谁占了最多"层"】: 按个数排(W2410 起才有, top 按 MB 排会漏掉又小又多的) ──'
SELECT to_char(t.created_at,'MM-DD HH24:MI') AS 时间,
       (t.surface->>'layers')::int AS 总层数,
       e->>'sel' AS 元素, (e->>'n')::int AS 个数
FROM telemetry_memory_samples t
CROSS JOIN LATERAL jsonb_array_elements(t.surface->'top_n') e
WHERE jsonb_typeof(t.surface->'top_n') = 'array'
  AND t.created_at > now() - interval '${DAYS} days'
ORDER BY (t.surface->>'layers')::int DESC, (e->>'n')::int DESC
LIMIT ${LIMIT} * 8;

\\echo ''
\\echo '── ③ 没有临死现场时看这里: 合成面最高的几份活体快照 ──'
SELECT
  to_char(created_at, 'MM-DD HH24:MI')        AS 时间,
  (surface->>'surface_mb')::int               AS 合成面MB,
  (surface->>'hidden_mb')::int                AS 看不见MB,
  (surface->>'layers')::int                   AS 层数,
  coalesce((surface->>'truncated')::bool,false) AS 扫描截断,
  pressure                                    AS 压力,
  open_panel_count                            AS 开着的面板,
  substring(coalesce(platform,'') from 1 for 10) AS 平台
FROM telemetry_memory_samples
WHERE surface IS NOT NULL
  AND created_at > now() - interval '${DAYS} days'
ORDER BY (surface->>'surface_mb')::int DESC NULLS LAST LIMIT ${LIMIT};

\\echo ''
\\echo '── ④ 这些高位快照各自的占面前 6 名 ──'
WITH worst AS (
  SELECT id, created_at, surface
    FROM telemetry_memory_samples
   WHERE surface IS NOT NULL
     AND jsonb_typeof(surface->'top') = 'array'
     AND created_at > now() - interval '${DAYS} days'
   ORDER BY (surface->>'surface_mb')::int DESC NULLS LAST LIMIT ${LIMIT}
)
SELECT to_char(w.created_at,'MM-DD HH24:MI') AS 时间,
       e->>'sel' AS 元素, (e->>'mb')::numeric AS MB
  FROM worst w CROSS JOIN LATERAL jsonb_array_elements(w.surface->'top') e
 ORDER BY w.created_at DESC, (e->>'mb')::numeric DESC;

\\echo ''
\\echo '── ⑤ 体检: 尺子准不准 + 水位分布(截断会【少报】合成面, 见 W2400b) ──'
SELECT
  count(*)                                                        AS 样本,
  count(*) FILTER (WHERE (surface->>'truncated')::bool)           AS 扫描被截断,
  count(*) FILTER (WHERE jsonb_typeof(surface->'top')='array')    AS 带名单的,
  max((surface->>'surface_mb')::int)                              AS 合成面峰MB,
  round(avg((surface->>'surface_mb')::int))                       AS 合成面均MB,
  count(*) FILTER (WHERE pressure='yellow')                       AS 黄灯,
  count(*) FILTER (WHERE pressure='red')                          AS 红灯,
  count(*) FILTER (WHERE crash_recovered)                         AS 崩溃恢复
FROM telemetry_memory_samples
WHERE surface IS NOT NULL AND created_at > now() - interval '${DAYS} days';
"

echo
cat <<'TIP'
怎么读:
  · ②④ 为空 = 该时段快照还是 W2400 之前的老格式(没有名单)。新版探针跑一阵后就有了,
    到时候【临死现场会直接写明是谁占了那几百 MB】, 不必再靠复现去猜。
  · ⑤「扫描被截断」是【尺子缩水】的次数。截断会少报 surface_mb(实测少 22%),
    而 pressure 的 150/300 阈值正是拿这个数判的 —— 2026-11-28 首次全量统计是
    3283 份里 1760 份截断(54%)。W2400b 已把探针预算从 25ms 提到 45ms,
    此后新样本的这一列应接近 0; 若仍居高不下, 说明页面元素数又涨了, 要再查。
  · ③ 里 surface_mb 高但 pressure 还是 green 的, 优先怀疑那一行的「扫描截断」为 t。
TIP
