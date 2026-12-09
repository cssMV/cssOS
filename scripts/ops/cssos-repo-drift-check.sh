#!/usr/bin/env bash
# CSSOS_WAVE_2468 20261209 — 服务器仓库漂移巡检(接替坏掉的 cssos-git-autosave)。
#
# 【原来那条为什么是坏的】cssos-git-autosave.service 指向
#   WorkingDirectory=/home/jing/cssOS/repo   ← 这个目录【不存在】(只剩 rust-api)
#   ExecStart=.../scripts/ops/cssos-git-autosave.sh ← 这个文件【也不存在】
# 两样都没有, 所以它每天 05:00 以 exit 127 失败, 从来没成功跑过一次。
# 真正的仓库早就搬到 /srv/cssos/repo 了。
#
# 【它本该防住的那个问题是真的】2026-12-09 实测: /srv/cssos/repo 的【工作区】
# 领先它自己的 HEAD 好几天 —— 线上跑的是工作区的代码, 而 main 上没有。
# 这意味着任何一次 GitHub Action 发布(它会 `git reset --hard origin/main`)
# 都会把那些改动【静默回滚】。没人知道, 因为没人在看。
#
# 【为什么我【没有】把 autosave 原样复活: 它名字里的 push + deploy 是在
#  每天 05:00 无人值守地把服务器工作区推上 main —— 而推 main 会触发
#  生产发布。把未经审阅的状态在 Jing 睡觉时发到生产, 比漂移本身更危险。
#  所以这里只做【发现并报告】那一半; 要不要加上自动推送, Jing 说了算。】
#
# 报告走平台既有约定: journalctl + /srv/cssos/shared 的 JSONL。

set -uo pipefail
REPO="${CSSOS_REPO_DIR:-/srv/cssos/repo}"
SHARED_DIR="${CSSOS_SHARED_DIR:-/srv/cssos/shared}"
EVENTS="${SHARED_DIR}/repo-drift.jsonl"
NOW_ISO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

mkdir -p "$SHARED_DIR" 2>/dev/null || true
log() { echo "[repo-drift] $*"; }

if [ ! -d "$REPO/.git" ]; then
  log "⚠ $REPO 不是 git 仓库 —— 无法巡检"
  printf '{"ts":"%s","verdict":"no_repo","detail":"%s"}\n' "$NOW_ISO" "$REPO" >> "$EVENTS" 2>/dev/null || true
  exit 0
fi

cd "$REPO" || exit 0
git fetch -q origin main 2>/dev/null

HEAD_SHA="$(git rev-parse --short HEAD 2>/dev/null)"
MAIN_SHA="$(git rev-parse --short origin/main 2>/dev/null)"
BEHIND="$(git rev-list --count HEAD..origin/main 2>/dev/null || echo 0)"
AHEAD="$(git rev-list --count origin/main..HEAD 2>/dev/null || echo 0)"
# 只看【被跟踪文件】的改动 —— 未跟踪文件在这台机器上是常态(日志/产物), 不是漂移。
DIRTY="$(git status --porcelain --untracked-files=no 2>/dev/null | wc -l | tr -d ' ')"
DIRTY_FILES="$(git status --porcelain --untracked-files=no 2>/dev/null | head -8 | awk '{print $2}' | tr '\n' ' ')"

if [ "$DIRTY" -eq 0 ] && [ "$BEHIND" -eq 0 ] && [ "$AHEAD" -eq 0 ]; then
  log "干净 (HEAD=$HEAD_SHA = origin/main, 无未提交改动)"
  printf '{"ts":"%s","verdict":"clean","head":"%s","dirty":0,"behind":0,"ahead":0}\n' \
    "$NOW_ISO" "$HEAD_SHA" >> "$EVENTS" 2>/dev/null || true
  exit 0
fi

log "⚠ 漂移: HEAD=$HEAD_SHA origin/main=$MAIN_SHA 落后 $BEHIND 领先 $AHEAD 未提交 $DIRTY 个文件"
[ "$DIRTY" -gt 0 ] && log "   未提交: $DIRTY_FILES"
[ "$DIRTY" -gt 0 ] && log "   ⚠ 这些改动【不在 main 上】—— 下一次 Action 发布会 git reset --hard 把它们回滚掉"
printf '{"ts":"%s","verdict":"drift","head":"%s","main":"%s","dirty":%s,"behind":%s,"ahead":%s,"files":"%s"}\n' \
  "$NOW_ISO" "$HEAD_SHA" "$MAIN_SHA" "$DIRTY" "$BEHIND" "$AHEAD" "$DIRTY_FILES" >> "$EVENTS" 2>/dev/null || true
