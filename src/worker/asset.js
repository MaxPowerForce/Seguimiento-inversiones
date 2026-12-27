// Cloudflare Worker  ->  GET /api/asset
//   ?type=yahoo&symbol=GC%3DF&range=1y&interval=1d
//   ?type=fund&isin=IE000ZYRH0Q7[&last=10]
// Misma origen que la web, así que no hay problemas de CORS.
// Cripto: Kraken (kticker / kohlc). Cadena de fuentes para fondos: Yahoo Finance (búsqueda por ISIN) -> Financial Times (scraping ligero).

import { CATALOG } from "../data/catalog.js";

const symbols = new Set(CATALOG.filter((a) => a.src === "yahoo").flatMap((a) => [a.sym, a.alt]).filter(Boolean));
const funds = new Set(CATALOG.filter((a) => a.src === "fund").map((a) => a.isin));
const pairsAllowed = new Set([...CATALOG.filter((a) => a.src === "kraken").map((a) => a.pair), "EURUSD"]);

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
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000), cf: { cacheTtl: ttl, cacheEverything: true } });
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
        meta: { symbol: res.meta.symbol, currency: res.meta.currency, price: res.meta.regularMarketPrice ?? bars.at(-1).c,
          marketTime: res.meta.regularMarketTime ?? bars.at(-1).t },
      };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export function mergeFundHistory(history, recent) {
  if (!recent.length) return history;
  const firstRecent = recent[0].t;
  return clean([...history.filter((bar) => bar.t < firstRecent), ...recent]);
}

