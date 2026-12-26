// Validación del token de Cloudflare Access. La configuración ausente deniega acceso.
const enc = new TextEncoder();
let keyCache;
let keyRequest;

function decodePart(part) {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw new Error("JWT inválido");
  const raw = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
function decodeJson(part) {
  return JSON.parse(new TextDecoder().decode(decodePart(part)));
}
export function accessConfig(env) {
  const issuer = (env.ACCESS_TEAM_DOMAIN || "").replace(/\/$/, "");
  const audience = env.ACCESS_AUD || "";
  const email = (env.OWNER_EMAIL || "").trim().toLowerCase();
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) ||
      !/^[a-f0-9]{64}$/i.test(audience) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { issuer, audience, email };
}
async function keys(issuer) {
  if (keyCache && keyCache.issuer === issuer && Date.now() < keyCache.expires) return keyCache.keys;
  if (keyRequest && keyRequest.issuer === issuer) return keyRequest.promise;
  const promise = (async () => {
    const r = await fetch(issuer + "/cdn-cgi/access/certs", { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error("No se pudieron obtener las claves");
    const j = await r.json();
    if (!Array.isArray(j.keys)) throw new Error("Claves inválidas");
    keyCache = { issuer, keys: j.keys, expires: Date.now() + 300000 };
    return j.keys;
  })();
  keyRequest = { issuer, promise };
  try { return await promise; } finally { if (keyRequest?.promise === promise) keyRequest = null; }
}
export async function verifyAccess(token, env, getKeys = keys, now = Date.now()) {
  const config = accessConfig(env);
  if (!config || !token || token.length > 12000) return false;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const header = decodeJson(parts[0]), payload = decodeJson(parts[1]);
    const t = Math.floor(now / 1000);
    if (header.alg !== "RS256" || typeof header.kid !== "string" ||
        payload.iss !== config.issuer || ![payload.aud].flat().includes(config.audience) ||
        !Number.isFinite(payload.exp) || payload.exp <= t ||
        (payload.nbf !== undefined && (!Number.isFinite(payload.nbf) || payload.nbf > t)) ||
        typeof payload.email !== "string" || payload.email.toLowerCase() !== config.email) return false;
    const jwk = (await getKeys(config.issuer)).find((k) =>
      k.kid === header.kid && k.kty === "RSA" && (!k.use || k.use === "sig") && (!k.alg || k.alg === "RS256"));
    if (!jwk) return false;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decodePart(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  } catch { return false; }
}
