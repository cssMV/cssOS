#!/bin/bash
# Live concert film, one command per step. Run inside the film folder, which holds film.env:
#   VM_DIR=tb            folder under ~/live-concert on api-vm
#   CAP=20400            credits this film may spend in all
# n = part number (1, 2, 3 ...). See WORKFLOW.md.
set -u; K=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); F=$PWD; [ -f film.env ] || { echo "no film.env here"; exit 1; }; . ./film.env
PY=${PY:-python3}; c=${1:-help}; shift || true
edl(){ awk '/END/{print $1}' edl$1.txt; }
case $c in
prep)   # prep n : m/n.mp3 + subs/n.json -> separated vocal, word times
  n=$1; mkdir -p r; $PY $K/sep.py m/$n.mp3 r/$n-vox.wav && cp subs/$n.json r/$n.json && cd r && PYTHONPATH=$K $PY $K/ga.py $n.json $n-vox.wav ga-$n.json && $PY $K/gafix.py $n;;
vocal)  # vocal n : cut the separated voice for each line "clip start end" of segn.txt and put it online -> sg/urlsn.txt
  n=$1; mkdir -p sg; : > sg/urls$n.txt; while read -r x a b; do [ -n "$x" ] || continue
    ffmpeg -nostdin -v error -y -ss $a -to $b -i r/$n-vox.wav -af "loudnorm=I=-16:TP=-1.5" -ar 44100 -b:a 192k sg/$x.mp3 && u=$(sh $K/up.sh sg/$x.mp3 artifacts/live-concert/$VM_DIR ref audio/mpeg </dev/null | awk '/^want/{print $4}') && echo "$x $a $b $u" | tee -a sg/urls$n.txt; done < seg$n.txt;;
send)   # send jobs.json ... : copy to the VM and start one queue per file (never pays twice for the same job)
  COPYFILE_DISABLE=1 tar --no-xattrs -cf - "$@" -C $K gen.mjs | $K/vm.sh "mkdir -p ~/live-concert/$VM_DIR && cd ~/live-concert/$VM_DIR && tar xf - && for j in $*; do CAP=$CAP nohup node gen.mjs \$j ALL --apply > \${j%.json}.log 2>&1 </dev/null & sleep 1; done; sleep 4; tail -qn1 $(for j in "$@"; do printf '%s ' ${j%.json}.log; done)";;
pull)   # pull : download everything finished (newest version of each shot wins), list failures
  mkdir -p vd im; $K/vm.sh "cat ~/live-concert/$VM_DIR/full.jsonl" </dev/null > full.jsonl
  $PY - <<'P' > got.txt
import json
o={}
for l in open('full.jsonl'):
    r=json.loads(l)
    if r['ev'] in('ok','fail'): o[r['name']]=(r['ev'],r['name'],r.get('file') or r.get('error'))
for v in o.values(): print(*v)
P
  i=0; while read -r s n f; do [ $s = ok ] || continue; case $f in *.mp4) t=vd/$n.mp4;; *) t=im/$n.${f##*.};; esac
    [ -s $t ] && [ "$(cat $t.src 2>/dev/null)" = $f ] && continue
    (curl -sf -m 55 -o $t.part "https://cssstudio.app/artifacts/mv-fallback/$f" && mv $t.part $t && echo $f > $t.src || echo "download failed $n") & i=$((i+1)); [ $((i%8)) = 0 ] && wait; done < got.txt; wait
  grep ^fail got.txt; echo "clips $(ls vd/*.mp4 2>/dev/null | wc -l) pictures $(ls im 2>/dev/null | grep -vc src)";;
look)   # look out.jpg name ... : ten frames of every clip, two rows each (check the MIDDLE frames, not only the first)
  o=$1; shift; mkdir -p tmp; rm -f tmp/look-*; i=0; for n in "$@"; do v=vd/v-$n.mp4; d=$(ffprobe -v error -select_streams v -show_entries stream=duration -of csv=p=0 $v | head -1)
    ffmpeg -nostdin -v error -y -i $v -vf "fps=10/$d,scale=384:-2,crop=384:162,tile=5x2" -frames:v 1 tmp/look-$(printf %02d $i).jpg & i=$((i+1)); [ $((i%4)) = 0 ] && wait; done; wait
  ffmpeg -nostdin -v error -y -framerate 1 -i tmp/look-%02d.jpg -vf "tile=1x$i" -frames:v 1 $o; echo $o $i;;
check)  # check n : list the cut without cutting (missing clips, singing clips that are too short)
  $PY $K/cut.py $1;;
cut)    # cut n [all|3,4,5]
  $PY $K/cut.py $1 ${2:-all};;
