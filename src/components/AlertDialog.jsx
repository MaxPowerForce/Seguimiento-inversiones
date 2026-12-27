import { useState } from "react";
import Dialog from "./Dialog.jsx";

export default function AlertDialog({ asset, quote, alerts, onAdd, onDelete, onRearm, onClose }) {
  const [kind, setKind] = useState("above");
  const [value, setValue] = useState("");
  const [message, setMessage] = useState("");
  function submit(e) {
    e.preventDefault();
    const number = Number(value.replace(",", "."));
    if (!Number.isFinite(number) || number <= 0) return setMessage("Escribe un número mayor que cero.");
    if (!quote || quote.error) return setMessage("Todavía no hay una cotización disponible.");
    if (quote.fallback) return setMessage("El precio disponible es un futuro de respaldo. Los avisos requieren el precio original.");
    if (onAdd(kind, number) === false) return setMessage("Falta el tipo de cambio.");
    setValue(""); setMessage("Aviso creado.");
  }
  return <Dialog title={"Avisos · " + asset.name} onClose={onClose}>
    <div className="albody">
      <form className="alform" onSubmit={submit}>
        <select aria-label="Tipo de aviso" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="above">Precio sube hasta (≥)</option><option value="below">Precio baja hasta (≤)</option>
          <option value="up">Sube un % desde ahora</option><option value="down">Baja un % desde ahora</option>
        </select>
        <input aria-label="Valor del aviso" inputMode="decimal" placeholder="Valor" value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn">Crear aviso</button>
      </form>
      <p role="status">{message}</p>
      <ul className="alert-list">{alerts.map((a) => <li key={a.id}>
        <div className="grow">{({ above: "Precio ≥", below: "Precio ≤", up: "Sube", down: "Baja" })[a.kind]} {a.value}{["up", "down"].includes(a.kind) ? " %" : " " + (a.cur || "")}
          <small>{a.fired ? "Disparado" : "Activo"}</small></div>
        {a.fired && <button className="btn ghost" onClick={() => onRearm(a.id)}>Reactivar</button>}
        <button className="btn ghost" onClick={() => onDelete(a.id)}>Borrar</button>
      </li>)}</ul>
      <p className="muted small">Los avisos se comprueban mientras la app está abierta. Las notificaciones del sistema requieren permiso.</p>
    </div>
  </Dialog>;
}
