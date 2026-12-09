#!/usr/bin/env bash
# CSSOS_WAVE_2467 20261209 — 会话健康探针。Jing:「加一条会话健康探针, 下次不用等我发现。」
#
# 【它要抓的是哪一种故障】2026-12-09 09:07 → 15:08, 整整 6 小时:
#   · 数据库【是好的】(事后直连 psql 当场返回, 连接数 9/100)
#   · 首页 200 · /api/health 200 · 音乐照常播  →  所有常规探针全绿
#   · 但 Node 进程的连接池卡死, 会话表读写全废 → 登录/钱包/我的作品全挂
#   · 一小时 3.7 万条 read ECONNRESET, 全部来自 PGStore(会话表)
#   → 没有任何告警。直到 Jing 自己发现。
#
# 所以这条探针【不看首页、不看 /api/health】—— 那两样当时都是绿的。它看两件:
#
#   ① 数据库自己通不通
#   ② 数据库通、而进程仍在刷会话表错误  ←【这才是那 6 小时的唯一指纹】
#
# 【为什么 ① 不通时【不】重启】重启治不了数据库宕机, 只会把服务反复踢进 systemd
# 的启动限流, 把"登录坏了"升级成"整站没了"。① 不通 = 只报不动手。
# 动手只在 ②: 库是好的、进程却连不上, 那就是进程自己的问题, 重启几秒就恢复。
#
# 【阈值怎么来的】正常是 0 条。事故时 ~10 条/秒 = 3 分钟约 1800 条。
# 取 50/3min: 比噪声高得多, 比故障低得多, 两边都留足余量。
#
# 冷却 15 分钟: 万一判据将来失准, 最坏也只是每 15 分钟重启一次, 而不是打成重启风暴。
#
# 通知走平台既有约定: journalctl 事件 + /srv/cssos/shared 的 JSONL(照 cssos-oom-detect.sh)。
# 没有另造邮件/webhook —— 那需要先问 Jing。

set -uo pipefail

SHARED_DIR="${CSSOS_SHARED_DIR:-/srv/cssos/shared}"
EVENTS_FILE="${SHARED_DIR}/session-health.jsonl"
STATE_FILE="${SHARED_DIR}/session-health.state"   # 上次重启的 epoch 秒

ENV_FILE="${CSSOS_ENV_FILE:-/etc/cssos.env}"
UNIT="${CSSOS_APP_UNIT:-cssOS.service}"
WINDOW_MIN="${CSSOS_SESSION_PROBE_WINDOW_MIN:-3}"
ERR_THRESHOLD="${CSSOS_SESSION_PROBE_ERR_THRESHOLD:-50}"
COOLDOWN_SEC="${CSSOS_SESSION_PROBE_COOLDOWN_SEC:-900}"
DRY_RUN="${CSSOS_SESSION_PROBE_DRY_RUN:-0}"

mkdir -p "$SHARED_DIR" 2>/dev/null || true
touch "$EVENTS_FILE" "$STATE_FILE" 2>/dev/null || true

NOW_EPOCH="$(date +%s)"
NOW_ISO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

log()  { echo "[session-health] $*"; }
emit() {  # emit <verdict> <db_ok> <err_count> <action> <detail>
  printf '{"ts":"%s","verdict":"%s","db_ok":%s,"pgstore_errors_%smin":%s,"action":"%s","detail":"%s"}\n' \
    "$NOW_ISO" "$1" "$2" "$WINDOW_MIN" "$3" "$4" "$5" >> "$EVENTS_FILE" 2>/dev/null || true
}

# ---------- ① 数据库自己通不通 ----------
DB_URL=""
if [ -r "$ENV_FILE" ]; then
  DB_URL="$(grep -oE '^DATABASE_URL=.*' "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-)"
fi
if [ -z "$DB_URL" ]; then
  log "拿不到 DATABASE_URL ($ENV_FILE 不可读?) —— 只报不动手"
  emit "probe_broken" "null" "null" "none" "missing_database_url"
  exit 0
fi

# 查的是【会话表本身】, 不是 select 1 —— 用户感受到的就是这张表。
SESSION_ROWS="$(timeout 20 psql "$DB_URL" -tAc 'select count(*) from session' 2>/dev/null | tr -d '[:space:]')"

