// Plain status checks of the live site, signed out.
const S = "https://cssstudio.app", ua = { "user-agent": "Mozilla/5.0 (compatible; site-check)" };
const R = {};
for (const u of ["/", "/api/me", "/api/iap/products", "/api/works/market?limit=1000", "/api/works/flagships", "/api/person-mv/feed", "/sitemap.xml", "/app.iap-native.js?v=20270101-iap-settle", "/privacy.html", "/terms.html", "/api/works/mine", "/api/admin/takedowns", "/api/works/508e4d1a-30ce-434e-bc66-381ca4e1c9b6"]) {
  const t = Date.now(), r = await fetch(S + u, { headers: ua, redirect: "manual" }), b = await r.text(); let n;
  try { n = JSON.parse(b).data?.works?.length; } catch {}
  R[u] = [r.status, b.length, Date.now() - t, ...(n === undefined ? [] : ["works " + n])];
}
for (const u of ["/api/iap/apple/notifications"]) { const r = await fetch(S + u, { method: "POST", headers: { ...ua, "content-type": "application/json" }, body: "{}" }); R["POST " + u] = [r.status, (await r.text()).slice(0, 80)]; }
const h = await fetch("https://cdn.cssstudio.app/artifacts/mv/vid-4a365deb86d62876931ba68f.mp4", { headers: { range: "bytes=0-1023" } }); R.video = [h.status, h.headers.get("content-type")];
console.log("RESULT " + JSON.stringify(R));
