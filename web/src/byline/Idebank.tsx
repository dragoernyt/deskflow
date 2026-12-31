// Idébanken i Byline: alle interne foreslår og ser idéer. Redaktører tildeler, afviser og sletter.
// En journalist kan selv tage en ledig idé. "Gør til tekst" laver en tekst i Byline (status Journalist).
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import { useMe } from "../me";
import { isoUge, avisNr } from "../aftaler/typer";
import { tidspunkt } from "../format";
import { KATEGORIER, kategoriNavn } from "./typer";
import type { Pub, Udgave } from "./plads";
import TekstVindue from "./TekstVindue";

type Person = { id: string; fulde_navn: string; initialer: string };
export type Ide = {
  id: string; titel: string; beskrivelse: string; kategori: string | null; kilde: string; kilde_telefon: string; link: string;
  bedst_foer: string | null; oensket_udgave_id: string | null; status: "ledig" | "tildelt" | "brugt" | "afvist";
  journalist_id: string | null; foreslaaet_af: string | null; tekst_id: string | null; afvist_grund: string; oprettet: string;
};
const FELTER = "id, titel, beskrivelse, kategori, kilde, kilde_telefon, link, bedst_foer, oensket_udgave_id, status, journalist_id, foreslaaet_af, tekst_id, afvist_grund, oprettet";
const STATUS = [
  { kode: "aabne", navn: "Ledige og tildelte" }, { kode: "ledig", navn: "Ledige" }, { kode: "tildelt", navn: "Tildelte" },
  { kode: "mine", navn: "Mine" }, { kode: "brugt", navn: "Brugte" }, { kode: "afvist", navn: "Afviste" }, { kode: "alle", navn: "Alle" },
];
const STATUSNAVN: Record<string, string> = { ledig: "Ledig", tildelt: "Tildelt", brugt: "Brugt", afvist: "Afvist" };
const idag = () => new Date().toISOString().slice(0, 10);
const kortDato = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" });
const tom = { titel: "", beskrivelse: "", kategori: "", kilde: "", kilde_telefon: "", link: "", bedst_foer: "", oensket_udgave_id: "", journalist_id: "" };

