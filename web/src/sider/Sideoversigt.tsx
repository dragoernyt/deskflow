// Sideoversigt: én kasse pr. side i avisen. Annoncer fylder siden nedefra.
// Genbrugelig: bruges i Aftaler nu og i Byline senere (artikler bliver en ekstra farve).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";
import { annoncenr, sideFor, sideListe, tilladteSider, type Placering } from "../aftaler/typer";

type Pub = { id: string; navn: string; spalter: number; sidehoejde_mm: number; standard_antal_sider: number };
type Udgave = { id: string; udgivelsesdato: string; antal_sider: number | null };
export type SideAnnonce = {
  id: string; loebenummer: number | null; spalter: number; hoejde_mm: number; placering_id: string; side_id: string | null; sidenummer: number | null;
  aftaler: { id: string; ordrenummer: number | null; titel: string; status: string; redaktionelt: boolean; kunder: { navn: string } | null };
};
type Placeret = SideAnnonce & { x: number; y: number };

/** Læg annoncerne på siden nedefra, række for række (de højeste nederst). */
export function pakSide(annoncer: SideAnnonce[], spalter: number): Placeret[] {
  const sorteret = [...annoncer].sort((a, b) => b.hoejde_mm - a.hoejde_mm || b.spalter - a.spalter);
  const ud: Placeret[] = [];
  let y = 0, x = 0, raekkeHoejde = 0;
  for (const a of sorteret) {
    const s = Math.min(a.spalter, spalter);
    if (x + s > spalter) { y += raekkeHoejde; x = 0; raekkeHoejde = 0; }
    ud.push({ ...a, x, y });
    x += s; raekkeHoejde = Math.max(raekkeHoejde, a.hoejde_mm);
  }
  return ud;
}

const pct = (n: number) => `${Math.round(n)} %`;
const scm = (mm: number) => (mm / 10).toLocaleString("da-DK", { maximumFractionDigits: 1 });

