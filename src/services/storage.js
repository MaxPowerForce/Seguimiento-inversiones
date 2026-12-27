import { CAT, DEFAULT_WL } from "../data/catalog.js";
import { PERIODS } from "./market.js";

function read(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch { return fallback; }
}

export function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* almacenamiento no disponible */ }
}

export function loadPreferences() {
  const saved = read("wl", DEFAULT_WL);
  const list = Array.isArray(saved) ? [...new Set(saved.filter((id) => CAT[id]))] : [];
  const wl = list.length ? list : [...DEFAULT_WL];
  const sel = read("sel", wl[0]);
  const tf = read("tf", "1A");
  const cur = read("cur", "EUR");
  const type = read("type", null);
  const alerts = read("alerts", []);
  return {
    wl, sel: wl.includes(sel) ? sel : wl[0], tf: Object.hasOwn(PERIODS, tf) ? tf : "1A",
    cur: ["EUR", "USD"].includes(cur) ? cur : "EUR",
    type: ["area", "candles"].includes(type) ? type : null,
    alerts: Array.isArray(alerts) ? alerts.filter((a) => a && CAT[a.asset] && ["above", "below", "up", "down"].includes(a.kind) && Number.isFinite(a.value) && a.value > 0) : [],
  };
}

export function savePreferences(prefs) {
  for (const key of ["wl", "sel", "tf", "cur", "type", "alerts"]) write(key, prefs[key]);
}
