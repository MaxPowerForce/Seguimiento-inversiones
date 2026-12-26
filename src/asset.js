// Cloudflare Worker  ->  GET /api/asset
//   ?type=yahoo&symbol=GC%3DF&range=1y&interval=1d
//   ?type=fund&isin=IE000ZYRH0Q7[&last=10]
// Misma origen que la web, así que no hay problemas de CORS.
// Cripto: Kraken (kticker / kohlc). Cadena de fuentes para fondos: Yahoo Finance (búsqueda por ISIN) -> Financial Times (scraping ligero).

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
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(10000), cf: { cacheTtl: ttl, cacheEverything: true } });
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
      if (res.meta?.symbol?.toUpperCase() !== symbol.toUpperCase()) throw new Error("Símbolo de Yahoo no confirmado");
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
          asOf: res.meta.regularMarketTime || null, source: "Yahoo Finance" },
      };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function yahooFund(isin, currency) {
  const s = await (
    await up(`https://query2.finance.yahoo.com/v1/finance/search?q=${isin}&quotesCount=6&newsCount=0&listsCount=0`, 7 * 86400)
  ).json();
  const quotes = s.quotes || [];
  const pick = quotes.find((x) => /^(MUTUALFUND|ETF)$/i.test(x.quoteType || "") &&
    (x.isin || "").toUpperCase() === isin);
  if (!pick?.symbol) throw new Error("Yahoo no confirma el ISIN exacto");
  const d = await yahooChart(pick.symbol, "max", "1d", 6 * 3600);
  if (d.meta.currency !== currency) throw new Error("Divisa del fondo no confirmada");
  if (d.bars.length < 5) throw new Error("Yahoo devolvió muy pocos datos para el fondo");
  return { ...d, source: `Yahoo Finance · ${pick.symbol}` };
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
  const upper = page.toUpperCase();
  if (!upper.includes(isin + ":" + cur) && !upper.includes(isin + "%3A" + cur))
    throw new Error("FT no confirma el ISIN y la divisa");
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
  return { bars, meta: { symbol: `${isin}:${cur}`, currency: cur }, source: "Financial Times" };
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
const toQuote = (t) => ({ p: +t.c[0], open: +t.o, source: "Kraken", observedAt: Math.floor(Date.now() / 1000), asOf: null });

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
      out[x] = { p: +n.c[0] / +d.c[0], open: +n.o / +d.o, synthetic: true,
        source: "Kraken · cruce calculado", observedAt: Math.floor(Date.now() / 1000), asOf: null };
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
      if (!(w.o > 0 && w.c > 0 && w.l > 0 && w.h > 0)) continue;
      bars.push({ t: v.t, o, c, h: Math.max(o, c, v.h / w.l), l: Math.min(o, c, v.l / w.h) });
    }
    if (!bars.length) throw e;
    return { bars: clean(bars), meta: { pair, synthetic: true } };
  }
}

// Lista cerrada de instrumentos admitidos por el proxy. Mantener junto al catálogo de app.js.
const YAHOO = new Set(["XAUUSD=X", "GC=F", "XAGUSD=X", "EURUSD=X", "^GSPC", "^NDX", "URTH",
  "^STOXX50E", "^IBEX", "^GDAXI", "CL=F", "BZ=F"]);
const FUNDS = new Set(["IE000ZYRH0Q7", "IE000QAZP7L2", "FR0000447823", "IE00B03HD191",
  "IE0032620787", "IE0031786696", "IE00BYX5NX33"]);
const PAIRS = new Set(["XBTUSD", "ETHUSD", "TRXUSD", "TRXXBT", "SOLUSD", "XRPUSD", "ADAUSD",
  "XDGUSD", "LINKUSD", "LTCUSD", "AVAXUSD", "DOTUSD", "PAXGUSD", "EURUSD"]);
