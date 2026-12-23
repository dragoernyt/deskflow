import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import { eksporterCsv } from "../eksport";
import { useVisning } from "../visning";
import Datatabel, { type Kolonne } from "../Datatabel";
import UgeMaerke from "../UgeMaerke";
import { KATEGORI_KORT, SALGSSTATUS_TEKST, type Kategori, type Saelger } from "./typer";

type Raekke = {
  id: string; kundenummer: number | null; gammelt_kundenummer: string; navn: string; kategori: Kategori;
  status: "emne" | "aaben" | "lukket"; telefon: string; mobil: string; email: string; by: string; postnr: string;
  adresse: string; cvr: string; saelger_id: string | null; medie: string; omraade: string | null; kilde_id: string | null; oprettet: string;
  kontaktpersoner: { navn: string; email: string; telefon: string; hovedkontakt: boolean }[];
  kunde_brancher: { valgliste_id: string }[]; kunde_anledninger: { valgliste_id: string }[];
  kunde_salg?: { salgsstatus: string } | null;
};
type Filtre = { mine: boolean; status: string; kategori: string; branche: string; anledning: string; saelger: string; salgsstatus: string; omraade: string; medie: string; kilde: string };
const TOMME_FILTRE: Filtre = { mine: false, status: "aaben", kategori: "alle", branche: "", anledning: "", saelger: "", salgsstatus: "", omraade: "", medie: "", kilde: "" };
const MEDIE_TEKST: Record<string, string> = { "dragoer-nyt": "Dragør Nyt", "amager-nyt": "Amager Nyt", begge: "Begge" };
const STATUS_KORT = { emne: "Emne", aaben: "Kunde", lukket: "Lukket" } as const;

const normaliser = (s: string) => s.toLowerCase().replace(/\s+/g, "");
const hk = (k: Raekke) => k.kontaktpersoner.find((c) => c.hovedkontakt) ?? k.kontaktpersoner[0];

