import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";
import type { Saelger } from "./typer";

type Raekke = {
  id: string; kundenummer: number | null; navn: string; status: "emne" | "aaben" | "lukket"; saelger_id: string | null; by: string;
  kunde_salg: { salgsstatus: string; opdateret: string } | null;
  kunde_journal: { id: string; tekst: string; paamindelse: string | null; paamindelse_klaret: boolean; tidspunkt: string; type: string }[];
};

const KOLONNER = [
  { v: "emne", t: "Emne" },
  { v: "kontaktet", t: "Kontaktet" },
  { v: "tilbud_sendt", t: "Tilbud sendt" },
] as const;

const idag = () => new Date().toISOString().slice(0, 10);
const kortDato = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" });

export default function Salg() {
  const { profil, har } = useMe();
  const [rows, setRows] = useState<Raekke[]>([]);
  const [saelgere, setSaelgere] = useState<Saelger[]>([]);
  const [mine, setMine] = useState(har("saelger"));
  const [indlaeser, setIndlaeser] = useState(true);
  const [fejl, setFejl] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [k, s] = await Promise.all([
        supabase.from("kunder")
          .select("id, kundenummer, navn, status, saelger_id, by, kunde_salg(salgsstatus, opdateret), kunde_journal(id, tekst, paamindelse, paamindelse_klaret, tidspunkt, type)")
          .neq("status", "lukket"),
        supabase.rpc("saelgere"),
      ]);
      if (k.error) setFejl("Kunne ikke hente salget.");
      else setRows(k.data as unknown as Raekke[]);
      setSaelgere((s.data ?? []) as Saelger[]);
      setIndlaeser(false);
    })();
  }, []);

  const initialer = useMemo(() => new Map(saelgere.map((s) => [s.id, s.initialer || s.fulde_navn])), [saelgere]);
  const filtreret = rows.filter((r) => !mine || r.saelger_id === profil?.id);

  // Emner uden salgsstatus står under "Emne". Kunder vises kun, når der er et salg i gang.
  const kolonne = (r: Raekke) => r.kunde_salg?.salgsstatus ?? (r.status === "emne" ? "emne" : null);
  const naestePaamindelse = (r: Raekke) => r.kunde_journal
    .filter((j) => j.paamindelse && !j.paamindelse_klaret)
    .sort((a, b) => a.paamindelse!.localeCompare(b.paamindelse!))[0];
  const sidsteSalgsnote = (r: Raekke) => r.kunde_journal.filter((j) => j.type === "salg")
    .sort((a, b) => b.tidspunkt.localeCompare(a.tidspunkt))[0];

  const forfaldne = filtreret.flatMap((r) => r.kunde_journal
    .filter((j) => j.paamindelse && !j.paamindelse_klaret && j.paamindelse <= idag())
    .map((j) => ({ kunde: r, j })))
    .sort((a, b) => a.j.paamindelse!.localeCompare(b.j.paamindelse!));

  return (
    <>
      <div className="row wrap" style={{ alignItems: "baseline" }}>
        <h1>Salg</h1>
        <span className="muted">Emner og kunder med salg i gang</span>
        <div className="spacer" />
        <label className="inline"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Mine</label>
        <Link className="btn btn-inline" to="/backbone/kunder/ny?emne=1">+ Nyt emne</Link>
      </div>
      {fejl && <p className="error">{fejl}</p>}
      {indlaeser ? <p className="muted">Indlæser …</p> : (
        <>
          {forfaldne.length > 0 && (
            <section className="panel forfaldne">
              <h2 style={{ marginTop: 0 }}>Påmindelser, der er forfaldne ({forfaldne.length})</h2>
              <ul className="enkel">
                {forfaldne.map(({ kunde, j }) => (
                  <li key={j.id}>
                    <span className="paamind">{kortDato(j.paamindelse!)}</span>{" "}
                    <Link to={`/backbone/kunder/${kunde.id}?fane=salg`}>{kunde.navn}</Link> · {j.tekst}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="salgstavle">
            {KOLONNER.map((kol) => {
              const liste = filtreret.filter((r) => kolonne(r) === kol.v).sort((a, b) => {
                const pa = naestePaamindelse(a)?.paamindelse ?? "9999", pb = naestePaamindelse(b)?.paamindelse ?? "9999";
                return pa.localeCompare(pb) || a.navn.localeCompare(b.navn);
              });
              return (
                <section key={kol.v} className="salgskolonne">
                  <h2>{kol.t} <span className="muted">{liste.length}</span></h2>
                  {liste.length === 0 && <p className="muted small">Ingen.</p>}
                  {liste.map((r) => {
                    const p = naestePaamindelse(r);
                    const note = sidsteSalgsnote(r);
                    return (
                      <Link key={r.id} to={`/backbone/kunder/${r.id}?fane=salg`} className="salgskort">
                        <div className="navn">{r.navn} {r.status === "emne" ? <span className="maerke gul">Emne</span> : <span className="maerke">Kunde</span>}</div>
                        <div className="linje">
                          {r.saelger_id ? initialer.get(r.saelger_id) ?? "" : "Ingen sælger"}{r.by && ` · ${r.by}`}
                          {p && <> · <span className={p.paamindelse! <= idag() ? "paamind" : ""}>Påmind {kortDato(p.paamindelse!)}</span></>}
                        </div>
                        {note && <div className="linje">"{note.tekst.length > 70 ? note.tekst.slice(0, 70) + " …" : note.tekst}"</div>}
                      </Link>
                    );
                  })}
                </section>
              );
            })}
          </div>
          <p className="muted small">Vundne, tabte og "ikke nu" vises ikke her. Find dem under Kunder.</p>
        </>
      )}
    </>
  );
}
