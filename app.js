"use strict";

/* ============================================================
   Utilidades: localStorage con TTL, dedupe de peticiones
   ============================================================ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* cuota o modo privado */ } },
};

// Las cotizaciones solo se guardan en memoria durante esta sesión.
const memoryCache = new Map();
const cache = {
  get(k) { const e = memoryCache.get(k); return e && Date.now() - e.t < e.ttl ? e.v : null; },
  set(k, v, ttl) {
    if (memoryCache.size >= 250) memoryCache.delete(memoryCache.keys().next().value);
    memoryCache.set(k, { t: Date.now(), ttl, v });
  },
};
const inflight = new Map();
// Devuelve caché vigente; si no, pide y guarda. Si la red falla, sirve el dato caducado.
function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit !== null) return Promise.resolve(hit);
  if (inflight.has(key)) return inflight.get(key);
  const p = fn()
    .then((v) => { cache.set(key, v, ttl); return v; })
    .catch((e) => { const old = memoryCache.get(key); if (old && old.v && typeof old.v === "object" && !Array.isArray(old.v)) return { ...old.v, _stale: true }; throw e; })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) { let m = ""; try { m = (await r.json()).error; } catch { /* no json */ } throw new Error(m || `HTTP ${r.status}`); }
  return r.json();
}

const MIN = 60e3, HOUR = 3600e3;
const TTL_LIVE = 2 * MIN;    // cripto, divisas, índices: pocos minutos
const TTL_FUND = 6 * HOUR;   // fondos: el VL cambia una vez al día

/* ============================================================
   Catálogo curado
   cur = divisa base en la que cotiza el activo · noconv = no convertir (par EUR/USD)
   ============================================================ */
const A = (id, name, cat, src, o = {}) => ({ id, name, cat, src, cur: "USD", ...o });
const CATALOG = [
  // Fondos (VL diario, EUR). Los tres primeros verificados con la gestora; el resto: comprueba el ISIN antes de fiarte.
  A("IWDS", "iShares Developed World Index Fund S Acc", "fund", "fund", { isin: "IE000ZYRH0Q7", cur: "EUR" }),
  A("IEMS", "iShares Emerging Markets Index Fund S Acc", "fund", "fund", { isin: "IE000QAZP7L2", cur: "EUR" }),
  A("AXATR", "AXA Trésor Court Terme C", "fund", "fund", { isin: "FR0000447823", cur: "EUR" }),
  A("VGGS", "Vanguard Global Stock Index Fund EUR Acc", "fund", "fund", { isin: "IE00B03HD191", cur: "EUR" }),
  A("VGUS", "Vanguard US 500 Stock Index Fund EUR Acc", "fund", "fund", { isin: "IE0032620787", cur: "EUR" }),
  A("VGEM", "Vanguard Emerging Markets Stock Index Fund EUR Acc", "fund", "fund", { isin: "IE0031786696", cur: "EUR" }),
  A("FIDW", "Fidelity Index World Fund P Acc EUR", "fund", "fund", { isin: "IE00BYX5NX33", cur: "EUR" }),
  // Criptomonedas (Kraken, cotizan en USD salvo TRX/BTC)
  A("BTC", "Bitcoin", "crypto", "kraken", { pair: "XBTUSD" }),
  A("ETH", "Ethereum", "crypto", "kraken", { pair: "ETHUSD" }),
  A("TRX", "Tron", "crypto", "kraken", { pair: "TRXUSD" }),
  A("TRXBTC", "Tron / Bitcoin (TRX/BTC)", "crypto", "kraken", { pair: "TRXXBT", cur: "BTC", noconv: true, unit: "BTC", dec: 8 }),
  A("SOL", "Solana", "crypto", "kraken", { pair: "SOLUSD" }),
  A("XRP", "XRP", "crypto", "kraken", { pair: "XRPUSD" }),
  A("ADA", "Cardano", "crypto", "kraken", { pair: "ADAUSD" }),
  A("DOGE", "Dogecoin", "crypto", "kraken", { pair: "XDGUSD" }),
  A("LINK", "Chainlink", "crypto", "kraken", { pair: "LINKUSD" }),
  A("LTC", "Litecoin", "crypto", "kraken", { pair: "LTCUSD" }),
  A("AVAX", "Avalanche", "crypto", "kraken", { pair: "AVAXUSD" }),
  A("DOT", "Polkadot", "crypto", "kraken", { pair: "DOTUSD" }),
  // Índices, materias primas y divisas (Yahoo Finance vía proxy)
  A("XAU", "Oro (spot XAU/USD)", "mkt", "yahoo", { sym: "XAUUSD=X", alt: "GC=F" }),
  A("PAXG", "Oro tokenizado (PAXG/USD, ≈ spot)", "mkt", "kraken", { pair: "PAXGUSD" }),
  A("XAG", "Plata (spot XAG/USD)", "mkt", "yahoo", { sym: "XAGUSD=X" }),
  A("EURUSD", "Divisa Euro / Dólar (EUR/USD)", "mkt", "yahoo", { sym: "EURUSD=X", noconv: true }),
  A("SPX", "S&P 500", "mkt", "yahoo", { sym: "^GSPC" }),
  A("NDX", "Nasdaq 100", "mkt", "yahoo", { sym: "^NDX" }),
  A("MSCIW", "MSCI World (ETF iShares URTH)", "mkt", "yahoo", { sym: "URTH" }),
  A("SX5E", "Euro Stoxx 50", "mkt", "yahoo", { sym: "^STOXX50E", cur: "EUR" }),
  A("IBEX", "IBEX 35", "mkt", "yahoo", { sym: "^IBEX", cur: "EUR" }),
  A("DAX", "DAX 40", "mkt", "yahoo", { sym: "^GDAXI", cur: "EUR" }),
  A("WTI", "Petróleo WTI (futuro)", "mkt", "yahoo", { sym: "CL=F" }),
  A("BRENT", "Petróleo Brent (futuro)", "mkt", "yahoo", { sym: "BZ=F" }),
];
const CAT = Object.fromEntries(CATALOG.map((a) => [a.id, a]));
const DEFAULT_WL = ["IWDS", "IEMS", "AXATR", "XAU", "EURUSD", "BTC", "ETH", "TRX"];
const subtitle = (a) => (a.isin ? `${a.isin} · VL diario` : a.src === "kraken" ? `${a.pair} · Kraken` : a.sym);

