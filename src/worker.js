import { onRequestGet, allowedQuery } from "./asset.js";
import { accessConfig, verifyAccess } from "./auth.js";

const publicFiles = new Set([
  "/", "/index.html", "/app.js", "/style.css", "/manifest.json", "/sw.js",
  "/vendor/lightweight-charts.standalone.production.js",
  "/icons/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png",
]);
function secure(response) {
  const h = new Headers(response.headers);
  h.set("Cache-Control", "private, no-store");
  h.set("Vary", "Cookie, Cf-Access-Jwt-Assertion");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "no-referrer");
  h.set("X-Frame-Options", "DENY");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  h.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.frankfurter.dev; img-src 'self' data:; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: h });
}
const fail = (status, error) => secure(Response.json({ error }, { status }));

export default {
  async fetch(request, env) {
    // Siempre antes del acceso a archivos y al proxy. No existe bypass de desarrollo.
    if (!accessConfig(env)) return fail(503, "Acceso privado sin configurar");
    if (!await verifyAccess(request.headers.get("Cf-Access-Jwt-Assertion"), env))
      return fail(403, "Acceso denegado");
    const url = new URL(request.url);
    if (url.pathname === "/api/asset") {
      if (request.method !== "GET") return fail(405, "Método no permitido");
      if (!allowedQuery(url.searchParams)) return fail(400, "Consulta no permitida");
      if (!env.API_LIMITER) return fail(503, "Límite de uso sin configurar");
      try {
        const weight = url.searchParams.get("type") === "fund" ? 12 : 2;
        const { success } = await env.API_LIMITER.limit({ key: "owner-api", delta: weight });
        if (!success) return fail(429, "Demasiadas consultas. Espera un minuto.");
      } catch { return fail(503, "Límite de uso no disponible"); }
      return secure(await onRequestGet({ request }));
    }
    if (!["GET", "HEAD"].includes(request.method)) return fail(405, "Método no permitido");
    if (!publicFiles.has(url.pathname)) return fail(404, "Archivo no encontrado");
    return secure(await env.ASSETS.fetch(request));
  },
};
