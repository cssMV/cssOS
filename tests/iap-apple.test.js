// What counts as "signed by Apple". Run after `npm run build`. Needs the openssl command.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { readAppleJws } = require("../dist/iap-apple.js");

function makeChain({ leafMarker = true, midMarker = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apple-chain-"));
  const run = (...a) => execFileSync("openssl", a, { cwd: dir, stdio: "pipe" });
  const key = (n) => run("ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", `${n}.key`);
  ["root", "mid", "leaf"].forEach(key);
  fs.writeFileSync(path.join(dir, "mid.ext"), `basicConstraints=critical,CA:TRUE\n${midMarker ? "1.2.840.113635.100.6.2.1=DER:0500\n" : ""}`);
  fs.writeFileSync(path.join(dir, "leaf.ext"), `basicConstraints=critical,CA:FALSE\n${leafMarker ? "1.2.840.113635.100.6.11.1=DER:0500\n" : ""}`);
  run("req", "-x509", "-new", "-key", "root.key", "-subj", "/CN=Root", "-days", "30", "-out", "root.pem");
  for (const [n, ca] of [["mid", "root"], ["leaf", "mid"]]) {
    run("req", "-new", "-key", `${n}.key`, "-subj", `/CN=${n}`, "-out", `${n}.csr`);
    run("x509", "-req", "-in", `${n}.csr`, "-CA", `${ca}.pem`, "-CAkey", `${ca}.key`, "-CAcreateserial", "-days", "20", "-extfile", `${n}.ext`, "-out", `${n}.pem`);
  }
  const certs = ["leaf", "mid", "root"].map((n) => new crypto.X509Certificate(fs.readFileSync(path.join(dir, `${n}.pem`))));
  const leafKey = fs.readFileSync(path.join(dir, "leaf.key"));
  fs.rmSync(dir, { recursive: true });
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return {
    root: certs[2].fingerprint256.replace(/:/g, ""),
    sign(payload, { alg = "ES256", key: k = leafKey, x5c = certs.map((c) => c.raw.toString("base64")) } = {}) {
      const text = `${b64({ alg, x5c })}.${b64({ signedDate: Date.now(), ...payload })}`;
      return `${text}.${crypto.sign("sha256", Buffer.from(text), { key: k, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
    },
  };
}
module.exports = { makeChain };

if (require.main === module || process.env.NODE_TEST_CONTEXT) {
  const good = makeChain();
  const refuses = (jws, why, root = good.root) => assert.throws(() => readAppleJws(jws, root), why);

  test("accepts a payload signed through the trusted root", () => {
    assert.equal(readAppleJws(good.sign({ productId: "x" }), good.root).productId, "x");
  });
  test("refuses any root but Apple's by default", () => {
    assert.throws(() => readAppleJws(good.sign({})), /untrusted_root/);
  });
  test("refuses an edited payload", () => {
    const [h, , s] = good.sign({ productId: "starter" }).split(".");
    refuses(`${h}.${Buffer.from(JSON.stringify({ productId: "studio" })).toString("base64url")}.${s}`, /bad_signature/);
  });
  test("refuses another key behind the same certificates", () => {
    const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    refuses(good.sign({}, { key: privateKey }), /bad_signature/);
  });
  test("refuses a leaf from another issuer under the real root", () => {
    const other = makeChain();
    const mine = JSON.parse(Buffer.from(other.sign({}).split(".")[0], "base64url")).x5c;
    const real = JSON.parse(Buffer.from(good.sign({}).split(".")[0], "base64url")).x5c;
    refuses(other.sign({}, { x5c: [mine[0], real[1], real[2]] }), /bad_chain/);
    refuses(other.sign({}, { x5c: [mine[0], mine[1], real[2]] }), /bad_chain/);
  });
  test("refuses certificates Apple issued for something else", () => {
    for (const c of [makeChain({ leafMarker: false }), makeChain({ midMarker: false })]) refuses(c.sign({}), /wrong_certificate/, c.root);
  });
  test("judges certificates at the time of signing", () => {
    refuses(good.sign({ signedDate: Date.now() + 400 * 864e5 }), /certificate_expired/);
  });
  test("refuses text that is not a signed payload", () => {
    for (const x of ["", "a.b", "a.b.c.d", good.sign({}, { alg: "none" }), good.sign({}, { x5c: [] })]) assert.throws(() => readAppleJws(x, good.root));
  });
}
