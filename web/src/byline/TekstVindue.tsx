// Tekstens kort som vindue uden for Byline (fx i Avisen). Henter selv teksten, serien og valglisterne
// og gemmer på samme måde som Byline. onAendret kaldes, når noget er gemt, så siden kan hente igen.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import { detSkerSide, isoUge, medUdgaveSider, type Placering, type UdgaveSide, avisNr } from "../aftaler/typer";
import { TEKST_FELTER, advarsler, type Tekst } from "./typer";
import { hentPub, type Pub, type Udgave } from "./plads";
import TekstKort from "./TekstKort";

type Person = { id: string; fulde_navn: string; initialer: string };
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function TekstVindue({ id: startId, onLuk, onAendret }: { id: string; onLuk: () => void; onAendret?: () => void }) {
  const [id, setId] = useState(startId);
  const [pub, setPub] = useState<Pub | null>(null);
  const [udgaver, setUdgaver] = useState<Udgave[]>([]);
  const [folk, setFolk] = useState<Person[]>([]);
  const [placeringer, setPlaceringer] = useState<Placering[]>([]);
  const [udgSider, setUdgSider] = useState<UdgaveSide[]>([]);
  const [tekst, setTekst] = useState<Tekst | null>(null);
  const [serie, setSerie] = useState<Tekst[]>([]);
  const [flytSerie, setFlytSerie] = useState<string | null | undefined>(undefined);
  const [fejl, setFejl] = useState<string | null>(null);

  useEffect(() => { setId(startId); }, [startId]);
  useEffect(() => {
    (async () => {
      const p = await hentPub(); setPub(p);
      if (!p) return;
      const fra = new Date(); fra.setDate(fra.getDate() - 42);
      const til = new Date(); til.setDate(til.getDate() + 7 * 52);
      const [u, f, pl, us] = await Promise.all([
        supabase.from("udgaver").select("id, udgivelsesdato, antal_sider, byline_afsluttet").eq("publikation_id", p.id).eq("aflyst", false)
          .gte("udgivelsesdato", iso(fra)).lte("udgivelsesdato", iso(til)).order("udgivelsesdato"),
        supabase.from("profiler").select("id, fulde_navn, initialer").eq("aktiv", true).order("fulde_navn"),
        supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv, position_type, position"),
        supabase.from("udgave_sider").select("udgave_id, placering_id, sidenummer"),
      ]);
      setUdgaver((u.data ?? []) as Udgave[]); setFolk((f.data ?? []) as Person[]);
      setPlaceringer((pl.data ?? []) as Placering[]); setUdgSider((us.data ?? []) as UdgaveSide[]);
    })();
  }, []);

  const hent = useCallback(async () => {
    const { data, error } = await supabase.from("tekster").select(TEKST_FELTER).eq("id", id).maybeSingle();
    if (error || !data) { setFejl("Teksten kunne ikke hentes."); return; }
    const t = data as Tekst; setTekst(t);
    const rod = t.hoved_id ?? t.id;
    const { data: s } = await supabase.from("tekster").select(TEKST_FELTER).or(`id.eq.${rod},hoved_id.eq.${rod}`);
    setSerie((s ?? []) as Tekst[]);
  }, [id]);
  useEffect(() => { hent(); }, [hent]);

  const antalSider = (uid: string | null) => { const u = udgaver.find((x) => x.id === uid); return u ? u.antal_sider ?? pub?.standard_antal_sider ?? 12 : 0; };
  const detSker = (uid: string | null) => (uid ? detSkerSide(medUdgaveSider(placeringer, udgSider, uid), antalSider(uid)) : null);
  const efter = async () => { await hent(); onAendret?.(); };

  async function gem(felter: Partial<Tekst>) {
    if (!tekst) return;
    setFejl(null); setTekst({ ...tekst, ...felter });
    const { error } = await supabase.from("tekster").update(felter).eq("id", tekst.id);
    if (error) setFejl("Ændringen kunne ikke gemmes.");
    efter();
  }
  async function flyt(til: string | null, medSerie: boolean) {
    if (!tekst) return;
    setFlytSerie(undefined);
    const { error } = await supabase.rpc("flyt_tekst", { p_id: tekst.id, p_udgave_id: til, p_med_serie: medSerie });
    if (error) setFejl("Teksten kunne ikke flyttes."); efter();
  }
  const harSerie = !!tekst && serie.some((x) => x.hoved_id === tekst.id);

  if (!tekst) return fejl ? (
    <div className="dialog-baggrund" onClick={onLuk}><div className="dialog" role="alertdialog"><p className="error">{fejl}</p><button className="btn btn-inline" onClick={onLuk}>Luk</button></div></div>
  ) : null;
  return (
    <>
      <TekstKort tekst={tekst} folk={folk} udgaver={udgaver} antalSider={antalSider} serie={serie}
        advarsler={[...(fejl ? [fejl] : []), ...advarsler(tekst, serie, detSker(tekst.udgave_id))]}
        onGem={gem} onAvis={(til) => (harSerie ? setFlytSerie(til) : flyt(til, false))}
        onNySerie={async () => { const { data, error } = await supabase.rpc("ny_serietekst", { p_hoved_id: tekst.id }); if (error) setFejl("Kunne ikke lave en ny tekst i serien."); else { onAendret?.(); setId(data as string); } }}
        onFjernSerie={async () => { const { error } = await supabase.rpc("fjern_fra_serie", { p_id: tekst.id }); if (error) setFejl("Kunne ikke fjerne teksten fra serien."); efter(); }}
        onSlet={async () => { const { error } = await supabase.from("tekster").delete().eq("id", tekst.id); if (error) { setFejl("Kunne ikke slette teksten."); return; } onAendret?.(); onLuk(); }}
        onLuk={onLuk} onAabn={setId} onAendret={efter} />
      {flytSerie !== undefined && (
        <div className="dialog-baggrund">
          <div className="dialog" role="dialog" aria-label="Flyt serien">
            <h2>Flyt også resten af serien?</h2>
            <p>"{tekst.titel || "Teksten"}" har {serie.filter((x) => x.hoved_id === tekst.id).map((x) => `${x.bogstav}-tekst`).join(", ")}, der hører til.
              {flytSerie ? ` Den flyttes til avis ${avisNr(udgaver.find((u) => u.id === flytSerie)?.udgivelsesdato ?? "")}.` : ""}</p>
            <div className="row">
              <button type="button" className="btn btn-inline" onClick={() => flyt(flytSerie, true)}>Ja, flyt hele serien</button>
              <button type="button" className="btn-link" onClick={() => flyt(flytSerie, false)}>Kun {tekst.bogstav ?? "A"}-teksten</button>
              <button type="button" className="btn-link" onClick={() => setFlytSerie(undefined)}>Annullér</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