/* ============================================================
   Estado
   ============================================================ */
const TF = {
  "1D":   { kk: [5, 86400],  yh: ["1d", "5m"],  intraday: true,  fundBars: 5 },
  "1S":   { kk: [30, 604800], yh: ["5d", "30m"], intraday: true,  fundBars: 10 },
  "1M":   { kk: [240, 2678400],  yh: ["1mo", "1d"], days: 31 },
  "6M":   { kk: [1440, 15811200],  yh: ["6mo", "1d"], days: 183 },
  "1A":   { kk: [1440, 31622400],  yh: ["1y", "1d"],  days: 366 },
  "TODO": { kk: [10080, 0], yh: ["max", "1wk"], days: Infinity },
};
const state = {
  cur: LS.get("cur", "EUR"),
  wl: LS.get("wl", DEFAULT_WL).filter((id) => CAT[id]),
  sel: LS.get("sel", "IWDS"),
  tf: LS.get("tf", "1A"),
  type: LS.get("type", null), // null = automático (área en fondos, velas en el resto)
  quotes: {},
  notes: {},
  details: {},
  fxLive: null,
};
if (!state.wl.length) state.wl = [...DEFAULT_WL];
if (!state.wl.includes(state.sel)) state.sel = state.wl[0];
const save = () => { LS.set("cur", state.cur); LS.set("wl", state.wl); LS.set("sel", state.sel); LS.set("tf", state.tf); LS.set("type", state.type); };

/* ============================================================
   Divisa: EUR <-> USD
   Activos en EUR -> USD: x tipo · Activos en USD -> EUR: / tipo · tipo = USD por 1 EUR
   ============================================================ */
const FRANK = "https://api.frankfurter.dev/v1";

const conv = (a, cur = state.cur) => (a.noconv || a.cur === cur ? null : a.cur === "EUR" ? "mul" : "div");
const factor = (a, rate, cur = state.cur) => { const m = conv(a, cur); return !m ? 1 : m === "mul" ? rate : 1 / rate; };

