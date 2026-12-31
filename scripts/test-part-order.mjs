/* W2583 — every multi-part work plays part 1 → 2 → 3, and each part plays all its versions before the next.
 * Loads the real functions. CALIBRATE=1 loads the previous version, which must fail. */
import fs from "node:fs";
import { execSync } from "node:child_process";
const read = (f) => process.env.CALIBRATE
  ? execSync(`git show ea4953f8:public/${f}`).toString()
  : fs.readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");
let bad = 0;
const ok = (name, got, want) => { const p = String(got) === String(want); if (!p) bad++; console.log(`${p ? "✅" : "❌"} ${name}${p ? "" : `\n     got  ${got}\n     want ${want}`}`); };
const between = (s, a, b) => { const i = s.indexOf(a); return i < 0 ? "" : s.slice(i, s.indexOf(b, i)); };

const mc = read("app.market-commerce.js");
const src = between(mc, "function getStructuredWorkNodeIdModule", "function resolveStructuredPlaybackRequestModule")
  + between(mc, "function normalizeStructuredPlanForDisplay", "function resolveRenderableWorkChildren")
  + between(mc, "function resolveRenderableWorkChildren", "\n}\n") + "\n}\n";
const g = {}; g.globalThis = g;
const flatten = new Function("globalThis", `
  const normalizeWorkTypeClient = (v) => ["triptych", "opera"].includes(String(v || "").toLowerCase()) ? String(v).toLowerCase() : "single";
  const loginCopy = (s) => s, resolveWorkLyricsTextForDisplay = () => "a\\nb\\nc";
  ${src}; return flattenStructuredPlaybackLeavesModule;`)(g);
const ids = (w) => flatten(w).map((x) => x.id).join(" ");
const song = (id, n, o = {}) => ({ id, sequence_index: n, structure_role: "triptych", work_type: "triptych", audio_track_1_url: `${id}-1`, audio_track_2_url: `${id}-2`, updated_at: `2026-12-3${n}`, ...o });

ok("trilogy: each part once, 1 → 2 → 3",
  ids({ id: "root", work_type: "triptych", structure_role: "triptych", audio_track_1_url: "r", children: [song("p1", 1), song("p2", 2), song("p3", 3)] }), "p1 p2 p3");
ok("trilogy delivered in the wrong order",
  ids({ id: "root", work_type: "triptych", children: [song("p3", 3, { work_type: "single" }), song("p1", 1), song("p2", 2)] }), "p1 p2 p3");
const scene = (id, n, kids = [], o = {}) => ({ id, sequence_index: n, structure_role: "scene", work_type: "opera", audio_track_1_url: `${id}-1`, updated_at: `2026-12-1${n}`, children: kids, ...o });
const row2 = (id, n) => ({ id, sequence_index: n, structure_role: "opera", work_type: "opera", audio_track_1_url: `${id}-x` });
ok("opera: act 1 before act 2, a scene before its separate ♪2 row, replaced ♪2 rows left out",
  ids({ id: "op", work_type: "opera", structure_role: "opera", children: [
    { id: "a2", sequence_index: 2, structure_role: "act", work_type: "opera", children: [scene("s3", 3)] },
    { id: "a1", sequence_index: 1, structure_role: "act", work_type: "opera", children: [
      scene("s2", 2, [row2("old2", 2)], { audio_track_2_url: "s2-2" }), scene("s1", 1, [row2("s1b", 1)])] }] }), "s1 s1b s2 s3");
ok("a long single audio is not cut into three pretend parts", ids({ id: "solo", work_type: "triptych", audio_track_1_url: "x" }), "solo");

/* Two queues share the end of a song: simulate a whole trilogy with the real hand-over rule. */
const stays = between(read("app.playlists.js"), "staysInWork(workId) {", "\n    },\n");
function play(versions, { mode = "loop_all", listOrder = null } = {}) {
  const items = (listOrder || versions.map((_, i) => i)).map((i) => ({ id: `p${i + 1}`, root_work_id: "root", n: versions[i] }));
  const state = { lists: { L: { items } }, active: "L", index: 0, take: 1, mode };
  let now = "p1", take = 1; const log = ["p1♪1"];
  const h = { cssosPlaybackAuthority: { currentWorkId: () => now }, cssosRootWorkId: (x) => x };
  h.globalThis = h;
  if (stays) h.cssosPlaylists = new Function("state", "takeCount", `return { ${stays}\n } }`)(state, (it) => it.n);
  new Function("globalThis", between(mc, "globalThis.structuredQueueOwnsCurrentWorkModule = function", "async function advanceStructured"))(h);
  const q = { index: 0, items: versions.map((_, i) => ({ id: `p${i + 1}` })) };
  for (let k = 0; k < 30; k++) {
    if (h.structuredQueueOwnsCurrentWorkModule(q)) {            // structured queue takes the turn
      if (!q.items[q.index + 1]) break;
      q.index += 1; now = q.items[q.index].id; take = 1;
      state.index = items.findIndex((i) => i.id === now); state.take = 1;
    } else if (state.take < items[state.index].n) take = state.take += 1;
    else { if (!items[state.index + 1]) break; state.index += 1; state.take = take = 1; now = items[state.index].id; }
    log.push(`${now}♪${take}`);
  }
  return log.join(" ");
}
ok("3 parts × 2 versions", play([2, 2, 2]), "p1♪1 p1♪2 p2♪1 p2♪2 p3♪1 p3♪2");
ok("uneven versions (3, 1, 2)", play([3, 1, 2]), "p1♪1 p1♪2 p1♪3 p2♪1 p3♪1 p3♪2");
ok("shuffle still keeps a trilogy together", play([2, 2, 2], { mode: "shuffle" }), "p1♪1 p1♪2 p2♪1 p2♪2 p3♪1 p3♪2");
console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
