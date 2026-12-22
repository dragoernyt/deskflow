/** Laver en CSV-fil, som åbner pænt i dansk Excel (semikolon, UTF-8 med BOM), og henter den. */
export function eksporterCsv(filnavn: string, kolonner: { navn: string; vaerdi: (r: any) => unknown }[], rows: any[]) {
  const felt = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const linjer = [kolonner.map((k) => felt(k.navn)).join(";"), ...rows.map((r) => kolonner.map((k) => felt(k.vaerdi(r))).join(";"))];
  const blob = new Blob(["\uFEFF" + linjer.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filnavn;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
