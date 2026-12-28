#!/usr/bin/env node
/* W2553 — 「哪些媒体还没登记版本」的判据回归。不碰数据库、不花积分。
 *   npx tsc && node scripts/test-version-sweep.mjs
 * 从编译产物里抽真函数来跑, 不另抄一份。 */
import fs from "node:fs";

const js = fs.readFileSync(new URL("../dist/index.js", import.meta.url), "utf8");
const grab = (name) => {
  const m = js.match(new RegExp(`^function ${name}\\([\\s\\S]*?^}`, "m"));
  if (!m) { console.log(`FAIL 抽不到 ${name}`); process.exit(1); }
  return m[0];
};
const f = new Function(`const MANUAL_ONLY_MARK="[manual-only]";
${["takeDedupeKey", "isOwnMediaUrl", "missingVersionCandidates"].map(grab).join("\n")}
return missingVersionCandidates;`)();

const u = (n) => `https://cdn.cssstudio.app/artifacts/audio/aud-${n}.mp3`;
const v = (n) => `https://cdn.cssstudio.app/artifacts/mv/${n}.mp4`;
const base = { tracks: [], assets: [], preview: null, cover: null, versions: [] };
const track = (o) => ({ lang: "zh", audio_url: null, duration_secs: null, alt_audio_url: null, alt_duration_secs: null, subtitle_url: null, ...o });
const show = (l) => l.map((x) => `${x.kind}:${x.url.split("/").pop().split(".")[0]}:${x.lang || "-"}:${x.label || "-"}${x.note ? ":manual" : ""}`).join(" ");

const cases = [
  ["新单曲, 无语言轨 → ♪1 ♪2",
    { ...base, preview: u("a"), assets: [{ asset_type: "audio_track_1", url: u("a") }, { asset_type: "audio_track_2", url: u("b") }] },
    "audio:aud-a:-:♪1 audio:aud-b:-:♪2"],
  ["有语言轨 → 带语言; ♪2 照登",
    { ...base, tracks: [track({ audio_url: u("a") })], preview: u("a"), assets: [{ asset_type: "audio_track_2", url: u("b") }] },
    "audio:aud-a:zh:- audio:aud-b:-:-"],
  ["换下来的旧主音频 → 只供手动选",
    { ...base, tracks: [track({ audio_url: u("new") })], preview: u("old") },
    "audio:aud-new:zh:- audio:aud-old:-:-:manual"],
  ["已登记(哪怕挂在别的语言下 / 带签名) → 不重复",
    { ...base, preview: u("a") + "?sig=1", versions: [{ kind: "audio", url: u("a") }] }, ""],
  ["占位地址 / base64 / 厂商临时地址 → 不登记",
    { ...base, preview: "//welcome/en.v2/base.mp3", assets: [{ asset_type: "audio_track_1", url: "https://tempfile.aiquickdraw.com/x.mp3" }, { asset_type: "audio_track_2", url: "data:audio/mpeg;base64,AAA" }], cover: "data:image/png;base64,AA" }, ""],
  ["真视频 + 幻灯 → 两条, 同一地址只登一次",
    { ...base, assets: [{ asset_type: "real_video_mv", url: v("vid-1") }, { asset_type: "canonical_mv", url: v("canon-1") }, { asset_type: "final_mv", url: v("vid-1") }] },
    "video:vid-1:-:Real video video:canon-1:-:Slideshow"],
  ["封面: 没有才补",
    { ...base, cover: "/artifacts/covers/cov-1.webp" }, "cover:cov-1:-:-"],
  ["封面: 已有就不插(会让 ♪2 配错画面)",
    { ...base, cover: "/artifacts/covers/cov-2.webp", versions: [{ kind: "cover", url: "x" }] }, ""],
];
let bad = 0;
for (const [name, input, want] of cases) {
  const got = show(f(input));
  if (got !== want) { bad += 1; console.log(`FAIL ${name}\n  想要 ${want || "(空)"}\n  得到 ${got || "(空)"}`); }
  else console.log(`ok   ${name}`);
}
console.log(`清单 ${cases.length} 项, 失败 ${bad}`);
process.exit(bad ? 1 : 0);