export default function Idebank({ pub, folk, udgaver }: { pub: Pub; folk: Person[]; udgaver: Udgave[] }) {
  const { profil, har } = useMe();
  const red = har("redaktor", "administrator");
  const [ideer, setIdeer] = useState<Ide[] | null>(null);
  const [filter, setFilter] = useState("aabne");
  const [soeg, setSoeg] = useState("");
  const [form, setForm] = useState<(typeof tom & { id?: string }) | null>(null);
  const [aaben, setAaben] = useState<string | null>(null);
  const [afvis, setAfvis] = useState<{ id: string; grund: string } | null>(null);
  const [besked, setBesked] = useState<{ tekst: string; fejl?: boolean } | null>(null);
  const [tekstVindue, setTekstVindue] = useState<string | null>(null);

  const hent = useCallback(async () => {
    const { data } = await supabase.from("tekst_ideer").select(FELTER).eq("publikation_id", pub.id).order("oprettet", { ascending: false });
    setIdeer((data ?? []) as Ide[]);
  }, [pub.id]);
  useEffect(() => { hent(); }, [hent]);

  const navn = (id: string | null) => { const f = folk.find((x) => x.id === id); return f ? f.fulde_navn || f.initialer : ""; };
  const udg = (id: string | null) => udgaver.find((u) => u.id === id);
  const vist = useMemo(() => (ideer ?? []).filter((i) => {
    if (filter === "aabne" && !(i.status === "ledig" || i.status === "tildelt")) return false;
    if (filter === "mine" && !(i.journalist_id === profil?.id && i.status === "tildelt")) return false;
    if (!["aabne", "mine", "alle"].includes(filter) && i.status !== filter) return false;
    const q = soeg.trim().toLowerCase();
    return !q || `${i.titel} ${i.beskrivelse} ${i.kilde}`.toLowerCase().includes(q);
  }), [ideer, filter, soeg, profil?.id]);
  const antalLedige = (ideer ?? []).filter((i) => i.status === "ledig").length;

  const fejl = (tekst: string) => setBesked({ tekst, fejl: true });
  async function gemForm() {
    if (!form) return;
    if (!form.titel.trim()) { fejl("Skriv en titel."); return; }
    const raekke = {
      titel: form.titel.trim(), beskrivelse: form.beskrivelse, kategori: form.kategori || null, kilde: form.kilde, kilde_telefon: form.kilde_telefon,
      link: form.link.trim(), bedst_foer: form.bedst_foer || null, oensket_udgave_id: form.oensket_udgave_id || null,
      ...(red || !form.id ? { journalist_id: form.journalist_id || null } : {}),
    };
    const { error } = form.id
      ? await supabase.from("tekst_ideer").update(raekke).eq("id", form.id)
      : await supabase.from("tekst_ideer").insert({ ...raekke, publikation_id: pub.id });
    if (error) { fejl(error.message.includes("redaktør") ? error.message : "Idéen kunne ikke gemmes."); return; }
    setBesked({ tekst: form.id ? "Idéen er gemt." : "Idéen er lagt i idébanken." }); setForm(null); hent();
  }
  async function saet(id: string, aendring: Partial<Ide>, ok: string) {
    const { error } = await supabase.from("tekst_ideer").update(aendring).eq("id", id);
    if (error) { fejl(error.message.includes("redaktør") || error.message.includes("anden") ? error.message : "Idéen kunne ikke ændres."); return; }
    setBesked({ tekst: ok }); hent();
  }
  async function tilTekst(i: Ide) {
    const hvor = i.oensket_udgave_id && udg(i.oensket_udgave_id) ? `avis ${avisNr(udg(i.oensket_udgave_id)!.udgivelsesdato)}` : "tekstbanken";
    if (!confirm(`Gør "${i.titel || "idéen"}" til en tekst i ${hvor}?`)) return;
    const { data, error } = await supabase.rpc("ide_til_tekst", { p_ide_id: i.id });
    if (error || !data) { fejl("Idéen kunne ikke gøres til en tekst."); return; }
    setBesked({ tekst: `"${i.titel}" er nu en tekst i Byline.` }); hent(); setTekstVindue(data as string);
  }
  async function slet(i: Ide) {
    if (!confirm(`Slet idéen "${i.titel}"?`)) return;
    const { error } = await supabase.from("tekst_ideer").delete().eq("id", i.id);
    if (error) { fejl("Idéen kunne ikke slettes."); return; }
    setAaben(null); hent();
  }

  const fremtidige = udgaver.filter((u) => u.udgivelsesdato >= idag() && !u.byline_afsluttet);
  return (
    <>
      <div className="panel filtre byline-filtre">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Vis" data-testid="ide-filter">
          {STATUS.map((s) => <option key={s.kode} value={s.kode}>{s.navn}</option>)}
        </select>
        <input type="search" className="soeg" placeholder="Søg i idéer" value={soeg} onChange={(e) => setSoeg(e.target.value)} aria-label="Søg i idéer" />
        <span className="muted small">{antalLedige} ledige</span>
        <div className="spacer" />
        <button type="button" className="btn btn-inline" onClick={() => { setForm({ ...tom }); setBesked(null); }} data-testid="ny-ide">+ Ny idé</button>
      </div>
      {besked && <p className={besked.fejl ? "error" : "ok-boks"} role={besked.fejl ? "alert" : "status"}>{besked.tekst}</p>}

      {form && (
        <section className="panel" data-testid="ide-form">
          <h2 style={{ marginTop: 0 }}>{form.id ? "Ret idé" : "Ny idé"}</h2>
          <div className="form-gitter">
            <label className="bred">Titel<input autoFocus value={form.titel} onChange={(e) => setForm({ ...form, titel: e.target.value })} data-testid="ide-titel" /></label>
            <label className="bred">Beskrivelse<textarea rows={3} value={form.beskrivelse} onChange={(e) => setForm({ ...form, beskrivelse: e.target.value })} data-testid="ide-beskrivelse" /></label>
            <label>Kategori<select value={form.kategori} onChange={(e) => setForm({ ...form, kategori: e.target.value })} data-testid="ide-kategori">
              <option value="">–</option>{KATEGORIER.map((k) => <option key={k.kode} value={k.kode}>{k.navn}</option>)}</select></label>
            <label>Bedst før<input type="date" value={form.bedst_foer} onChange={(e) => setForm({ ...form, bedst_foer: e.target.value })} data-testid="ide-bedst-foer" /></label>
            <label>Kilde / kontaktperson<input value={form.kilde} onChange={(e) => setForm({ ...form, kilde: e.target.value })} data-testid="ide-kilde" /></label>
            <label>Telefon<input type="tel" value={form.kilde_telefon} onChange={(e) => setForm({ ...form, kilde_telefon: e.target.value })} data-testid="ide-telefon" /></label>
            <label className="bred">Link<input type="url" placeholder="https://" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} data-testid="ide-link" /></label>
            <label>Ønsket avis<select value={form.oensket_udgave_id} onChange={(e) => setForm({ ...form, oensket_udgave_id: e.target.value })} data-testid="ide-avis">
              <option value="">Ingen bestemt</option>{fremtidige.map((u) => <option key={u.id} value={u.id}>{avisNr(u.udgivelsesdato)} · {kortDato(u.udgivelsesdato)}</option>)}</select></label>
            {(red || !form.id) && (
              <label>Journalist<select value={form.journalist_id} onChange={(e) => setForm({ ...form, journalist_id: e.target.value })} data-testid="ide-journalist">
                <option value="">Ledig (ingen endnu)</option>
                {(red ? folk : folk.filter((f) => f.id === profil?.id)).map((f) => <option key={f.id} value={f.id}>{f.fulde_navn || f.initialer}{f.id === profil?.id ? " (mig)" : ""}</option>)}
              </select></label>
            )}
            <div className="row bred">
              <button type="button" className="btn btn-inline" onClick={gemForm} data-testid="ide-gem">{form.id ? "Gem" : "Læg i idébanken"}</button>
              <button type="button" className="btn-link" onClick={() => setForm(null)}>Annullér</button>
            </div>
          </div>
        </section>
      )}

      {!ideer ? <p className="muted">Indlæser …</p> : vist.length === 0 ? <p className="muted">Ingen idéer her. Tryk + Ny idé.</p> : (
        <ul className="idekort-liste" data-testid="ide-liste">
          {vist.map((i) => {
            const for_gammel = i.bedst_foer && i.bedst_foer < idag() && (i.status === "ledig" || i.status === "tildelt");
            const mine = i.journalist_id === profil?.id;
            const u = udg(i.oensket_udgave_id);
            return (
              <li key={i.id} className={`panel idekort status-${i.status}`} data-testid="ide-kort">
                <div className="row wrap" style={{ alignItems: "baseline", gap: "0.5rem" }}>
                  <button type="button" className="btn-link idekort-titel" onClick={() => setAaben(aaben === i.id ? null : i.id)}>{i.titel || "Uden titel"}</button>
                  <span className={`maerke ide-${i.status}`}>{STATUSNAVN[i.status]}{i.status === "tildelt" && i.journalist_id ? `: ${navn(i.journalist_id)}` : ""}</span>
                  {i.kategori && <span className="maerke">{kategoriNavn(i.kategori)}</span>}
                  {u && <span className="maerke">{avisNr(u.udgivelsesdato)}</span>}
                  {i.bedst_foer && <span className={`maerke ${for_gammel ? "roed" : ""}`}>Bedst før {kortDato(i.bedst_foer)}</span>}
                </div>
                {i.beskrivelse && <p className="small idekort-beskrivelse">{i.beskrivelse}</p>}
                {aaben === i.id && (
                  <div className="small idekort-detaljer">
                    {(i.kilde || i.kilde_telefon) && <div>Kilde: {i.kilde} {i.kilde_telefon && <a href={`tel:${i.kilde_telefon.replace(/\s/g, "")}`}>{i.kilde_telefon}</a>}</div>}
                    {i.link && <div><a href={i.link} target="_blank" rel="noopener">{i.link}</a></div>}
                    <div className="muted">Foreslået af {navn(i.foreslaaet_af) || "–"} · {tidspunkt(i.oprettet)}</div>
                    {i.status === "afvist" && i.afvist_grund && <div>Afvist: {i.afvist_grund}</div>}
                  </div>
                )}
                <div className="row wrap idekort-knapper">
                  {i.status === "ledig" && <button type="button" className="btn-lille" onClick={() => saet(i.id, { journalist_id: profil?.id ?? null }, "Idéen er din.")} data-testid="ide-tag">Jeg tager den</button>}
                  {i.status === "tildelt" && (mine || red) && <button type="button" className="btn-link small" onClick={() => saet(i.id, { journalist_id: null }, "Idéen er ledig igen.")}>{mine ? "Giv fra mig" : "Gør ledig"}</button>}
                  {red && (i.status === "ledig" || i.status === "tildelt") && (
                    <select className="lille-select" value={i.journalist_id ?? ""} aria-label="Tildel journalist" data-testid="ide-tildel"
                      onChange={(e) => saet(i.id, { journalist_id: e.target.value || null }, e.target.value ? `Idéen er tildelt ${navn(e.target.value)}.` : "Idéen er ledig igen.")}>
                      <option value="">Tildel …</option>{folk.map((f) => <option key={f.id} value={f.id}>{f.fulde_navn || f.initialer}</option>)}
                    </select>
                  )}
                  {(i.status === "ledig" || i.status === "tildelt") && <button type="button" className="btn-lille" onClick={() => tilTekst(i)} data-testid="ide-til-tekst">Gør til tekst</button>}
                  {i.status === "brugt" && i.tekst_id && <button type="button" className="btn-link small" onClick={() => setTekstVindue(i.tekst_id)}>Åbn teksten</button>}
                  <div className="spacer" />
                  {i.status !== "brugt" && <button type="button" className="btn-link small" onClick={() => setForm({ id: i.id, titel: i.titel, beskrivelse: i.beskrivelse, kategori: i.kategori ?? "", kilde: i.kilde, kilde_telefon: i.kilde_telefon, link: i.link, bedst_foer: i.bedst_foer ?? "", oensket_udgave_id: i.oensket_udgave_id ?? "", journalist_id: i.journalist_id ?? "" })}>Ret</button>}
                  {red && (i.status === "ledig" || i.status === "tildelt") && <button type="button" className="btn-link small" onClick={() => setAfvis({ id: i.id, grund: "" })} data-testid="ide-afvis">Afvis</button>}
                  {red && i.status === "afvist" && <button type="button" className="btn-link small" onClick={() => saet(i.id, { status: "ledig", afvist_grund: "" }, "Idéen er ledig igen.")}>Fortryd afvisning</button>}
                  {red && <button type="button" className="btn-link small danger" onClick={() => slet(i)}>Slet</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {tekstVindue && <TekstVindue id={tekstVindue} onLuk={() => setTekstVindue(null)} onAendret={hent} />}
      {afvis && (
        <div className="dialog-baggrund">
          <div className="dialog" role="dialog" aria-label="Afvis idé">
            <h2>Afvis idéen?</h2>
            <label>Hvorfor (valgfrit)<input autoFocus value={afvis.grund} onChange={(e) => setAfvis({ ...afvis, grund: e.target.value })} /></label>
            <div className="row" style={{ marginTop: "0.8rem" }}>
              <button type="button" className="btn btn-inline" onClick={() => { saet(afvis.id, { status: "afvist", afvist_grund: afvis.grund, journalist_id: null }, "Idéen er afvist."); setAfvis(null); }}>Afvis</button>
              <button type="button" className="btn-link" onClick={() => setAfvis(null)}>Annullér</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
