# 《时间帝国》社媒素材 —— 21 位数字演员

**这里是对外发帖文案与图片的唯一真源。发帖一律从这里逐字复制,不凭记忆打。**
(W2513 在 Truth Social 上凭记忆打过一条 Margot,当场打错;Truth 的编辑是付费功能,
只能删掉重发 —— 一次就够了。)

| 文件 | 是什么 |
|---|---|
| `posts.json` | 发帖文案。22 条正文(`_lead` 首楼 + 21 位角色)+ 1 条 `_correction`。每条有 `long` / `short` 两版 |
| `cards/*.jpg` | 21 张 1080×1080 角色卡,文件名 = `posts.json` 里的 `tag` |
| `cast-sheet.jpg` | 1800×1800 全阵容拼图,首楼配图 |
| `correction-4up.jpg` | 四宫格,更正帖配图(Ethan / Clara / xÈth / Daniel) |
| `cast.txt` | 卡片数据源 `actor_id\|name\|age\|persona\|cover_url` |
| `covers/` | **不入库**(约 36MB,`.gitignore`)。缺了会按 `cast.txt` 的 URL 自动下载 |

## 重出卡片

```
python3 scripts/timeempire-social-cards.py
```

读 `cast.txt`,写 `cards/`。**改年龄或简介时先改库(`digital_actors`),
再把 `scripts/seed-timeempire-cast.sql` 和这里的 `cast.txt` 一起同步** ——
三处任何一处漏掉,下次重跑就会把改动顶回去。

## 已发布的六条串帖(W2513 · 2026-12-13)

每条 = 1 首楼(配 `cast-sheet.jpg`)+ 21 楼(每楼一位角色 + 对应角色卡)。

| 平台 | 账号 | 首楼 |
|---|---|---|
| X | @CSSStudioApp | `https://x.com/CSSStudioApp/status/2132305910957826250` |
| Threads | @cssstudio.app | `https://www.threads.com/@cssstudio.app/post/Dg6cPqcEVs6` |
| Truth Social | @JingDu | `https://truthsocial.com/@JingDu/posts/117782524891078057` |
| LinkedIn | CSS Studio | `https://www.linkedin.com/feed/update/urn:li:activity:7538087256000053248/` |
| BlueSky | @cssstudio.bsky.social | `https://bsky.app/profile/cssstudio.bsky.social/post/3n4me5paqnk2b` |
| Facebook | Yi Du(个人线 · Public) | `permalink.php?story_fbid=…&id=61582386191583` |

**对外链接一律带 `?cssADS=<来源>`,绝不发裸 URL。**

## 发帖时踩过的坑(别再踩)

- **贴图走剪贴板**,五个平台都适用(`file_upload` 在 X 被封):
  `osascript -e 'set the clipboard to ""'` 清空 → `set the clipboard to (read (POSIX file "…") as JPEG picture)` → `cmd+v`。
- **换行一律 `shift+Enter`。** 裸 Enter 在 Threads 和 Facebook 评论框会直接把半截内容送出去。
- **LinkedIn 核对看帖子的评论计数**,别跟评论区的分段懒加载死磕(Most relevant / Most recent
  各只显示一段,反复点 load-more 会卡死)。
- **付费推广弹窗一律 Maybe Later。**
- **刷新前别下结论。** X 上个人页缓存让我误判过一次「帖子没发出去」,差点重发。
