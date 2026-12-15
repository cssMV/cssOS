#!/usr/bin/env bash

set -euo pipefail

TARGET="${TARGET:-api-vm}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SMOKE_SCRIPT="${REPO_ROOT}/scripts/smoke-rust-api.sh"
REMOTE_REPO="/srv/cssos/repo"
REMOTE_STATIC="/srv/cssos/current/public"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

say() {
  printf '[deploy] %s\n' "$*"
}

require_smoke() {
  if [[ ! -x "${SMOKE_SCRIPT}" ]]; then
    echo "[deploy] missing/non-exec smoke script: ${SMOKE_SCRIPT}" >&2
    exit 1
  fi
}

sync_rust_api() {
  say "rsync rust-api/ -> ${TARGET}:${REMOTE_REPO}/rust-api/"
  rsync -az --delete \
    --exclude target \
    --exclude build \
    "${REPO_ROOT}/rust-api/" \
    "${TARGET}:${REMOTE_REPO}/rust-api/"

  say "rsync scripts/ -> ${TARGET}:${REMOTE_REPO}/scripts/"
  rsync -az \
    "${REPO_ROOT}/scripts/" \
    "${TARGET}:${REMOTE_REPO}/scripts/"

  scp "${SMOKE_SCRIPT}" "${TARGET}:/tmp/smoke-rust-api.sh" >/dev/null
}

build_and_restart() {
  say "cargo build + restart cssos-rust-api on ${TARGET}"
  ssh "${TARGET}" '
    set -euo pipefail
    export PATH=/home/jing/.cargo/bin:$PATH
    export LIBTORCH_USE_PYTORCH="${LIBTORCH_USE_PYTORCH:-1}"
    cd /srv/cssos/repo/rust-api
    cargo build --release
    sudo install -m 755 target/release/cssos-rust-api /usr/local/bin/cssos-rust-api
    sudo install -m 755 /tmp/smoke-rust-api.sh /usr/local/bin/cssos-rust-smoke
    sudo systemctl restart cssos-rust-api
    sleep 2
    sudo systemctl is-active --quiet cssos-rust-api
  '
}

# CSSOS_WAVE_2396 20261128 — Jing「/og/share.png 满屏 404」的根治闸。
#
# 事故经过: public/og/share.png 被 .gitignore 的 *.png 挡在仓库外, 只存在于本机,
# 靠本脚本 rsync 到服务器。而本脚本的落点是 ${REMOTE_STATIC} = /srv/cssos/current/public,
# 也就是【当前 release 目录】—— 它绕过了 /srv/cssos/repo。
# GitHub Action 的 deploy-release.sh 则是从【仓库】rsync 出一个【全新 release】再翻
# current 软链, 于是本脚本送上去的那份当场作废。一次 push main = 这类文件全灭,
# 实测当天 /og/share.png 吃了 3369 次 404。
#
# 两条部署路径的内容来源不同, 这是结构性的。与其让它们互相覆盖, 不如规定:
#   【public/ 下不允许存在被 gitignore 的资产】—— 要上线就得进 git。
# 进了 git, 两条路径都带得上它, 谁也丢不了。同目录的 og/pin.jpg 早就是
# `git add -f` 强加进来的, 这就是本仓库的既定做法。
#
# 逃生口: ALLOW_UNTRACKED_PUBLIC=1 跳过本闸(急着发版时用), 但那次送上去的
# gitignore 文件【下一次 push main 仍会消失】—— 这不是修好了, 只是推迟。
check_public_untracked() {
  local offenders
  offenders="$(git -C "${REPO_ROOT}" ls-files --others --ignored --exclude-standard -- public/ 2>/dev/null || true)"
  [[ -z "${offenders}" ]] && return 0
  if [[ "${ALLOW_UNTRACKED_PUBLIC:-0}" == "1" ]]; then
    say "WARNING: public/ 下有被 gitignore 的资产, 已按 ALLOW_UNTRACKED_PUBLIC=1 放行:"
    printf '  %s\n' ${offenders}
    say "WARNING: 这些文件在下一次 push main 后会从线上消失(见 W2396 注释)。"
    return 0
  fi
  say "ERROR: public/ 下存在被 .gitignore 挡住的资产 —— 它们上线后会被下一次"
  say "       push main 触发的 release 重建抹掉(W2396 的 /og/share.png 事故):"
  printf '  %s\n' ${offenders}
  say ""
  say "  修法(推荐): 强制入库, 让两条部署路径都带得上它"
  say "    git add -f ${offenders//$'\n'/ }"
  say ""
  say "  仅本次跳过(文件下次 push main 仍会消失): ALLOW_UNTRACKED_PUBLIC=1 $0"
  exit 1
}

