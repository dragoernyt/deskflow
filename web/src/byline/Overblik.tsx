// Byline → Overblik: fire spalter — Idéer · Tekstbanken · næste avis · avisen efter (‹ › går frem og tilbage).
// Træk (eller vælg og tryk "Læg her") for at flytte. En idé, der lægges i tekstbanken eller en avis, bliver til en tekst efter OK.
// En tekst, der lægges i Idéer, bliver til en idé igen efter OK.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import { isoUge, avisNr } from "../aftaler/typer";
import { brugtCm, cm, kategoriNavn, statusFarve, statusNavn, type Tekst } from "./typer";
import type { Pub, Udgave } from "./plads";

type Person = { id: string; fulde_navn: string; initialer: string };
type IdeKort = { id: string; titel: string; kategori: string | null; journalist_id: string | null; status: string; bedst_foer: string | null };
type Kort = { type: "ide"; ide: IdeKort } | { type: "tekst"; tekst: Tekst };
type Maal = "ideer" | "bank" | string; // string = udgave-id
const TRAEK = "application/x-deskflow-overblik";
const idag = () => new Date().toISOString().slice(0, 10);
const kortDato = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" });

export default function Overblik({ pub, folk, udgaver, naesteId, onAabn, gen }: { pub: Pub; folk: Person[]; udgaver: Udgave[]; naesteId: string | null; onAabn: (id: string) => void; gen: number }) {
  const kommende = useMemo(() => udgaver.filter((u) => u.udgivelsesdato >= idag() && !u.byline_afsluttet), [udgaver]);
  const [start, setStart] = useState(0);
  useEffect(() => { const i = kommende.findIndex((u) => u.id === naesteId); if (i >= 0) setStart(i); }, [kommende, naesteId]);
  const aviser = kommende.slice(start, start + 2);
  const [ideer, setIdeer] = useState<IdeKort[]>([]);
  const [tekster, setTekster] = useState<Tekst[]>([]);
  const [valgt, setValgt] = useState<Kort | null>(null);
  const [over, setOver] = useState<Maal | null>(null);
  const [besked, setBesked] = useState<{ tekst: string; fejl?: boolean } | null>(null);
  const ids = aviser.map((u) => u.id).join(",");

  const hent = useCallback(async () => {
    const [i, t] = await Promise.all([
      supabase.from("tekst_ideer").select("id, titel, kategori, journalist_id, status, bedst_foer").eq("publikation_id", pub.id).in("status", ["ledig", "tildelt"]).order("oprettet", { ascending: false }),
      supabase.from("tekster").select("*").eq("publikation_id", pub.id).or(`udgave_id.is.null${ids ? `,udgave_id.in.(${ids})` : ""}`).order("nummer").order("bogstav"),
    ]);
    setIdeer((i.data ?? []) as IdeKort[]); setTekster((t.data ?? []) as Tekst[]);
  }, [pub.id, ids]);
  useEffect(() => { hent(); }, [hent, gen]);

  const navn = (id: string | null) => folk.find((f) => f.id === id)?.initialer ?? "";
  const udgNavn = (id: string) => { const u = udgaver.find((x) => x.id === id); return u ? `avis ${avisNr(u.udgivelsesdato)}` : "avisen"; };

  async function flyt(k: Kort, maal: Maal) {
    setValgt(null); setOver(null);
    if (k.type === "ide") {
      if (maal === "ideer") return;
      const hvor = maal === "bank" ? "tekstbanken" : udgNavn(maal);
      if (!confirm(`Gør idéen "${k.ide.titel || "Uden titel"}" til en tekst i ${hvor}?`)) return;
      const { error } = await supabase.rpc("ide_til_tekst", { p_ide_id: k.ide.id, p_udgave_id: maal === "bank" ? null : maal, p_brug_oensket: false });
      setBesked(error ? { tekst: "Idéen kunne ikke gøres til en tekst.", fejl: true } : { tekst: `"${k.ide.titel}" er nu en tekst i ${hvor}.` });
    } else {
      const t = k.tekst;
      if (maal === "ideer") {
        if (!confirm(`Send "${t.titel || "teksten"}" tilbage til idébanken? Teksten slettes og bliver en idé igen.`)) return;
        const { error } = await supabase.rpc("tekst_til_ide", { p_tekst_id: t.id });
        setBesked(error ? { tekst: error.message.includes("sat op") || error.message.includes("serien") ? error.message : "Teksten kunne ikke sendes tilbage.", fejl: true } : { tekst: `"${t.titel}" er tilbage i idébanken.` });
      } else {
        const ny = maal === "bank" ? null : maal;
        if (ny === t.udgave_id) return;
        const { error } = await supabase.from("tekster").update({ udgave_id: ny, sidenummer: null, til_side: null }).or(`id.eq.${t.id},hoved_id.eq.${t.id}`);
        setBesked(error ? { tekst: "Teksten kunne ikke flyttes.", fejl: true } : { tekst: `"${t.titel || "Teksten"}" ligger nu i ${ny ? udgNavn(ny) : "tekstbanken"}.` });
      }
    }
    hent();
  }

  const dropProps = (maal: Maal) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(TRAEK)) { e.preventDefault(); setOver(maal); } },
    onDragLeave: () => setOver((o) => (o === maal ? null : o)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const raa = e.dataTransfer.getData(TRAEK); if (raa) flyt(JSON.parse(raa) as Kort, maal); },
  });
  const erValgt = (k: Kort) => valgt && (valgt.type === "ide" ? k.type === "ide" && k.ide.id === valgt.ide.id : k.type === "tekst" && k.tekst.id === valgt.tekst.id);
  const kortEl = (k: Kort) => {
    const id = k.type === "ide" ? k.ide.id : k.tekst.id;
    return (
      <li key={id} className={`ob-kort ${k.type} ${erValgt(k) ? "valgt" : ""}`} draggable data-testid={k.type === "ide" ? "ob-ide" : "ob-tekst"}
        onDragStart={(e) => { e.dataTransfer.setData(TRAEK, JSON.stringify(k)); e.dataTransfer.effectAllowed = "move"; }}
        onClick={() => setValgt(erValgt(k) ? null : k)}>
        {k.type === "tekst" && <button type="button" className="aabn-knap" onClick={(e) => { e.stopPropagation(); onAabn(k.tekst.id); }} aria-label={`Åbn ${k.tekst.titel || "teksten"}`} title="Åbn teksten">✎</button>}
        <span className="ob-titel">{k.type === "ide" ? "💡 " : ""}{(k.type === "ide" ? k.ide.titel : k.tekst.titel) || "Uden titel"}</span>
        <span className="ob-meta small">
          {k.type === "tekst" ? <>
            <span className="status-prik" style={{ background: statusFarve(k.tekst.status) }} title={statusNavn(k.tekst.status)} />{statusNavn(k.tekst.status)}
            {navn(k.tekst.journalist_id) && <> · {navn(k.tekst.journalist_id)}</>}{brugtCm(k.tekst) > 0 && <> · <b>{cm(brugtCm(k.tekst))} cm</b></>}
          </> : <>
            {k.ide.status === "tildelt" ? `Tildelt ${navn(k.ide.journalist_id)}` : "Ledig"}{k.ide.kategori && <> · {kategoriNavn(k.ide.kategori)}</>}
            {k.ide.bedst_foer && <> · <span className={k.ide.bedst_foer < idag() ? "roed" : ""}>før {kortDato(k.ide.bedst_foer)}</span></>}
          </>}
        </span>
      </li>
    );
  };
  const spalte = (maal: Maal, titel: React.ReactNode, kort: Kort[], ekstra?: React.ReactNode) => (
    <section className={`ob-spalte ${over === maal ? "over" : ""}`} {...dropProps(maal)} data-testid={`ob-${maal === "ideer" || maal === "bank" ? maal : "avis"}`} data-maal={maal}>
      <div className="ob-hoved"><b>{titel}</b> <span className="muted small">{kort.length}</span>{ekstra}</div>
      {valgt && <button type="button" className="btn-lille ob-laeg" onClick={() => flyt(valgt, maal)}>Læg her</button>}
      <ul className="ob-liste">{kort.map(kortEl)}</ul>
      {kort.length === 0 && <p className="muted small">Tom</p>}
    </section>
  );
  const sum = (l: Tekst[]) => Math.round(l.filter((t) => !t.vent).reduce((s, t) => s + brugtCm(t), 0));
  return (
    <>
      {besked && <p className={besked.fejl ? "error" : "ok-boks"} role="status">{besked.tekst}</p>}
      <div className="row small muted" style={{ margin: "0.3rem 0 0.6rem" }}>Træk for at flytte, eller tryk på et kort og så "Læg her". ✎ åbner teksten.</div>
      <div className="byline-overblik" data-testid="overblik">
        {spalte("ideer", "Idéer", ideer.map((i) => ({ type: "ide", ide: i })))}
        {spalte("bank", "Tekstbanken", tekster.filter((t) => !t.udgave_id).map((t) => ({ type: "tekst", tekst: t })))}
        {aviser.map((u, n) => {
          const l = tekster.filter((t) => t.udgave_id === u.id);
          return spalte(u.id, <>{avisNr(u.udgivelsesdato)} · {kortDato(u.udgivelsesdato)}</>, l.map((t) => ({ type: "tekst", tekst: t })),
            <span className="ob-pile">
              <span className="muted small">{sum(l)} cm</span>
              {n === 0 && <button type="button" className="btn-lille" onClick={() => setStart((s) => Math.max(0, s - 1))} disabled={start === 0} aria-label="Tidligere aviser" data-testid="ob-tilbage">‹</button>}
              {n === aviser.length - 1 && <button type="button" className="btn-lille" onClick={() => setStart((s) => Math.min(kommende.length - 2, s + 1))} disabled={start >= kommende.length - 2} aria-label="Senere aviser" data-testid="ob-frem">›</button>}
            </span>);
        })}
      </div>
    </>
  );
}
