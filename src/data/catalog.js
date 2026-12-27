const A = (id, name, cat, src, o = {}) => ({ id, name, cat, src, cur: "USD", ...o });
export const CATALOG = [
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
export const CAT = Object.fromEntries(CATALOG.map((a) => [a.id, a]));
export const DEFAULT_WL = ["IWDS", "IEMS", "AXATR", "XAU", "EURUSD", "BTC", "ETH", "TRX"];
export const subtitle = (a) => a.isin ? `${a.isin} · VL diario` : a.src === "kraken" ? `${a.pair} · Kraken` : a.sym;