async function yahooFund(isin, recentOnly = false) {
  const s = await (
    await up(`https://query2.finance.yahoo.com/v1/finance/search?q=${isin}&quotesCount=6&newsCount=0&listsCount=0`, 7 * 86400)
  ).json();
  const quotes = s.quotes || [];
  const pick = quotes.find((x) => /MUTUALFUND|ETF/i.test(x.quoteType || "")) || quotes[0];
  if (!pick?.symbol) throw new Error("Yahoo no conoce este ISIN");
  // Yahoo puede agrupar el histórico de "max" en semanas o meses aunque se pida 1d.
  const recent = await yahooChart(pick.symbol, "1mo", "1d", 900);
  let bars = recent.bars;
  if (!recentOnly) {
    const history = await yahooChart(pick.symbol, "max", "1d", 6 * 3600).catch(() => null);
    if (history) bars = mergeFundHistory(history.bars, recent.bars);
  }
  if (!bars.length) throw new Error("Yahoo devolvió muy pocos datos para el fondo");
  return { ...recent, bars, source: `yahoo:${pick.symbol}` };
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

/* ---------------- Kraken (cripto) ---------------- */
const KRAKEN = "https://api.kraken.com/0/public";
async function kraken(path, params, ttl) {
  const j = await (await up(`${KRAKEN}/${path}?${new URLSearchParams(params)}`, ttl)).json();
  if (j.error && j.error.length) throw new Error(`Kraken: ${j.error.join(", ")}`);
  return j.result;
}
const pairParts = (pair) => pair.match(/^(.+?)(USD|EUR|XBT)$/)?.slice(1);
// Kraken responde con claves como "XXBTZUSD" para XBTUSD: buscamos la que corresponde al par pedido
const matchKey = (res, pair) => {
  if (res[pair]) return pair;
  const [b, q] = pairParts(pair) || [];
  return Object.keys(res).find((k) => k !== "last" && b && k.includes(b) && k.endsWith(q));
};
const toQuote = (t) => ({ p: +t.c[0], open: +t.o }); // open = apertura del día UTC (igual que TradingView en cripto)

export async function krakenTicker(pairs) {
  const out = {};
  const pick = (res, ps) => ps.forEach((x) => { const k = matchKey(res, x); if (k) out[x] = toQuote(res[k]); });
  try {
    pick(await kraken("Ticker", { pair: pairs.join(",") }, 60), pairs);
  } catch {
    // un par desconocido hace fallar todo el lote: se piden uno a uno
    await Promise.all(pairs.map((x) => kraken("Ticker", { pair: x }, 60).then((r) => pick(r, [x])).catch(() => {})));
  }
  // cruces contra BTC que Kraken no ofrezca directo: BASE/USD ÷ BTC/USD
  for (const x of pairs) {
    const [b, q] = pairParts(x) || [];
    if (out[x] || q !== "XBT" || b === "XBT") continue;
    try {
      const r = await kraken("Ticker", { pair: `${b}USD,XBTUSD` }, 60);
      const n = r[matchKey(r, `${b}USD`)], d = r[matchKey(r, "XBTUSD")];
      out[x] = { p: +n.c[0] / +d.c[0], open: +n.o / +d.o, synthetic: true };
    } catch { /* sin datos */ }
  }
  return out;
}

export async function krakenOhlc(pair, interval, since, ttl) {
  const get = async (x) => {
    const r = await kraken("OHLC", since ? { pair: x, interval, since } : { pair: x, interval }, ttl);
    const k = matchKey(r, x);
    if (!k) throw new Error("Kraken: sin datos para " + x);
    return r[k].map((a) => ({ t: +a[0], o: +a[1], h: +a[2], l: +a[3], c: +a[4] }));
  };
  try {
    return { bars: clean(await get(pair)), meta: { pair } };
  } catch (e) {
    const [b, q] = pairParts(pair) || [];
    if (q !== "XBT" || b === "XBT") throw e;
    const [x, y] = await Promise.all([get(`${b}USD`), get("XBTUSD")]);
    const m = new Map(y.map((v) => [v.t, v]));
    const bars = [];
    for (const v of x) {
      const w = m.get(v.t);
      if (!w) continue;
      const o = v.o / w.o, c = v.c / w.c;
      bars.push({ t: v.t, o, c, h: Math.max(o, c, v.h / w.c), l: Math.min(o, c, v.l / w.c) });
    }
    if (!bars.length) throw e;
    return { bars: clean(bars), meta: { pair, synthetic: true } };
  }
}

/* ---------------- Handler ---------------- */
export async function onRequestGet({ request }) {
  const p = new URL(request.url).searchParams;
  const type = p.get("type");
  try {
    if (type === "yahoo") {
      const symbol = p.get("symbol") || "";
      const alt = p.get("alt") || "";
      const range = p.get("range") || "1y";
      const interval = p.get("interval") || "1d";
      const okSym = (x) => /^[A-Za-z0-9=^.\-]{1,20}$/.test(x);
      if (!okSym(symbol) || !symbols.has(symbol) || (alt && (!okSym(alt) || !symbols.has(alt))) || !["1d", "5d", "1mo", "6mo", "1y", "max"].includes(range) || !["5m", "30m", "1d", "1wk"].includes(interval))
        return json({ error: "parámetros no válidos" }, 0, 400);
      const intraday = /m$|h$/.test(interval);
      const ttl = intraday || range === "5d" ? 120 : 1800;
      let d;
      try {
        d = await yahooChart(symbol, range, interval, ttl);
      } catch (e) {
        if (!alt) throw e;
        d = await yahooChart(alt, range, interval, ttl); // respaldo (oro: XAUUSD=X -> GC=F)
        d.meta.fallback = true;
      }
      return json({ ...d, source: "yahoo" }, intraday || range === "5d" ? 120 : 900);
    }
    if (type === "fund") {
      const isin = (p.get("isin") || "").toUpperCase();
      if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin) || !funds.has(isin)) return json({ error: "ISIN no válido" }, 0, 400);
      const last = parseInt(p.get("last") || "0", 10);
      let d;
      try {
        d = await yahooFund(isin, last > 0);
      } catch (e1) {
        try {
          d = await ftFund(isin);
        } catch (e2) {
          return json({ error: `No se pudo obtener el VL (${e1.message}; ${e2.message})` }, 0, 502);
        }
      }
      const bars = last > 0 ? d.bars.slice(-last) : d.bars;
      const n = d.bars.length;
      return json({ bars, meta: { ...d.meta, price: d.bars[n - 1].c, prev: d.bars[n - 2]?.c ?? d.bars[n - 1].c }, source: d.source }, 900);
    }
    if (type === "kticker") {
      const pairs = (p.get("pairs") || "").split(",").filter(Boolean);
      if (!pairs.length || pairs.length > 20 || !pairs.every((x) => pairsAllowed.has(x)))
        return json({ error: "parámetros no válidos" }, 0, 400);
      const quotes = await krakenTicker(pairs);
      if (!Object.keys(quotes).length) return json({ error: "Kraken no devolvió cotizaciones" }, 0, 502);
      return json({ quotes }, 60);
    }
    if (type === "kohlc") {
      const pair = p.get("pair") || "";
      const interval = +p.get("interval");
      const span = +p.get("span") || 0;
      if (!pairsAllowed.has(pair) || ![1, 5, 15, 30, 60, 240, 1440, 10080, 21600].includes(interval) || !(span >= 0 && span < 1e9))
        return json({ error: "parámetros no válidos" }, 0, 400);
      const since = span ? Math.floor((Date.now() / 1000 - span) / 3600) * 3600 : 0; // redondeo para aprovechar la caché
      const ttl = interval <= 30 ? 60 : 120;
      return json(await krakenOhlc(pair, interval, since, ttl), ttl);
    }
    return json({ error: "type no válido" }, 0, 400);
  } catch (e) {
    return json({ error: e.message || String(e) }, 0, 502);
  }
}
