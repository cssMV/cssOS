#!/usr/bin/env bash
# 两件事一次验: (A) seedance-2 原生 4K 的真实像素与细节  (B) 修正提示词能不能把「军队列队」扭过来
set -uo pipefail
set -a; . /etc/cssos.env; set +a
D=/tmp/bakeoff; IDS="$D/taskids.txt"
# 修正点: 正面写死不规则(依「生成约束要逐镜且正面」的教训, 只写「不许像军队」无效)
read -r -d '' P <<'PROMPT'
AERIAL DRONE SHOT, descending slowly from 30 metres to 18 metres while gliding forward, over a wide residential street at dawn. Thirty or forty men and women in grey wool overcoats are walking to work along the road toward the camera. THIS IS A LOOSE STRAGGLE OF COMMUTERS, NOT A PARADE AND NOT A FORMATION: they are spread unevenly across the width of the road at many different distances from each other, some walking well ahead, some lagging far behind, two of them walking together and talking, one stopping to shift a folder from one hand to the other; there are wide irregular gaps between them; nobody is in step with anybody else; every person's stride is at a slightly different point in its cycle; their shoulders are relaxed and slightly rounded; several are looking down at the pavement. Each carries one closed buff paper folder. ANATOMY: every person has exactly two arms, two hands, five fingers on each hand, one head, two legs, two feet in dark leather shoes; faces are ordinary, tired and individual, all of different ages and builds. The street is completely intact and completely empty of traffic: unbroken window glass, swept pavement, parked cars undamaged, street lamps upright, front doors closed. No rubble, no smoke, no fire, no debris, no weapons, no armour, no military uniform of any kind, nobody running. Cold blue dawn light, long low shadows. Photographed on 1970s colour motion picture film: fine grain, gentle gate weave, soft halation in the highlights, full natural colour. Absolutely no text, no letters, no numbers, no signage, no film-edge border, no sprocket holes and no watermark anywhere in the frame.
PROMPT
PJ=$(python3 -c "import json,sys;print(json.dumps(sys.argv[1]))" "$P")
B0=$(curl -s -m 30 "https://api.kie.ai/api/v1/chat/credit" -H "Authorization: Bearer $KIE_API_KEY" | python3 -c "import sys,json;print(json.load(sys.stdin)['data'])")
echo "起始余额 $B0"
order() { # name model resolution
  R=$(curl -s -m 60 "https://api.kie.ai/api/v1/jobs/createTask" \
      -H "Authorization: Bearer $KIE_API_KEY" -H "Content-Type: application/json" \
      -d "{\"model\":\"$2\",\"input\":{\"prompt\":$PJ,\"generate_audio\":false,\"resolution\":\"$3\",\"aspect_ratio\":\"21:9\",\"duration\":8}}")
  T=$(printf '%s' "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print((d.get('data') or {}).get('taskId') or '')" 2>/dev/null)
  if [ -n "$T" ]; then echo "$1|jobs|$2|$T" >> "$IDS"; echo "  $1 ($3) 已下单 task=$T"
  else echo "  $1 拒绝: $(printf '%s' "$R" | head -c 160)"; fi
}
order "s2-4k-fixed"   "bytedance/seedance-2"      "4k"
order "fast-720-fixed" "bytedance/seedance-2-fast" "720p"
