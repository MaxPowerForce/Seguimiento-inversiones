const MIN = 60_000;
export const LIVE_TTL = 2 * MIN;
const FUND_TTL = 15 * MIN;
const pending = new Map();
const memory = new Map();

export const PERIODS = {
  "1D": { interval: 5, span: 86400, range: "1d", step: "5m", fundBars: 5, intraday: true },
  "1S": { interval: 30, span: 604800, range: "5d", step: "30m", fundBars: 10, intraday: true },
  "1M": { interval: 240, span: 2678400, range: "1mo", step: "1d", days: 31 },
  "6M": { interval: 1440, span: 15811200, range: "6mo", step: "1d", days: 183 },
  "1A": { interval: 1440, span: 31622400, range: "1y", step: "1d", days: 366 },
  "TODO": { interval: 10080, span: 0, range: "max", step: "1wk", days: Infinity },
};

async function request(url, ttl = LIVE_TTL) {
  const cached = memory.get(url);
  if (cached && Date.now() - cached.at < ttl) return cached.value;
  if (pending.has(url)) return pending.get(url);
  const task = fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) })
    .then(async (response) => {
      if (!response.ok) throw new Error("Fuente no disponible (" + response.status + ")");
      const value = await response.json();
      memory.set(url, { at: Date.now(), value });
      return value;
    }).finally(() => pending.delete(url));
  pending.set(url, task);
  return task;
}

function api(params, ttl) {
  return request("/api/asset?" + new URLSearchParams(params), ttl);
}

function checkCurrency(data, asset) {
  const actual = data.meta?.currency;
  if (!asset.noconv && actual && actual !== asset.cur) {
    throw new Error("La moneda de la fuente no coincide con el catálogo");
  }
}

export function normalizeBars(bars = []) {
  const byTime = new Map();
  for (const b of bars) {
    if ([b.t, b.o, b.h, b.l, b.c].every(Number.isFinite) && b.t > 0 && b.c > 0 && b.o > 0 && b.l > 0 && b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c)) {
      byTime.set(b.t, b);
    }
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

export function convertPrice(price, asset, currency, rate) {
  if (asset.noconv || asset.cur === currency) return price;
  if (!Number.isFinite(rate) || rate <= 0) throw new Error("Tipo de cambio no disponible");
  return asset.cur === "EUR" ? price * rate : price / rate;
}

export async function getRate() {
  try {
    const data = await api({ type: "kticker", pairs: "EURUSD" });
    const rate = data.quotes?.EURUSD?.p;
    if (Number.isFinite(rate) && rate > 0) return rate;
    throw new Error("Tipo de cambio no disponible");
  } catch {
    const data = await request("https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD");
    if (!(data.rates?.USD > 0)) throw new Error("Tipo de cambio no disponible");
    return data.rates.USD;
  }
}

export function rateAt(series, timestamp) {
  let low = 0, high = series.length - 1;
  if (high < 0 || timestamp < series[0][0]) throw new Error("Tipo de cambio histórico no disponible");
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2);
    if (series[mid][0] <= timestamp) low = mid;
    else high = mid - 1;
  }
  return series[low][1];
}

export async function getBars(asset, period, currency) {
  const p = PERIODS[period];
  let data;
  if (asset.src === "kraken") {
    data = await api({ type: "kohlc", pair: asset.pair, interval: p.interval, span: p.span });
  } else if (asset.src === "yahoo") {
    data = await api({ type: "yahoo", symbol: asset.sym, ...(asset.alt ? { alt: asset.alt } : {}), range: p.range, interval: p.step });
  } else {
    data = await api({ type: "fund", isin: asset.isin }, FUND_TTL);
  }
  checkCurrency(data, asset);
  let bars = normalizeBars(data.bars);
  if (asset.src === "fund") {
    bars = p.fundBars ? bars.slice(-p.fundBars) : bars.filter((b) => b.t >= Date.now() / 1000 - p.days * 86400);
  }
  if (!bars.length) throw new Error("No hay datos para este periodo");
  if (!asset.noconv && asset.cur !== currency) {
    const live = await getRate();
    let series;
    if (!p.intraday) {
      const year = Math.max(1999, new Date(bars[0].t * 1000).getUTCFullYear());
      const fx = await request("https://api.frankfurter.dev/v1/" + year + "-01-01..?base=EUR&symbols=USD", FUND_TTL);
      series = Object.entries(fx.rates || {}).map(([date, r]) => [Date.parse(date + "T00:00:00Z") / 1000, r.USD]).sort((a, b) => a[0] - b[0]);
    }
    bars = bars.map((b) => {
      const rate = series ? rateAt(series, b.t) : live;
      return { t: b.t, ...Object.fromEntries(["o", "h", "l", "c"].map((k) => [k, convertPrice(b[k], asset, currency, rate)])) };
    });
  }
  return { bars, meta: data.meta || {} };
}

export async function getQuotes(assets) {
  const quotes = {};
  const crypto = assets.filter((a) => a.src === "kraken");
  const jobs = [];
  if (crypto.length) jobs.push(api({ type: "kticker", pairs: crypto.map((a) => a.pair).join(",") })
    .then((d) => crypto.forEach((a) => {
      const q = d.quotes?.[a.pair];
      quotes[a.id] = q ? { price: q.p, prev: q.open, synthetic: q.synthetic } : { error: true };
    })).catch(() => crypto.forEach((a) => { quotes[a.id] = { error: true }; })));
  for (const a of assets.filter((a) => a.src !== "kraken")) {
    const job = a.src === "fund"
      ? api({ type: "fund", isin: a.isin, last: 6 }, FUND_TTL)
      : api({ type: "yahoo", symbol: a.sym, ...(a.alt ? { alt: a.alt } : {}), range: "5d", interval: "1d" });
    jobs.push(job.then((d) => {
      checkCurrency(d, a);
      const bars = normalizeBars(d.bars);
      if (!bars.length) throw new Error("Sin datos");
      quotes[a.id] = { price: d.meta?.price ?? bars.at(-1).c, prev: d.meta?.prev ?? bars.at(-2)?.c ?? bars.at(-1).c, time: a.src === "fund" ? bars.at(-1).t : d.meta?.marketTime ?? bars.at(-1).t,
        fallback: !!d.meta?.fallback, symbol: d.meta?.symbol };
    }).catch(() => { quotes[a.id] = { error: true }; }));
  }
  await Promise.all(jobs);
  return quotes;
}
