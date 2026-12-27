import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker/index.js";
import { mergeFundHistory, parseFtRows } from "../src/worker/asset.js";

test("rechaza proveedores y símbolos fuera del catálogo", async () => {
  for (const query of ["type=yahoo&symbol=INVALID", "type=fund&isin=XX0000000000", "type=kticker&pairs=UNKNOWN", "type=kohlc&pair=UNKNOWN&interval=5"]) {
    const response = await worker.fetch(new Request("https://example.test/api/asset?" + query), {});
    assert.equal(response.status, 400);
  }
});

test("rechaza métodos y rutas de API desconocidos", async () => {
  assert.equal((await worker.fetch(new Request("https://example.test/api/asset", { method: "POST" }), {})).status, 405);
  assert.equal((await worker.fetch(new Request("https://example.test/api/other"), {})).status, 404);
});

test("entrega los archivos estáticos al binding", async () => {
  const expected = new Response("ok");
  assert.equal(await worker.fetch(new Request("https://example.test/"), { ASSETS: { fetch: () => expected } }), expected);
});

test("ignora filas de FT sin fecha o precio", () => {
  assert.deepEqual(parseFtRows("<table><tr><td>sin fecha</td><td>n/a</td></tr></table>"), []);
});

test("sustituye el tramo agrupado por los valores diarios recientes", () => {
  const history = [{ t: 1, c: 1 }, { t: 5, c: 5 }, { t: 9, c: 9 }];
  const recent = [{ t: 6, c: 6 }, { t: 10, c: 10 }];
  assert.deepEqual(mergeFundHistory(history, recent), [history[0], history[1], ...recent]);
});
