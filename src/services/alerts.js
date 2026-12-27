import { convertPrice } from "./market.js";

export function evaluateAlert(alert, asset, quote, rate) {
  if (alert.fired || !quote || quote.error || quote.fallback || !(quote.price > 0)) return false;
  if (alert.kind === "above" || alert.kind === "below") {
    try {
      const price = convertPrice(quote.price, asset, alert.cur || asset.cur, rate);
      return alert.kind === "above" ? price >= alert.value : price <= alert.value;
    } catch { return false; }
  }
  if (!(alert.ref > 0)) return false;
  const change = (quote.price / alert.ref - 1) * 100;
  return alert.kind === "up" ? change >= alert.value : change <= -alert.value;
}
