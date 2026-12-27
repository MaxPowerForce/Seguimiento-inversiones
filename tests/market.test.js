import test from "node:test";
import assert from "node:assert/strict";
import { convertPrice, normalizeBars, rateAt } from "../src/services/market.js";
import { evaluateAlert } from "../src/services/alerts.js";
import { CAT, CATALOG, DEFAULT_WL } from "../src/data/catalog.js";

test("el catálogo tiene identificadores únicos y una lista inicial válida", () => {
  assert.equal(new Set(CATALOG.map((a) => a.id)).size, CATALOG.length);
  assert.ok(DEFAULT_WL.every((id) => CAT[id]));
});

test("normaliza barras, elimina duplicados y descarta valores inválidos", () => {
  const bar = { t: 20, o: 2, h: 4, l: 1, c: 3 };
  assert.deepEqual(normalizeBars([bar, { ...bar, t: 10 }, bar, { ...bar, t: 30, c: NaN }, { ...bar, t: 40, h: 1 }]), [{ ...bar, t: 10 }, bar]);
});

test("convierte EUR y USD y conserva pares sin conversión", () => {
  assert.equal(convertPrice(10, { cur: "EUR" }, "USD", 1.2), 12);
  assert.equal(convertPrice(12, { cur: "USD" }, "EUR", 1.2), 10);
  assert.equal(convertPrice(3, { cur: "BTC", noconv: true }, "EUR", null), 3);
  assert.throws(() => convertPrice(10, { cur: "USD" }, "EUR", null));
});

test("usa el último tipo histórico disponible sin consultar el futuro", () => {
  assert.equal(rateAt([[10, 1.1], [20, 1.2]], 19), 1.1);
  assert.equal(rateAt([[10, 1.1], [20, 1.2]], 20), 1.2);
  assert.throws(() => rateAt([[10, 1.1]], 9));
});

test("evalúa avisos en su moneda y omite avisos disparados o sin datos", () => {
  const asset = { cur: "USD" }, quote = { price: 120 };
  assert.equal(evaluateAlert({ kind: "above", value: 99, cur: "EUR" }, asset, quote, 1.2), true);
  assert.equal(evaluateAlert({ kind: "above", value: 99, cur: "EUR" }, asset, quote, null), false);
  assert.equal(evaluateAlert({ kind: "up", value: 10, ref: 100 }, asset, quote, null), true);
  assert.equal(evaluateAlert({ kind: "down", value: 10, ref: 150 }, asset, quote, null), true);
  assert.equal(evaluateAlert({ kind: "above", value: 1, fired: 1 }, asset, quote, 1), false);
  assert.equal(evaluateAlert({ kind: "above", value: 1 }, asset, { error: true }, 1), false);
  assert.equal(evaluateAlert({ kind: "above", value: 1 }, asset, { price: 120, fallback: true }, 1), false);
});
