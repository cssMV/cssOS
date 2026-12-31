# cssOS singing voice conversion (SoulX-Singer SVC, CPU). Internal only, port 7899.
# POST /convert {song_url, ref_url, ref_start?, ref_end?, shift?, clip_start?, clip_end?, steps?} -> {ok, job}
# GET  /jobs/<job>  -> {state: queued|running|done|failed, mp3_url, vocal_url, shift, pitch_ok_pct, secs, log}
# One song at a time. Jobs live on disk, so a job interrupted by a reboot is run again.
# Results get content-hash names: an existing song is never overwritten. Nothing is written to the database.
import os, re, json, time, uuid, glob, hashlib, shutil, subprocess, threading, urllib.request
from urllib.parse import urlparse
from typing import Optional
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

BASE = "/srv/svc"; JOBS = BASE + "/jobs"; WORK = BASE + "/work"
HOSTS = {"cdn.cssstudio.app", "cssstudio.app"}
os.makedirs(JOBS, exist_ok=True); os.makedirs(WORK, exist_ok=True)
app = FastAPI(); wake = threading.Event(); lock = threading.Lock()

class Req(BaseModel):
    song_url: str
    ref_url: str                       # must be a voice we have the right to use
    ref_start: Optional[float] = Field(None, ge=0)
    ref_end: Optional[float] = Field(None, ge=0)
    shift: Optional[int] = Field(None, ge=-24, le=24)
    clip_start: Optional[float] = Field(None, ge=0)
    clip_end: Optional[float] = Field(None, ge=0)
    steps: int = Field(32, ge=4, le=64)

def p(j): return f"{JOBS}/{j}.json"
def load(j):
    with open(p(j)) as f: return json.load(f)
def save(d):
    with lock:
        with open(p(d["job"]) + ".tmp", "w") as f: json.dump(d, f)
        os.replace(p(d["job"]) + ".tmp", p(d["job"]))
def tail(j):
    try:
        with open(f"{JOBS}/{j}.log", errors="replace") as f: return re.split(r"[\r\n]+", f.read().strip())[-6:]
    except FileNotFoundError: return []

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
opener = urllib.request.build_opener(NoRedirect)

def fetch(url):
    ext = os.path.splitext(urlparse(url).path)[1].lower()
    f = f"{WORK}/in-{hashlib.sha1(url.encode()).hexdigest()[:24]}{ext if re.fullmatch(r'[.][a-z0-9]{2,4}', ext) else '.bin'}"
    if not os.path.exists(f):
        with opener.open(urllib.request.Request(url, headers={"User-Agent": "cssos-svc/1.0"}), timeout=120) as r, open(f + ".part", "wb") as o: shutil.copyfileobj(r, o)
        os.replace(f + ".part", f)
    return f

def upload(path, prefix):
    import boto3
    from botocore.exceptions import ClientError
    e = os.environ; data = open(path, "rb").read(); key = f"artifacts/audio/{prefix}-{hashlib.sha1(data).hexdigest()[:24]}.mp3"
    s3 = boto3.client("s3", endpoint_url=f"https://{e['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com", aws_access_key_id=e["R2_ACCESS_KEY_ID"], aws_secret_access_key=e["R2_SECRET_ACCESS_KEY"], region_name="auto")
    try: s3.head_object(Bucket=e["R2_BUCKET"], Key=key)
    except ClientError: s3.put_object(Bucket=e["R2_BUCKET"], Key=key, Body=data, ContentType="audio/mpeg")
    return e["R2_PUBLIC_URL"].rstrip("/") + "/" + key

def run(d):
    t = time.time(); d.update(state="running", started=int(t)); save(d); q = d["req"]; out = f"{WORK}/out-{d['job']}"
    try:
        song, ref = fetch(q["song_url"]), fetch(q["ref_url"])
        cmd = ["nice", BASE + "/ve/bin/python", BASE + "/convert.py", song, ref,
               "auto" if q["ref_start"] is None else str(q["ref_start"]), str(q["ref_end"] or 0),
               "auto" if q["shift"] is None else str(q["shift"]), out]
        if q["clip_end"] is not None: cmd += [str(q["clip_start"] or 0), str(q["clip_end"])]
        else: cmd += ["0", "36000"]
        cmd.append(str(q["steps"]))
        with open(f"{JOBS}/{d['job']}.log", "w") as lf: rc = subprocess.run(cmd, stdout=lf, stderr=subprocess.STDOUT, timeout=4 * 3600).returncode
        if rc: raise RuntimeError(f"convert exit {rc}")
        txt = open(f"{JOBS}/{d['job']}.log", errors="replace").read()
        subprocess.check_call(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", out + "-vox.wav", "-b:a", "192k", out + "-vox.mp3"])
        m = re.search(r"RESULT shift=(-?\d+)", txt); k = re.search(r"within 0\.5: (\d+)%", txt)
        d.update(state="done", mp3_url=upload(out + ".mp3", "aud"), vocal_url=upload(out + "-vox.mp3", "voc"), shift=int(m[1]) if m else None, pitch_ok_pct=int(k[1]) if k else None)
    except Exception as ex: d.update(state="failed", error=str(ex)[:300])
    d["secs"] = round(time.time() - t); save(d)
    for f in glob.glob(out + "*"): os.remove(f)
    for f in glob.glob(WORK + "/in-*"):          # downloaded inputs and their stems, kept 3 days for reuse
        if time.time() - os.path.getmtime(f) > 3 * 86400: os.remove(f)

def pending():
    a = []
    for f in glob.glob(JOBS + "/*.json"):
        with open(f) as h: d = json.load(h)
        if d["state"] in ("queued", "running"): a.append(d)
    return sorted(a, key=lambda d: d["created"])

def loop():
    while True:
        a = pending()
        if a:
            a[0]["tries"] = a[0].get("tries", 0) + 1
            if a[0]["tries"] > 5: a[0].update(state="failed", error="interrupted 5 times"); save(a[0])
            else: run(a[0])
        else: wake.wait(30); wake.clear()

@app.on_event("startup")
def start(): threading.Thread(target=loop, daemon=True).start()

@app.get("/")
@app.get("/health")
def health(): return {"ok": True, "service": "svc", "model": "SoulX-Singer-SVC", "waiting": len(pending())}

@app.post("/convert")
def convert(q: Req):
    for u in (q.song_url, q.ref_url):
        x = urlparse(u)
        if x.scheme != "https" or x.netloc not in HOSTS: raise HTTPException(400, "url must be on cdn.cssstudio.app or cssstudio.app")
    if (q.ref_start is None) != (q.ref_end is None): raise HTTPException(400, "give both ref_start and ref_end, or neither")
    if q.ref_start is not None and not 3 <= q.ref_end - q.ref_start <= 30: raise HTTPException(400, "reference must be 3 to 30 seconds")
    if q.clip_end is not None and q.clip_end - (q.clip_start or 0) < 3: raise HTTPException(400, "clip must be 3 seconds or longer")
    if q.clip_start is not None and q.clip_end is None: raise HTTPException(400, "clip_end missing")
    d = {"job": uuid.uuid4().hex, "state": "queued", "created": time.time(), "req": q.dict()}
    save(d); wake.set(); return {"ok": True, "job": d["job"]}

@app.get("/jobs/{job}")
def job(job: str):
    if not re.fullmatch(r"[0-9a-f]{32}", job) or not os.path.exists(p(job)): raise HTTPException(404, "no such job")
    return {**load(job), "log": tail(job)}

if __name__ == "__main__":
    import uvicorn; uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("SVC_PORT", "7899")))
