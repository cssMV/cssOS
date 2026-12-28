/* W2550 回归: 边生成边播放。
 * 真源级检查(不生成、不花钱)。CALIBRATE=1 读 W2550 之前的提交, 必须失败。 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BASE = "b3342655";
const old = process.env.CALIBRATE === "1";
const read = (p) => old
  ? execFileSync("git", ["show", `${BASE}:${p}`], { encoding: "utf8", maxBuffer: 1 << 26 })
  : readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const panel = read("public/app.mv-pipeline-panel.js");
const solo = read("public/app.solo-player.js");
const pill = read("public/app.mv-language-pill.js");
const single = read("public/app.single-audio-enforcer.js");
const index = read("public/index.html");
const css = read("public/style.mv-pipeline.css");
const body = (name) => {
  const i = panel.indexOf(`function ${name}(`);
  if (i < 0) return "";
  return panel.slice(i, panel.indexOf("\n  }\n", i));
};
const play = body("cinemaPlayCurrent");

const checks = [
  ["播放阶段不再 ReferenceError: w 声明在 try 外面", /let videoUrl = null[^;]*\bw = \{\};\s*try \{/.test(play)],
  ["图片一张一张地进来", body("cinemaLiveAddSlide").length > 0 && panel.split("cinemaLiveAddSlide(").length > 2],
  ["♪1 放完接 ♪2 再回 ♪1", /"ended"/.test(body("cinemaLiveStart"))],
  ["图层不裁切(contain)", /\.cinema-live-img \{[^}]*contain/.test(css)],
  ["新歌出声后背景音乐一直停着", /cssosAudioIntentPaused = true/.test(body("cinemaHoldSound"))],
  ["等音轨存好再交给播放器", /language-tracks/.test(body("cinemaHandOffToPlayer"))],
  ["成片视频没有音轨 → 歌当主角", /_playSrc = _audioUrl \|\| videoUrl/.test(play)],
  ["四个「唯一音源」裁判都认得创作画面",
    [solo, pill, single, index].every((s) => s.includes("__cssosStageSpeaker"))],
];
let bad = 0;
for (const [name, ok] of checks) { console.log(`${ok ? "✅" : "❌"} ${name}`); if (!ok) bad++; }
console.log(`\n清单 ${checks.length} 项, 失败 ${bad}`);
process.exit(bad ? 1 : 0);
