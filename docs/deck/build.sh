#!/usr/bin/env bash
# 把 css-studio-deck.html 渲成 1920×1080 的 12 页 PDF。
# Chrome 的 --print-to-pdf 读 @page { size: 1920px 1080px } —— 所以页面尺寸在 CSS 里定,不在这里。
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
OUT="${1:-$HERE/CSS_Studio_Deck.pdf}"
"$CHROME" --headless --disable-gpu --no-pdf-header-footer \
  --virtual-time-budget=4000 \
  --print-to-pdf="$OUT" \
  "file://$HERE/css-studio-deck.html" 2>/dev/null
echo "wrote $OUT"
