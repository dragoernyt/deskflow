// Avisen: de kommende aviser (26 uger frem) som små sideplaner. Tryk på en avis for at åbne dens sider.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../supabase";
import UgeMaerke from "../UgeMaerke";
import { isoUge, type Placering } from "../aftaler/typer";
import Sideoversigt, { fraSideplan, layoutSide, sideNrFor, type SideAnnonce, type SideplanRaekke } from "./Sideoversigt";

type Pub = { id: string; spalter: number; sidehoejde_mm: number; standard_antal_sider: number };
type Udgave = { id: string; udgivelsesdato: string; antal_sider: number | null };
const UGER = 26;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function Avisen() {
  const [pub, setPub] = useState<Pub | null>(null);
  const [placeringer, setPlaceringer] = useState<Placering[]>([]);
  const [udgaver, setUdgaver] = useState<Udgave[]>([]);
  const [annoncer, setAnnoncer] = useState<(SideAnnonce & { udgave_id: string })[]>([]);
  const [sp, setSp] = useSearchParams();
  const valgtDato = sp.get("uge");

  const idag = iso(new Date());
  const slut = useMemo(() => { const d = new Date(); d.setDate(d.getDate() + UGER * 7); return iso(d); }, []);

  const hentPlan = useCallback(async () => {
    const { data } = await supabase.rpc("sideplan", { p_fra: idag, p_til: slut });
    setAnnoncer(((data ?? []) as SideplanRaekke[]).map(fraSideplan));
  }, [idag, slut]);

  useEffect(() => {
    (async () => {
      const { data: p } = await supabase.from("publikationer").select("id, spalter, sidehoejde_mm, standard_antal_sider").eq("har_print", true).limit(1);
      const pu = ((p ?? []) as Pub[])[0] ?? null;
      setPub(pu);
      const [u, pl] = await Promise.all([
        pu ? supabase.from("udgaver").select("id, udgivelsesdato, antal_sider").eq("publikation_id", pu.id).eq("aflyst", false)
          .gte("udgivelsesdato", idag).lte("udgivelsesdato", slut).order("udgivelsesdato") : Promise.resolve({ data: [] }),
        supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv, position_type, position"),
      ]);
      setUdgaver((u.data ?? []) as Udgave[]);
      setPlaceringer((pl.data ?? []) as Placering[]);
    })();
    hentPlan();
  }, [idag, slut, hentPlan]);

  const valgt = udgaver.find((u) => u.udgivelsesdato === valgtDato) ?? udgaver[0];
  const vaelg = (u: Udgave) => { sp.set("uge", u.udgivelsesdato); setSp(sp, { replace: true }); };

  // Hvor fuld er hver side i hver avis (til de små sideplaner)
  const oversigt = useMemo(() => {
    if (!pub) return new Map<string, { sider: number[]; annoncePct: number; antal: number }>();
    const m = new Map<string, { sider: number[]; annoncePct: number; antal: number }>();
    for (const u of udgaver) {
      const antal = u.antal_sider ?? pub.standard_antal_sider;
      const egne = annoncer.filter((a) => a.udgave_id === u.id);
      const pr = new Map<number, SideAnnonce[]>();
      for (const a of egne) { const n = sideNrFor(a, placeringer, antal); if (n && n <= antal) pr.set(n, [...(pr.get(n) ?? []), a]); }
      const areal = pub.spalter * pub.sidehoejde_mm;
      const sider = Array.from({ length: antal }, (_, i) => {
        const l = layoutSide(i + 1, pr.get(i + 1) ?? [], pub.spalter, pub.sidehoejde_mm);
        return (l.blokke.reduce((t, b) => t + Math.min(b.spalter, pub.spalter) * (b.hoejde_mm + b.luft), 0) / areal) * 100;
      });
      const ann = egne.filter((a) => !a.aftaler.redaktionelt).reduce((t, a) => t + Math.min(a.spalter, pub.spalter) * a.hoejde_mm, 0);
      m.set(u.id, { sider, annoncePct: (ann / (areal * antal)) * 100, antal: egne.filter((a) => !a.aftaler.redaktionelt).length });
    }
    return m;
  }, [pub, udgaver, annoncer, placeringer]);

  return (
    <>
      <h1>Avisen</h1>
      <div className="avisliste" role="listbox" aria-label="Kommende aviser">
        {udgaver.map((u) => {
          const o = oversigt.get(u.id);
          return (
            <button key={u.id} role="option" aria-selected={valgt?.id === u.id} className={`aviskort ${valgt?.id === u.id ? "valgt" : ""}`} onClick={() => vaelg(u)}
              aria-label={`Uge ${isoUge(u.udgivelsesdato)}`}>
              <span className="aviskort-top"><UgeMaerke dato={u.udgivelsesdato} lille />
                <span className="muted small">{new Date(u.udgivelsesdato + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" })}</span></span>
              <span className="minisider" aria-hidden="true">
                {(o?.sider ?? []).map((pct, i) => (
                  <span key={i} className={`miniside ${pct > 100.001 ? "overfyldt" : ""}`}><span style={{ height: `${Math.min(100, pct)}%` }} /></span>
                ))}
              </span>
              <span className={`small ${o && o.annoncePct > 50 ? "gul" : "muted"}`}>{o ? `${Math.round(o.annoncePct)} % · ${o.antal} ann.` : "…"}</span>
            </button>
          );
        })}
        {pub && udgaver.length === 0 && <p className="muted">Ingen kommende aviser.</p>}
      </div>
      {valgt && (
        <>
          <h2 className="avis-titel">Uge {isoUge(valgt.udgivelsesdato)} · {new Date(valgt.udgivelsesdato + "T12:00:00").toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h2>
          <Sideoversigt key={valgt.id} udgaver={[valgt]} placeringer={placeringer} onAendret={hentPlan} />
        </>
      )}
    </>
  );
}
