/** Ugenummer som en lille oval. Holder man musen over (eller trykker på mobil), vises datoen. */
export function isoUge(dato: string) {
  const d = new Date(dato + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  const f = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - f.getTime()) / 864e5 - 3 + ((f.getUTCDay() + 6) % 7)) / 7);
}

/** Avisens nummer: uge og år, fx "0127" for uge 1 i 2027 (undgår forvirring om årstal) */
export function avisNr(dato: string) {
  if (!dato) return "";
  const d = new Date(dato + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  return String(isoUge(dato)).padStart(2, "0") + String(d.getUTCFullYear()).slice(2);
}
export const langDato = (dato: string) =>
  new Date(dato + "T12:00:00").toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export default function UgeMaerke({ dato, nr, lille }: { dato: string; nr?: string; lille?: boolean }) {
  const tekst = nr ?? avisNr(dato);
  const fuld = langDato(dato);
  return (
    <span className={`uge ${lille ? "lille" : ""}`} tabIndex={0} data-dato={fuld} aria-label={`Avis ${tekst}, ${fuld}`}
      onClick={(e) => e.stopPropagation()}>{tekst}</span>
  );
}
