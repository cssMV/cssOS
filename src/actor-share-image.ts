/* 演员分享图(/a/:id 的 og:image)。原封面常超过 2.6MB, Truth Social 不显示;
 * scripts/actor-share-images.py 给每张封面另存一张几百 KB 的 JPEG, 这里只负责找到它。
 * 没有分享图 → 返回 null, 调用方用原封面。撤回: 调用处去掉这个函数即可, 原封面从未改动。
 * 命名规则与脚本的 share_name() 必须一致: share-<sha1(封面地址) 前 24 位>.jpg */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DIR = "/srv/cssos/artifacts/mv-fallback";
const BASE = "https://cssstudio.app/artifacts/mv-fallback/";

export function actorShareImageName(coverUrl: string): string {
  return `share-${crypto.createHash("sha1").update(coverUrl).digest("hex").slice(0, 24)}.jpg`;
}

export function actorShareImageUrl(coverUrl: unknown, dir = DIR): string | null {
  const url = String(coverUrl || "").trim();
  if (!url) return null;
  const name = actorShareImageName(url);
  return fs.existsSync(path.join(dir, name)) ? BASE + name : null;
}
