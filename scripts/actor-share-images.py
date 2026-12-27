#!/usr/bin/env python3
"""演员分享图: 每张封面另存一张 JPEG(最长边 1200, 质量 85), 只给 /a/:id 的 og:image 用。
在 api-vm 上跑(要能读写 /srv/cssos/artifacts/mv-fallback):

  set -a; . /etc/cssos.env; set +a
  nice -n 19 python3 actor-share-images.py --ids act-ext-a,act-ext-b     # 试几位
  nice -n 19 python3 actor-share-images.py --all                         # 全部公开演员
  ... --urls https://cssstudio.app/artifacts/mv-fallback/cov-x.png       # 还没入库的封面
默认干跑, 加 --apply 才写文件。

· 文件名 = share-<sha1(封面地址) 前 24 位>.jpg, 与 src/actor-share-image.ts 是同一条规则, 改一处必须改另一处。
  封面本身按内容哈希命名, 换封面 → 换地址 → 换分享图, 不会串也不会覆盖。
· 已有的跳过; 先写临时文件再改名, 页面不会读到半张。原封面只读, 从不改动。
· 新演员入库后跑一次 --all --apply 即可, 只补缺的。"""
import argparse, hashlib, io, os, subprocess, sys, urllib.request
from PIL import Image

DIR = "/srv/cssos/artifacts/mv-fallback"
LOCAL = "https://cssstudio.app/artifacts/mv-fallback/"
SIDE, QUALITY = 1200, 85


def share_name(cover_url):
    return "share-" + hashlib.sha1(cover_url.encode()).hexdigest()[:24] + ".jpg"


def read_cover(url):
    if url.startswith(LOCAL):
        with open(os.path.join(DIR, os.path.basename(url)), "rb") as f:
            return f.read()
    if not url.startswith("https://cdn.cssstudio.app/"):
        raise ValueError("不是自家地址")
    req = urllib.request.Request(url, headers={"User-Agent": "cssos-share-image"})
    return urllib.request.urlopen(req, timeout=30).read()


def covers(ids):
    where = "visibility='public' and coalesce(cover_image,'')<>''"
    if ids:
        if any(not i.replace("-", "").replace("_", "").isalnum() for i in ids):
            sys.exit("编号里有非法字符")
        where += " and actor_id in (" + ",".join(f"'{i}'" for i in ids) + ")"
    sql = f"select actor_id||E'\\t'||cover_image from digital_actors where {where} order by actor_id"
    out = subprocess.run(["psql", os.environ["DATABASE_URL"], "-XAtc", sql], capture_output=True, text=True)
    if out.returncode:
        sys.exit("查库失败")
    return [l.split("\t") for l in out.stdout.splitlines()]


ap = argparse.ArgumentParser()
g = ap.add_mutually_exclusive_group(required=True)
g.add_argument("--ids"); g.add_argument("--urls"); g.add_argument("--all", action="store_true")
ap.add_argument("--apply", action="store_true")
a = ap.parse_args()
rows = [[u, u] for u in a.urls.split(",")] if a.urls else covers(a.ids.split(",") if a.ids else None)
made = had = 0; bad = []; sizes = []
for who, url in rows:
    dst = os.path.join(DIR, share_name(url))
    if os.path.exists(dst):
        had += 1; continue
    if not a.apply:
        made += 1; continue
    try:
        im = Image.open(io.BytesIO(read_cover(url)))
        if im.mode in ("RGBA", "LA", "P"):
            im = im.convert("RGBA"); bg = Image.new("RGB", im.size, (11, 11, 11)); bg.paste(im, mask=im.split()[3]); im = bg
        im = im.convert("RGB"); im.thumbnail((SIDE, SIDE), Image.LANCZOS)
        tmp = dst + ".tmp"
        im.save(tmp, "JPEG", quality=QUALITY, optimize=True, progressive=True)
        os.chmod(tmp, 0o644); os.rename(tmp, dst)
        made += 1; sizes.append(os.path.getsize(dst))
        if len(rows) <= 10: print(who, im.size, sizes[-1], os.path.basename(dst))
    except Exception as e:
        bad.append(who); print("✗", who, repr(e)[:160])
print(f"清单 {len(rows)} · {'新做' if a.apply else '待做'} {made} · 已有 {had} · 失败 {len(bad)}")
if sizes: print(f"大小 平均 {sum(sizes)//len(sizes)//1024}KB 最大 {max(sizes)//1024}KB")
sys.exit(1 if bad else 0)
