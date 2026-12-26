// Online og SoMe på aftalen: én linje pr. medie med periode, pris og (online) placering eller (SoMe) antal opslag.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import { STATUSSER as ANNONCESTATUSSER } from "../aftaler/status";

export type Medie = { id: string; publikation_id: string; type: "online" | "some"; navn: string; platform: string; aktiv: boolean; raekkefoelge: number };
export type OnlinePlacering = { id: string; medie_id: string; navn: string; bredde_px: number | null; hoejde_px: number | null; aktiv: boolean };
export type Produkt = {
  id: string; aftale_id: string; medie_id: string; fra: string; til: string; placering_id: string | null; antal_opslag: number | null;
  prismodel: "aftalt" | "periode" | "opslag" | "pakke" | "inkluderet"; periodetype: "uge" | "maaned" | "kvartal" | "halvaar" | "aar" | null;
  pris: number; listevaerdi: number | null; status: string; aflyst: boolean; note: string;
};
export const PRISMODELLER: { v: Produkt["prismodel"]; t: string; kun?: "online" | "some" }[] = [
  { v: "aftalt", t: "Aftalt pris i alt" }, { v: "periode", t: "Pris pr. periode" },
  { v: "opslag", t: "Pris pr. opslag", kun: "some" }, { v: "pakke", t: "Pakke (fx 10 opslag)", kun: "some" }, { v: "inkluderet", t: "Inkluderet i aftalen" },
];
export const PERIODETYPER: { v: NonNullable<Produkt["periodetype"]>; t: string }[] = [
  { v: "uge", t: "uge" }, { v: "maaned", t: "måned" }, { v: "kvartal", t: "kvartal" }, { v: "halvaar", t: "halvår" }, { v: "aar", t: "år" },
];
const kr = (n: number) => n.toLocaleString("da-DK", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const dag = (s: string) => new Date(s + "T12:00:00");
const pg = (s: string) => s.slice(0, 10);

/** Påbegyndte perioder mellem fra og til (samme regel som i databasen) */
export function antalPerioder(type: Produkt["periodetype"], fra: string, til: string) {
  if (!type) return 1;
  const a = dag(fra), b = dag(til); b.setDate(b.getDate() + 1);
  if (type === "uge") return Math.max(1, Math.ceil(((b.getTime() - a.getTime()) / 864e5) / 7));
  let mdr = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) mdr -= 1;
  const rest = new Date(a); rest.setMonth(rest.getMonth() + mdr);
  if (rest.getTime() < b.getTime()) mdr += 1;
  const del = { maaned: 1, kvartal: 3, halvaar: 6, aar: 12 }[type];
  return Math.max(1, Math.ceil(mdr / del));
}
export function produktPris(p: Pick<Produkt, "prismodel" | "pris" | "periodetype" | "fra" | "til" | "antal_opslag" | "aflyst">) {
  if (p.aflyst || p.prismodel === "inkluderet") return 0;
  if (p.prismodel === "periode") return p.pris * antalPerioder(p.periodetype, p.fra, p.til);
  if (p.prismodel === "opslag") return p.pris * (p.antal_opslag ?? 0);
  return p.pris;
}

type Ny = { medier: string[]; fra: string; til: string };

