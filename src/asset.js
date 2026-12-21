// Cloudflare Pages Function  ->  GET /api/asset
//   ?type=yahoo&symbol=GC%3DF&range=1y&interval=1d
//   ?type=fund&isin=IE000ZYRH0Q7[&last=10]
// Misma origen que la web, así que no hay problemas de CORS.
// Cadena de fuentes para fondos: Yahoo Finance (búsqueda por ISIN) -> Financial Times (scraping ligero).

const UA = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
};

const json = (obj, ttl = 60, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${ttl}`,
    },
  });

// fetch con caché en el borde de Cloudflare (TTL en segundos)
async function up(url, ttl) {
  const r = await fetch(url, { headers: UA, cf: { cacheTtl: ttl, cacheEverything: true } });
  if (!r.ok) throw new Error(`HTTP ${r.status} desde ${new URL(url).hostname}`);
  return r;
}

const clean = (bars) => {
  const m = new Map();
  for (const b of bars) if (Number.isFinite(b.c) && b.t) m.set(b.t, b);
  return [...m.values()].sort((a, b) => a.t - b.t);
};

/* ---------------- Yahoo Finance ---------------- */
export async function yahooChart(symbol, range, interval, ttl) {
  let lastErr;
  for (const host of ["query1", "query2"]) {
    try {
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false`;
      const j = await (await up(url, ttl)).json();
      const res = j?.chart?.result?.[0];
      if (!res) throw new Error(j?.chart?.error?.description || "Yahoo sin datos");
      const q = res.indicators.quote[0];
      const ts = res.timestamp || [];
      const bars = [];
      for (let i = 0; i < ts.length; i++) {
        const c = q.close[i];
        if (c == null) continue;
        bars.push({ t: ts[i], o: q.open[i] ?? c, h: q.high[i] ?? c, l: q.low[i] ?? c, c });
      }
      if (!bars.length) throw new Error("Yahoo devolvió una serie vacía");
      return {
        bars: clean(bars),
        meta: { symbol: res.meta.symbol, currency: res.meta.currency, price: res.meta.regularMarketPrice ?? bars.at(-1).c },
      };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function yahooFund(isin) {
  const s = await (
    await up(`https://query2.finance.yahoo.com/v1/finance/search?q=${isin}&quotesCount=6&newsCount=0&listsCount=0`, 7 * 86400)
  ).json();
  const quotes = s.quotes || [];
  const pick = quotes.find((x) => /MUTUALFUND|ETF/i.test(x.quoteType || "")) || quotes[0];
  if (!pick?.symbol) throw new Error("Yahoo no conoce este ISIN");
  const d = await yahooChart(pick.symbol, "max", "1d", 6 * 3600);
  if (d.bars.length < 5) throw new Error("Yahoo devolvió muy pocos datos para el fondo");
  return { ...d, source: `yahoo:${pick.symbol}` };
}

/* ---------------- Financial Times (respaldo) ---------------- */
export function parseFtRows(html) {
  const out = [];
  for (const row of html.split(/<tr[^>]*>/i).slice(1)) {
    const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (tds.length < 2) continue;
    const dateTxt = (tds[0].match(/hide-small-below[^>]*>([^<]+)</)?.[1] || tds[0].replace(/<[^>]+>/g, "")).trim();
    const ms = Date.parse(dateTxt.replace(/^\w+,\s*/, "") + " 00:00:00 UTC");
    const nums = tds
      .slice(1)
      .map((x) => parseFloat(x.replace(/<[^>]+>/g, "").replace(/,/g, "")))
      .filter(Number.isFinite);
    if (!Number.isFinite(ms) || !nums.length) continue;
    const c = nums.length >= 4 ? nums[3] : nums[0];
    out.push({ t: Math.floor(ms / 1000), o: nums.length >= 4 ? nums[0] : c, h: nums.length >= 4 ? nums[1] : c, l: nums.length >= 4 ? nums[2] : c, c });
  }
  return out;
}

async function ftFund(isin, cur = "EUR") {
  const page = await (await up(`https://markets.ft.com/data/funds/tearsheet/summary?s=${isin}:${cur}`, 6 * 3600)).text();
  const xid = page.match(/xid(?:&quot;|")\s*:\s*(?:&quot;|")(\d+)/)?.[1];
  if (!xid) throw new Error("FT: no se encontró el identificador del fondo");
  const fmt = (d) => `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
  const now = new Date();
  const jobs = [];
  for (let y = 0; y < 6; y++) {
    const end = new Date(now.getTime() - y * 365 * 86400e3);
    const start = new Date(end.getTime() - 365 * 86400e3);
    jobs.push(
      up(`https://markets.ft.com/data/equities/ajax/get-historical-prices?startDate=${fmt(start)}&endDate=${fmt(end)}&symbol=${xid}`, 6 * 3600)
        .then((r) => r.json())
        .then((j) => parseFtRows(j.html || ""))
        .catch(() => [])
    );
  }
  const bars = clean((await Promise.all(jobs)).flat());
  if (bars.length < 5) throw new Error("FT devolvió muy pocos datos");
  return { bars, meta: { symbol: `${isin}:${cur}`, currency: cur }, source: "ft" };
}

/* ---------------- Handler ---------------- */
export async function onRequestGet({ request }) {
  const p = new URL(request.url).searchParams;
  const type = p.get("type");
  try {
    if (type === "yahoo") {
      const symbol = p.get("symbol") || "";
      const range = p.get("range") || "1y";
      const interval = p.get("interval") || "1d";
      if (!/^[A-Za-z0-9=^.\-]{1,20}$/.test(symbol) || !/^\w{2,4}$/.test(range) || !/^\w{2,4}$/.test(interval))
        return json({ error: "parámetros no válidos" }, 0, 400);
      const intraday = /m$|h$/.test(interval);
      const d = await yahooChart(symbol, range, interval, intraday ? 120 : 1800);
      return json({ ...d, source: "yahoo" }, intraday ? 120 : 900);
    }
    if (type === "fund") {
      const isin = (p.get("isin") || "").toUpperCase();
      if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) return json({ error: "ISIN no válido" }, 0, 400);
      let d;
      try {
        d = await yahooFund(isin);
      } catch (e1) {
        try {
          d = await ftFund(isin);
        } catch (e2) {
          return json({ error: `No se pudo obtener el VL (${e1.message}; ${e2.message})` }, 0, 502);
        }
      }
      const last = parseInt(p.get("last") || "0", 10);
      const bars = last > 0 ? d.bars.slice(-last) : d.bars;
      const n = d.bars.length;
      return json({ bars, meta: { ...d.meta, price: d.bars[n - 1].c, prev: d.bars[n - 2]?.c ?? d.bars[n - 1].c }, source: d.source }, 3600);
    }
    return json({ error: "type debe ser yahoo o fund" }, 0, 400);
  } catch (e) {
    return json({ error: e.message || String(e) }, 0, 502);
  }
}
