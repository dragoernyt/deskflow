import { useEffect, useRef, useState } from "react";
import { ANNONCETYPER, STATUSSER, type Annoncetype, type Status } from "./status";

export const STATUS_IKON: Record<Status, { ikon: string; kort: string }> = {
  mangler_materiale: { ikon: "●", kort: "Mangler" },
  kunde_rykket: { ikon: "✉", kort: "Rykket" },
  materiale_modtaget: { ikon: "⬇", kort: "Modtaget" },
  egen_korrektur: { ikon: "◉", kort: "Egen korr." },
  korrektur_sendt: { ikon: "➜", kort: "Korr. sendt" },
  kunde_godkendt: { ikon: "✓", kort: "Godkendt" },
};
export const TYPE_IKON: Record<Annoncetype, string> = { skal_laves: "✎", gentager: "↻", faerdigt_materiale: "▣" };

type Menu = "type" | "status";

/**
 * To ikoner: annoncetype og status. Mus: hover viser navnet. Et tryk åbner en menu med ikon og navn (ens på touch).
 * Tryk udenfor lukker uden ændring. Gentager er låst til Kunde godkendt: vælges en anden status, bliver typen Skal laves.
 */
export default function StatusIkoner({ type, status, laast, medTekst, onType, onStatus }: {
  type: Annoncetype; status: Status; laast?: boolean; medTekst?: boolean;
  onType: (t: Annoncetype, s?: Status) => void; onStatus: (s: Status) => void;
}) {
  const [aaben, setAaben] = useState<Menu | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const knapper = { type: useRef<HTMLButtonElement>(null), status: useRef<HTMLButtonElement>(null) };

  // Menuen placeres fast på skærmen, så den ikke skæres af i en tabel, der kan rulle. Vender op, hvis der ikke er plads.
  const aabn = (m: Menu) => {
    if (aaben === m) { setAaben(null); return; }
    const r = knapper[m].current!.getBoundingClientRect();
    const hoejde = (m === "type" ? 3 : 6) * 40 + 12, bredde = 224;
    const top = r.bottom + 6 + hoejde > window.innerHeight ? Math.max(8, r.top - 6 - hoejde) : r.bottom + 6;
    setPos({ top, left: Math.max(8, Math.min(r.left, window.innerWidth - bredde - 8)) });
    setAaben(m);
  };
  useEffect(() => {
    if (!aaben) return;
    const aabnet = Date.now();
    const luk = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setAaben(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAaben(null); };
    // Et tryk kan få siden eller tabellen til at rulle en smule; luk først ved rul efter et øjeblik
    const rul = () => { if (Date.now() - aabnet > 400) setAaben(null); };
    document.addEventListener("pointerdown", luk); document.addEventListener("keydown", esc); window.addEventListener("scroll", rul, true);
    return () => { document.removeEventListener("pointerdown", luk); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", rul, true); };
  }, [aaben]);

  const typeNavn = ANNONCETYPER.find((x) => x.v === type)?.t ?? "";
  const statusNavn = STATUSSER.find((x) => x.v === status)?.t ?? "";
  const vaelgType = (t: Annoncetype) => (t === "gentager" ? onType(t, "kunde_godkendt") : onType(t));
  const vaelgStatus = (s: Status) => (type === "gentager" && s !== "kunde_godkendt" ? onType("skal_laves", s) : onStatus(s));

  return (
    <span className="statusikoner" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button type="button" ref={knapper.type} className={`sikon type-${type}`} disabled={laast} data-tip={typeNavn}
        aria-label={`Annoncetype: ${typeNavn}. Tryk for at vælge`} aria-haspopup="menu" aria-expanded={aaben === "type"} onClick={() => aabn("type")}>{TYPE_IKON[type]}</button>
      <button type="button" ref={knapper.status} className={`sikon s-${status}`} disabled={laast} data-tip={statusNavn}
        aria-label={`Status: ${statusNavn}. Tryk for at vælge`} aria-haspopup="menu" aria-expanded={aaben === "status"} onClick={() => aabn("status")}>{STATUS_IKON[status].ikon}</button>
      {medTekst && <span className={`sikon-tekst s-tekst-${status}`}>{STATUS_IKON[status].kort}</span>}
      {aaben === "type" && (
        <span className="statusmenu" role="menu" aria-label="Vælg annoncetype" style={pos ?? undefined}>
          {ANNONCETYPER.map((x) => (
            <button key={x.v} type="button" role="menuitemradio" aria-checked={x.v === type} className={`statusmenu-valg ${x.v === type ? "valgt" : ""}`}
              onClick={() => { setAaben(null); if (x.v !== type) vaelgType(x.v); }}>
              <span className={`sikon lille type-${x.v}`}>{TYPE_IKON[x.v]}</span>{x.t}{x.v === "gentager" && <span className="muted small"> · altid godkendt</span>}
            </button>
          ))}
        </span>
      )}
      {aaben === "status" && (
        <span className="statusmenu" role="menu" aria-label="Vælg status" style={pos ?? undefined}>
          {STATUSSER.map((x) => (
            <button key={x.v} type="button" role="menuitemradio" aria-checked={x.v === status} className={`statusmenu-valg ${x.v === status ? "valgt" : ""}`}
              onClick={() => { setAaben(null); if (x.v !== status) vaelgStatus(x.v); }}>
              <span className={`sikon lille s-${x.v}`}>{STATUS_IKON[x.v].ikon}</span>{x.t}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