export default function Sideoversigt({ udgaver, placeringer, onAendret }: { udgaver: Udgave[]; placeringer: Placering[]; onAendret?: () => void }) {
  const { har } = useMe();
  const navigate = useNavigate();
  const friSide = har("administrator", "redaktor", "layouter");
  const kanFlytte = har("administrator", "saelger", "redaktor", "layouter");
  const [pub, setPub] = useState<Pub | null>(null);
  const [udgId, setUdgId] = useState(udgaver[0]?.id ?? "");
  const [annoncer, setAnnoncer] = useState<SideAnnonce[]>([]);
  const [valgt, setValgt] = useState<string | null>(null);
  const [traek, setTraek] = useState<string | null>(null);
  const [over, setOver] = useState<number | "kurv" | null>(null);
  const [fejl, setFejl] = useState<string | null>(null);

  useEffect(() => { if (!udgaver.some((u) => u.id === udgId)) setUdgId(udgaver[0]?.id ?? ""); }, [udgaver, udgId]);
  useEffect(() => {
    supabase.from("publikationer").select("id, navn, spalter, sidehoejde_mm, standard_antal_sider").eq("har_print", true).limit(1)
      .then(({ data }) => setPub(((data ?? []) as Pub[])[0] ?? null));
  }, []);
  const hent = useCallback(async () => {
    if (!udgId) { setAnnoncer([]); return; }
    const { data } = await supabase.from("indrykninger")
      .select("id, loebenummer, spalter, hoejde_mm, placering_id, side_id, sidenummer, aftaler!inner(id, ordrenummer, titel, status, redaktionelt, kunder(navn))")
      .eq("udgave_id", udgId).eq("aflyst", false).is("tillaeg_id", null).neq("aftaler.status", "aflyst");
    setAnnoncer(((data ?? []) as unknown as SideAnnonce[]).map((a) => ({ ...a, hoejde_mm: Number(a.hoejde_mm) })));
  }, [udgId]);
  useEffect(() => { hent(); }, [hent]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setValgt(null); };
    window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc);
  }, []);

  const udg = udgaver.find((u) => u.id === udgId);
  const antal = udg?.antal_sider ?? pub?.standard_antal_sider ?? 12;
  const spalter = pub?.spalter ?? 8, hoejde = pub?.sidehoejde_mm ?? 516;
  const sideAreal = spalter * hoejde;
  const navne = useMemo(() => sideListe(placeringer, antal), [placeringer, antal]);

  // Siden, annoncen står på: ugens eget sidenummer, ellers den navngivne/købte side
  const sideNr = useCallback((a: SideAnnonce) => {
    if (a.sidenummer) return a.sidenummer;
    const pl = a.side_id ? placeringer.find((p) => p.id === a.side_id) : undefined;
    return pl ? sideFor(pl, antal) : null;
  }, [placeringer, antal]);
  const tilladt = useCallback((a: SideAnnonce) => new Set(friSide ? navne.map((n) => n.nr) : tilladteSider(placeringer.find((p) => p.id === a.placering_id), antal)), [friSide, navne, placeringer, antal]);

  const paaSide = new Map<number, SideAnnonce[]>();
  const kurv: SideAnnonce[] = [];
  for (const a of annoncer) {
    const n = sideNr(a);
    if (n && n >= 1 && n <= antal) paaSide.set(n, [...(paaSide.get(n) ?? []), a]); else kurv.push(a);
  }
  const areal = (l: SideAnnonce[]) => l.reduce((s, a) => s + Math.min(a.spalter, spalter) * a.hoejde_mm, 0);
  const betalt = annoncer.filter((a) => !a.aftaler.redaktionelt);
  const annonceAndel = (areal(betalt) / (sideAreal * antal)) * 100;
  const fyldte = [...paaSide.values()].filter((l) => areal(l) > sideAreal).length;

  async function flyt(id: string, til: number | null) {
    const a = annoncer.find((x) => x.id === id);
    setValgt(null); setTraek(null); setOver(null);
    if (!a || (til !== null && !tilladt(a).has(til))) return;
    const foer = annoncer;
    setAnnoncer((l) => l.map((x) => (x.id === id ? { ...x, sidenummer: til } : x)));
    const { error } = await supabase.from("indrykninger").update({ sidenummer: til }).eq("id", id);
    if (error) { setAnnoncer(foer); setFejl("Kunne ikke flytte annoncen. Prøv igen."); } else { setFejl(null); onAendret?.(); }
  }

  const aktiv = annoncer.find((a) => a.id === (traek ?? valgt));
  const aktivTilladt = aktiv ? tilladt(aktiv) : null;

  const Annonceklods = ({ a, stil }: { a: SideAnnonce; stil?: React.CSSProperties }) => (
    <button type="button" draggable={kanFlytte}
      className={`sideannonce ${a.aftaler.redaktionelt ? "redaktionel" : ""} ${a.aftaler.status === "tilbud" ? "tilbud" : ""} ${valgt === a.id ? "valgt" : ""}`}
      style={stil} data-tip={`${a.aftaler.kunder?.navn ?? a.aftaler.titel} · ${a.spalter} × ${a.hoejde_mm.toLocaleString("da-DK")} mm`}
      aria-label={`Annonce ${a.aftaler.kunder?.navn ?? a.aftaler.titel}`}
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", a.id); e.dataTransfer.effectAllowed = "move"; setTraek(a.id); }}
      onDragEnd={() => { setTraek(null); setOver(null); }}
      onClick={(e) => { e.stopPropagation(); if (kanFlytte) setValgt(valgt === a.id ? null : a.id); }}>
      <span className="sideannonce-navn">{a.aftaler.kunder?.navn ?? a.aftaler.titel}</span>
    </button>
  );

  const dropProps = (maal: number | "kurv") => ({
    onDragOver: (e: React.DragEvent) => { if (aktiv && (maal === "kurv" || aktivTilladt?.has(maal))) { e.preventDefault(); setOver(maal); } },
    onDragLeave: () => setOver((o) => (o === maal ? null : o)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); if (id) flyt(id, maal === "kurv" ? null : maal); },
    onClick: () => { if (valgt) flyt(valgt, maal === "kurv" ? null : maal); },
  });

  // Opslag: side 1 alene, derefter 2–3, 4–5 … og bagsiden til sidst
  const opslag: number[][] = [[1]];
  for (let n = 2; n <= antal; n += 2) opslag.push(n + 1 <= antal ? [n, n + 1] : [n]);

  if (!udgaver.length) return <p className="muted">Ingen udgave denne uge.</p>;
  return (
    <div className="sideoversigt">
      <div className="sideoversigt-top">
        {udgaver.length > 1 && (
          <select value={udgId} onChange={(e) => setUdgId(e.target.value)} aria-label="Udgave">
            {udgaver.map((u) => <option key={u.id} value={u.id}>{new Date(u.udgivelsesdato + "T12:00:00").toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" })}</option>)}
          </select>
        )}
        <span className="muted small">{antal} sider · annoncer fylder {pct(annonceAndel)} af avisen ({scm(areal(betalt))} spalte-cm)</span>
        <span className="sideforklaring small"><i className="fa-annonce" /> Annonce <i className="fa-redaktionel" /> Redaktionelt <i className="fa-ledig" /> Ledig plads</span>
      </div>
      {annonceAndel > 50 && <div className="advarsel" role="alert">Annoncerne fylder {pct(annonceAndel)} af avisen. Det er over 50 %.</div>}
      {fyldte > 0 && <div className="fejl-boks" role="alert">{fyldte === 1 ? "Én side" : `${fyldte} sider`} har mere end 100 % annoncer.</div>}
      {fejl && <div className="fejl-boks" role="alert">{fejl}</div>}
      {valgt && aktiv && (
        <div className="valgt-bjaelke small">
          Flyt <b>{aktiv.aftaler.kunder?.navn ?? aktiv.aftaler.titel}</b> ({annoncenr(aktiv.aftaler.ordrenummer, aktiv.loebenummer)}): tryk på en side eller kurven.
          <button className="btn-link" onClick={() => navigate(`/backbone/aftaler/${aktiv.aftaler.id}`)}>Åbn aftalen</button>
          <button className="btn-link" onClick={() => setValgt(null)}>Annullér</button>
        </div>
      )}

      <div className={`sidekurv ${over === "kurv" ? "over" : ""}`} {...dropProps("kurv")} aria-label="Kurv: annoncer uden side">
        <div className="sidekurv-titel small">Hvor der er plads <span className="muted">· {kurv.length} {kurv.length === 1 ? "annonce" : "annoncer"} · træk ud på en side</span></div>
        <div className="sidekurv-indhold">
          {kurv.length === 0 && <span className="muted small">Alle annoncer har en side.</span>}
          {kurv.map((a) => <Annonceklods key={a.id} a={a} stil={{ width: `${Math.min(a.spalter, spalter) * 0.9}rem`, height: `${Math.min(7, Math.max(1.6, a.hoejde_mm / 70))}rem` }} />)}
        </div>
      </div>

      <div className="sideopslag-liste">
        {opslag.map((o) => (
          <div key={o[0]} className={`sideopslag ${o.length === 1 && o[0] === 1 ? "forside" : ""}`}>
            {o.map((n) => {
              const l = paaSide.get(n) ?? [];
              const fyld = (areal(l) / sideAreal) * 100;
              const navn = navne[n - 1]?.tekst.split(" · ")[1];
              const maaIkke = aktiv && !aktivTilladt?.has(n);
              return (
                <div key={n} className="sideboks-ramme">
                  <div className={`sideboks ${fyld > 100 ? "overfyldt" : ""} ${over === n ? "over" : ""} ${maaIkke ? "spaerret" : ""}`}
                    {...dropProps(n)} aria-label={`Side ${n}: ${pct(fyld)} annoncer`} data-side={n}>
                    {pakSide(l, spalter).map((p) => (
                      <Annonceklods key={p.id} a={p} stil={{ position: "absolute", left: `${(p.x / spalter) * 100}%`, width: `${(Math.min(p.spalter, spalter) / spalter) * 100}%`,
                        bottom: `${(p.y / hoejde) * 100}%`, height: `${(p.hoejde_mm / hoejde) * 100}%` }} />
                    ))}
                  </div>
                  <div className="sideboks-tekst small"><b>{n}</b>{navn && <span className="muted"> · {navn}</span>}</div>
                  <div className={`sideboks-tekst small ${fyld > 100 ? "roed" : fyld > 50 ? "gul" : "muted"}`}>{pct(fyld)} · {scm(areal(l))} scm</div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