function fxLive() {
  return cached("fx:live", TTL_LIVE, async () => {
    try { return (await jget("/api/asset?type=kticker&pairs=EURUSD")).quotes.EURUSD.p; }
    catch { return (await jget(`${FRANK}/latest?base=EUR&symbols=USD`)).rates.USD; }
  });
}
function fxSeries(fromTs) {
  const year = Math.max(1999, new Date(fromTs * 1000).getUTCFullYear());
  return cached(`fx:from:${year}`, 6 * HOUR, async () => {
    const j = await jget(`${FRANK}/${year}-01-01..?base=EUR&symbols=USD`);
    return Object.entries(j.rates).map(([d, r]) => [Date.parse(d + "T00:00:00Z") / 1000, r.USD]).sort((x, y) => x[0] - y[0]);
  });
}
function rateAt(series, t, live) {
  if (!series.length || t < series[0][0]) throw new Error("Falta el cambio histórico para parte del periodo");
  let lo = 0, hi = series.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (series[mid][0] <= t) lo = mid; else hi = mid - 1; }
  return series[lo][1];
}
function convertBars(bars, a, series, live) {
  if (!conv(a)) return bars;
  return bars.map((b) => {
    const f = factor(a, series ? rateAt(series, b.t, live) : live);
    return { t: b.t, o: b.o * f, h: b.h * f, l: b.l * f, c: b.c * f };
  });
}

/* ============================================================
   Datos
   ============================================================ */
const normalize = (bars) => {
  const m = new Map();
  for (const b of bars) if (Number.isFinite(b.c)) m.set(b.t, b);
  return [...m.values()].sort((x, y) => x.t - y.t);
};

async function fetchBars(a, tf) {
  const c = TF[tf];
  if (a.src === "kraken") {
    const [iv, span] = c.kk;
    const d = await cached(`kk:${a.pair}:${tf}`, TTL_LIVE, () => jget(`/api/asset?type=kohlc&pair=${a.pair}&interval=${iv}&span=${span}`));
    state.details[a.id] = { source: "Kraken", asOf: d.bars.at(-1)?.t, stale: d._stale,
      approx: d.meta?.synthetic ? "Cruce calculado; máximos y mínimos aproximados" : "" };
    return d.bars;
  }
  if (a.src === "yahoo") {
    const [range, interval] = c.yh;
    const d = await cached(`yh:${a.sym}:${tf}`, TTL_LIVE, () => jget(`/api/asset?type=yahoo&symbol=${encodeURIComponent(a.sym)}${a.alt ? "&alt=" + encodeURIComponent(a.alt) : ""}&range=${range}&interval=${interval}`));
    if (!a.noconv && d.meta?.currency !== a.cur) throw new Error("Divisa del instrumento no confirmada");
    state.details[a.id] = { source: "Yahoo Finance · " + (d.meta?.symbol || a.sym), asOf: d.bars.at(-1)?.t,
      stale: d._stale, approx: d.meta?.fallback ? `Se muestra el futuro ${a.alt}, que puede diferir del contado` : "" };
    return d.bars;
  }
  // Fondo: se descarga el histórico completo SOLO del activo seleccionado y se recorta aquí
  const d = await cached(`fund:${a.isin}`, TTL_FUND, () => jget(`/api/asset?type=fund&isin=${a.isin}`));
  state.details[a.id] = { source: d.meta?.source || d.source, asOf: d.meta?.asOf, stale: d._stale };
  if (c.fundBars) return d.bars.slice(-c.fundBars);
  const cut = c.days === Infinity ? 0 : Date.now() / 1000 - c.days * 86400;
  return d.bars.filter((b) => b.t >= cut);
}

