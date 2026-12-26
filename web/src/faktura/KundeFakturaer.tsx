// Kundekortet → Fakturering: ubetalte fakturaer fra e-conomic og kundens kladder i Deskflow.
import { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { api } from "../api";

type Ubetalt = { nr: number; dato: string; forfald: string; beloeb: number; rest: number; valuta: string };
type Kladde = { id: string; fakturadato: string; status: string; economic_nr: number | null; periode_fra: string; periode_til: string };
const kr = (n: number) => Number(n).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kort = (s: string) => new Date(s.slice(0, 10) + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" });

export default function KundeFakturaer({ kundeId, kundenummer }: { kundeId: string; kundenummer: number | null }) {
  const [ubetalte, setUbetalte] = useState<Ubetalt[] | null>(null);
  const [fejl, setFejl] = useState<string | null>(null);
  const [kladder, setKladder] = useState<Kladde[]>([]);
  useEffect(() => {
    if (kundenummer) api<{ fakturaer: Ubetalt[] }>(`/api/economic/ubetalte?kundenummer=${kundenummer}`).then((d) => setUbetalte(d.fakturaer)).catch((e) => setFejl((e as Error).message));
    supabase.from("faktura_kladder").select("id, fakturadato, status, economic_nr, periode_fra, periode_til").eq("modtager_kunde_id", kundeId).order("fakturadato", { ascending: false }).limit(20)
      .then(({ data }) => setKladder((data ?? []) as Kladde[]));
  }, [kundeId, kundenummer]);
  const idag = new Date().toISOString().slice(0, 10);
  const rest = (ubetalte ?? []).reduce((t, f) => t + Number(f.rest), 0);
  return (
    <section className="panel ubetalte">
      <h2>Ubetalte fakturaer</h2>
      {fejl && <p className="muted small">Kan ikke hente fra e-conomic: {fejl}</p>}
      {ubetalte && !ubetalte.length && <p className="muted small">Ingen ubetalte fakturaer.</p>}
      {ubetalte && ubetalte.length > 0 && (
        <table className="table kort">
          <thead><tr><th>Faktura</th><th>Dato</th><th>Forfald</th><th className="h">Beløb</th><th className="h">Mangler</th></tr></thead>
          <tbody>{ubetalte.map((f) => (
            <tr key={f.nr} className={f.forfald < idag ? "raekke-roed" : ""}><td data-label="Faktura">{f.nr}</td><td data-label="Dato">{kort(f.dato)}</td>
              <td data-label="Forfald">{kort(f.forfald)}{f.forfald < idag && <span className="roed small"> · forfalden</span>}</td>
              <td data-label="Beløb" className="h">{kr(f.beloeb)}</td><td data-label="Mangler" className="h"><b>{kr(f.rest)}</b></td></tr>
          ))}</tbody>
        </table>
      )}
      {ubetalte && ubetalte.length > 0 && <p className="small">I alt mangler <b>{kr(rest)} kr.</b> inkl. moms.</p>}
      {kladder.length > 0 && (<>
        <h3 className="small" style={{ marginTop: "1rem" }}>Fakturakladder fra Deskflow</h3>
        <ul className="enkel small">{kladder.map((k) => (
          <li key={k.id}>{kort(k.periode_fra)} – {kort(k.periode_til)} · {k.status === "sendt" ? `sendt til e-conomic (kladde nr. ${k.economic_nr})` : k.status === "fejl" ? "fejl" : "venter"}</li>
        ))}</ul>
      </>)}
    </section>
  );
}