export default function OnlineLinjer({ aftaleId, fra, til, kanRette, seSalg, egenannonce }:
  { aftaleId: string; fra: string; til: string | null; kanRette: boolean; seSalg: boolean; egenannonce: boolean }) {
  const [medier, setMedier] = useState<Medie[]>([]);
  const [placeringer, setPlaceringer] = useState<OnlinePlacering[]>([]);
  const [linjer, setLinjer] = useState<Produkt[]>([]);
  const [ny, setNy] = useState<Ny | null>(null);
  const [prisliste, setPrisliste] = useState<{ online: { placering_id: string; periodetype: string; pris: number; gyldig_fra: string }[]; some: { medie_id: string; antal_opslag: number | null; pris: number; gyldig_fra: string }[] }>({ online: [], some: [] });
  const [fejl, setFejl] = useState<string | null>(null);

  const hent = useCallback(async () => {
    const [m, p, l, op, sp] = await Promise.all([
      supabase.from("medier").select("*").order("raekkefoelge"),
      supabase.from("online_placeringer").select("*").order("raekkefoelge"),
      supabase.from("aftale_produkter").select("*").eq("aftale_id", aftaleId).order("fra"),
      supabase.from("online_priser").select("placering_id, periodetype, pris, gyldig_fra").order("gyldig_fra", { ascending: false }),
      supabase.from("some_priser").select("medie_id, antal_opslag, pris, gyldig_fra").order("gyldig_fra", { ascending: false }),
    ]);
    setPrisliste({ online: (op.data ?? []) as never[], some: (sp.data ?? []) as never[] });
    setMedier((m.data ?? []) as Medie[]);
    setPlaceringer((p.data ?? []) as OnlinePlacering[]);
    setLinjer(((l.data ?? []) as Produkt[]).map((x) => ({ ...x, pris: Number(x.pris), listevaerdi: x.listevaerdi === null ? null : Number(x.listevaerdi) })));
  }, [aftaleId]);
  useEffect(() => { hent(); }, [hent]);

  const medie = (id: string) => medier.find((m) => m.id === id);
  async function opret() {
    if (!ny) return;
    if (!ny.medier.length) { setFejl("Vælg mindst ét medie."); return; }
    if (!ny.fra || !ny.til || ny.til < ny.fra) { setFejl("Vælg en periode, hvor til ligger efter fra."); return; }
    // Én linje pr. medie (M1a)
    const { error } = await supabase.from("aftale_produkter").insert(ny.medier.map((mid) => ({
      aftale_id: aftaleId, medie_id: mid, fra: ny.fra, til: ny.til, prismodel: "aftalt", pris: 0,
      placering_id: placeringer.find((p) => p.medie_id === mid && p.aktiv)?.id ?? null,
    })));
    if (error) { setFejl("Kunne ikke oprettes."); return; }
    setNy(null); setFejl(null); hent();
  }
  async function ret(l: Produkt, aendring: Partial<Produkt>) {
    const n = { ...l, ...aendring };
    if (n.til < n.fra) { setFejl("Til skal ligge efter fra."); return; }
    if (n.prismodel === "periode" && !n.periodetype) aendring.periodetype = "maaned";
    setLinjer((x) => x.map((y) => (y.id === l.id ? { ...y, ...aendring } : y)));
    const { error } = await supabase.from("aftale_produkter").update(aendring).eq("id", l.id);
    if (error) { setFejl("Kunne ikke gemmes."); hent(); } else setFejl(null);
  }
  async function slet(l: Produkt) {
    if (!window.confirm(`Slet linjen ${medie(l.medie_id)?.navn}?`)) return;
    const { error } = await supabase.from("aftale_produkter").delete().eq("id", l.id);
    if (error) setFejl("Kunne ikke slettes."); else hent();
  }

  // Prislisten (faste priser), hvis der er en for linjen: rækkefølgen er aftalt pris, ellers prislisten
  const listepris = (l: Produkt): { pris: number; model: Produkt["prismodel"]; periodetype?: Produkt["periodetype"]; tekst: string } | null => {
    const m = medie(l.medie_id);
    if (m?.type === "online" && l.placering_id) {
      const r = prisliste.online.find((x) => x.placering_id === l.placering_id && x.gyldig_fra <= l.fra && (l.prismodel !== "periode" || x.periodetype === (l.periodetype ?? "maaned")));
      return r ? { pris: Number(r.pris), model: "periode", periodetype: r.periodetype as Produkt["periodetype"], tekst: `${Number(r.pris).toLocaleString("da-DK")} kr. pr. ${PERIODETYPER.find((t) => t.v === r.periodetype)?.t}` } : null;
    }
    if (m?.type === "some") {
      const pakke = l.antal_opslag ? prisliste.some.find((x) => x.medie_id === l.medie_id && x.antal_opslag === l.antal_opslag && x.gyldig_fra <= l.fra) : undefined;
      if (pakke) return { pris: Number(pakke.pris), model: "pakke", tekst: `pakke med ${pakke.antal_opslag} opslag: ${Number(pakke.pris).toLocaleString("da-DK")} kr.` };
      const r = prisliste.some.find((x) => x.medie_id === l.medie_id && x.antal_opslag === null && x.gyldig_fra <= l.fra);
      return r ? { pris: Number(r.pris), model: "opslag", tekst: `${Number(r.pris).toLocaleString("da-DK")} kr. pr. opslag` } : null;
    }
    return null;
  };
  const aktive = linjer.filter((l) => !l.aflyst);
  const sum = aktive.reduce((t, l) => t + produktPris(l), 0);
  const tal = (v: string) => Number(v.replace(",", ".")) || 0;

  return (
    <section className="panel onlinelinjer">
      <div className="row wrap"><h2 style={{ margin: 0 }}>Online og SoMe</h2>
        <span className="muted small">{aktive.length} {aktive.length === 1 ? "linje" : "linjer"}{seSalg && aktive.length > 0 && (egenannonce ? " · egenannonce, 0 kr." : ` · i alt ${kr(sum)} kr.`)} · ingen rabat</span>
        <div className="spacer" />
        {kanRette && !ny && <button className="btn btn-inline" onClick={() => setNy({ medier: [], fra, til: til ?? fra })}>+ Tilføj periode</button>}
      </div>
      {fejl && <div className="fejl-boks" role="alert" style={{ marginTop: "0.5rem" }}>{fejl}</div>}

      {ny && (
        <div className="ny-onlinelinje">
          <span className="feltnavn">Medier <span className="muted">(én linje pr. medie)</span></span>
          <div className="chips" role="group" aria-label="Medier">
            {medier.filter((m) => m.aktiv).map((m) => (
              <button key={m.id} type="button" aria-pressed={ny.medier.includes(m.id)} className={"chip" + (ny.medier.includes(m.id) ? " valgt" : "")}
                onClick={() => setNy({ ...ny, medier: ny.medier.includes(m.id) ? ny.medier.filter((x) => x !== m.id) : [...ny.medier, m.id] })}>
                {m.type === "some" ? "◎ " : "▭ "}{m.navn}</button>
            ))}
          </div>
          <div className="row" style={{ marginTop: "0.5rem", alignItems: "flex-end" }}>
            <label>Fra<input type="date" value={ny.fra} onChange={(e) => setNy({ ...ny, fra: e.target.value })} /></label>
            <label>Til<input type="date" value={ny.til} onChange={(e) => setNy({ ...ny, til: e.target.value })} /></label>
            <button className="btn btn-inline" onClick={opret}>Opret {ny.medier.length > 1 ? `${ny.medier.length} linjer` : "linje"}</button>
            <button className="btn-link" onClick={() => { setNy(null); setFejl(null); }}>Annullér</button>
          </div>
        </div>
      )}

      {linjer.length === 0 && !ny && <p className="muted small" style={{ marginBottom: 0 }}>Ingen online- eller SoMe-linjer endnu.</p>}
      {linjer.length > 0 && (
        <div className="table-wrap scroll">
          <table className="table kort">
            <thead><tr><th>Medie</th><th>Fra</th><th>Til</th><th>Placering / opslag</th>{seSalg && <th>Pris</th>}<th>Status</th><th>Note</th><th className="c">Aflyst</th><th /></tr></thead>
            <tbody>
              {linjer.map((l) => {
                const m = medie(l.medie_id);
                const online = m?.type === "online";
                const pls = placeringer.filter((p) => p.medie_id === l.medie_id && (p.aktiv || p.id === l.placering_id));
                return (
                  <tr key={l.id} className={l.aflyst ? "aflyst" : ""} data-linje={m?.navn}>
                    <td data-label="Medie"><b>{m?.navn}</b><div className="muted small">{online ? "Online" : "SoMe"}</div></td>
                    <td data-label="Fra"><input type="date" aria-label="Fra" value={pg(l.fra)} disabled={!kanRette} onChange={(e) => e.target.value && ret(l, { fra: e.target.value })} /></td>
                    <td data-label="Til"><input type="date" aria-label="Til" value={pg(l.til)} disabled={!kanRette} onChange={(e) => e.target.value && ret(l, { til: e.target.value })} /></td>
                    <td data-label={online ? "Placering" : "Opslag"}>
                      {online ? (
                        <select aria-label="Placering" value={l.placering_id ?? ""} disabled={!kanRette} onChange={(e) => ret(l, { placering_id: e.target.value || null })}>
                          <option value="">{pls.length ? "Vælg placering" : "Ingen placeringer (Indstillinger)"}</option>
                          {pls.map((p) => <option key={p.id} value={p.id}>{p.navn}{p.bredde_px ? ` · ${p.bredde_px} × ${p.hoejde_px} px` : ""}</option>)}
                        </select>
                      ) : (
                        <span className="row" style={{ gap: "0.3rem" }}>
                          <input inputMode="numeric" aria-label="Antal opslag" placeholder="ubegrænset" style={{ width: "6.5rem" }} defaultValue={l.antal_opslag ?? ""} disabled={!kanRette}
                            onBlur={(e) => { const v = e.target.value.trim(); const n = v ? Math.max(1, Math.round(tal(v))) : null; if (n !== l.antal_opslag) ret(l, { antal_opslag: n }); }} />
                          <span className="muted small">opslag</span>
                        </span>
                      )}
                    </td>
                    {seSalg && (
                      <td data-label="Pris" className="prisfelt">
                        <select aria-label="Prismodel" value={l.prismodel} disabled={!kanRette} onChange={(e) => ret(l, { prismodel: e.target.value as Produkt["prismodel"] })}>
                          {PRISMODELLER.filter((p) => !p.kun || p.kun === m?.type || p.v === l.prismodel).map((p) => <option key={p.v} value={p.v}>{p.t}</option>)}
                        </select>
                        {l.prismodel === "inkluderet" ? (
                          <span className="row" style={{ gap: "0.3rem" }}><span className="muted small">værdi</span>
                            <input inputMode="decimal" aria-label="Listeværdi" style={{ width: "6.5rem" }} defaultValue={l.listevaerdi ?? ""} disabled={!kanRette}
                              onBlur={(e) => ret(l, { listevaerdi: e.target.value.trim() ? tal(e.target.value) : null })} /> kr.</span>
                        ) : (
                          <span className="row" style={{ gap: "0.3rem" }}>
                            <input key={`p${l.pris}`} inputMode="decimal" aria-label="Pris" style={{ width: "6.5rem" }} defaultValue={kr(l.pris)} disabled={!kanRette}
                              onBlur={(e) => { const v = tal(e.target.value.replace(/\./g, "")); if (v !== l.pris) ret(l, { pris: v }); }} /> kr.
                            {l.prismodel === "periode" && (
                              <select aria-label="Pr." value={l.periodetype ?? "maaned"} disabled={!kanRette} onChange={(e) => ret(l, { periodetype: e.target.value as Produkt["periodetype"] })}>
                                {PERIODETYPER.map((p) => <option key={p.v} value={p.v}>pr. {p.t}</option>)}</select>
                            )}
                            {l.prismodel === "opslag" && <span className="muted small">pr. opslag</span>}
                          </span>
                        )}
                        {(() => { const lp = listepris(l); return lp && kanRette && l.prismodel !== "inkluderet" && !(l.prismodel === lp.model && l.pris === lp.pris && (lp.model !== "periode" || l.periodetype === lp.periodetype)) ? (
                          <div className="small"><span className="muted">Prisliste: {lp.tekst}</span> <button className="btn-link small" onClick={() => ret(l, { prismodel: lp.model, pris: lp.pris, ...(lp.periodetype ? { periodetype: lp.periodetype } : {}) })}>Brug</button></div>
                        ) : null; })()}
                        <div className="small muted">
                          {l.prismodel === "inkluderet" ? "0 kr. på fakturaen"
                            : l.prismodel === "periode" ? `${antalPerioder(l.periodetype, l.fra, l.til)} × ${kr(l.pris)} = ${kr(produktPris(l))} kr.`
                            : l.prismodel === "opslag" ? (l.antal_opslag ? `${l.antal_opslag} × ${kr(l.pris)} = ${kr(produktPris(l))} kr.` : "Angiv antal opslag")
                            : `${kr(produktPris(l))} kr.`}
                        </div>
                      </td>
                    )}
                    <td data-label="Status">{online ? (
                      <select aria-label="Status" value={l.status} disabled={!kanRette} onChange={(e) => ret(l, { status: e.target.value })}>
                        {ANNONCESTATUSSER.map((s) => <option key={s.v} value={s.v}>{s.t}</option>)}</select>
                    ) : <span className="muted small">–</span>}</td>
                    <td data-label="Note"><input aria-label="Note" defaultValue={l.note} disabled={!kanRette} onBlur={(e) => e.target.value !== l.note && ret(l, { note: e.target.value })} /></td>
                    <td data-label="Aflyst" className="c"><input type="checkbox" aria-label="Aflyst" checked={l.aflyst} disabled={!kanRette} onChange={(e) => ret(l, { aflyst: e.target.checked })} /></td>
                    <td>{kanRette && <button className="btn-link small" aria-label="Slet linje" onClick={() => slet(l)}>✕</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