// Cotización para la watchlist: solo precio actual y cierre anterior, en la divisa base del activo
async function loadQuotes() {
  const items = state.wl.map((id) => CAT[id]);
  const jobs = [];
  const kk = items.filter((a) => a.src === "kraken");
  if (kk.length) {
    const pairs = kk.map((a) => a.pair);
    jobs.push(
      cached("kq:" + pairs.join(), TTL_LIVE, () => jget(`/api/asset?type=kticker&pairs=${pairs.join(",")}`))
        .then((d) => kk.forEach((a) => { const q = d.quotes[a.pair]; state.quotes[a.id] = q ? { ...q, prev: q.open, stale: d._stale } : { err: true }; }))
        .catch(() => kk.forEach((a) => { state.quotes[a.id] = { ...state.quotes[a.id], stale: true, err: !state.quotes[a.id]?.p }; }))
    );
  }
  for (const a of items.filter((x) => x.src === "yahoo")) {
    jobs.push(
      cached(`yq:${a.sym}`, TTL_LIVE, () => jget(`/api/asset?type=yahoo&symbol=${encodeURIComponent(a.sym)}${a.alt ? "&alt=" + encodeURIComponent(a.alt) : ""}&range=5d&interval=1d`))
        .then((d) => { if (!a.noconv && d.meta?.currency !== a.cur) throw new Error("Divisa no confirmada"); const b = d.bars; state.quotes[a.id] = { p: d.meta.price ?? b.at(-1).c, prev: b.length > 1 ? b.at(-2).c : b.at(-1).c,
          source: "Yahoo Finance · " + d.meta.symbol, asOf: d.meta.asOf, stale: d._stale, approx: d.meta.fallback }; })
        .catch(() => { state.quotes[a.id] = { ...state.quotes[a.id], stale: true, err: !state.quotes[a.id]?.p }; })
    );
  }
  for (const a of items.filter((x) => x.src === "fund")) {
    jobs.push(
      cached(`fq:${a.isin}`, TTL_FUND, () => jget(`/api/asset?type=fund&isin=${a.isin}&last=6`))
        .then((d) => { state.quotes[a.id] = { p: d.meta.price, prev: d.meta.prev, asOf: d.meta.asOf, source: d.meta.source, stale: d._stale }; })
        .catch(() => { state.quotes[a.id] = { ...state.quotes[a.id], stale: true, err: !state.quotes[a.id]?.p }; })
    );
  }
  if (items.some((a) => conv(a))) jobs.push(fxLive().then((r) => { state.fxLive = r; }).catch(() => {}));
  await Promise.allSettled(jobs);
  checkAlerts();
}

/* ============================================================
   Formato
   ============================================================ */
const decimals = (p, a) => (a && a.dec ? a.dec : a && a.noconv ? 5 : Math.abs(p) >= 10 ? 2 : Math.abs(p) >= 1 ? 3 : Math.abs(p) >= 0.1 ? 4 : 5);
const fmtCur = (p, a, cur) => {
  const d = decimals(p, a);
  return new Intl.NumberFormat("es-ES", cur
    ? { style: "currency", currency: cur, minimumFractionDigits: Math.min(2, d), maximumFractionDigits: d }
    : { minimumFractionDigits: d, maximumFractionDigits: d }).format(p) + (a && a.unit ? " " + a.unit : "");
};
const fmtPrice = (p, a) => fmtCur(p, a, a && a.noconv ? null : state.cur);
const fmtPct = (x) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(x) + "%";
const cls = (x) => (x > 0 ? "up" : x < 0 ? "down" : "muted");
const fmtDate = (t) => new Date(t * 1000).toLocaleDateString("es-ES", { timeZone: "UTC" });
const ageLimit = (a) => a.src === "kraken" ? 600 : 5 * 86400;
const isOld = (a, q) => !!q?.stale || (!!q?.asOf && Date.now() / 1000 - q.asOf > ageLimit(a)) ||
  (!q?.asOf && !!q?.observedAt && Date.now() / 1000 - q.observedAt > ageLimit(a));
const quoteInfo = (a, q) => {
  if (!q || q.err) return "";
  const date = q.asOf ? fmtDate(q.asOf) : q.observedAt ? "Consulta " + new Date(q.observedAt * 1000).toLocaleString("es-ES") + " · hora de mercado sin confirmar" : "Fecha sin confirmar";
  return [q.source || "Fuente sin confirmar", date, isOld(a, q) ? "Dato antiguo" : "", q.approx || q.synthetic ? "Precio aproximado" : ""].filter(Boolean).join(" · ");
};

/* ============================================================
   Watchlist
   ============================================================ */
