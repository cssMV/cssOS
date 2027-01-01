#!/usr/bin/env python3
# 《时间帝国》人物肖像生成器。
# 照平台 generateReferenceLockedCover() 的打法: google/nano-banana + image_urls 参照锁脸。
# 落盘走内容哈希命名(平台铁律), 探测一律用 curl —— urllib 默认 UA 被 CDN 403, 会把活文件误判成没生效。
import json, os, sys, time, hashlib, subprocess, urllib.request

KEY   = os.environ["KIE_API_KEY"]
FLOOR = float(os.environ.get("FLOOR", "2000"))
CFG   = json.load(open(sys.argv[1]))
PROG  = sys.argv[1].replace(".json", "-out.json")
prog  = json.load(open(PROG)) if os.path.exists(PROG) else {}

def api(path, data=None):
    req = urllib.request.Request("https://api.kie.ai/api/v1" + path,
        data=json.dumps(data).encode() if data else None,
        headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=120).read())

def credit():
    d = api("/chat/credit").get("data")
    return float(d if isinstance(d, (int, float)) else (d or {}).get("credits", 0))

def r2(local, tag):
    h = hashlib.sha1()
    with open(local, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""): h.update(b)
    key = "timeempire/plates/%s-%s.png" % (tag, h.hexdigest()[:24])
    subprocess.run(["rclone", "copyto", local, "r2:cssos-artifacts/" + key], check=True)
    url = "https://cdn.cssstudio.app/" + key
    for _ in range(24):
        c = subprocess.run(["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "-A", "media-check/1.0",
                            url + "?cb=%d" % time.time()], capture_output=True, text=True).stdout
        if c == "200":
            subprocess.run(["curl", "-s", "-o", "/dev/null", "-A", "media-check/1.0", url], capture_output=True)
            return url
        time.sleep(5)
    return None

for sh in CFG["shots"]:
    tag = sh["tag"]
    if tag in prog:
        print("[skip]", tag, "已有", flush=True); continue
    b0 = credit()
    if b0 < FLOOR:
        print("[stop] 余额 %.2f 跌破地板 %.0f, 停。" % (b0, FLOOR), flush=True); break
    inp = {"prompt": sh["prompt"]}
    if sh.get("ref"):
        inp["image_urls"] = [sh["ref"]] if isinstance(sh["ref"], str) else sh["ref"]
    t = api("/jobs/createTask", {"model": "google/nano-banana", "input": inp})
    tid = (t.get("data") or {}).get("taskId")
    if not tid:
        print("[fail]", tag, t, flush=True); continue
    url = None
    for _ in range(90):
        time.sleep(5)
        r = (api("/jobs/recordInfo?taskId=" + tid).get("data") or {})
        st = r.get("state")
        if st == "success":
            url = (json.loads(r.get("resultJson") or "{}").get("resultUrls") or [None])[0]; break
        if st in ("fail", "failed"):
            print("[fail]", tag, r.get("failMsg"), flush=True); break
    if not url:
        print("[fail]", tag, "无结果", flush=True); continue
    loc = "/srv/cssos/tmp/%s.png" % tag
    subprocess.run(["curl", "-sL", "-A", "media-check/1.0", "-o", loc, url], check=True)
    pub = r2(loc, tag)
    spent = b0 - credit()
    prog[tag] = {"r2": pub, "spent": round(spent, 2), "taskId": tid}
    json.dump(prog, open(PROG, "w"), ensure_ascii=False, indent=1)
    print("[ok] %-22s %.2f 积分  %s" % (tag, spent, pub), flush=True)
print("\n完成", len(prog), "张")
