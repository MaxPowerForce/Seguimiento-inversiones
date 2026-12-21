// Worker: atiende /api/asset y deja que Cloudflare sirva el resto como archivos estáticos.
import { onRequestGet } from "./asset.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/asset" && request.method === "GET") return onRequestGet({ request });
    return env.ASSETS.fetch(request);
  },
};