function renderWatch() {
  if (dragging) return;
  $("#wl").innerHTML = state.wl.map((id) => {
    const a = CAT[id], q = state.quotes[id];
    let price = "–", chg = "";
    if (q && !q.err) {
      const f = factor(a, state.fxLive || 1);
      price = fmtPrice(q.p * f, a);
      const pct = q.prev ? (q.p / q.prev - 1) * 100 : 0;
      chg = `<small class="${cls(pct)}">${fmtPct(pct)}</small>`;
    } else if (q && q.err) { chg = `<small class="down">sin datos</small>`; }
    const nAl = alerts.filter((x) => x.asset === id && !x.fired).length;
    return `<li class="row" role="button" tabindex="0" data-id="${id}" ${id === state.sel ? 'aria-current="true"' : ""}>
      <span class="grip" data-grip title="Arrastra para reordenar" aria-label="Arrastrar para reordenar">⋮⋮</span>
      <div class="nm"><div class="n">${a.name}</div><div class="s">${subtitle(a)}</div><div class="s quote-info"></div></div>
      <div class="p">${conv(a) && !state.fxLive ? "–" : price}${chg}</div>
      <button class="bell ${nAl ? "on" : ""}" data-bell="${id}" aria-label="Avisos de ${a.name}" title="${nAl ? nAl + " aviso(s) activo(s)" : "Crear aviso"}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="${nAl ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
      </button>
      <button class="x" data-del="${id}" aria-label="Quitar ${a.name}" title="Quitar">×</button></li>`;
  }).join("");
  $$("#wl .row").forEach((row) => {
    const a = CAT[row.dataset.id], q = state.quotes[a.id];
    row.querySelector(".quote-info").textContent = quoteInfo(a, q) +
      (conv(a) && !state.fxLive ? " · Falta cambio de divisa" : "");
  });
}

/* ============================================================
   Gráfico (TradingView Lightweight Charts)
   ============================================================ */
const UP = "#26a69a", DN = "#ef5350";
let chart, series, token = 0, lastBars = [];

function initChart() {
  chart = LightweightCharts.createChart($("#chart"), {
    autoSize: true,
    layout: { background: { type: "solid", color: "#131722" }, textColor: "#d1d4dc", fontFamily: "-apple-system, Segoe UI, Roboto, sans-serif" },
    grid: { vertLines: { color: "#1e222d" }, horzLines: { color: "#1e222d" } },
    rightPriceScale: { borderColor: "#2a2e39" },
    timeScale: { borderColor: "#2a2e39", rightOffset: 3 },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    localization: { locale: "es-ES" },
  });
  chart.subscribeCrosshairMove((p) => {
    const a = CAT[state.sel];
    if (!series || !p.time || !p.seriesData.get(series)) return setLegend(lastBars.at(-1), a);
    const d = p.seriesData.get(series);
    setLegend(d.close !== undefined ? { o: d.open, h: d.high, l: d.low, c: d.close } : { c: d.value }, a);
  });
}
function setLegend(b, a) {
  const el = $("#legend");
  if (!b) { el.textContent = ""; return; }
  const f = (x) => fmtPrice(x, a);
  el.textContent = b.o !== undefined && b.o !== b.c ? `A ${f(b.o)}  Máx ${f(b.h)}  Mín ${f(b.l)}  C ${f(b.c)}` : `Cierre ${f(b.c)}`;
}
function setStatus(msg, err) { const s = $("#status"); s.textContent = msg || ""; s.classList.toggle("err", !!err); }

function effType(a) { return a.src === "fund" ? "area" : state.type || "candles"; }

function draw(bars, a) {
  if (series) chart.removeSeries(series);
  const last = bars.at(-1).c, first = bars[0].c, up = last >= first;
  const d = decimals(last, a);
  const priceFormat = { type: "price", precision: d, minMove: 1 / 10 ** d };
  const shift = TF[state.tf].intraday ? -new Date().getTimezoneOffset() * 60 : 0; // hora local en intradía
  if (effType(a) === "candles") {
    series = chart.addCandlestickSeries({ upColor: UP, downColor: DN, borderVisible: false, wickUpColor: UP, wickDownColor: DN, priceFormat });
    series.setData(bars.map((b) => ({ time: b.t + shift, open: b.o, high: b.h, low: b.l, close: b.c })));
  } else {
    series = chart.addAreaSeries({ lineColor: up ? UP : DN, topColor: up ? "rgba(38,166,154,.32)" : "rgba(239,83,80,.32)", bottomColor: "rgba(19,23,34,0)", lineWidth: 2, priceFormat });
    series.setData(bars.map((b) => ({ time: b.t + shift, value: b.c })));
  }
  chart.applyOptions({ timeScale: { timeVisible: !!TF[state.tf].intraday, secondsVisible: false } });
  chart.timeScale().fitContent();
  lastBars = bars;
  setLegend(bars.at(-1), a);
}

