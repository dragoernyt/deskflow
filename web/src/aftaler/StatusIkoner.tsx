import { useEffect, useRef, useState } from "react";
import { STATUSSER, type Annoncetype, type Status } from "./status";

export const STATUS_IKON: Record<Status, { ikon: string; kort: string }> = {
  mangler_materiale: { ikon: "●", kort: "Mangler" },
  kunde_rykket: { ikon: "✉", kort: "Rykket" },
  materiale_modtaget: { ikon: "⬇", kort: "Modtaget" },
  egen_korrektur: { ikon: "◉", kort: "Egen korr." },
  korrektur_sendt: { ikon: "➜", kort: "Korr. sendt" },
  kunde_godkendt: { ikon: "✓", kort: "Godkendt" },
};
const TYPE_IKON: Record<Annoncetype, { ikon: string; navn: string }> = {
  skal_laves: { ikon: "✎", navn: "Skal laves" },
  gentager: { ikon: "↻", navn: "Gentager" },
};

/**
 * To ikoner: annoncetype og status.
 * Mus: hover viser navnet. Tryk på typen skifter mellem Skal laves og Gentager (Gentager giver Kunde godkendt).
 * Tryk på status åbner en menu med ikon og navn (virker ens på touch). Tryk udenfor lukker uden ændring.
 */
export default function StatusIkoner({ type, status, laast, medTekst, onType, onStatus }: {
  type: Annoncetype; status: Status; laast?: boolean; medTekst?: boolean;
  onType: (t: Annoncetype, s?: Status) => void; onStatus: (s: Status) => void;
}) {
  const [aaben, setAaben] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const knap = useRef<HTMLButtonElement>(null);
  // Menuen placeres fast på skærmen, så den ikke skæres af i en tabel, der kan rulle. Vender op, hvis der ikke er plads.
  const aabn = () => {
    if (aaben) { setAaben(false); return; }
    const r = knap.current!.getBoundingClientRect();
    const hoejde = 6 * 40 + 12, bredde = 224;
    const top = r.bottom + 6 + hoejde > window.innerHeight ? Math.max(8, r.top - 6 - hoejde) : r.bottom + 6;
    setPos({ top, left: Math.max(8, Math.min(r.left, window.innerWidth - bredde - 8)) });
    setAaben(true);
  };
  useEffect(() => {
    if (!aaben) return;
    const luk = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setAaben(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAaben(false); };
    const aabnet = Date.now();
    // Et tryk kan få siden eller tabellen til at rulle en smule; luk først ved rul efter et øjeblik
    const rul = () => { if (Date.now() - aabnet > 400) setAaben(false); };
    document.addEventListener("pointerdown", luk); document.addEventListener("keydown", esc); window.addEventListener("scroll", rul, true);
    return () => { document.removeEventListener("pointerdown", luk); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", rul, true); };
  }, [aaben]);

  const t = TYPE_IKON[type], s = STATUS_IKON[status];
  const statusNavn = STATUSSER.find((x) => x.v === status)?.t ?? "";
  const skiftType = () => (type === "skal_laves" ? onType("gentager", "kunde_godkendt") : onType("skal_laves"));

  return (
    <span className="statusikoner" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button type="button" className={`sikon type-${type}`} disabled={laast} data-tip={`${t.navn} – tryk for at skifte`} aria-label={`Annoncetype: ${t.navn}. Tryk for at skifte`}
        onClick={skiftType}>{t.ikon}</button>
      <button type="button" className={`sikon s-${status}`} disabled={laast} data-tip={statusNavn} aria-label={`Status: ${statusNavn}. Tryk for at vælge`}
        aria-haspopup="menu" aria-expanded={aaben} ref={knap} onClick={aabn}>{s.ikon}</button>
      {medTekst && <span className={`sikon-tekst s-tekst-${status}`}>{s.kort}</span>}
      {aaben && (
        <span className="statusmenu" role="menu" aria-label="Vælg status" style={pos ?? undefined}>
          {STATUSSER.map((x) => (
            <button key={x.v} type="button" role="menuitemradio" aria-checked={x.v === status} className={`statusmenu-valg ${x.v === status ? "valgt" : ""}`}
              onClick={() => { setAaben(false); if (x.v !== status) onStatus(x.v); }}>
              <span className={`sikon lille s-${x.v}`}>{STATUS_IKON[x.v].ikon}</span>{x.t}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
