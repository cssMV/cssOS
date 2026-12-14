#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《时间帝国》社媒角色卡生成器 —— 1080×1080, 每位数字演员一张。

为什么这个脚本必须在仓库里:
  W2513 那一批 21 张卡是在 scratchpad 里用 heredoc 现写现跑的, 脚本没留下。
  两天后 Jing 发现四位角色年龄穿帮要重出卡片, 我只能回去翻会话记录把它捞出来。
  **一次性脚本产出的是长期资产时, 脚本本身就是资产。**

真源:
  docs/timeempire-social/cast.txt     actor_id|name|age|persona|cover_url
  docs/timeempire-social/covers/*.png 封面板(没有就按 cover_url 下载)
产物:
  docs/timeempire-social/cards/*.jpg  角色卡

排版是【自下而上】的: 先把页脚位置守住再往上长。
上一版从固定 y 往下写, 正文一长就压过页脚(xÈth 那张直接溢出画面)。

用法: python3 scripts/timeempire-social-cards.py
"""
import io, os, subprocess, sys, textwrap
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, "docs", "timeempire-social")

FP = "/System/Library/Fonts/Supplemental/Futura.ttc"
if not os.path.exists(FP):
    FP = "/System/Library/Fonts/Helvetica.ttc"

def fnt(sz):
    try:
        return ImageFont.truetype(FP, sz)
    except Exception:
        return ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", sz)

S, PAD, FOOT = 1080, 56, 54

def main():
    os.makedirs(os.path.join(BASE, "cards"), exist_ok=True)
    os.makedirs(os.path.join(BASE, "covers"), exist_ok=True)
    rows = [l.rstrip("\n").split("|", 4)
            for l in io.open(os.path.join(BASE, "cast.txt"), encoding="utf-8") if l.strip()]

    for aid, name, age, persona, cover in rows:
        tag = aid.replace("act-te-", "")
        loc = os.path.join(BASE, "covers", tag + ".png")
        if not os.path.exists(loc):
            # 对外探测一律用通用客户端名, 不带任何可识别信息
            subprocess.run(["curl", "-sL", "-A", "media-check/1.0", "-o", loc, cover], check=True)

        im = Image.open(loc).convert("RGB")
        w, h = im.size
        sc = S / min(w, h)
        im = im.resize((int(w * sc + .5), int(h * sc + .5)), Image.LANCZOS)
        w, h = im.size
        # 人脸在上半 —— 从顶部 8% 处取景, 别居中裁掉额头
        top = min(int(h * 0.08), h - S)
        im = im.crop(((w - S) // 2, top, (w - S) // 2 + S, top + S))

        grad = Image.new("L", (1, S))
        for y in range(S):
            t = max(0.0, (y - S * 0.44) / (S * 0.56))
            grad.putpixel((0, y), int(255 * min(1.0, t ** 1.3)))
        im = Image.composite(Image.new("RGB", (S, S), (0, 0, 0)), im, grad.resize((S, S)))

        d = ImageDraw.Draw(im)
        d.text((PAD, 52), "E M P I R E   O F   T I M E", font=fnt(26), fill=(255, 255, 255))

        f_role, LH = fnt(28), 40
        lines = textwrap.wrap(persona, 52)
        if len(lines) > 3:
            lines = lines[:3]
            lines[2] = lines[2].rstrip(" ,.") + " …"
        body_bottom = S - FOOT - 26          # 页脚之上留一行气
        y = body_bottom - LH * len(lines)
        for ln in lines:
            d.text((PAD, y), ln, font=f_role, fill=(228, 228, 228)); y += LH

        y_age = body_bottom - LH * len(lines) - 44
        if age:
            d.text((PAD, y_age), age, font=fnt(30), fill=(70, 227, 177))

        nm, fn = name.upper(), fnt(62)
        while d.textlength(nm, font=fn) > S - PAD * 2 and fn.size > 34:
            fn = fnt(fn.size - 4)
        d.text((PAD, y_age - 70), nm, font=fn, fill=(255, 255, 255))
        d.text((PAD, S - FOOT), "cssstudio.app", font=fnt(24), fill=(150, 150, 150))

        im.save(os.path.join(BASE, "cards", tag + ".jpg"), quality=92)

    print("做了 %d 张角色卡 -> docs/timeempire-social/cards/" % len(rows))

if __name__ == "__main__":
    main()
