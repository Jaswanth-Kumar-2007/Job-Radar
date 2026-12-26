"use client";
import { useEffect, useRef, useState } from "react";

export type Opt = { value: string; label: string };

/** A dropdown with checkboxes: click the arrow, tick items from the list (a small filter box narrows long lists), and every change is reported at once. */
export function MultiSelect({ label, options, value, onChange, placeholder = "Choose…", disabled }: {
  label: string; options: Opt[]; value: string[]; onChange: (v: string[]) => void; placeholder?: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false), [f, setF] = useState(""), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const names = new Map(options.map((o) => [o.value, o.label]));
  const shown = options.filter((o) => !f.trim() || o.label.toLowerCase().includes(f.trim().toLowerCase())).slice(0, 300);
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div ref={box} style={{ position: "relative", maxWidth: 480 }}>
      <button type="button" className="btn" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}
        style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", textAlign: "left" }}>
        <span>{value.length ? `${value.length} selected` : placeholder}</span><span aria-hidden>{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div role="listbox" aria-multiselectable style={{ position: "absolute", zIndex: 20, left: 0, right: 0, top: "calc(100% + 4px)", background: "var(--card, #fff)", color: "inherit", border: "1px solid #c9cfdf", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,.15)", padding: 8 }}>
          <input aria-label={`Filter ${label}`} value={f} onChange={(e) => setF(e.target.value)} placeholder="Filter the list" style={{ width: "100%", marginBottom: 6 }} autoFocus />
          <div style={{ maxHeight: 260, overflowY: "auto" }}>
            {shown.map((o) => (
              <label key={o.value} role="option" aria-selected={value.includes(o.value)} style={{ display: "flex", gap: 8, padding: "5px 6px", cursor: "pointer", alignItems: "center" }}>
                <input type="checkbox" checked={value.includes(o.value)} onChange={() => toggle(o.value)} /> <span>{o.label}</span>
              </label>
            ))}
            {!shown.length && <div className="muted small" style={{ padding: 6 }}>Nothing matches.</div>}
          </div>
        </div>
      )}
      {value.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {value.map((v) => <button type="button" key={v} className="btn primary" title="Remove" disabled={disabled} onClick={() => toggle(v)}>{names.get(v) ?? v} ×</button>)}
        </div>
      )}
    </div>
  );
}
