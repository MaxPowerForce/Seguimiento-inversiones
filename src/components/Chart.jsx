import { useEffect, useRef } from "react";
import { createChart, CrosshairMode } from "lightweight-charts";

export default function Chart({ bars, type, intraday, formatPrice }) {
  const container = useRef(null);
  const instance = useRef(null);
  const legend = useRef(null);
  const format = useRef(formatPrice);
  format.current = formatPrice;

  useEffect(() => {
    const chart = createChart(container.current, {
      autoSize: true,
      layout: { background: { type: "solid", color: "#131722" }, textColor: "#d1d4dc" },
      grid: { vertLines: { color: "#1e222d" }, horzLines: { color: "#1e222d" } },
      rightPriceScale: { borderColor: "#2a2e39" },
      timeScale: { borderColor: "#2a2e39", rightOffset: 3 },
      crosshair: { mode: CrosshairMode.Normal },
      localization: { locale: "es-ES" },
    });
    instance.current = chart;
    return () => { instance.current = null; chart.remove(); };
  }, []);

  useEffect(() => {
    const chart = instance.current;
    if (!chart || !bars.length) {
      if (legend.current) legend.current.textContent = "";
      return;
    }
    const last = bars.at(-1).c;
    const precision = last >= 10 ? 2 : last >= 1 ? 3 : 6;
    const priceFormat = { type: "price", precision, minMove: 10 ** -precision };
    const up = last >= bars[0].c;
    const color = up ? "#26a69a" : "#ef5350";
    const series = type === "candles"
      ? chart.addCandlestickSeries({ upColor: "#26a69a", downColor: "#ef5350", borderVisible: false, wickUpColor: "#26a69a", wickDownColor: "#ef5350", priceFormat })
      : chart.addAreaSeries({ lineColor: color, topColor: up ? "rgba(38,166,154,.32)" : "rgba(239,83,80,.32)", bottomColor: "rgba(19,23,34,0)", lineWidth: 2, priceFormat });
    const display = (bar) => {
      if (legend.current) legend.current.textContent = bar
        ? bar.open !== undefined
          ? `A ${format.current(bar.open)}  Máx ${format.current(bar.high)}  Mín ${format.current(bar.low)}  C ${format.current(bar.close)}`
          : `Cierre ${format.current(bar.value)}`
        : "";
    };
    const data = bars.map((b) => type === "candles"
      ? { time: b.t, open: b.o, high: b.h, low: b.l, close: b.c }
      : { time: b.t, value: b.c });
    series.setData(data);
    chart.applyOptions({ timeScale: { timeVisible: !!intraday, secondsVisible: false } });
    chart.timeScale().fitContent();
    display(data.at(-1));
    const onMove = (param) => display(param.seriesData.get(series) || data.at(-1));
    chart.subscribeCrosshairMove(onMove);
    return () => {
      if (instance.current === chart) {
        chart.unsubscribeCrosshairMove(onMove);
        chart.removeSeries(series);
      }
    };
  }, [bars, type, intraday]);

  return <div className="chartbox">
    <div ref={container} className="chart" role="img" aria-label="Gráfico de evolución del activo" />
    <div ref={legend} className="legend" />
  </div>;
}
