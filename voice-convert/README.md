# Singing voice conversion (`cssos-svc`)

Changes who sings a finished song; melody, rhythm and words stay the same.
Model: SoulX-Singer-SVC (Apache-2.0), CPU. Runs on `cssos-atelier`, port 7899, internal network only.

```
POST /convert  {"song_url": "...", "ref_url": "...", "clip_start": 56, "clip_end": 80}
GET  /jobs/<job>
```

- `ref_url` is the voice to use. Only use voices we have the right to use, never a real singer's.
- `ref_start` / `ref_end` (3–30 s) are optional; without them the fullest 18 s of singing is used.
- `shift` is in semitones and also moves the accompaniment; without it the median pitches are matched.
- One song at a time. Jobs are kept on disk and run again after a reboot.
- Results are uploaded under content-hash names. Nothing is written to the database.
- Speed: about 9 s of work per second of singing. Convert a short clip first.

Install: copy this folder to `/srv/svc`, run `install.sh`, copy the unit to `/etc/systemd/system/`, then
`systemctl enable --now cssos-svc`.
