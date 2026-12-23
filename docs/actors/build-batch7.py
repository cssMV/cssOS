#!/usr/bin/env python3
"""把 batch7-*.psv 合成 batch7-candidates.json / .md, 并做结构与查重检查。
用法: python3 build-batch7.py [现有演员名册.json]   名册 = GET /api/actors 各页 actors 合并成的数组"""
import collections, json, os, re, sys, unicodedata
D = os.path.dirname(os.path.abspath(__file__))
ASK = {"yuanshi-tianzun", "taishang-laojun", "tongtian-jiaozhu", "jiutian-xuannv", "fahai", "hong-xiuquan"}
rows, hd = [], None
for f in ("china", "china2", "world"):
    for l in open(f"{D}/batch7-{f}.psv", encoding="utf-8"):
        l = l.rstrip("\n")
        if not l or l[0] == "#":
            continue
        p = l.split("|")
        if l[0] == "@":
            assert len(p) == 3, l
            hd = (p[0][1:], p[1], p[2])
            continue
        assert len(p) == 5 and p[3] in ("m", "f", "mv", "fv"), l
        rows.append(dict(
            actor_id="act-ext-" + p[0], name_zh=p[1],
            name_en=p[2] or " ".join(w.capitalize() for w in p[0].split("-")),
            gender="male" if p[3][0] == "m" else "female", villain=p[3].endswith("v"),
            civilization=hd[0], source=hd[1], kind=hd[2], basis_zh=p[4],
            needs_jing_decision=p[0] in ASK or hd[0] == "印度教神话"))
for k in ("actor_id", "name_zh", "name_en"):
    d = [x for x, c in collections.Counter(r[k] for r in rows).items() if c > 1]
    print("批内重复", k, d)
if len(sys.argv) > 1:
    n = lambda s: re.sub(r"[^a-z]", "", unicodedata.normalize("NFD", (s or "").lower()))
    R = json.load(open(sys.argv[1], encoding="utf-8"))
    have = [{a["actor_id"] for a in R}, {n(a["name_en"]) for a in R}, {a["name_zh"] for a in R}]
    print("与名册重复", [(r["actor_id"], r["name_zh"]) for r in rows
          if r["actor_id"] in have[0] or n(r["name_en"]) in have[1] or r["name_zh"] in have[2]])
    print("名册里没有的文明标签", {r["civilization"] for r in rows} - {a["civilization"] for a in R})
json.dump(rows, open(f"{D}/batch7-candidates.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
g = collections.OrderedDict()
for r in rows:
    g.setdefault((r["civilization"], r["source"]), []).append(r)
ask = sum(r["needs_jing_decision"] for r in rows)
o = [f"# 第七批演员候选名单({len(rows)} 位)", "",
     "只是名单:未生成封面,未写资料卡,未入库。依据一栏凭已有知识撰写,没有逐条对照原书;写资料卡后仍要通读核对。", "",
     f"标 ⚠ 的 {ask} 位涉及宗教人物或宗教史诗,要 Jing 先定做不做。标「反派」的只用于定价和选角。", ""]
for (c, s), v in g.items():
    o += [f"## {c} · {s}({len(v)})", "", "| 人物 | 英文名 | 性别 | 依据 |", "|---|---|---|---|"]
    o += [f"| {'⚠ ' if r['needs_jing_decision'] else ''}{r['name_zh']} | {r['name_en']} | {'男' if r['gender']=='male' else '女'}{' · 反派' if r['villain'] else ''} | {r['basis_zh']} |" for r in v] + [""]
open(f"{D}/batch7-candidates.md", "w", encoding="utf-8").write("\n".join(o))
print("总数", len(rows), "待定", ask, "反派", sum(r["villain"] for r in rows))
print(collections.Counter(r["civilization"] for r in rows).most_common())
print("108 将(不含已收)", sum("一百单八将" in r["source"] for r in rows))
