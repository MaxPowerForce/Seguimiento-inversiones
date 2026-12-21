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

function pruneCache() {
  const items = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k.startsWith("c:")) continue;
    try { const e = JSON.parse(localStorage.getItem(k)); items.push([k, e.t + e.ttl]); } catch { items.push([k, 0]); }
  }
  items.sort((a, b) => a[1] - b[1]).slice(0, Math.ceil(items.length / 2)).forEach(([k]) => localStorage.removeItem(k));
}
const cache = {
  get(k) { const e = LS.get("c:" + k); return e && Date.now() - e.t < e.ttl ? e.v : null; },
  set(k, v, ttl) {
    const s = JSON.stringify({ t: Date.now(), ttl, v });
    try { localStorage.setItem("c:" + k, s); } catch { pruneCache(); try { localStorage.setItem("c:" + k, s); } catch { /* sin espacio */ } }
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
    .catch((e) => { const old = LS.get("c:" + key); if (old) return old.v; throw e; })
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
const TTL_LIVE = 3 * MIN;    // cripto, divisas, índices: pocos minutos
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
  // Criptomonedas (Binance, cotizan en USDT ≈ USD)
  A("BTC", "Bitcoin", "crypto", "binance", { sym: "BTCUSDT" }),
  A("ETH", "Ethereum", "crypto", "binance", { sym: "ETHUSDT" }),
  A("TRX", "Tron", "crypto", "binance", { sym: "TRXUSDT" }),
  A("BNB", "BNB", "crypto", "binance", { sym: "BNBUSDT" }),
  A("SOL", "Solana", "crypto", "binance", { sym: "SOLUSDT" }),
  A("XRP", "XRP", "crypto", "binance", { sym: "XRPUSDT" }),
  A("ADA", "Cardano", "crypto", "binance", { sym: "ADAUSDT" }),
  A("DOGE", "Dogecoin", "crypto", "binance", { sym: "DOGEUSDT" }),
  A("LINK", "Chainlink", "crypto", "binance", { sym: "LINKUSDT" }),
  A("LTC", "Litecoin", "crypto", "binance", { sym: "LTCUSDT" }),
  A("AVAX", "Avalanche", "crypto", "binance", { sym: "AVAXUSDT" }),
  // Índices, materias primas y divisas (Yahoo Finance vía proxy)
  A("XAU", "Oro (spot XAU/USD)", "mkt", "yahoo", { sym: "XAUUSD=X" }),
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
const subtitle = (a) => (a.isin ? `${a.isin} · VL diario` : a.src === "binance" ? `${a.sym} · Binance` : a.sym);

/* ============================================================
   Estado
   ============================================================ */
const TF = {
  "1D":   { bn: ["5m", 288],  yh: ["1d", "5m"],  intraday: true,  fundBars: 5 },
  "1S":   { bn: ["30m", 336], yh: ["5d", "30m"], intraday: true,  fundBars: 10 },
  "1M":   { bn: ["4h", 186],  yh: ["1mo", "1d"], days: 31 },
  "6M":   { bn: ["1d", 183],  yh: ["6mo", "1d"], days: 183 },
  "1A":   { bn: ["1d", 365],  yh: ["1y", "1d"],  days: 366 },
  "TODO": { bn: ["1w", 1000], yh: ["max", "1wk"], days: Infinity },
};
const state = {
  cur: LS.get("cur", "EUR"),
  wl: LS.get("wl", DEFAULT_WL).filter((id) => CAT[id]),
  sel: LS.get("sel", "IWDS"),
  tf: LS.get("tf", "1A"),
  type: LS.get("type", null), // null = automático (área en fondos, velas en el resto)
  quotes: {},
  fxLive: null,
};
if (!state.wl.length) state.wl = [...DEFAULT_WL];
if (!state.wl.includes(state.sel)) state.sel = state.wl[0];
const save = () => { LS.set("cur", state.cur); LS.set("wl", state.wl); LS.set("sel", state.sel); LS.set("tf", state.tf); LS.set("type", state.type); };

/* ============================================================
   Divisa: EUR <-> USD
   Activos en EUR -> USD: x tipo · Activos en USD -> EUR: / tipo · tipo = USD por 1 EUR
   ============================================================ */
const BINANCE = "https://data-api.binance.vision/api/v3"; // endpoint público con CORS
const FRANK = "https://api.frankfurter.dev/v1";

const conv = (a) => (a.noconv || a.cur === state.cur ? null : a.cur === "EUR" ? "mul" : "div");
const factor = (a, rate) => { const m = conv(a); return !m ? 1 : m === "mul" ? rate : 1 / rate; };

function fxLive() {
  return cached("fx:live", TTL_LIVE, async () => {
    try { return +(await jget(`${BINANCE}/ticker/price?symbol=EURUSDT`)).price; }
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
  if (!series.length || t >= series[series.length - 1][0]) return live;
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
  if (a.src === "binance") {
    const [iv, lim] = c.bn;
    return cached(`bn:${a.sym}:${tf}`, TTL_LIVE, async () => {
      const r = await jget(`${BINANCE}/klines?symbol=${a.sym}&interval=${iv}&limit=${lim}`);
      return r.map((k) => ({ t: Math.floor(k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
    });
  }
  if (a.src === "yahoo") {
    const [range, interval] = c.yh;
    const d = await cached(`yh:${a.sym}:${tf}`, TTL_LIVE, () => jget(`/api/asset?type=yahoo&symbol=${encodeURIComponent(a.sym)}&range=${range}&interval=${interval}`));
    return d.bars;
  }
  // Fondo: se descarga el histórico completo SOLO del activo seleccionado y se recorta aquí
  const d = await cached(`fund:${a.isin}`, TTL_FUND, () => jget(`/api/asset?type=fund&isin=${a.isin}`));
  if (c.fundBars) return d.bars.slice(-c.fundBars);
  const cut = c.days === Infinity ? 0 : Date.now() / 1000 - c.days * 86400;
  return d.bars.filter((b) => b.t >= cut);
}

// Cotización para la watchlist: solo precio actual y cierre anterior, en la divisa base del activo
async function loadQuotes() {
  const items = state.wl.map((id) => CAT[id]);
  const jobs = [];
  const bn = items.filter((a) => a.src === "binance");
  if (bn.length) {
    const syms = bn.map((a) => a.sym);
    jobs.push(
      cached("bn:24h:" + syms.join(), TTL_LIVE, () => jget(`${BINANCE}/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(syms))}`))
        .then((arr) => arr.forEach((t) => { state.quotes[bn.find((a) => a.sym === t.symbol).id] = { p: +t.lastPrice, prev: +t.openPrice }; }))
        .catch(() => bn.forEach((a) => { state.quotes[a.id] = state.quotes[a.id] || { err: true }; }))
    );
  }
  for (const a of items.filter((x) => x.src === "yahoo")) {
    jobs.push(
      cached(`yq:${a.sym}`, TTL_LIVE, () => jget(`/api/asset?type=yahoo&symbol=${encodeURIComponent(a.sym)}&range=5d&interval=1d`))
        .then((d) => { const b = d.bars; state.quotes[a.id] = { p: d.meta.price ?? b.at(-1).c, prev: b.length > 1 ? b.at(-2).c : b.at(-1).c }; })
        .catch(() => { state.quotes[a.id] = state.quotes[a.id] || { err: true }; })
    );
  }
  for (const a of items.filter((x) => x.src === "fund")) {
    jobs.push(
      cached(`fq:${a.isin}`, TTL_FUND, () => jget(`/api/asset?type=fund&isin=${a.isin}&last=6`))
        .then((d) => { state.quotes[a.id] = { p: d.meta.price, prev: d.meta.prev, date: d.bars.at(-1).t }; })
        .catch((e) => { state.quotes[a.id] = state.quotes[a.id] || { err: true, msg: e.message }; })
    );
  }
  if (items.some((a) => conv(a))) jobs.push(fxLive().then((r) => { state.fxLive = r; }).catch(() => {}));
  await Promise.allSettled(jobs);
}

/* ============================================================
   Formato
   ============================================================ */
const decimals = (p, a) => (a && a.noconv ? 5 : Math.abs(p) >= 10 ? 2 : Math.abs(p) >= 1 ? 3 : Math.abs(p) >= 0.1 ? 4 : 5);
const fmtPrice = (p, a) => {
  const d = decimals(p, a);
  return new Intl.NumberFormat("es-ES", a && a.noconv
    ? { minimumFractionDigits: d, maximumFractionDigits: d }
    : { style: "currency", currency: state.cur, minimumFractionDigits: Math.min(2, d), maximumFractionDigits: d }).format(p);
};
const fmtPct = (x) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(x) + "%";
const cls = (x) => (x > 0 ? "up" : x < 0 ? "down" : "muted");
const fmtDate = (t) => new Date(t * 1000).toLocaleDateString("es-ES", { timeZone: "UTC" });

/* ============================================================
   Watchlist
   ============================================================ */
function renderWatch() {
  $("#wl").innerHTML = state.wl.map((id) => {
    const a = CAT[id], q = state.quotes[id];
    let price = "–", chg = "";
    if (q && !q.err) {
      const f = factor(a, state.fxLive || 1);
      price = fmtPrice(q.p * f, a);
      const pct = q.prev ? (q.p / q.prev - 1) * 100 : 0;
      chg = `<small class="${cls(pct)}">${fmtPct(pct)}</small>`;
    } else if (q && q.err) { chg = `<small class="down" title="${q.msg || ""}">sin datos</small>`; }
    return `<li class="row" role="button" tabindex="0" data-id="${id}" ${id === state.sel ? 'aria-current="true"' : ""}>
      <div><div class="n">${a.name}</div><div class="s">${subtitle(a)}</div></div>
      <div class="p">${price}${chg}</div>
      <button class="x" data-del="${id}" aria-label="Quitar ${a.name}" title="Quitar">×</button></li>`;
  }).join("");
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
  setStatus("Cargando…");
  try {
    let bars = normalize(await fetchBars(a, tf));
    if (!bars.length) throw new Error("Sin datos para este periodo");
    if (conv(a)) {
      const live = await fxLive();
      const ser = c.intraday ? null : await fxSeries(bars[0].t).catch(() => null);
      bars = convertBars(bars, a, ser, live);
    }
    if (my !== token) return; // llegó otra petición más reciente
    draw(bars, a);
    const last = bars.at(-1).c, first = bars[0].c;
    $("#aPrice").textContent = fmtPrice(last, a);
    $("#aChg").className = cls(last - first);
    $("#aChg").textContent = `${fmtPct((last / first - 1) * 100)} en ${tf}`;
    setStatus(a.src === "fund" ? `Valor liquidativo a ${fmtDate(bars.at(-1).t)} · los fondos publican un único precio al día` : "");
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
   Arranque
   ============================================================ */
bind(); syncControls(); initChart(); renderWatch();
loadChart();
loadQuotes().then(renderWatch);
setInterval(() => { if (!document.hidden) loadQuotes().then(renderWatch); }, TTL_LIVE);
if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
