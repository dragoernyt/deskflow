import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import { eksporterCsv } from "../eksport";
import { KATEGORI_KORT, SALGSSTATUS_TEKST, type Kategori, type Saelger } from "./typer";

type Raekke = {
  id: string; kundenummer: number | null; gammelt_kundenummer: string; navn: string; kategori: Kategori;
  status: "emne" | "aaben" | "lukket"; telefon: string; mobil: string; email: string; by: string; postnr: string;
  adresse: string; cvr: string; saelger_id: string | null; medie: string;
  kontaktpersoner: { navn: string; email: string; telefon: string }[];
  kunde_salg?: { salgsstatus: string } | null;
};

const normaliser = (s: string) => s.toLowerCase().replace(/\s+/g, "");

export default function Kundeliste() {
  const { profil, har } = useMe();
  const seSalg = har(...SALG_ROLLER);
  const navigate = useNavigate();
  const [kunder, setKunder] = useState<Raekke[]>([]);
  const [saelgere, setSaelgere] = useState<Saelger[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);
  const [indlaeser, setIndlaeser] = useState(true);
  const [soeg, setSoeg] = useState("");
  const [mine, setMine] = useState(har("saelger"));
  const [status, setStatus] = useState<"emne" | "aaben" | "lukket" | "alle">("aaben");
  const [kategori, setKategori] = useState<Kategori | "alle">("alle");

  useEffect(() => {
    (async () => {
      const felter = "id, kundenummer, gammelt_kundenummer, navn, kategori, status, telefon, mobil, email, by, postnr, adresse, cvr, saelger_id, medie, kontaktpersoner(navn, email, telefon)"
        + (seSalg ? ", kunde_salg(salgsstatus)" : "");
      const [k, s] = await Promise.all([
        supabase.from("kunder").select(felter).order("navn"),
        supabase.rpc("saelgere"),
      ]);
      if (k.error) setFejl("Kunne ikke hente kunderne.");
      else setKunder(k.data as unknown as Raekke[]);
      setSaelgere((s.data ?? []) as Saelger[]);
      setIndlaeser(false);
    })();
  }, [seSalg]);

  const saelgerNavn = useMemo(() => new Map(saelgere.map((s) => [s.id, s.initialer || s.fulde_navn])), [saelgere]);

  const vist = useMemo(() => {
    const q = soeg.trim().toLowerCase();
    const qn = normaliser(q);
    return kunder.filter((k) => {
      if (mine && k.saelger_id !== profil?.id) return false;
      if (status !== "alle" && k.status !== status) return false;
      if (kategori !== "alle" && k.kategori !== kategori) return false;
      if (!q) return true;
      return k.navn.toLowerCase().includes(q)
        || (k.kundenummer !== null && String(k.kundenummer).startsWith(q))
        || (k.gammelt_kundenummer && k.gammelt_kundenummer.toLowerCase().startsWith(q))
        || (k.cvr && k.cvr.includes(qn))
        || k.email.toLowerCase().includes(q)
        || (qn.length >= 4 && (normaliser(k.telefon).includes(qn) || normaliser(k.mobil).includes(qn)))
        || k.by.toLowerCase().startsWith(q)
        || k.kontaktpersoner.some((c) => c.navn.toLowerCase().includes(q) || c.email.toLowerCase().includes(q));
    });
  }, [kunder, soeg, mine, status, kategori, profil?.id]);

  function eksport() {
    const kol = [
      { navn: "Kundenummer", vaerdi: (k: Raekke) => k.kundenummer },
      { navn: "Gammelt kundenummer", vaerdi: (k: Raekke) => k.gammelt_kundenummer },
      { navn: "Navn", vaerdi: (k: Raekke) => k.navn },
      { navn: "Kategori", vaerdi: (k: Raekke) => KATEGORI_KORT[k.kategori] },
      { navn: "Status", vaerdi: (k: Raekke) => ({ emne: "Emne", aaben: "Kunde", lukket: "Lukket" }[k.status]) },
      { navn: "Adresse", vaerdi: (k: Raekke) => k.adresse },
      { navn: "Postnr", vaerdi: (k: Raekke) => k.postnr },
      { navn: "By", vaerdi: (k: Raekke) => k.by },
      { navn: "Telefon", vaerdi: (k: Raekke) => k.telefon },
      { navn: "Mobil", vaerdi: (k: Raekke) => k.mobil },
      { navn: "E-mail", vaerdi: (k: Raekke) => k.email },
      { navn: "CVR", vaerdi: (k: Raekke) => k.cvr },
      { navn: "Hovedkontakt", vaerdi: (k: Raekke) => k.kontaktpersoner[0]?.navn ?? "" },
      { navn: "Sælger", vaerdi: (k: Raekke) => (k.saelger_id ? saelgerNavn.get(k.saelger_id) ?? "" : "") },
      ...(seSalg ? [{ navn: "Salgsstatus", vaerdi: (k: Raekke) => SALGSSTATUS_TEKST[k.kunde_salg?.salgsstatus ?? ""] ?? "" }] : []),
    ];
    eksporterCsv(`kunder-${new Date().toISOString().slice(0, 10)}.csv`, kol, vist);
  }

  return (
    <>
      <div className="row wrap" style={{ alignItems: "baseline" }}>
        <h1>Kunder</h1>
        <span className="muted">{vist.length} af {kunder.length}</span>
        <div className="spacer" />
        <button className="btn-link" onClick={eksport} disabled={!vist.length}>Eksportér til Excel</button>
        <Link className="btn btn-inline" to="/backbone/kunder/ny">+ Ny kunde</Link>
      </div>

      <div className="panel filtre">
        <input type="search" className="soeg" placeholder="Søg på navn, nummer, CVR, e-mail, telefon, by eller kontaktperson"
          value={soeg} onChange={(e) => setSoeg(e.target.value)} autoFocus aria-label="Søg" />
        <div className="row wrap">
          <label className="inline"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Mine kunder</label>
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status">
            <option value="aaben">Kunder</option><option value="emne">Emner</option><option value="lukket">Lukkede</option><option value="alle">Alle</option>
          </select>
          <select value={kategori} onChange={(e) => setKategori(e.target.value as typeof kategori)} aria-label="Kategori">
            <option value="alle">Alle kategorier</option>
            <option value="erhverv">Erhverv</option><option value="privat">Privat</option><option value="doedsannonce">Dødsannoncer</option>
          </select>
        </div>
      </div>

      {fejl && <p className="error">{fejl}</p>}
      {indlaeser ? <p className="muted">Indlæser …</p> : vist.length === 0 ? (
        <p className="muted">
          Ingen kunder fundet{mine ? " blandt dine kunder" : ""}.
          {mine && <> <button className="btn-link" onClick={() => setMine(false)}>Vis alle kunder</button></>}
        </p>
      ) : (
        <div className="table-wrap scroll">
          <table className="table kort klikbar">
            <thead>
              <tr>
                <th>Nr.</th><th>Navn</th><th>By</th><th>Telefon</th><th>E-mail</th><th>Sælger</th>
                {seSalg && <th>Salg</th>}
              </tr>
            </thead>
            <tbody>
              {vist.map((k) => (
                <tr key={k.id} onClick={() => navigate(`/backbone/kunder/${k.id}`)} className={k.status === "lukket" ? "inaktiv" : ""}>
                  <td className="kort-titel nowrap">
                    <span className="muted small">{k.kundenummer ?? "Emne"}</span>
                    <Link to={`/backbone/kunder/${k.id}`} className="kun-mobil-blok kundenavn" onClick={(e) => e.stopPropagation()}>{k.navn}</Link>
                  </td>
                  <td className="kun-stor-celle"><Link to={`/backbone/kunder/${k.id}`} onClick={(e) => e.stopPropagation()}>{k.navn}</Link>
                    {k.kategori !== "erhverv" && <span className="maerke">{KATEGORI_KORT[k.kategori]}</span>}
                    {k.status === "lukket" && <span className="maerke">Lukket</span>}
                    {k.status === "emne" && <span className="maerke gul">Emne</span>}</td>
                  <td data-label="By">{k.by}</td>
                  <td data-label="Telefon" className="nowrap">{k.telefon || k.mobil}</td>
                  <td data-label="E-mail">{k.email}</td>
                  <td data-label="Sælger">{k.saelger_id ? saelgerNavn.get(k.saelger_id) ?? "" : ""}</td>
                  {seSalg && <td data-label="Salg">{SALGSSTATUS_TEKST[k.kunde_salg?.salgsstatus ?? ""] ?? ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