const YH_WINDOWS = new Set(["1d:5m", "5d:30m", "5d:1d", "1mo:1d", "6mo:1d", "1y:1d", "max:1wk"]);
export function validIsin(isin) {
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) return false;
  const digits = [...isin].map((c) => /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c).join("");
  let sum = 0;
  for (let i = digits.length - 1, n = 0; i >= 0; i--, n++) {
    const v = Number(digits[i]) * (n % 2 ? 2 : 1);
    sum += v > 9 ? v - 9 : v;
  }
  return sum % 10 === 0;
}
export function allowedQuery(p) {
  const type = p.get("type");
  const options = { yahoo: ["symbol", "alt", "range", "interval"], fund: ["isin", "last"],
    kticker: ["pairs"], kohlc: ["pair", "interval", "span"] };
  if (!Object.hasOwn(options, type)) return false;
  const fields = options[type];
  if (!fields || [...p.keys()].some((k) => k !== "type" && !fields.includes(k)) ||
      [...p.keys()].some((k) => p.getAll(k).length !== 1)) return false;
  if (type === "yahoo") return YAHOO.has(p.get("symbol")) &&
    (!p.has("alt") || (p.get("symbol") === "XAUUSD=X" && p.get("alt") === "GC=F")) &&
    YH_WINDOWS.has(p.get("range") + ":" + p.get("interval"));
  if (type === "fund") return validIsin(p.get("isin")) && FUNDS.has(p.get("isin")) && (!p.has("last") || p.get("last") === "6");
  if (type === "kticker") {
    const pairs = (p.get("pairs") || "").split(",");
    return pairs.length > 0 && pairs.length <= PAIRS.size && new Set(pairs).size === pairs.length && pairs.every((x) => PAIRS.has(x));
  }
  return PAIRS.has(p.get("pair")) && ["5", "30", "240", "1440", "10080"].includes(p.get("interval")) &&
    ["0", "86400", "604800", "2678400", "15811200", "31622400"].includes(p.get("span"));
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
      if (!okSym(symbol) || (alt && !okSym(alt)) || !/^\w{2,4}$/.test(range) || !/^\w{2,4}$/.test(interval))
        return json({ error: "parámetros no válidos" }, 0, 400);
      const intraday = /m$|h$/.test(interval);
      const ttl = intraday ? 120 : 1800;
      let d;
      try {
        d = await yahooChart(symbol, range, interval, ttl);
      } catch (e) {
        if (!alt) throw e;
        d = await yahooChart(alt, range, interval, ttl); // respaldo (oro: XAUUSD=X -> GC=F)
        d.meta.fallback = true;
      }
      return json({ ...d, source: "yahoo" }, intraday ? 120 : 900);
    }
    if (type === "fund") {
      const isin = (p.get("isin") || "").toUpperCase();
      if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) return json({ error: "ISIN no válido" }, 0, 400);
      let d;
      try {
        d = await yahooFund(isin, "EUR");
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
      return json({ bars, meta: { ...d.meta, source: d.source, asOf: d.bars[n - 1].t,
        price: d.bars[n - 1].c, prev: d.bars[n - 2]?.c ?? d.bars[n - 1].c }, source: d.source }, 3600);
    }
    if (type === "kticker") {
      const pairs = (p.get("pairs") || "").split(",").filter(Boolean);
      if (!pairs.length || pairs.length > 20 || !pairs.every((x) => /^[A-Z0-9]{5,12}$/.test(x)))
        return json({ error: "parámetros no válidos" }, 0, 400);
      return json({ quotes: await krakenTicker(pairs) }, 60);
    }
    if (type === "kohlc") {
      const pair = p.get("pair") || "";
      const interval = +p.get("interval");
      const span = +p.get("span") || 0;
      if (!/^[A-Z0-9]{5,12}$/.test(pair) || ![1, 5, 15, 30, 60, 240, 1440, 10080, 21600].includes(interval) || !(span >= 0 && span < 1e9))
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