sync_public() {
  # CSSOS_WAVE_503 20260530 — Jing: 防止部署快照堆满磁盘(曾累积 31×2.5G=75G → 盘满)。
  #   1) 快照排除大运行时目录(artifacts/uploads/works/secure — 它们本就不部署);
  #   2) 部署前先清理旧快照, 只保留最近 1 份。
  say "snapshot ${REMOTE_STATIC} on ${TARGET} (lightweight, pruning old)"
  ssh "${TARGET}" "
    set -euo pipefail
    # Prune old snapshots — keep only the most recent one (|| true so 'no match' is fine).
    { ls -1dt ${REMOTE_STATIC}.bak.* 2>/dev/null || true; } | tail -n +2 | sudo xargs -r rm -rf
    if [ -d ${REMOTE_STATIC} ]; then
      sudo rsync -a --delete \
        --exclude 'artifacts/' --exclude 'uploads/' --exclude 'works/' --exclude 'secure/' \
        --exclude '*.bak.*' \
        ${REMOTE_STATIC}/ ${REMOTE_STATIC}.bak.${STAMP}/
    fi
  "

  # CSSOS_SYMLINK_EXCLUDE 20260809 — 下面三个 fonts* 与 assets/examples 的 exclude
  # 【一律不带尾斜杠】, 这是硬要求, 不是风格:
  #   线上 public/fonts, public/fonts_cn2, public/assets/examples 都是【符号链接】
  #   (-> /srv/cssos/shared/assets/…), 而 rsync 里带尾斜杠的模式【只匹配目录,
  #   不匹配符号链接】。原先写成 'fonts/' → 保护从未生效 → 每次部署的 --delete
  #   都把软链删掉 → 全站字体丢失, 这就是「字体反复消失」的真凶。
  #   assets/examples (2.69 GB 演示视频, app.watch-ui.js 的 DEMO_BASES 在用)
  #   此前连 exclude 都没有, 更暴露。
  # CSSOS_W2480 20261213 — public/ops/crosstalk-*.json 是【服务器上生成】的监控数据
  #   (串台看门狗每天 05:00 写一次, history 已累积 47KB), 仓库里【没有】这两个文件。
  #   没有这条 exclude, 每次部署的 --delete 都会把监控历史清空 —— 而且不报错、
  #   不影响冒烟, 要等下次查串台时才发现「历史怎么只有今天」。
  #   同目录的 zh-probe-history.json 在仓库里, 照常同步, 不要一起排除。
  #   新增任何「服务器写、仓库没有」的文件, 都必须同步加进这里。
  # 注意: 注释只能放在 rsync 调用【之外】——反斜杠续行中间插 '#' 会把后续参数
  #   连同源/目标路径一起吃掉 (实测 `echo A \ / --b \ / # c \ / --d` 只输出 "A --b")。
  # 验证: 加 --dry-run --itemize-changes, 输出里不应出现 '*deleting fonts' 之类。
  say "rsync public/ -> ${TARGET}:${REMOTE_STATIC}/"
  rsync -az --delete \
    --chmod=a+rX \
    --rsync-path='sudo rsync' \
    --exclude 'app.js.bak.*' \
    --exclude 'secure/' \
    --exclude 'public/' \
    --exclude 'artifacts/' \
    --exclude 'uploads/' \
    --exclude 'works/' \
    --exclude 'fonts' \
    --exclude 'fonts_cn2' \
    --exclude 'fonts_en' \
    --exclude 'assets/examples' \
    --exclude 'ops/crosstalk-latest.json' \
    --exclude 'ops/crosstalk-history.json' \
    "${REPO_ROOT}/public/" \
    "${TARGET}:${REMOTE_STATIC}/"

  ssh "${TARGET}" "
    sudo chmod -R a+rX /srv/cssos/releases/
    # CSSOS_WAVE_1082 — 根治 i18n/静态 600→500 反复发作: 必须 chmod【真正被服务的 current/public】
    # (此前只 chmod releases/, 漏了 current/public → dict.js 等残留 600 → nginx 500 → i18n 全站漏键)。
    sudo chmod -R a+rX ${REMOTE_STATIC}
    sudo chmod a+X /srv/cssos /srv/cssos/releases /srv/cssos/current
    # CSSOS_WAVE_1107b 20260622 — Jing 显式护栏: i18n/dict.js 等反复掉 600 → nginx 500 → 全站漏键
    # (满屏 dock.* / logo.slogan 原始 key)。专门把被服务的 i18n 脚本钉死 644, 即使上面 -R 那行
    # 被改/被某个运行时词典重生成绕过, 这道也兜底。
    sudo chmod 644 ${REMOTE_STATIC}/i18n/*.js 2>/dev/null || true
    sudo find ${REMOTE_STATIC}/i18n -type f -name '*.js' -exec sudo chmod 644 {} + 2>/dev/null || true
    sudo touch ${REMOTE_STATIC}/index.html || true
  "
}

run_smoke() {
  say "local smoke on ${TARGET}"
  ssh "${TARGET}" '/usr/local/bin/cssos-rust-smoke'

  say "public smoke through cssstudio.app"
  ssh "${TARGET}" 'BASE_URL=https://cssstudio.app /usr/local/bin/cssos-rust-smoke'

  say "spot-check /api/mv/cover anon"
  ssh "${TARGET}" "
    set +e
    code=\$(curl -s -o /dev/null -w '%{http_code}' -X POST \
       -H 'Content-Type: application/json' \
       -d '{\"prompt\":\"smoke\"}' \
       http://127.0.0.1:8081/api/mv/cover)
    echo \"[deploy] /api/mv/cover anon -> HTTP \$code\"
    if [ \"\$code\" != '401' ] && [ \"\$code\" != '503' ]; then
      echo '[deploy] FAIL: expected 401 or 503; got' \$code >&2
      exit 1
    fi
  "
}

require_smoke

if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  sync_rust_api
  build_and_restart
else
  say "SKIP_BUILD=1"
fi

if [[ "${SKIP_PUBLIC:-0}" != "1" ]]; then
  check_public_untracked   # W2396 — 先查再发, 别把注定会消失的文件送上线
  sync_public
else
  say "SKIP_PUBLIC=1"
fi

run_smoke
say "done (stamp ${STAMP})"
