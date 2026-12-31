// Byline: tekster til avisen. Alle tekster ligger i tekstbanken. En ny tekst får næste avis.
// Teksten skrives i CMS'et. Her planlægges titel, journalist, status, størrelse og side.
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../supabase";
import { detSkerSide, isoUge, medUdgaveSider, type Placering, type UdgaveSide } from "../aftaler/typer";
import { tidspunkt } from "../format";
import { KATEGORIER, STATUSSER, TEKST_FELTER, advarsler, brugtCm, cm, cmPaaSide, estimeret, statusFarve, tekstnr, type BylineIndstillinger, type Tekst } from "./typer";
import { hentIndstillinger, hentPub, useAvisPlads, type Pub, type Udgave } from "./plads";
import TekstKort from "./TekstKort";
import Idebank from "./Idebank";
import Overblik from "./Overblik";
import TekstVindue from "./TekstVindue";
import { Felt } from "./Felt";
import { useMe } from "../me";

type Person = { id: string; fulde_navn: string; initialer: string };
const kortDato = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" });
const iso = (d: Date) => d.toISOString().slice(0, 10);
const tal = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

export default function Byline() {
  const [sp, setSp] = useSearchParams();
  const [pub, setPub] = useState<Pub | null>(null);
  const [ind, setInd] = useState<BylineIndstillinger | null>(null);
  const [udgaver, setUdgaver] = useState<Udgave[]>([]);
  const [naesteId, setNaesteId] = useState<string | null>(null);
  const [folk, setFolk] = useState<Person[]>([]);
  const [tekster, setTekster] = useState<Tekst[] | null>(null);
  const [serieAndre, setSerieAndre] = useState<Tekst[]>([]);   // tekster i samme serie, der står i andre uger
  const [placeringer, setPlaceringer] = useState<Placering[]>([]);
  const [udgSider, setUdgSider] = useState<UdgaveSide[]>([]);
  const [flytSerie, setFlytSerie] = useState<{ t: Tekst; til: string | null } | null>(null);
  const [besked, setBesked] = useState<{ tekst: string; fejl?: boolean } | null>(null);
  const [kortId, setKortId] = useState<string | null>(null);
  const nyKoert = useRef(false);
  const [afslut, setAfslut] = useState(false);
  const [plGen, setPlGen] = useState(0);
  const [nyId, setNyId] = useState<string | null>(null);
  const [soeg, setSoeg] = useState("");
  const { profil } = useMe();
  const [journalist, setJournalist] = useState("");
  // Genveje fra dashboardet: ?journalist=mig (Mine tekster) og ?ny=1 (+ Ny tekst)
  useEffect(() => { if (sp.get("journalist") === "mig" && profil) setJournalist(profil.id); }, [sp, profil]);
  const [status, setStatus] = useState("");

  // Visning: "naeste" (standard), en udgaves id, "bank" (uden avis) eller "alle"
  const visning = sp.get("avis") ?? "naeste";
  const vis = sp.get("vis") === "ideer" || sp.get("vis") === "overblik" ? sp.get("vis") : null;
  const visIdeer = vis === "ideer";
  const valgtId = visning === "naeste" ? naesteId : visning === "bank" || visning === "alle" ? null : visning;
  const valgt = udgaver.find((u) => u.id === valgtId) ?? null;

  useEffect(() => {
    (async () => {
      const p = await hentPub(); setPub(p); setInd(await hentIndstillinger());
      if (!p) return;
      const fra = new Date(); fra.setDate(fra.getDate() - 42);
      const til = new Date(); til.setDate(til.getDate() + 7 * 52);
      const [u, n, f, pl, us] = await Promise.all([
        supabase.from("udgaver").select("id, udgivelsesdato, antal_sider, byline_afsluttet").eq("publikation_id", p.id).eq("aflyst", false)
          .gte("udgivelsesdato", iso(fra)).lte("udgivelsesdato", iso(til)).order("udgivelsesdato"),
        supabase.rpc("naeste_udgave", { p_publikation_id: p.id }),
        supabase.from("profiler").select("id, fulde_navn, initialer").eq("aktiv", true).order("fulde_navn"),
        supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv, position_type, position"),
        supabase.from("udgave_sider").select("udgave_id, placering_id, sidenummer"),
      ]);
      setUdgaver((u.data ?? []) as Udgave[]); setNaesteId((n.data as string | null) ?? null); setFolk((f.data ?? []) as Person[]);
      setPlaceringer((pl.data ?? []) as Placering[]); setUdgSider((us.data ?? []) as UdgaveSide[]);
    })();
  }, []);

  const hent = useCallback(async () => {
    let q = supabase.from("tekster").select(TEKST_FELTER);
    if (visning === "bank") q = q.is("udgave_id", null);
    else if (visning !== "alle") { if (!valgtId) { setTekster([]); return; } q = q.eq("udgave_id", valgtId); }
    const { data, error } = await q.order("nummer", { ascending: true, nullsFirst: false }).order("oprettet");
    if (error) { setBesked({ tekst: "Kunne ikke hente teksterne.", fejl: true }); return; }
    const l = (data ?? []) as Tekst[];
    setTekster(l);
    // Serier: hent de andre tekster i serien, også fra andre uger (til advarslerne)
    const ids = new Set(l.map((t) => t.id));
    const roedder = [...new Set(l.map((t) => t.hoved_id ?? (t.bogstav ? t.id : null)).filter((x): x is string => !!x))];
    if (roedder.length) {
      const { data: d2 } = await supabase.from("tekster").select(TEKST_FELTER).or(`id.in.(${roedder.join(",")}),hoved_id.in.(${roedder.join(",")})`);
      setSerieAndre(((d2 ?? []) as Tekst[]).filter((t) => !ids.has(t.id)));
    } else setSerieAndre([]);
  }, [visning, valgtId]);
  useEffect(() => { hent(); }, [hent]);

  const plads = useAvisPlads(valgt, plGen);
  const detSkerFor = (id: string | null) => (id ? detSkerSide(medUdgaveSider(placeringer, udgSider, id), antalSider(id)) : null);
  const udgave = (id: string | null) => udgaver.find((u) => u.id === id);
  const antalSider = (id: string | null) => { const u = udgave(id); return u ? u.antal_sider ?? pub?.standard_antal_sider ?? 12 : 0; };

  async function flyt(t: Tekst, til: string | null, medSerie: boolean) {
    setFlytSerie(null); setBesked(null);
    const { error } = await supabase.rpc("flyt_tekst", { p_id: t.id, p_udgave_id: til, p_med_serie: medSerie });
    if (error) { setBesked({ tekst: "Teksten kunne ikke flyttes.", fejl: true }); return; }
    const hvor = til ? `uge ${isoUge(udgave(til)?.udgivelsesdato ?? "")}` : "tekstbanken";
    setBesked({ tekst: `"${t.titel || "Teksten"}"${medSerie && harSerie(t) ? " og resten af serien" : ""} er flyttet til ${hvor}.` });
    hent(); setPlGen((g) => g + 1);
  }
  const alleKendte = () => [...(tekster ?? []), ...serieAndre];
  const harSerie = (t: Tekst) => alleKendte().some((x) => x.hoved_id === t.id);
  function skiftAvis(t: Tekst, til: string | null) {
    if (harSerie(t)) setFlytSerie({ t, til }); else flyt(t, til, false);
  }
  async function nySerietekst(t: Tekst) {
    const { data, error } = await supabase.rpc("ny_serietekst", { p_hoved_id: t.id });
    if (error) { setBesked({ tekst: "Kunne ikke lave en ny tekst i serien.", fejl: true }); return; }
    await hent(); setNyId(data as string);
  }
  async function fjernFraSerie(t: Tekst) {
    const { error } = await supabase.rpc("fjern_fra_serie", { p_id: t.id });
    if (error) { setBesked({ tekst: "Kunne ikke fjerne teksten fra serien.", fejl: true }); return; }
    hent();
  }

  async function gem(id: string, felter: Partial<Tekst>) {
    setBesked(null);
    setTekster((l) => l?.map((t) => (t.id === id ? { ...t, ...felter } : t)) ?? l);
    const { data, error } = await supabase.from("tekster").update(felter).eq("id", id).select(TEKST_FELTER).single();
    if (error) { setBesked({ tekst: "Ændringen kunne ikke gemmes. Listen er hentet igen.", fejl: true }); hent(); return; }
    const ny = data as Tekst;
    // Flyttet væk fra den viste avis: fjern fra listen
    const ude = (visning === "bank" && ny.udgave_id) || (valgtId && ny.udgave_id !== valgtId && visning !== "alle");
    setTekster((l) => (ude ? l?.filter((t) => t.id !== id) : l?.map((t) => (t.id === id ? ny : t))) ?? l);
    if ("sidenummer" in felter || "rigtig_cm" in felter || "broedtekst_cm" in felter || "andet_cm" in felter || "vent" in felter || "udgave_id" in felter) setPlGen((g) => g + 1);
    if (ude) setBesked({ tekst: ny.udgave_id ? `"${ny.titel || "Teksten"}" er flyttet til uge ${isoUge(udgave(ny.udgave_id)?.udgivelsesdato ?? "")}.` : `"${ny.titel || "Teksten"}" ligger nu i tekstbanken uden avis.` });
  }

  // Kommentarfeltet i tabellen skriver en ny kommentar i tekstens tråd (giver flag til de involverede)
  async function kommenter(id: string, v: string) {
    const gl = tekster?.find((t) => t.id === id)?.kommentar ?? "";
    if (!v.trim() || v.trim() === gl.trim()) return;
    const { error } = await supabase.from("tekst_kommentarer").insert({ tekst_id: id, tekst: v.trim() });
    if (error) { setBesked({ tekst: "Kommentaren kunne ikke gemmes.", fejl: true }); return; }
    setTekster((l) => l?.map((t) => (t.id === id ? { ...t, kommentar: v.trim() } : t)) ?? l);
  }

  async function ny() {
    if (!pub) return;
    // Nye tekster lægges altid i tekstbanken. Avisen vælges bagefter i kortet eller ved at trække i Overblik
    const { data, error } = await supabase.from("tekster").insert({ publikation_id: pub.id, udgave_id: null, status: "journalist" }).select(TEKST_FELTER).single();
    if (error) { setBesked({ tekst: "Kunne ikke oprette teksten.", fejl: true }); return; }
    setTekster((l) => [...(l ?? []), data as Tekst]); setNyId((data as Tekst).id);
    const skift = !!vis || (visning !== "bank" && visning !== "alle");
    setSp((p) => { const n = new URLSearchParams(p); n.delete("ny"); if (skift) { n.delete("vis"); n.set("avis", "bank"); } return n; }, { replace: true });
    setBesked({ tekst: "Den nye tekst ligger i tekstbanken. Vælg avis i kolonnen Avis, når den skal i avisen." });
  }

  useEffect(() => {
    if (sp.get("ny") !== "1" || !pub || tekster === null || nyKoert.current) return;
    nyKoert.current = true;
    ny();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp, pub, naesteId, tekster]);

  async function slet(id: string) {
    const { error } = await supabase.from("tekster").delete().eq("id", id);
    if (error) { setBesked({ tekst: "Kunne ikke slette teksten.", fejl: true }); return; }
    setTekster((l) => l?.filter((t) => t.id !== id) ?? l); setKortId(null); setPlGen((g) => g + 1);
  }

  async function afslutUge() {
    if (!valgt) return;
    const { data, error } = await supabase.rpc("afslut_uge", { p_udgave_id: valgt.id });
    setAfslut(false);
    if (error) { setBesked({ tekst: "Ugen kunne ikke afsluttes.", fejl: true }); return; }
    const r = data as { tilbage_i_banken: number; ikke_klar: number };
    setUdgaver((l) => l.map((u) => (u.id === valgt.id ? { ...u, byline_afsluttet: new Date().toISOString() } : u)));
    setBesked({ tekst: `Uge ${isoUge(valgt.udgivelsesdato)} er afsluttet. ${r.tilbage_i_banken} ventetekst(er) er sendt tilbage til tekstbanken.${r.ikke_klar ? ` ${r.ikke_klar} tekst(er) er ikke Klar til tryk og står som flag på forsiden.` : ""}` });
    hent(); setPlGen((g) => g + 1);
  }

  const vist = useMemo(() => {
    const l = tekster ?? [];
    const rod = (t: Tekst) => (t.hoved_id ? l.find((x) => x.id === t.hoved_id) ?? t : t);
    const noegle = (t: Tekst) => { const r = rod(t); return [r.nummer ?? 9999, r.oprettet, r.id, t.hoved_id ? t.bogstav ?? "Z" : "A"]; };
    return l.filter((t) =>
      (!soeg || `${t.titel} ${t.kommentar}`.toLowerCase().includes(soeg.toLowerCase()))
      && (!journalist || t.journalist_id === journalist) && (!status || t.status === status))
      .sort((a, b) => { const x = noegle(a), y = noegle(b); for (let i = 0; i < x.length; i++) { if (x[i] < y[i]) return -1; if (x[i] > y[i]) return 1; } return 0; });
  }, [tekster, soeg, journalist, status]);

  // Tal øverst, som i arket
  const sum = (l: Tekst[], f: (t: Tekst) => number) => l.reduce((s, t) => s + f(t), 0);
  const alle = tekster ?? [];
  const estBroed = sum(alle, (t) => Number(t.broedtekst_cm ?? 0));
  const iAlt = sum(alle, (t) => brugtCm(t));
  const udenVente = sum(alle.filter((t) => !t.vent), (t) => brugtCm(t));
  const noedvendig = plads ? plads.reduce((s, p) => s + p.plads, 0) : null;
  const tekstPaaSide = (nr: number) => sum(alle.filter((t) => !t.vent), (t) => cmPaaSide(t, nr));

  const valg = (
    <select value={vis ?? visning} onChange={(e) => setSp((p) => {
      const n = new URLSearchParams(p);
      if (e.target.value === "ideer" || e.target.value === "overblik") n.set("vis", e.target.value); else { n.delete("vis"); n.set("avis", e.target.value); }
      return n;
    })} aria-label="Avis" data-testid="byline-vis">
      <option value="overblik">Overblik (idéer, tekstbank og aviser)</option>
      <option value="ideer">Idéer (idébanken)</option>
      <option value="naeste">Næste avis{naesteId && udgave(naesteId) ? ` (uge ${isoUge(udgave(naesteId)!.udgivelsesdato)})` : ""}</option>
      <option value="bank">Tekstbanken (uden avis)</option>
      <option value="alle">Alle tekster</option>
      <optgroup label="Aviser">
        {udgaver.map((u) => <option key={u.id} value={u.id}>Uge {isoUge(u.udgivelsesdato)} · {kortDato(u.udgivelsesdato)}{u.byline_afsluttet ? " · afsluttet" : ""}</option>)}
      </optgroup>
    </select>
  );

  const kort = tekster?.find((t) => t.id === kortId);
  const nyBogstav = (t: Tekst) => {
    const max = alleKendte().filter((x) => x.hoved_id === t.id).map((x) => x.bogstav ?? "A").sort().pop() ?? "A";
    return String.fromCharCode(max.charCodeAt(0) + 1);
  };
  if (vis) return (
    <>
      <div className="row wrap"><h1 style={{ margin: 0 }}>Byline</h1><div className="spacer" />
        <button type="button" className="btn btn-inline" onClick={ny} disabled={!pub}>+ Ny tekst</button></div>
      <div className="panel filtre byline-filtre">{valg}</div>
      {besked && <p className={besked.fejl ? "error" : "ok-boks"} role={besked.fejl ? "alert" : "status"}>{besked.tekst}</p>}
      {pub && vis === "ideer" && <Idebank pub={pub} folk={folk} udgaver={udgaver} />}
      {pub && vis === "overblik" && <Overblik pub={pub} folk={folk} udgaver={udgaver} naesteId={naesteId} onAabn={setKortId} gen={plGen} />}
      {kortId && <TekstVindue id={kortId} onLuk={() => { setKortId(null); setPlGen((g) => g + 1); }} onAendret={() => setPlGen((g) => g + 1)} />}
    </>
  );
  return (
    <>
      <div className="row wrap">
        <h1 style={{ margin: 0 }}>Byline</h1>
        <div className="spacer" />
        {ind?.cms_url && <a className="btn-link" href={ind.cms_url} target="_blank" rel="noopener">CMS ↗</a>}
        <button type="button" className="btn btn-inline" onClick={ny} disabled={!pub}>+ Ny tekst</button>
      </div>
      <div className="panel filtre byline-filtre">
        {valg}
        <input type="search" className="soeg" placeholder="Søg i titel og kommentar" value={soeg} onChange={(e) => setSoeg(e.target.value)} aria-label="Søg" />
        <select value={journalist} onChange={(e) => setJournalist(e.target.value)} aria-label="Journalist">
          <option value="">Alle journalister</option>{folk.map((f) => <option key={f.id} value={f.id}>{f.fulde_navn || f.initialer}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Alle statusser</option>{STATUSSER.map((s) => <option key={s.kode} value={s.kode}>{s.navn}</option>)}
        </select>
        {valgt && <button type="button" className="btn-link" onClick={() => setAfslut(true)}>{valgt.byline_afsluttet ? "Afslut uge igen" : "Afslut uge"}</button>}
      </div>
      {besked && <p className={besked.fejl ? "error" : "ok-boks"} role={besked.fejl ? "alert" : "status"}>{besked.tekst}</p>}

      {valgt && (
        <div className="byline-tal small" data-testid="byline-tal">
          <span><b>Uge {isoUge(valgt.udgivelsesdato)}</b> · {kortDato(valgt.udgivelsesdato)}{valgt.byline_afsluttet && <span className="maerke">Afsluttet {tidspunkt(valgt.byline_afsluttet)}</span>}</span>
          <span>Estimeret brødtekst <b>{cm(estBroed)}</b></span>
          <span>I alt <b>{cm(iAlt)}</b></span>
          <span>Uden vente <b>{cm(udenVente)}</b></span>
          {noedvendig != null && <span>Nødvendig tekst <b>{cm(noedvendig)}</b></span>}
          {noedvendig != null && <span className={udenVente < noedvendig ? "gul" : ""}>{udenVente < noedvendig ? `Mangler ${cm(noedvendig - udenVente)}` : `Overskud ${cm(udenVente - noedvendig)}`}</span>}
          <span className="muted">spalte-cm</span>
        </div>
      )}

      <div className={`byline-layout ${plads ? "med-sider" : ""}`}>
        <div className="table-wrap scroll">
          <table className="table kort byline-tabel">
            <thead><tr>
              <th className="aabn-kol" aria-label="Åbn" /><th>Nr.</th><th>Tekst</th><th>Journalist</th><th>Kategori</th><th>Status</th><th>Avis</th><th>Side</th>
              <th className="r">Brødtekst</th><th className="r">Andet</th><th className="r">Est.</th><th className="r">Rigtig</th><th className="c">Vent</th><th>Kommentar</th><th />
            </tr></thead>
            <tbody>
              {vist.map((t) => {
                const u = udgave(t.udgave_id);
                const flyttet = t.saet_op_som && t.saet_op_udgave_id !== t.udgave_id;
                const adv = advarsler(t, alleKendte(), detSkerFor(t.udgave_id));
                return (
                  <tr key={t.id} className={`${t.vent ? "vent" : ""} ${t.hoved_id ? "serie-barn" : ""}`} data-tekst={t.id}>
                    <td className="aabn-kol"><button type="button" className="aabn-knap" onClick={() => setKortId(t.id)} aria-label={`Åbn ${t.titel || "teksten"}`} title="Åbn teksten" data-testid="aabn-tekst">✎</button></td>
                    <td data-label="Nr." className="nowrap">{u ? tekstnr(t.nummer, isoUge(u.udgivelsesdato), t.bogstav) : t.bogstav ?? ""}
                      {adv.length > 0 && <span className="advarsel-ikon" title={adv.join("\n")} aria-label={`Advarsel: ${adv.join(". ")}`} data-advarsel={adv.join(" | ")}> ⚠</span>}
                      {flyttet && <div><span className="maerke" title="Teksten er sat op i en tidligere uge og findes som InDesign-fil">Sat op som {t.saet_op_som}</span></div>}</td>
                    <td className="kort-titel"><Felt vaerdi={t.titel} placeholder="Titel" fokus={nyId === t.id} bred klasse="titel" onGem={(v) => gem(t.id, { titel: v })} /></td>
                    <td data-label="Journalist">
                      <select value={t.journalist_id ?? ""} onChange={(e) => gem(t.id, { journalist_id: e.target.value || null })} aria-label="Journalist">
                        <option value="">–</option>{folk.map((f) => <option key={f.id} value={f.id}>{f.initialer || f.fulde_navn}</option>)}
                      </select></td>
                    <td data-label="Kategori">
                      <select value={t.kategori ?? ""} onChange={(e) => gem(t.id, { kategori: (e.target.value || null) as Tekst["kategori"] })} aria-label="Kategori">
                        <option value="">–</option>{KATEGORIER.map((k) => <option key={k.kode} value={k.kode}>{k.navn}</option>)}
                      </select></td>
                    <td data-label="Status">
                      <select className="tekststatus" style={{ borderLeftColor: statusFarve(t.status) }} value={t.status} onChange={(e) => gem(t.id, { status: e.target.value as Tekst["status"] })} aria-label="Status">
                        {STATUSSER.map((s) => <option key={s.kode} value={s.kode}>{s.navn}</option>)}
                      </select></td>
                    <td data-label="Avis">
                      <select value={t.udgave_id ?? ""} onChange={(e) => skiftAvis(t, e.target.value || null)} aria-label="Avis">
                        <option value="">Tekstbanken</option>
                        {udgaver.filter((x) => x.udgivelsesdato >= iso(new Date()) || x.id === t.udgave_id).map((x) => <option key={x.id} value={x.id}>Uge {isoUge(x.udgivelsesdato)}</option>)}
                      </select></td>
                    <td data-label="Side">
                      <select value={t.sidenummer ?? ""} disabled={!t.udgave_id} onChange={(e) => gem(t.id, { sidenummer: e.target.value ? Number(e.target.value) : null })} aria-label="Side">
                        <option value="">–</option>{Array.from({ length: antalSider(t.udgave_id) }, (_, i) => <option key={i} value={i + 1}>{i + 1}{t.til_side && t.sidenummer === i + 1 ? `–${i + 2}` : ""}</option>)}
                      </select></td>
                    <td data-label="Brødtekst" className="r"><Felt tal navn="Brødtekst cm" vaerdi={t.broedtekst_cm} onGem={(v) => gem(t.id, { broedtekst_cm: tal(v) })} /></td>
                    <td data-label="Andet" className="r"><Felt tal navn="Andet cm" vaerdi={t.andet_cm} onGem={(v) => gem(t.id, { andet_cm: tal(v) })} /></td>
                    <td data-label="Estimeret" className="r muted">{cm(estimeret(t))}</td>
                    <td data-label="Rigtig" className="r"><Felt tal navn="Rigtig cm" vaerdi={t.rigtig_cm} onGem={(v) => gem(t.id, { rigtig_cm: tal(v) })} /></td>
                    <td data-label="Vent" className="c"><input type="checkbox" checked={t.vent} onChange={(e) => gem(t.id, { vent: e.target.checked })} aria-label="Vent" /></td>
                    <td data-label="Kommentar"><Felt vaerdi={t.kommentar} navn="Kommentar" bred onGem={(v) => kommenter(t.id, v)} /></td>
                    <td className="kort-handling nowrap">
                      {t.cms_url && <a className="btn-link" href={t.cms_url} target="_blank" rel="noopener" title="Åbn teksten i CMS'et">CMS ↗</a>}
                      {!t.hoved_id && <button type="button" className="btn-link" onClick={() => nySerietekst(t)} title="Ny B-, C- … tekst, der hører til denne" aria-label={`Ny tekst i serien til ${t.titel || "teksten"}`}>+ {nyBogstav(t)}</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {tekster && vist.length === 0 && <p className="muted">{visning === "bank" ? "Ingen tekster uden avis." : "Ingen tekster her endnu. Tryk + Ny tekst."}</p>}
          {!tekster && <p className="muted">Indlæser …</p>}
        </div>

        {plads && (
          <div className="panel byline-sider" data-testid="byline-sider">
            <table className="table small">
              <thead><tr><th>Side</th><th className="r">Plads</th><th className="r">Tekst</th><th className="r">Rest</th><th className="r">%</th></tr></thead>
              <tbody>
                {plads.map((p) => {
                  const tk = tekstPaaSide(p.nr), rest = p.plads - tk;
                  return (
                    <tr key={p.nr} className={rest < -0.05 ? "raekke-roed" : ""} data-side={p.nr}>
                      <td>{p.nr}</td><td className="r">{cm(p.plads)}</td><td className="r">{cm(tk)}</td>
                      <td className={`r ${rest < -0.05 ? "roed" : ""}`}>{cm(rest)}</td>
                      <td className="r">{p.plads > 0 ? Math.round((tk / p.plads) * 100) : 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="muted small" style={{ marginBottom: 0 }}>Plads = siden minus annoncer, luft{ind?.avishoved_cm ? " og avishovedet på side 1" : ""}. Ventetekster tæller ikke med.</p>
          </div>
        )}
      </div>

      {kort && (
        <TekstKort tekst={kort} folk={folk} udgaver={udgaver} antalSider={antalSider} serie={alleKendte().filter((x) => x.id === (kort.hoved_id ?? kort.id) || x.hoved_id === (kort.hoved_id ?? kort.id))}
          advarsler={advarsler(kort, alleKendte(), detSkerFor(kort.udgave_id))}
          onGem={(f) => gem(kort.id, f)} onAvis={(til) => skiftAvis(kort, til)} onNySerie={() => nySerietekst(kort)} onFjernSerie={() => fjernFraSerie(kort)}
          onSlet={() => slet(kort.id)} onLuk={() => setKortId(null)} onAabn={(id) => setKortId(id)} onAendret={hent} />
      )}
      {flytSerie && (
        <div className="dialog-baggrund">
          <div className="dialog" role="dialog" aria-label="Flyt serien">
            <h2>Flyt også resten af serien?</h2>
            <p>"{flytSerie.t.titel || "Teksten"}" har {alleKendte().filter((x) => x.hoved_id === flytSerie.t.id).map((x) => `${x.bogstav}-tekst`).join(", ")}, der hører til.
              Flyttes de ikke med, står serien i forskellige uger, og der kommer en advarsel.</p>
            <div className="row">
              <button type="button" className="btn btn-inline" onClick={() => flyt(flytSerie.t, flytSerie.til, true)}>Ja, flyt hele serien</button>
              <button type="button" className="btn-link" onClick={() => flyt(flytSerie.t, flytSerie.til, false)}>Kun {flytSerie.t.bogstav ?? "A"}-teksten</button>
              <button type="button" className="btn-link" onClick={() => setFlytSerie(null)}>Annullér</button>
            </div>
          </div>
        </div>
      )}
      {afslut && valgt && (
        <div className="dialog-baggrund">
          <div className="dialog" role="dialog" aria-label="Afslut uge">
            <h2>Afslut uge {isoUge(valgt.udgivelsesdato)}?</h2>
            <p>{alle.filter((t) => t.vent).length} ventetekst(er) sendes tilbage til tekstbanken uden avis.
              {alle.filter((t) => !t.vent && t.status !== "klar").length > 0 && <> {alle.filter((t) => !t.vent && t.status !== "klar").length} tekst(er) er ikke Klar til tryk. De bliver på avisen og får et flag på forsiden.</>}</p>
            <div className="row">
              <button type="button" className="btn btn-inline" onClick={afslutUge}>Afslut uge</button>
              <button type="button" className="btn-link" onClick={() => setAfslut(false)}>Annullér</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