if ! [[ "$SESSION_ROWS" =~ ^[0-9]+$ ]]; then
  # 库不通 / 会话表读不了 → 报警, 但【绝不重启】(见顶部说明)
  log "⚠ 数据库或会话表读不到 —— 这不是重启能治的, 只报不动手"
  emit "db_unreachable" "false" "null" "none" "session_table_query_failed"
  exit 0
fi

# ---------- ② 库通、进程却在刷会话表错误 ----------
MAIN_PID="$(systemctl show "$UNIT" -p MainPID --value 2>/dev/null)"
ERR_COUNT=0
if [[ "$MAIN_PID" =~ ^[0-9]+$ ]] && [ "$MAIN_PID" -gt 0 ]; then
  # 只数当前进程的, 不把上一个已经被重启掉的进程的旧账算进来。
  ERR_COUNT="$(journalctl _PID="$MAIN_PID" --since "${WINDOW_MIN} min ago" --no-pager 2>/dev/null \
                 | grep -c 'PGStore' || true)"
fi
[[ "$ERR_COUNT" =~ ^[0-9]+$ ]] || ERR_COUNT=0

if [ "$ERR_COUNT" -lt "$ERR_THRESHOLD" ]; then
  log "正常 (会话表 ${SESSION_ROWS} 行, 近 ${WINDOW_MIN} 分钟会话错误 ${ERR_COUNT} < ${ERR_THRESHOLD})"
  emit "healthy" "true" "$ERR_COUNT" "none" "ok"
  exit 0
fi

# 到这里 = 今天那 6 小时的指纹: 库是好的, 进程却连不上会话表。
LAST_RESTART="$(cat "$STATE_FILE" 2>/dev/null | tr -d '[:space:]')"
[[ "$LAST_RESTART" =~ ^[0-9]+$ ]] || LAST_RESTART=0
SINCE=$(( NOW_EPOCH - LAST_RESTART ))

log "⚠ 命中: 数据库通(会话表 ${SESSION_ROWS} 行), 但 PID ${MAIN_PID} 近 ${WINDOW_MIN} 分钟刷了 ${ERR_COUNT} 条会话表错误"

if [ "$SINCE" -lt "$COOLDOWN_SEC" ]; then
  log "冷却中(距上次重启 ${SINCE}s < ${COOLDOWN_SEC}s) —— 只报不动手"
  emit "wedged" "true" "$ERR_COUNT" "suppressed_cooldown" "last_restart_${SINCE}s_ago"
  exit 0
fi

if [ "$DRY_RUN" = "1" ]; then
  log "DRY-RUN: 本应重启 ${UNIT}, 未执行"
  emit "wedged" "true" "$ERR_COUNT" "dry_run" "would_restart_${UNIT}"
  exit 0
fi

log "重启 ${UNIT}"
if systemctl restart "$UNIT" 2>/dev/null; then
  echo "$NOW_EPOCH" > "$STATE_FILE" 2>/dev/null || true
  sleep 20
  NEWPID="$(systemctl show "$UNIT" -p MainPID --value 2>/dev/null)"
  AFTER=0
  if [[ "$NEWPID" =~ ^[0-9]+$ ]] && [ "$NEWPID" -gt 0 ]; then
    AFTER="$(journalctl _PID="$NEWPID" --no-pager 2>/dev/null | grep -c 'PGStore' || true)"
  fi
  [[ "$AFTER" =~ ^[0-9]+$ ]] || AFTER=0
  if [ "$AFTER" -eq 0 ]; then
    log "✅ 已重启, 新进程 ${NEWPID} 会话表错误 0 条"
    emit "recovered" "true" "$ERR_COUNT" "restarted" "new_pid_${NEWPID}_clean"
  else
    log "⚠ 重启了但新进程 ${NEWPID} 仍有 ${AFTER} 条 —— 重启治不了, 需要人看"
    emit "restart_did_not_help" "true" "$ERR_COUNT" "restarted" "new_pid_${NEWPID}_still_${AFTER}"
  fi
else
  log "⚠ 重启失败"
  emit "wedged" "true" "$ERR_COUNT" "restart_failed" "systemctl_restart_nonzero"
fi
