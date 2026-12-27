import { onRequestGet } from "./asset.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/asset") {
      if (request.method !== "GET") return new Response("Método no permitido", { status: 405 });
      return onRequestGet({ request });
    }
    if (url.pathname.startsWith("/api/")) return new Response("No encontrado", { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
