import { useEffect, useMemo, useRef, useState } from "react";
import { CAT, subtitle } from "./data/catalog.js";
import { convertPrice, getBars, getQuotes, getRate, LIVE_TTL, PERIODS } from "./services/market.js";
import { loadPreferences, savePreferences } from "./services/storage.js";
import { evaluateAlert } from "./services/alerts.js";
import Chart from "./components/Chart.jsx";
import CatalogDialog from "./components/CatalogDialog.jsx";
import AlertDialog from "./components/AlertDialog.jsx";
import "./styles/app.css";

const EMPTY = [];
const formatNumber = (n) => new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 2, maximumFractionDigits: Math.abs(n) < 1 ? 8 : 3,
}).format(n);
const percent = (n) => new Intl.NumberFormat("es-ES", { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(n);
const direction = (n) => n > 0 ? "up" : n < 0 ? "down" : "muted";
const dateText = (time, dateOnly = false) => new Date(time * 1000).toLocaleString("es-ES", dateOnly
  ? { dateStyle: "short", timeZone: "UTC" }
  : { dateStyle: "short", timeStyle: "short" });

function priceText(price, asset, currency) {
  if (!Number.isFinite(price)) return "–";
  return formatNumber(price) + " " + (asset.noconv ? asset.unit || "EUR/USD" : currency);
}

function converted(price, asset, currency, rate) {
  if (!Number.isFinite(price)) return null;
  try { return convertPrice(price, asset, currency, rate); } catch { return null; }
}

function notify(message) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (navigator.serviceWorker?.controller) {
    navigator.serviceWorker.ready.then((r) => r.showNotification("Aviso de precio", { body: message, icon: "/icons/icon-192.png" })).catch(() => {});
  } else {
    try { new Notification("Aviso de precio", { body: message }); } catch { /* navegador sin soporte */ }
  }
}

export default function App() {
  const [prefs, setPrefs] = useState(loadPreferences);
  const [quotes, setQuotes] = useState({});
  const [rate, setRate] = useState(null);
  const [chart, setChart] = useState({ bars: EMPTY, key: "", loading: true });
  const [dialog, setDialog] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [refresh, setRefresh] = useState(0);
  const notified = useRef(new Set());
  const { wl, sel, tf, cur, type, alerts } = prefs;
  const asset = CAT[sel];
  const chartType = asset.src === "fund" ? "area" : type || "candles";
  const chartKey = [sel, tf, cur].join(":");
  const monitored = useMemo(() => [...new Set([...wl, ...alerts.filter((a) => !a.fired).map((a) => a.asset)])], [wl, alerts]);

  useEffect(() => { savePreferences(prefs); }, [prefs]);
  useEffect(() => {
    const timer = setInterval(() => setRefresh((n) => n + 1), LIVE_TTL + 3000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      const [q, fx] = await Promise.all([
        getQuotes(monitored.map((id) => CAT[id])).catch(() => ({})),
        getRate().catch(() => null),
      ]);
      if (!active) return;
      setQuotes(q); setRate(fx);
    }
    load();
    return () => { active = false; };
  }, [monitored, refresh]);

  useEffect(() => {
    const triggered = alerts.filter((a) => !notified.current.has(a.id) && evaluateAlert(a, CAT[a.asset], quotes[a.asset], rate));
    if (!triggered.length) return;
    const ids = new Set(triggered.map((a) => a.id));
    triggered.forEach((a) => notified.current.add(a.id));
    const messages = triggered.map((a) => ({ id: a.id, message: CAT[a.asset].name + " · aviso de precio" }));
    setToasts((old) => [...old, ...messages]);
    messages.forEach((m) => notify(m.message));
    setPrefs((old) => ({ ...old, alerts: old.alerts.map((a) => ids.has(a.id) ? { ...a, fired: Date.now() } : a) }));
  }, [alerts, quotes, rate]);

  useEffect(() => {
    let active = true;
    setChart({ bars: EMPTY, key: chartKey, loading: true });
    getBars(asset, tf, cur).then(({ bars, meta }) => {
      if (active) setChart({ bars, meta, key: chartKey, loading: false });
    }).catch((error) => {
      if (active) setChart({ bars: EMPTY, key: chartKey, loading: false, error: error.message });
    });
    return () => { active = false; };
  }, [asset, tf, cur, chartKey]);

  function update(patch) { setPrefs((old) => ({ ...old, ...patch })); }
  function toggle(id) {
    setPrefs((old) => {
      if (!old.wl.includes(id)) return { ...old, wl: [...old.wl, id] };
      if (old.wl.length === 1) return old;
      const list = old.wl.filter((x) => x !== id);
      return { ...old, wl: list, sel: old.sel === id ? list[0] : old.sel };
    });
  }
  function move(id, offset) {
    const list = [...wl], i = list.indexOf(id), j = i + offset;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    update({ wl: list });
  }
  function addAlert(kind, value) {
    const a = CAT[dialog], q = quotes[dialog];
    if (!a || !q || q.fallback || (!a.noconv && a.cur !== cur && !rate)) return false;
    const entry = { id: crypto.randomUUID(), asset: dialog, kind, value, cur: a.noconv ? null : cur, ref: q.price, fired: null };
    update({ alerts: [...alerts, entry] });
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    return true;
  }
  function rearm(id) {
    notified.current.delete(id);
    update({ alerts: alerts.map((a) => a.id === id ? { ...a, fired: null, ref: quotes[a.asset]?.price || a.ref } : a) });
  }
  const bars = chart.key === chartKey ? chart.bars : EMPTY;
  const change = bars.length ? bars.at(-1).c / bars[0].c - 1 : null;
  const activeDialogAsset = CAT[dialog];

  return <>
    <header className="top">
      <div className="brand"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l5-6 4 3 8-9" fill="none" stroke="#2962ff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>Cartera</div>
      <div className="grow" />
      <div className="seg" role="group" aria-label="Divisa">{["EUR", "USD"].map((c) => <button key={c} aria-pressed={cur === c} onClick={() => update({ cur: c })}>{c}</button>)}</div>
      <button className="btn" onClick={() => setDialog("catalog")}>Añadir activo</button>
    </header>
    <main>
      <section className="chartpane">
        <div className="head">
          <div className="title"><h1>{asset.name}</h1><span className="muted">{subtitle(asset)}</span></div>
          <div className="price"><b>{bars.length ? priceText(bars.at(-1).c, asset, cur) : "–"}</b>
            {change !== null && <span className={direction(change)}>{percent(change)} en {tf}</span>}</div>
        </div>
        <div className="bar">
          <div className="seg" role="group" aria-label="Periodo">{Object.keys(PERIODS).map((p) => <button key={p} aria-pressed={tf === p} onClick={() => update({ tf: p })}>{p}</button>)}</div>
          <div className="seg" role="group" aria-label="Tipo de gráfico">{[["area", "Área"], ["candles", "Velas"]].map(([t, label]) => <button key={t} disabled={asset.src === "fund" && t === "candles"} aria-pressed={chartType === t} onClick={() => update({ type: t })}>{label}</button>)}</div>
        </div>
        <Chart bars={bars} type={chartType} intraday={PERIODS[tf].intraday} formatPrice={(n) => priceText(n, asset, cur)} />
        <div className="chart-status" role="status">
          {chart.loading ? "Cargando…" : chart.error || (asset.src === "fund" && bars.length ? "VL a " + new Date(bars.at(-1).t * 1000).toLocaleDateString("es-ES", { timeZone: "UTC" }) : "")}
          {chart.meta?.fallback && " · Respaldo: " + asset.alt + " (futuro)"}
          {chart.meta?.synthetic && " · Cruce sintético"}
          {asset.src === "yahoo" && chart.meta?.marketTime && " · Último dato: " + dateText(chart.meta.marketTime)}
        </div>
      </section>
      <aside className="watch" aria-label="Lista de seguimiento">
        <h2>Lista de seguimiento</h2>
        <ul>{wl.map((id, index) => {
          const a = CAT[id], q = quotes[id], price = converted(q?.price, a, cur, rate);
          const delta = q?.prev > 0 ? q.price / q.prev - 1 : null;
          return <li key={id} className={"row" + (id === sel ? " selected" : "")}>
            <button className="row-main" aria-current={id === sel ? "true" : undefined} onClick={() => update({ sel: id })}>
              <span className="nm"><span className="n">{a.name}</span><small>{q?.fallback ? (q.symbol || a.alt) + " · futuro de respaldo" : subtitle(a)}</small>
                {q?.time && (a.src === "fund" || a.src === "yahoo") && <small>Último dato: {dateText(q.time, a.src === "fund")}</small>}
              </span>
              <span className="p">{q?.error ? "Sin datos" : priceText(price, a, cur)}{delta !== null && <small className={direction(delta)}>{percent(delta)}</small>}</span>
            </button>
            <div className="row-actions">
              <button title="Avisos" aria-label={"Avisos de " + a.name} onClick={() => setDialog(id)}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M14 21a2 2 0 0 1-4 0"/></svg>
              </button>
              <button title="Subir" disabled={!index} aria-label={"Subir " + a.name} onClick={() => move(id, -1)}>↑</button>
              <button title="Bajar" disabled={index === wl.length - 1} aria-label={"Bajar " + a.name} onClick={() => move(id, 1)}>↓</button>
              <button title="Quitar" disabled={wl.length === 1} aria-label={"Quitar " + a.name} onClick={() => toggle(id)}>×</button>
            </div>
          </li>;
        })}</ul>
      </aside>
    </main>
    <footer className="credits">Gráficos con <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™</a></footer>
    {dialog === "catalog" && <CatalogDialog list={wl} onToggle={toggle} onClose={() => setDialog(null)} />}
    {activeDialogAsset && <AlertDialog asset={activeDialogAsset} quote={quotes[dialog]} alerts={alerts.filter((a) => a.asset === dialog)} onAdd={addAlert}
      onDelete={(id) => update({ alerts: alerts.filter((a) => a.id !== id) })} onRearm={rearm} onClose={() => setDialog(null)} />}
    <div id="toasts" aria-live="polite">{toasts.map((t) => <button className="toast" key={t.id} onClick={() => setToasts((old) => old.filter((x) => x.id !== t.id))}>{t.message} ×</button>)}</div>
  </>;
}
