import { useEffect, useRef, useState } from "react";

/** Et felt, der gemmer, når man forlader det (eller trykker Enter) */
export function Felt({ vaerdi, onGem, tal, placeholder, bred, fokus, navn, klasse = "" }: { vaerdi: string | number | null; onGem: (v: string) => void; tal?: boolean; placeholder?: string; bred?: boolean; fokus?: boolean; navn?: string; klasse?: string }) {
  const start = vaerdi == null ? "" : tal ? String(vaerdi).replace(".", ",") : String(vaerdi);
  const [v, setV] = useState(start);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { setV(start); }, [start]);
  useEffect(() => { if (fokus) ref.current?.focus(); }, [fokus]);
  const gemHvisAendret = () => {
    if (v === start) return;
    if (tal && v.trim() !== "" && (Number.isNaN(Number(v.replace(",", "."))) || Number(v.replace(",", ".")) < 0)) { setV(start); return; }
    onGem(tal ? v : v.trim());
  };
  return (
    <input ref={ref} className={`celle-felt ${tal ? "tal" : ""} ${bred ? "bred" : ""} ${klasse}`} value={v} placeholder={placeholder} inputMode={tal ? "decimal" : undefined}
      aria-label={navn || placeholder || undefined} onChange={(e) => setV(e.target.value)} onBlur={gemHvisAendret}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setV(start); } }} />
  );
}