export default function Kundeliste() {
  const { profil, har } = useMe();
  const seSalg = har(...SALG_ROLLER);
  const navigate = useNavigate();
  const [kunder, setKunder] = useState<Raekke[]>([]);
  const [saelgere, setSaelgere] = useState<Saelger[]>([]);
  const [valg, setValg] = useState<{ id: string; liste: string; navn: string }[]>([]);
  const [info, setInfo] = useState(new Map<string, { naeste: string | null; aktive: number }>());
  const [fejl, setFejl] = useState<string | null>(null);
  const [indlaeser, setIndlaeser] = useState(true);
  const [soeg, setSoeg] = useState("");
  const [f, setF] = useVisning<Filtre>("kunder.filtre", TOMME_FILTRE);
  const [flere, setFlere] = useState(false);
  const saet = (x: Partial<Filtre>) => setF({ ...TOMME_FILTRE, ...f, ...x });

  useEffect(() => {
    (async () => {
      const felter = "id, kundenummer, gammelt_kundenummer, navn, kategori, status, telefon, mobil, email, by, postnr, adresse, cvr, saelger_id, medie, omraade, kilde_id, oprettet, kontaktpersoner(navn, email, telefon, hovedkontakt), kunde_brancher(valgliste_id), kunde_anledninger(valgliste_id)"
        + (seSalg ? ", kunde_salg(salgsstatus)" : "");
      const [k, s, v, i] = await Promise.all([
        supabase.from("kunder").select(felter).order("navn"),
        supabase.rpc("saelgere"),
        supabase.from("valgliste").select("id, liste, navn").order("raekkefoelge"),
        supabase.rpc("kunder_annonceinfo"),
      ]);
      if (k.error) setFejl("Kunne ikke hente kunderne.");
      else setKunder(k.data as unknown as Raekke[]);
      setSaelgere((s.data ?? []) as Saelger[]);
      setValg((v.data ?? []) as typeof valg);
      setInfo(new Map(((i.data ?? []) as { kunde_id: string; naeste_annonce: string | null; aktive_aftaler: number }[]).map((x) => [x.kunde_id, { naeste: x.naeste_annonce, aktive: x.aktive_aftaler }])));
      setIndlaeser(false);
    })();
  }, [seSalg]);

  const saelgerNavn = useMemo(() => new Map(saelgere.map((s) => [s.id, s.initialer || s.fulde_navn])), [saelgere]);
  const valgNavn = useMemo(() => new Map(valg.map((v) => [v.id, v.navn])), [valg]);
  const navne = (l: { valgliste_id: string }[]) => l.map((x) => valgNavn.get(x.valgliste_id) ?? "").filter(Boolean).join(", ");
  const ff = { ...TOMME_FILTRE, ...f };
  const antalEkstra = ["branche", "anledning", "saelger", "salgsstatus", "omraade", "medie", "kilde"].filter((n) => ff[n as keyof Filtre]).length;

  const vist = useMemo(() => {
    const q = soeg.trim().toLowerCase();
    const qn = normaliser(q);
    return kunder.filter((k) => {
      if (ff.mine && k.saelger_id !== profil?.id) return false;
      if (ff.status !== "alle" && k.status !== ff.status) return false;
      if (ff.kategori !== "alle" && k.kategori !== ff.kategori) return false;
      if (ff.branche && !k.kunde_brancher.some((x) => x.valgliste_id === ff.branche)) return false;
      if (ff.anledning && !k.kunde_anledninger.some((x) => x.valgliste_id === ff.anledning)) return false;
      if (ff.saelger && (ff.saelger === "ingen" ? k.saelger_id : k.saelger_id !== ff.saelger)) return false;
      if (ff.salgsstatus && (k.kunde_salg?.salgsstatus ?? "") !== ff.salgsstatus) return false;
      if (ff.omraade && k.omraade !== ff.omraade) return false;
      if (ff.medie && k.medie !== ff.medie) return false;
      if (ff.kilde && k.kilde_id !== ff.kilde) return false;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kunder, soeg, JSON.stringify(ff), profil?.id]);

  const kolonner: Kolonne<Raekke>[] = [
    { id: "nr", navn: "Nr.", titel: true, standard: true, sort: (k) => k.kundenummer,
      vis: (k) => <><span className="muted small">{k.kundenummer ?? "Emne"}</span><span className="kun-mobil-blok kundenavn">{k.navn}</span></> },
    { id: "navn", navn: "Navn", standard: true, klasse: "kun-stor-celle", sort: (k) => k.navn,
      vis: (k) => <><Link to={`/backbone/kunder/${k.id}`} onClick={(e) => e.stopPropagation()}>{k.navn}</Link>
        {k.kategori !== "erhverv" && <span className="maerke">{KATEGORI_KORT[k.kategori]}</span>}
        {k.status === "lukket" && <span className="maerke">Lukket</span>}
        {k.status === "emne" && <span className="maerke gul">Emne</span>}</> },
    { id: "kategori", navn: "Kategori", sort: (k) => k.kategori, vis: (k) => KATEGORI_KORT[k.kategori] },
    { id: "status", navn: "Status", sort: (k) => k.status, vis: (k) => STATUS_KORT[k.status] },
    { id: "adresse", navn: "Adresse", sort: (k) => k.adresse, vis: (k) => k.adresse },
    { id: "by", navn: "By", standard: true, sort: (k) => k.by, vis: (k) => k.by },
    { id: "telefon", navn: "Telefon", standard: true, sort: (k) => k.telefon || k.mobil, vis: (k) => <span className="nowrap">{k.telefon || k.mobil}</span> },
    { id: "mobil", navn: "Mobil", sort: (k) => k.mobil, vis: (k) => <span className="nowrap">{k.mobil}</span> },
    { id: "email", navn: "E-mail", standard: true, sort: (k) => k.email, vis: (k) => k.email },
    { id: "cvr", navn: "CVR", sort: (k) => k.cvr, vis: (k) => k.cvr },
    { id: "kontakt", navn: "Hovedkontakt", sort: (k) => hk(k)?.navn, vis: (k) => hk(k)?.navn },
    { id: "kontakttlf", navn: "Kontaktens telefon", sort: (k) => hk(k)?.telefon, vis: (k) => <span className="nowrap">{hk(k)?.telefon}</span> },
    { id: "brancher", navn: "Brancher", standard: true, sort: (k) => navne(k.kunde_brancher), vis: (k) => <span className="small">{navne(k.kunde_brancher)}</span> },
    { id: "anledninger", navn: "Anledninger", sort: (k) => navne(k.kunde_anledninger), vis: (k) => <span className="small">{navne(k.kunde_anledninger)}</span> },
    { id: "omraade", navn: "Område", sort: (k) => k.omraade, vis: (k) => k.omraade },
    { id: "medie", navn: "Medie", sort: (k) => k.medie, vis: (k) => MEDIE_TEKST[k.medie] },
    { id: "kilde", navn: "Kilde", sort: (k) => (k.kilde_id ? valgNavn.get(k.kilde_id) : ""), vis: (k) => (k.kilde_id ? valgNavn.get(k.kilde_id) : "") },
    { id: "saelger", navn: "Sælger", standard: true, sort: (k) => (k.saelger_id ? saelgerNavn.get(k.saelger_id) : ""), vis: (k) => (k.saelger_id ? saelgerNavn.get(k.saelger_id) ?? "" : "") },
    ...(seSalg ? [{ id: "salg", navn: "Salgsstatus", standard: true, sort: (k: Raekke) => SALGSSTATUS_TEKST[k.kunde_salg?.salgsstatus ?? ""] ?? "",
      vis: (k: Raekke) => SALGSSTATUS_TEKST[k.kunde_salg?.salgsstatus ?? ""] ?? "" }] : []),
    { id: "naeste", navn: "Næste annonce", standard: true, sort: (k) => info.get(k.id)?.naeste ?? null,
      vis: (k) => { const n = info.get(k.id)?.naeste; return n ? <UgeMaerke dato={n} /> : ""; } },
    { id: "aftaler", navn: "Aktive aftaler", sort: (k) => info.get(k.id)?.aktive ?? 0, vis: (k) => info.get(k.id)?.aktive || "" },
    { id: "oprettet", navn: "Oprettet", sort: (k) => k.oprettet, vis: (k) => <UgeMaerke dato={k.oprettet.slice(0, 10)} lille /> },
  ];

  function eksport() {
    const kol = [
      { navn: "Kundenummer", vaerdi: (k: Raekke) => k.kundenummer },
      { navn: "Gammelt kundenummer", vaerdi: (k: Raekke) => k.gammelt_kundenummer },
      { navn: "Navn", vaerdi: (k: Raekke) => k.navn },
      { navn: "Kategori", vaerdi: (k: Raekke) => KATEGORI_KORT[k.kategori] },
      { navn: "Status", vaerdi: (k: Raekke) => STATUS_KORT[k.status] },
      { navn: "Adresse", vaerdi: (k: Raekke) => k.adresse },
      { navn: "Postnr", vaerdi: (k: Raekke) => k.postnr },
      { navn: "By", vaerdi: (k: Raekke) => k.by },
      { navn: "Telefon", vaerdi: (k: Raekke) => k.telefon },
      { navn: "Mobil", vaerdi: (k: Raekke) => k.mobil },
      { navn: "E-mail", vaerdi: (k: Raekke) => k.email },
      { navn: "CVR", vaerdi: (k: Raekke) => k.cvr },
      { navn: "Hovedkontakt", vaerdi: (k: Raekke) => hk(k)?.navn ?? "" },
      { navn: "Brancher", vaerdi: (k: Raekke) => navne(k.kunde_brancher) },
      { navn: "Anledninger", vaerdi: (k: Raekke) => navne(k.kunde_anledninger) },
      { navn: "Område", vaerdi: (k: Raekke) => k.omraade ?? "" },
      { navn: "Sælger", vaerdi: (k: Raekke) => (k.saelger_id ? saelgerNavn.get(k.saelger_id) ?? "" : "") },
      ...(seSalg ? [{ navn: "Salgsstatus", vaerdi: (k: Raekke) => SALGSSTATUS_TEKST[k.kunde_salg?.salgsstatus ?? ""] ?? "" }] : []),
      { navn: "Næste annonce", vaerdi: (k: Raekke) => info.get(k.id)?.naeste ?? "" },
    ];
    eksporterCsv(`kunder-${new Date().toISOString().slice(0, 10)}.csv`, kol, vist);
  }

  const vaelg = (liste: string) => valg.filter((v) => v.liste === liste);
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
          <label className="inline"><input type="checkbox" checked={ff.mine} onChange={(e) => saet({ mine: e.target.checked })} /> Kun mine kunder</label>
          <select value={ff.status} onChange={(e) => saet({ status: e.target.value })} aria-label="Status">
            <option value="aaben">Kunder</option><option value="emne">Emner</option><option value="lukket">Lukkede</option><option value="alle">Alle</option>
          </select>
          <select value={ff.kategori} onChange={(e) => saet({ kategori: e.target.value })} aria-label="Kategori">
            <option value="alle">Alle kategorier</option>
            <option value="erhverv">Erhverv</option><option value="privat">Privat</option><option value="doedsannonce">Dødsannoncer</option>
          </select>
          <button className="btn-link" onClick={() => setFlere(!flere)} aria-expanded={flere}>Flere filtre{antalEkstra ? ` (${antalEkstra})` : ""} {flere ? "▴" : "▾"}</button>
          {(antalEkstra > 0 || ff.mine || ff.status !== "aaben" || ff.kategori !== "alle") && <button className="btn-link small" onClick={() => setF(TOMME_FILTRE)}>Nulstil filtre</button>}
        </div>
        {(flere || antalEkstra > 0) && (
          <div className="row wrap ekstra-filtre">
            <select value={ff.branche} onChange={(e) => saet({ branche: e.target.value })} aria-label="Branche">
              <option value="">Alle brancher</option>{vaelg("branche").map((v) => <option key={v.id} value={v.id}>{v.navn}</option>)}</select>
            <select value={ff.anledning} onChange={(e) => saet({ anledning: e.target.value })} aria-label="Anledning">
              <option value="">Alle anledninger</option>{vaelg("anledning").map((v) => <option key={v.id} value={v.id}>{v.navn}</option>)}</select>
            <select value={ff.saelger} onChange={(e) => saet({ saelger: e.target.value })} aria-label="Sælger">
              <option value="">Alle sælgere</option><option value="ingen">Uden sælger</option>{saelgere.map((v) => <option key={v.id} value={v.id}>{v.fulde_navn || v.initialer}</option>)}</select>
            {seSalg && <select value={ff.salgsstatus} onChange={(e) => saet({ salgsstatus: e.target.value })} aria-label="Salgsstatus">
              <option value="">Alle salgsstatusser</option>{Object.entries(SALGSSTATUS_TEKST).filter(([k]) => k).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}
            <select value={ff.omraade} onChange={(e) => saet({ omraade: e.target.value })} aria-label="Område">
              <option value="">Alle områder</option><option>Dragør</option><option>Amager</option><option>Andet</option></select>
            <select value={ff.medie} onChange={(e) => saet({ medie: e.target.value })} aria-label="Medie">
              <option value="">Alle medier</option>{Object.entries(MEDIE_TEKST).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
            <select value={ff.kilde} onChange={(e) => saet({ kilde: e.target.value })} aria-label="Kilde">
              <option value="">Alle kilder</option>{vaelg("kilde").map((v) => <option key={v.id} value={v.id}>{v.navn}</option>)}</select>
          </div>
        )}
      </div>

      {fejl && <p className="error">{fejl}</p>}
      {indlaeser ? <p className="muted">Indlæser …</p> : (
        <Datatabel id="kunder" kolonner={kolonner} rows={vist} noegle={(k) => k.id} standardSort={{ id: "navn", ned: false }}
          onKlik={(k) => navigate(`/backbone/kunder/${k.id}`)} raekkeKlasse={(k) => (k.status === "lukket" ? "inaktiv" : "")}
          tom={<p className="muted">Ingen kunder fundet{ff.mine ? " blandt dine kunder" : ""}.
            {(ff.mine || antalEkstra > 0) && <> <button className="btn-link" onClick={() => setF(TOMME_FILTRE)}>Nulstil filtre</button></>}</p>} />
      )}
    </>
  );
}
