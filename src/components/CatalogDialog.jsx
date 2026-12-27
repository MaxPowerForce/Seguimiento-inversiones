import { useState } from "react";
import { CATALOG, subtitle } from "../data/catalog.js";
import Dialog from "./Dialog.jsx";

const categories = [["all", "Todos"], ["crypto", "Criptomonedas"], ["fund", "Fondos"], ["mkt", "Mercados"]];

export default function CatalogDialog({ list, onToggle, onClose }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const results = CATALOG.filter((a) => (category === "all" || a.cat === category)
    && [a.name, a.id, a.isin, a.sym].filter(Boolean).join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <Dialog title="Añadir activos" onClose={onClose}>
    <div className="dlghead"><input className="search" type="search" placeholder="Buscar por nombre, ticker o ISIN" aria-label="Buscar activos" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
    <div className="chips">{categories.map(([id, name]) => <button key={id} aria-pressed={category === id} onClick={() => setCategory(id)}>{name}</button>)}</div>
    <ul className="catalog">{results.map((a) => <li key={a.id}>
      <div className="t"><div>{a.name}</div><small>{subtitle(a)}</small></div>
      <button className="btn ghost" disabled={list.length === 1 && list.includes(a.id)} onClick={() => onToggle(a.id)}>{list.includes(a.id) ? "Quitar" : "Añadir"}</button>
    </li>)}{!results.length && <li className="muted">No hay resultados.</li>}</ul>
  </Dialog>;
}