async function loadChart() {
  const a = CAT[state.sel], tf = state.tf, my = ++token, c = TF[tf];
  $("#aName").textContent = a.name;
  $("#aSub").textContent = subtitle(a);
  if (series) series.setData([]);
  lastBars = [];
  $("#aPrice").textContent = "–";
  $("#aChg").textContent = "";
  setLegend(null, a);
  setStatus("Cargando…");
  try {
    let bars = normalize(await fetchBars(a, tf));
    if (!bars.length) throw new Error("Sin datos para este periodo");
    if (conv(a)) {
      const live = await fxLive();
      const ser = c.intraday ? null : await fxSeries(bars[0].t);
      bars = convertBars(bars, a, ser, live);
    }
    if (my !== token) return; // llegó otra petición más reciente
    draw(bars, a);
    const last = bars.at(-1).c, first = bars[0].c;
    $("#aPrice").textContent = fmtPrice(last, a);
    $("#aChg").className = cls(last - first);
    $("#aChg").textContent = `${fmtPct((last / first - 1) * 100)} en ${tf}`;
    const detail = state.details[a.id] || {};
    const info = [detail.source || "Fuente sin confirmar",
      detail.asOf ? "Última barra: " + fmtDate(detail.asOf) : "Fecha sin confirmar",
      isOld(a, detail) ? "Dato antiguo o recuperado de caché" : "", detail.approx || "",
      a.src === "fund" ? "Valor liquidativo diario" : "",
      a.src === "kraken" && tf === "TODO" ? "Histórico limitado por Kraken" : "",
      conv(a) && c.intraday ? "Conversión intradía al cambio actual, aproximada" : ""];
    setStatus(info.filter(Boolean).join(" · "), isOld(a, detail));
  } catch (e) {
    if (my !== token) return;
    setStatus(`No se pudo cargar ${a.name}: ${e.message}`, true);
  }
}

/* ============================================================
   Interfaz
   ============================================================ */
function syncControls() {
  $$("#curSeg button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cur === state.cur));
  $$("#tfSeg button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tf === state.tf));
  const a = CAT[state.sel], fund = a.src === "fund";
  $$("#typeSeg button").forEach((b) => { b.setAttribute("aria-pressed", b.dataset.type === effType(a)); b.disabled = fund && b.dataset.type === "candles"; });
}
function select(id) { state.sel = id; save(); syncControls(); renderWatch(); loadChart(); }

function renderCatalog() {
  const q = $("#q").value.trim().toLowerCase(), cat = $("#chips").dataset.cat || "all";
  const list = CATALOG.filter((a) => (cat === "all" || a.cat === cat) && (!q || `${a.name} ${a.id} ${a.isin || ""} ${a.sym || ""}`.toLowerCase().includes(q)));
  $("#catalog").innerHTML = list.map((a) => {
    const on = state.wl.includes(a.id);
    return `<li><div class="t"><div>${a.name}</div><small>${subtitle(a)}</small></div>
      <button data-toggle="${a.id}" class="${on ? "on" : ""}">${on ? "Quitar" : "Añadir"}</button></li>`;
  }).join("") || `<li class="muted">Nada coincide con la búsqueda.</li>`;
  $$("#chips button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cat === cat));
}

function toggleAsset(id) {
  let selChanged = false;
  if (state.wl.includes(id)) {
    if (state.wl.length === 1) return;
    state.wl = state.wl.filter((x) => x !== id);
    if (state.sel === id) { state.sel = state.wl[0]; selChanged = true; }
  } else { state.wl.push(id); }
  save(); renderWatch(); renderCatalog(); syncControls();
  loadQuotes().then(renderWatch);
  if (selChanged) loadChart();
}

function bind() {
  $("#curSeg").onclick = (e) => {
    const c = e.target.dataset.cur; if (!c || c === state.cur) return;
    state.cur = c; save(); syncControls(); renderWatch(); loadChart();
  };
  $("#tfSeg").onclick = (e) => { const t = e.target.dataset.tf; if (t) { state.tf = t; save(); syncControls(); loadChart(); } };
  $("#typeSeg").onclick = (e) => { const t = e.target.dataset.type; if (t && !e.target.disabled) { state.type = t; save(); syncControls(); loadChart(); } };
  $("#wl").onclick = (e) => {
    const del = e.target.closest("[data-del]");
    if (del) { e.stopPropagation(); toggleAsset(del.dataset.del); return; }
    const bell = e.target.closest("[data-bell]");
    if (bell) { e.stopPropagation(); openAlerts(bell.dataset.bell); return; }
    if (e.target.closest("[data-grip]")) return;
    const row = e.target.closest(".row"); if (row) select(row.dataset.id);
  };
  $("#wl").onkeydown = (e) => { if (e.key === "Enter") { const row = e.target.closest(".row"); if (row && e.target === row) select(row.dataset.id); } };
  const dlg = $("#dlg");
  $("#btnAdd").onclick = () => { renderCatalog(); dlg.showModal(); };
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  let raf; $("#q").oninput = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(renderCatalog); };
  $("#chips").onclick = (e) => { if (e.target.dataset.cat) { $("#chips").dataset.cat = e.target.dataset.cat; renderCatalog(); } };
  $("#catalog").onclick = (e) => { const id = e.target.dataset.toggle; if (id) toggleAsset(id); };
}

/* ============================================================
   Reordenar la watchlist arrastrando (ratón y táctil)
   ============================================================ */
let dragging = false;
function initDrag() {
  const list = $("#wl");
  let drag = null;
  list.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest("[data-grip]");
    if (!grip) return;
    const row = grip.closest(".row");
    drag = { row, pid: e.pointerId };
    try { grip.setPointerCapture(e.pointerId); } catch { /* navegadores sin captura */ }
    row.classList.add("dragging");
    dragging = true;
    e.preventDefault();
  });
  list.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const over = el && el.closest && el.closest(".row");
    if (over && over !== drag.row && over.parentNode === list) {
      const r = over.getBoundingClientRect();
      list.insertBefore(drag.row, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
    }
    const w = $(".watch");
    if (e.clientY < 90) { window.scrollBy(0, -14); w.scrollTop -= 14; }
    else if (e.clientY > innerHeight - 90) { window.scrollBy(0, 14); w.scrollTop += 14; }
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    drag.row.classList.remove("dragging");
    state.wl = $$("#wl .row").map((r) => r.dataset.id);
    save();
    drag = null; dragging = false;
  };
  list.addEventListener("pointerup", end);
  list.addEventListener("pointercancel", end);
}