sheet)  # sheet n out.jpg : three frames of every finished shot
  mkdir -p tmp; rm -f tmp/sh-*; i=0; for v in cut$1/[0-9]*.mp4; do d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 $v); ffmpeg -nostdin -v error -y -i $v -vf "fps=3/$d,scale=320:-2,crop=320:136,tile=3x1" -frames:v 1 tmp/sh-$(printf %03d $i).png & i=$((i+1)); [ $((i%4)) = 0 ] && wait; done; wait
  ffmpeg -nostdin -v error -y -framerate 1 -i tmp/sh-%03d.png -vf "tile=2x$(((i+1)/2))" -frames:v 1 $2; echo $2 $i shots;;
join)   # join n : refuses if a shot is missing or the frame count is wrong
  n=$1; w=$(($(grep -c . edl$n.txt)-1)); h=$(ls cut$n/[0-9]*.mp4 | wc -l); [ $w = $h ] || { echo "shots $h of $w"; exit 1; }
  ls cut$n/[0-9]*.mp4 | sed "s#.*/#file '#;s#\$#'#" > cut$n/list.txt; ffmpeg -nostdin -v error -y -f concat -safe 0 -i cut$n/list.txt -c copy cut$n/master.mp4
  g=$(ffprobe -v error -select_streams v -show_entries stream=nb_frames -of csv=p=0 cut$n/master.mp4); w=$(edl $n | awk '{printf "%d",$1*60+.5}'); echo "frames $g want $w"; [ $g = $w ];;
preview) # preview n out.mp4 : small file with the song, below 29 MB, for a phone
  n=$1; o=$2; s=$(edl $n); r=$(ffmpeg -nostdin -v error -i m/$n.mp3 -ac 1 -ar 16000 -f s16le - | wc -c | awk '{print $1/32000}')
  awk -v a=$r -v b=$s 'BEGIN{exit !((a-b)^2<.09)}' || { echo "wrong song? m/$n.mp3 really lasts $r s, the cut list ends at $s"; exit 1; }
  v=$(awk -v s=$s 'BEGIN{printf "%d",27500000*8/s/1000-100}'); [ $v -gt 4000 ] && v=4000
  ffmpeg -nostdin -v error -y -i cut$n/master.mp4 -i m/$n.mp3 -map 0:v -map 1:a -t $s -vf "fps=30,${LIFT:-null},scale=1260:540:flags=lanczos,format=yuv420p" -c:v libx264 -preset fast -b:v ${v}k -maxrate $((v*2))k -bufsize $((v*4))k -c:a aac -b:a 96k -movflags +faststart "$o.part.mp4" && mv "$o.part.mp4" "$o"
  ffmpeg -nostdin -v error -sseof -3 -i "$o" -f null - && ffprobe -v error -show_entries stream=codec_type,duration -of csv=p=0 "$o"; stat -f%z "$o";;
site)   # site n : the file that goes online (no sound track, 2520x1080, 60 fps)
  mkdir -p rel; ffmpeg -nostdin -v error -y -i cut$1/master.mp4 -an -vf "${LIFT:-null},format=yuv420p" -c:v libx264 -preset medium -crf 21 -maxrate 9M -bufsize 18M -g 120 -profile:v high -color_primaries bt709 -color_trc bt709 -colorspace bt709 -movflags +faststart rel/film$1.mp4 && ffprobe -v error -show_entries stream=nb_frames,width,height -of csv=p=0 rel/film$1.mp4;;
upload) # upload n : content-hash name, never overwrites
  sh $K/up.sh rel/film$1.mp4 artifacts/mv vid video/mp4;;
sql)    # sql n work_id take tag : prints the registration (backup first); read it, then pipe it to kit/q.sh. ONLY after Jing's yes.
  n=$1; W=$2; T=$3; G=$4; H=$(shasum rel/film$n.mp4 | cut -c1-24); S=$(edl $n | awk '{printf "%d",$1+.5}')
  printf '%s\n' '\set ON_ERROR_STOP on' "begin;" "create table backup_${G}_versions as select now() as saved_at,* from work_media_versions where work_id='$W';" "insert into work_media_versions(work_id,kind,lang,version_no,label,url,duration_secs,is_current,note) select '$W','video','live-take$T',1,'Live Concert','https://cdn.cssstudio.app/artifacts/mv/vid-$H.mp4',$S,true,'$G live concert film, lip-synced to take $T only, 2520x1080 60fps, no audio track' where not exists(select 1 from work_media_versions where work_id='$W' and lang='live-take$T');" "commit;" "select id,kind,lang,label,url,duration_secs,is_current from work_media_versions where work_id='$W' and kind in('video','audio') order by id;";;
*) grep -E '^[a-z]+\) +#' "${BASH_SOURCE[0]}" | sed 's/) *#/ :/';;
esac
