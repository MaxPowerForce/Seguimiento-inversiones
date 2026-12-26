import test from "node:test";
import assert from "node:assert/strict";
import { accessConfig, verifyAccess } from "../src/auth.js";
import worker from "../src/worker.js";
import { allowedQuery, validIsin, parseFtRows } from "../src/asset.js";

const env = { ACCESS_TEAM_DOMAIN: "https://example.cloudflareaccess.com", ACCESS_AUD: "a".repeat(64), OWNER_EMAIL: "owner@example.com" };
const encode = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
const keyPair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...await crypto.subtle.exportKey("jwk", keyPair.publicKey), kid: "test", alg: "RS256", use: "sig" };
async function token(overrides = {}, header = {}) {
  const h = encode({ alg: "RS256", kid: "test", ...header });
  const p = encode({ iss: env.ACCESS_TEAM_DOMAIN, aud: [env.ACCESS_AUD], email: env.OWNER_EMAIL,
    exp: Math.floor(Date.now() / 1000) + 60, ...overrides });
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keyPair.privateKey, new TextEncoder().encode(h + "." + p));
  return h + "." + p + "." + Buffer.from(sig).toString("base64url");
}
const keys = async () => [jwk];
test("Access exige configuración completa y token firmado del propietario", async () => {
  assert.equal(accessConfig({}), null);
  assert.equal(await verifyAccess(await token(), env, keys), true);
  for (const claims of [{ email: "other@example.com" }, { aud: "wrong" }, { iss: "https://evil.example" },
    { exp: 1 }, { nbf: Math.floor(Date.now() / 1000) + 3600 }]) {
    assert.equal(await verifyAccess(await token(claims), env, keys), false);
  }
  assert.equal(await verifyAccess(await token({}, { alg: "none" }), env, keys), false);
  const parts = (await token()).split(".");
  parts[1] = encode({ email: env.OWNER_EMAIL, iss: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD, exp: 9999999999 });
  assert.equal(await verifyAccess(parts.join("."), env, keys), false);
  assert.equal(await verifyAccess(await token(), env, async () => { throw Error(); }), false);
});
test("archivos y API se deniegan sin configurar o autenticar", async () => {
  for (const path of ["/", "/app.js", "/api/asset?type=fund", "/src/auth.js"]) {
    assert.equal((await worker.fetch(new Request("https://example.com" + path), {})).status, 503);
    assert.equal((await worker.fetch(new Request("https://example.com" + path), env)).status, 403);
  }
});
test("proxy restringido al catálogo y ventanas admitidas", () => {
  const allowed = (s) => allowedQuery(new URLSearchParams(s));
  assert.equal(validIsin("IE000ZYRH0Q7"), true);
  assert.equal(validIsin("IE000ZYRH0Q8"), false);
  assert.equal(allowed("type=fund&isin=IE000ZYRH0Q7&last=6"), true);
  assert.equal(allowed("type=fund&isin=IE000ZYRH0Q8"), false);
  assert.equal(allowed("type=yahoo&symbol=%5EGSPC&range=1y&interval=1d"), true);
  assert.equal(allowed("type=yahoo&symbol=OTHER&range=1y&interval=1d"), false);
  assert.equal(allowed("type=kticker&pairs=EURUSD,XBTUSD"), true);
  assert.equal(allowed("type=kticker&pairs=EURUSD&pairs=XBTUSD"), false);
  assert.equal(allowed("type=kohlc&pair=XBTUSD&interval=5&span=86400"), true);
});
test("FT ignora filas sin fechas o valores", () => {
  assert.equal(parseFtRows("<tr><td>invalid</td><td>n/a</td></tr>").length, 0);
  assert.equal(parseFtRows("<tr><td>Jan 02, 2025</td><td>12.5</td></tr>")[0].c, 12.5);
});