/* ============================================================
   Avisos de precio (se comprueban en cada refresco mientras la app está abierta)
   kind: above (precio ≥) · below (precio ≤) · up (sube X %) · down (baja X %)
   ============================================================ */
let alerts = LS.get("alerts", []).filter((x) => CAT[x.asset]);
let alertAsset = null;
const saveAlerts = () => LS.set("alerts", alerts);
const describe = (x, a) => x.kind === "above" || x.kind === "below"
  ? `Precio ${x.kind === "above" ? "≥" : "≤"} ${fmtCur(x.value, a, x.cur)}`
  : `${x.kind === "up" ? "Sube" : "Baja"} un ${x.value} % (desde ${x.refTxt || "–"})`;

function toast(msg) {
  const d = document.createElement("div");
  d.className = "toast"; d.textContent = msg; d.onclick = () => d.remove();
  $("#toasts").appendChild(d);
  setTimeout(() => d.remove(), 30000);
}
function notify(title, body) {
  toast(`${title} — ${body}`);
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const opts = { body, icon: "icons/icon-192.png", tag: title, vibrate: [200, 100, 200] };
  const fallback = () => { try { new Notification(title, opts); } catch { /* no disponible */ } };
  if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then((r) => r.showNotification(title, opts)).catch(fallback);
  else fallback();
}

function checkAlerts() {
  let changed = false;
  for (const x of alerts) {
    if (x.fired) continue;
    const a = CAT[x.asset], q = state.quotes[x.asset];
    if (!a || !q || q.err || isOld(a, q) || q.approx || q.synthetic) continue;
    let hit = false, msg = "";
    if (x.kind === "above" || x.kind === "below") {
      if (conv(a, x.cur) && !state.fxLive) continue; // falta el tipo de cambio
      const price = q.p * factor(a, state.fxLive || 1, x.cur);
      hit = x.kind === "above" ? price >= x.value : price <= x.value;
      msg = `${fmtCur(price, a, x.cur)} (aviso ${x.kind === "above" ? "≥" : "≤"} ${fmtCur(x.value, a, x.cur)})`;
    } else if (x.ref) {
      const pct = (q.p / x.ref - 1) * 100;
      hit = x.kind === "up" ? pct >= x.value : pct <= -x.value;
      msg = `${fmtPct(pct)} desde ${x.refTxt}`;
    }
    if (hit) { x.fired = Date.now(); changed = true; notify(`Aviso · ${a.name}`, msg); }
  }
  if (changed) { saveAlerts(); renderWatch(); if ($("#alertDlg").open) renderAlerts(); }
}

