import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";
import { datoKort, tidspunkt } from "../format";
import { kr, type Placering } from "./typer";

type Type = "doedsannonce" | "privat" | "erhverv";
type Udgave = { id: string; udgivelsesdato: string; aflyst: boolean; deadline: string | null };
type KundeHit = { id: string; kundenummer: number | null; navn: string; grund: string };
type Resultat = { annoncenr: string; aftaleId: string; kundeId: string; kundenummer: number | null; navn: string; pris: number | null };

const TYPER: { v: Type; t: string }[] = [
  { v: "doedsannonce", t: "Dødsannonce" }, { v: "privat", t: "Privat småannonce" }, { v: "erhverv", t: "Erhverv (engangs)" },
];
const idag = () => new Date().toISOString().slice(0, 10);

export default function HurtigAnnonce() {
  const { profil, har } = useMe();
  const [pub, setPub] = useState<{ id: string; spalter: number } | null>(null);
  const [placeringer, setPlaceringer] = useState<Placering[]>([]);
  const [udgaver, setUdgaver] = useState<Udgave[]>([]);
  const [doedsSide, setDoedsSide] = useState<string | null>(null);
  const [type, setType] = useState<Type>("doedsannonce");
  const [kunde, setKunde] = useState({ navn: "", email: "", telefon: "", adresse: "", postnr: "", by: "" });
  const [eksisterende, setEksisterende] = useState<KundeHit | null>(null);
  const [hits, setHits] = useState<KundeHit[]>([]);
  const [udgave, setUdgave] = useState("");
  const [spalter, setSpalter] = useState(2);
  const [hoejde, setHoejde] = useState(100);
  const [placering, setPlacering] = useState("");
  const [side, setSide] = useState("");
  const [titel, setTitel] = useState("");
  const [pris, setPris] = useState<{ netto: number; samlet_rabat: number } | null>(null);
  const [prisFejl, setPrisFejl] = useState<string | null>(null);
  const [gemmer, setGemmer] = useState(false);
  const [fejl, setFejl] = useState<string | null>(null);
  const [resultat, setResultat] = useState<Resultat | null>(null);

  useEffect(() => {
    (async () => {
      const { data: pubs } = await supabase.from("publikationer").select("id, spalter, har_print").order("navn");
      const p = ((pubs ?? []) as { id: string; spalter: number; har_print: boolean }[]).find((x) => x.har_print);
      if (!p) return;
      setPub(p);
      const [pl, ud, pi] = await Promise.all([
        supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv").eq("publikation_id", p.id).order("raekkefoelge"),
        supabase.from("udgaver").select("id, udgivelsesdato, aflyst, deadline").eq("publikation_id", p.id).gte("udgivelsesdato", idag()).order("udgivelsesdato").limit(20),
        supabase.from("prisindstillinger").select("doedsannonce_side_id").eq("id", 1).maybeSingle(),
      ]);
      const pls = (pl.data ?? []) as Placering[];
      setPlaceringer(pls);
      setPlacering(pls.find((x) => x.navn === "Fri placering")?.id ?? "");
      const uds = ((ud.data ?? []) as Udgave[]).filter((u) => !u.aflyst);
      setUdgaver(uds);
      setUdgave(uds[0]?.id ?? "");
      const ds = (pi.data as { doedsannonce_side_id: string | null } | null)?.doedsannonce_side_id ?? null;
      setDoedsSide(ds);
      setSide(ds ?? "");
    })();
  }, []);

  // Dødsannoncer står som standard på Kommunesiden
  useEffect(() => { setSide(type === "doedsannonce" ? doedsSide ?? "" : ""); }, [type, doedsSide]);

  // Findes kunden allerede?
  useEffect(() => {
    if (eksisterende || (kunde.navn.trim().length < 3 && !kunde.email.trim())) { setHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc("mulige_dubletter", { p_navn: kunde.navn.trim(), p_cvr: "", p_email: kunde.email.trim() });
      setHits((data ?? []) as KundeHit[]);
    }, 400);
    return () => clearTimeout(t);
  }, [kunde.navn, kunde.email, eksisterende]);

  // Pris
  useEffect(() => {
    if (!placering || !udgave || !(spalter > 0) || !(hoejde > 0)) return;
    const u = udgaver.find((x) => x.id === udgave);
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("beregn_pris", {
        p_placering_id: placering, p_spalter: spalter, p_hoejde_mm: hoejde, p_dato: u?.udgivelsesdato ?? idag(),
        p_udgave_id: udgave, p_kunde_id: eksisterende?.id ?? null, p_kunderabat: eksisterende ? null : 0,
      });
      if (error) { setPris(null); setPrisFejl(error.message.includes("ingen pris") ? "Der er ingen pris for placeringen." : error.message.includes("bredere") ? "Annoncen er bredere end siden." : "Prisen kan ikke beregnes."); }
      else { const r = (data as { netto: number; samlet_rabat: number }[])[0]; setPris(r); setPrisFejl(null); }
    }, 250);
    return () => clearTimeout(t);
  }, [placering, udgave, spalter, hoejde, eksisterende, udgaver]);

  async function opret() {
    setFejl(null);
    if (!eksisterende && !kunde.navn.trim()) { setFejl("Skriv kundens navn."); return; }
    if (!udgave) { setFejl("Vælg en udgave."); return; }
    if (pub && spalter > pub.spalter) { setFejl(`Annoncen kan højst være ${pub.spalter} spalter bred.`); return; }
    if (!eksisterende && hits.length && !window.confirm(`Der findes måske allerede en kunde:\n\n${hits.map((h) => `${h.kundenummer ?? "Emne"} ${h.navn} (${h.grund})`).join("\n")}\n\nVil du oprette en ny kunde alligevel?`)) return;
    setGemmer(true);
    let kundeId = eksisterende?.id ?? "";
    let kundenr = eksisterende?.kundenummer ?? null;
    if (!kundeId) {
      const r = await supabase.from("kunder").insert({
        navn: kunde.navn.trim(), email: kunde.email.trim(), telefon: kunde.telefon.trim(), adresse: kunde.adresse.trim(),
        postnr: kunde.postnr.trim(), by: kunde.by.trim(), kategori: type, status: "aaben",
        saelger_id: har("saelger") ? profil?.id ?? null : null,
      }).select("id, kundenummer").single();
      if (r.error) { setFejl("Kunden kunne ikke oprettes."); setGemmer(false); return; }
      kundeId = r.data.id; kundenr = r.data.kundenummer;
    }
    const u = udgaver.find((x) => x.id === udgave)!;
    const af = await supabase.from("aftaler").insert({
      kunde_id: kundeId, publikation_id: pub!.id, titel: titel.trim() || TYPER.find((x) => x.v === type)!.t,
      type: "engang", status: "aktiv", fra_dato: u.udgivelsesdato, til_dato: u.udgivelsesdato, moenster: "valgte",
      spalter, hoejde_mm: hoejde, placering_id: placering, side_id: side || null,
    }).select("id, ordrenummer").single();
    if (af.error) { setFejl("Annoncen kunne ikke oprettes."); setGemmer(false); return; }
    const ir = await supabase.from("indrykninger").insert({
      aftale_id: af.data.id, udgave_id: udgave, spalter, hoejde_mm: hoejde, placering_id: placering, side_id: side || null,
    }).select("loebenummer").single();
    setGemmer(false);
    if (ir.error) { setFejl("Annoncen kunne ikke oprettes i udgaven."); return; }
    setResultat({
      annoncenr: `${af.data.ordrenummer}-${String(ir.data.loebenummer).padStart(2, "0")}`, aftaleId: af.data.id,
      kundeId, kundenummer: kundenr, navn: eksisterende?.navn ?? kunde.navn.trim(), pris: pris?.netto ?? null,
    });
  }

  function nulstil() {
    setResultat(null); setKunde({ navn: "", email: "", telefon: "", adresse: "", postnr: "", by: "" });
    setEksisterende(null); setTitel(""); setFejl(null);
  }

  if (resultat) {
    return (
      <div className="panel" style={{ maxWidth: 560 }}>
        <h1>Annoncen er oprettet</h1>
        <p>Annoncenummer <strong>{resultat.annoncenr}</strong> til <Link to={`/backbone/kunder/${resultat.kundeId}`}>{resultat.navn}</Link>
          {resultat.kundenummer && <span className="muted"> (kundenr. {resultat.kundenummer})</span>}.
          {resultat.pris !== null && <> Pris: <strong>{kr(Number(resultat.pris))} kr.</strong></>}</p>
        <div className="row wrap">
          <button className="btn btn-inline" onClick={nulstil}>Opret en til</button>
          <Link to={`/backbone/aftaler/${resultat.aftaleId}`}>Se annoncen</Link>
        </div>
      </div>
    );
  }

  const prisklasser = placeringer.filter((p) => p.type === "prisklasse" && p.aktiv);
  const sidevalg = placeringer.filter((p) => p.aktiv && (p.type === "sidenavn" || ["Forside", "Side 2", "Side 3", "Bagside"].includes(p.navn)));
  const valgtUdgave = udgaver.find((u) => u.id === udgave);

  return (
    <div style={{ maxWidth: 760 }}>
      <h1>Hurtig annonce</h1>
      <p className="muted">Kunde og annonce oprettes på én gang. Til dødsannoncer, småannoncer og engangsannoncer.</p>
      <div className="chips" role="radiogroup" aria-label="Type">
        {TYPER.map((t) => (
          <label key={t.v} className={`chip ${type === t.v ? "valgt" : ""}`}>
            <input type="radio" name="type" checked={type === t.v} onChange={() => setType(t.v)} />{t.t}</label>
        ))}
      </div>

      <section className="panel form-gitter">
        <h2>Kunde</h2>
        {eksisterende ? (
          <p className="bred">Bruger eksisterende kunde: <Link to={`/backbone/kunder/${eksisterende.id}`}><strong>{eksisterende.navn}</strong></Link>
            <span className="muted"> {eksisterende.kundenummer ?? ""}</span> <button className="btn-link small" onClick={() => setEksisterende(null)}>Opret ny i stedet</button></p>
        ) : (
          <>
            <label className="bred">Navn<input value={kunde.navn} autoFocus onChange={(e) => setKunde({ ...kunde, navn: e.target.value })} placeholder={type === "doedsannonce" ? "Den, der bestiller (betaler)" : ""} /></label>
            <label>E-mail (faktura)<input type="email" value={kunde.email} onChange={(e) => setKunde({ ...kunde, email: e.target.value })} /></label>
            <label>Telefon<input type="tel" value={kunde.telefon} onChange={(e) => setKunde({ ...kunde, telefon: e.target.value })} /></label>
            <label className="bred">Adresse (valgfri)<input value={kunde.adresse} onChange={(e) => setKunde({ ...kunde, adresse: e.target.value })} /></label>
            <label>Postnr.<input value={kunde.postnr} inputMode="numeric" onChange={(e) => setKunde({ ...kunde, postnr: e.target.value })} /></label>
            <label>By<input value={kunde.by} onChange={(e) => setKunde({ ...kunde, by: e.target.value })} /></label>
            {hits.length > 0 && (
              <div className="notice bred"><strong>Findes kunden allerede?</strong>
                <ul className="enkel">{hits.map((h) => (
                  <li key={h.id}>{h.navn} <span className="muted small">{h.kundenummer ?? "Emne"} · {h.grund.toLowerCase()}</span>{" "}
                    <button className="btn-link small" onClick={() => setEksisterende(h)}>Brug denne kunde</button></li>
                ))}</ul>
              </div>
            )}
          </>
        )}
      </section>

      <section className="panel form-gitter">
        <h2>Annonce</h2>
        <label className="bred">Titel<input value={titel} placeholder={type === "doedsannonce" ? "fx Dødsannonce for Karen Jensen" : "fx Sofa sælges"} onChange={(e) => setTitel(e.target.value)} /></label>
        <label>Udgave<select value={udgave} onChange={(e) => setUdgave(e.target.value)}>
          {udgaver.map((u) => <option key={u.id} value={u.id}>{datoKort(u.udgivelsesdato)}{u.deadline && u.deadline < new Date().toISOString() ? " (deadline overskredet)" : ""}</option>)}</select></label>
        <label>Størrelse<span className="row"><input type="number" min={1} max={pub?.spalter ?? 8} value={spalter} aria-label="Spalter" onChange={(e) => setSpalter(Number(e.target.value))} /> sp. ×
          <input type="number" min={1} value={hoejde} aria-label="Højde i mm" onChange={(e) => setHoejde(Number(e.target.value))} /> mm</span></label>
        <label>Købt placering<select value={placering} onChange={(e) => setPlacering(e.target.value)}>{prisklasser.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select></label>
        <label>Side<select value={side} onChange={(e) => setSide(e.target.value)}><option value="">Hvor der er plads</option>{sidevalg.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select></label>
        <p className="bred">{prisFejl ? <span className="error">{prisFejl}</span> : pris ? <>Pris: <strong>{kr(Number(pris.netto))} kr.</strong>{Number(pris.samlet_rabat) > 0 && <span className="muted"> (rabat {Number(pris.samlet_rabat).toLocaleString("da-DK")} %)</span>}</> : null}
          {valgtUdgave?.deadline && <span className="muted small"> · Deadline {tidspunkt(valgtUdgave.deadline)}</span>}</p>
      </section>
      {fejl && <p className="error">{fejl}</p>}
      <button className="btn btn-inline" onClick={opret} disabled={gemmer}>{gemmer ? "Opretter …" : "Opret annonce"}</button>
    </div>
  );
}
