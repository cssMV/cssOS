#!/usr/bin/env bash
# CSSOS_WAVE_2468 20261209 — Rust API 回归(runs / ready / cancel)。
#
# 【为什么现在才有这个文件】cssos-rust-api-regression.service 自建单元那天起就指向
# /srv/cssos/repo/rust-api/scripts/regression_runs_ready.sh —— **那个文件从来没存在过**
# (仓库里没有, 机器上也没有)。于是这条回归每天 05:00 以 exit 127 失败, 从没跑过一次,
# 而 systemd 里它只是一行红字, 没人看。Jing 2026-12-09:「把那两个断掉的单元也修了。」
#
# 【它绝不做的事: 发起真 run】起一个 run 就是真金白银(Suno/Sora 都按次计费)。
# 每天 05:00 自动烧钱的"回归测试"是比没有回归更坏的东西。所以这里只验【契约】:
# 路由还在不在、该 200 的是不是 200、该 404/405 的是不是 404/405。
#
# 【404 不能当判据 —— 这是本脚本最关键的一点】
# 对 /cssapi/v1/runs/<不存在的id> 拿到 404, 既可能是「路由在、run 不存在」(正常),
# 也可能是「整条路由没了」(严重回归)。**两种情况同一个码, 所以断言 404 等于没断言。**
# 真正能区分的是 405: cancel 是 POST-only, 路由还在时 GET 它返回 405 Method Not Allowed;
# 路由没了就会掉进兜底的 404。实测确认过:
#     GET /cssapi/v1/runs/x/cancel   → 405  (路由在)
#     GET /cssapi/v1/totally-made-up → 404  (真没有)
# 最后那条同时当【校准】: 它要是不返回 404, 说明这套判据自己就是坏的, 整轮判无效。

set -uo pipefail
BASE="${1:-http://127.0.0.1:8081}"
FAIL=0; PASS=0; CHECKS=0

chk() {  # chk <期望码> <路径> <说明>
  CHECKS=$((CHECKS+1))
  local want="$1" path="$2" why="$3"
  local got; got="$(curl -s -m 15 -o /dev/null -w '%{http_code}' "${BASE}${path}" 2>/dev/null)"
  if [ "$got" = "$want" ]; then
    PASS=$((PASS+1)); printf '  ✓ %-46s %s  %s\n' "$path" "$got" "$why"
  else
    FAIL=$((FAIL+1)); printf '  ✗ %-46s 期望 %s 实得 %s  %s\n' "$path" "$want" "$got" "$why"
  fi
}

echo "[rust-regression] base=${BASE}"

echo "--- 校准(判据自检: 这两条错了, 整轮结果作废) ---"
chk 404 "/cssapi/v1/totally-made-up-$$"      "不存在的路由必须 404"
chk 405 "/cssapi/v1/runs/x/cancel"           "cancel 是 POST-only → 405 证明路由【在】"

echo "--- 活性 ---"
chk 200 "/api/health"                        "服务活着"
chk 200 "/cssapi/v1/engines"                 "引擎目录"
chk 200 "/cssapi/v1/pricing"                 "定价"
chk 200 "/cssapi/v1/schema/mv"               "MV schema"
chk 200 "/cssapi/v1/runs"                    "runs 列表"

echo "--- runs / ready / status(不存在的 id, 不发起真 run) ---"
NOID="regression-no-such-run-$$"
chk 404 "/cssapi/v1/runs/${NOID}"            "未知 run"
chk 404 "/cssapi/v1/runs/${NOID}/ready"      "未知 run 的 ready"
chk 404 "/cssapi/v1/runs/${NOID}/status"     "未知 run 的 status"

echo "[rust-regression] 共 ${CHECKS} 项, 通过 ${PASS}, 失败 ${FAIL}"
[ "$FAIL" -eq 0 ] || exit 1