function alertHint() {
  const a = CAT[alertAsset], k = $("#alKind").value;
  $("#alVal").placeholder = k === "above" || k === "below" ? `Precio${a.noconv ? "" : " en " + state.cur}` : "Porcentaje, p. ej. 5";
}
function renderAlerts() {
  const a = CAT[alertAsset], q = state.quotes[alertAsset];
  $("#alTitle").textContent = a.name;
  $("#alNow").textContent = "Precio actual: " + (q && !q.err ? fmtPrice(q.p * factor(a, state.fxLive || 1), a) : "–");
  const mine = alerts.filter((x) => x.asset === alertAsset);
  $("#alList").innerHTML = mine.map((x) => `<li><div class="t"><div>${describe(x, a)}</div>
    <small>${x.fired ? "Disparado el " + new Date(x.fired).toLocaleString("es-ES") : "Activo"}</small></div>
    ${x.fired ? `<button data-rearm="${x.id}">Reactivar</button>` : ""}<button data-delal="${x.id}">Borrar</button></li>`).join("") || `<li class="muted">Sin avisos para este activo.</li>`;
  const perm = "Notification" in window ? Notification.permission : "unsupported";
  $("#alPerm").textContent = perm === "granted" ? "" : perm === "denied" || perm === "unsupported"
    ? "Las notificaciones del sistema están bloqueadas o no disponibles: solo verás el aviso dentro de la app." : "Al crear el aviso se te pedirá permiso para notificaciones.";
  alertHint();
}
function openAlerts(id) { alertAsset = id; $("#alMsg").textContent = ""; renderAlerts(); $("#alertDlg").showModal(); }

function bindAlerts() {
  const dlg = $("#alertDlg");
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  $("#alKind").onchange = alertHint;
  $("#alAdd").onclick = () => {
    const kind = $("#alKind").value, v = parseFloat($("#alVal").value.replace(",", "."));
    const a = CAT[alertAsset], q = state.quotes[alertAsset], msg = $("#alMsg");
    if (!(v > 0)) { msg.textContent = "Escribe un número mayor que 0."; return; }
    if (!q || q.err) { msg.textContent = "Todavía no hay precio actual de este activo; inténtalo en unos segundos."; return; }
    if (conv(a) && !state.fxLive) { msg.textContent = "Falta el tipo de cambio; inténtalo en unos segundos."; return; }
    const shown = q.p * factor(a, state.fxLive || 1);
    alerts.push({ id: Date.now().toString(36), asset: alertAsset, kind, value: v, cur: a.noconv ? null : state.cur, ref: q.p, refTxt: fmtPrice(shown, a), fired: null });
    saveAlerts(); $("#alVal").value = ""; msg.textContent = "Aviso creado.";
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().then(renderAlerts);
    renderAlerts(); renderWatch(); checkAlerts();
  };
  $("#alList").onclick = (e) => {
    const del = e.target.dataset.delal, re = e.target.dataset.rearm;
    if (del) alerts = alerts.filter((x) => x.id !== del);
    if (re) {
      const x = alerts.find((y) => y.id === re), a = CAT[x.asset], q = state.quotes[x.asset];
      x.fired = null;
      if (q && !q.err) { x.ref = q.p; x.refTxt = fmtPrice(q.p * factor(a, state.fxLive || 1), a); }
    }
    if (del || re) { saveAlerts(); renderAlerts(); renderWatch(); }
  };
}

/* ============================================================
   Arranque
   ============================================================ */
bind(); bindAlerts(); initDrag(); syncControls(); initChart(); renderWatch();
loadChart();
loadQuotes().then(renderWatch);
setInterval(() => { if (!document.hidden || alerts.some((x) => !x.fired)) loadQuotes().then(renderWatch); }, TTL_LIVE + 3000);
if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
