// Tekstens boks med advarsler, flag og kommentarer, og fanen Log.
// En kommentar giver flag til alle, der har noget med teksten at gøre. En direkte kommentar giver kun flag
// til de valgte personer og roller (et rolleflag er løst, når én fra rollen trykker Løst).
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import { tidspunkt } from "../format";
import { isoUge, avisNr } from "../aftaler/typer";
import { KATEGORIER, STATUSSER } from "./typer";
import type { Udgave } from "./plads";

type Person = { id: string; fulde_navn: string; initialer: string };
type Kommentar = { id: string; tekst: string; direkte: boolean; til_personer: string[]; til_roller: string[]; oprettet: string; forfatter_id: string | null };
type Flag = { id: string; kommentar_id: string | null; modtager_id: string | null; modtager_rolle: string | null; oprettet: string };

export const FLAG_ROLLER = [
  { kode: "journalist", navn: "Journalister" }, { kode: "redaktor", navn: "Redaktører" },
  { kode: "korrekturlaeser", navn: "Korrekturlæsere" }, { kode: "layouter", navn: "Layoutere" },
];
const rolleNavn = (k: string) => FLAG_ROLLER.find((r) => r.kode === k)?.navn ?? k;
const pnavn = (folk: Person[], id: string | null) => { const p = folk.find((f) => f.id === id); return p ? p.fulde_navn || p.initialer : "–"; };

export function Kommentarer({ tekstId, advarsler, folk, onAendret }: { tekstId: string; advarsler: string[]; folk: Person[]; onAendret?: () => void }) {
  const [kom, setKom] = useState<Kommentar[]>([]);
  const [flag, setFlag] = useState<Flag[]>([]);
  const [ny, setNy] = useState("");
  const [direkte, setDirekte] = useState(false);
  const [roller, setRoller] = useState<string[]>([]);
  const [personer, setPersoner] = useState<string[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);
  const [sender, setSender] = useState(false);

  const hent = useCallback(async () => {
    const [k, f] = await Promise.all([
      supabase.from("tekst_kommentarer").select("id, tekst, direkte, til_personer, til_roller, oprettet, forfatter_id").eq("tekst_id", tekstId).order("oprettet"),
      supabase.from("tekst_flag").select("id, kommentar_id, modtager_id, modtager_rolle, oprettet").eq("tekst_id", tekstId).is("loest", null).order("oprettet"),
    ]);
    setKom((k.data ?? []) as Kommentar[]); setFlag((f.data ?? []) as Flag[]);
  }, [tekstId]);
  useEffect(() => { hent(); }, [hent]);

  async function send() {
    if (!ny.trim()) return;
    if (direkte && !roller.length && !personer.length) { setFejl("Vælg hvem den direkte kommentar skal til."); return; }
    setSender(true); setFejl(null);
    const { error } = await supabase.from("tekst_kommentarer").insert({
      tekst_id: tekstId, tekst: ny.trim(), direkte, til_roller: direkte ? roller : [], til_personer: direkte ? personer : [],
    });
    setSender(false);
    if (error) { setFejl("Kommentaren kunne ikke sendes."); return; }
    setNy(""); setDirekte(false); setRoller([]); setPersoner([]);
    hent(); onAendret?.();
  }
  async function loes(id: string) {
    const { error } = await supabase.rpc("loes_tekst_flag", { p_id: id });
    if (error) { setFejl("Du kan ikke løse det flag. Det kan kun modtageren, en redaktør eller en administrator."); return; }
    hent(); onAendret?.();
  }
  const modtager = (f: Flag) => (f.modtager_rolle ? rolleNavn(f.modtager_rolle) : pnavn(folk, f.modtager_id));
  const skift = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);

  return (
    <div className="beregner flagkommentarer small" data-testid="flag-kommentarer">
      <b>Flag, kommentarer og advarsler</b>
      {advarsler.length > 0 && <ul className="advarsel-liste">{advarsler.map((a) => <li key={a} className="gul">⚠ {a}</li>)}</ul>}
      {flag.length > 0 && (
        <ul className="flagliste" data-testid="aabne-flag">
          {flag.map((f) => {
            const k = kom.find((x) => x.id === f.kommentar_id);
            return (
              <li key={f.id}><span className="flag-ikon">⚑</span> Til <b>{modtager(f)}</b>{k && <> · fra {pnavn(folk, k.forfatter_id)}: <i>{k.tekst}</i></>}
                <span className="muted"> · {tidspunkt(f.oprettet)}</span>
                <button type="button" className="btn-lille" onClick={() => loes(f.id)}>Løst</button></li>
            );
          })}
        </ul>
      )}
      {kom.length > 0 ? (
        <ul className="kommentarliste" data-testid="kommentarer">
          {kom.map((k) => (
            <li key={k.id}>
              <div className="muted">{k.forfatter_id ? pnavn(folk, k.forfatter_id) : "Tidligere kommentar"} · {tidspunkt(k.oprettet)}
                {k.direkte && (k.til_roller.length > 0 || k.til_personer.length > 0) && <> · direkte til {[...k.til_roller.map(rolleNavn), ...k.til_personer.map((p) => pnavn(folk, p))].join(", ")}</>}</div>
              <div>{k.tekst}</div>
            </li>
          ))}
        </ul>
      ) : <p className="muted" style={{ margin: "0.3rem 0" }}>Ingen kommentarer endnu.</p>}
      <textarea rows={2} value={ny} onChange={(e) => setNy(e.target.value)} placeholder="Skriv en kommentar …" aria-label="Ny kommentar" />
      <label className="inline"><input type="checkbox" checked={direkte} onChange={(e) => setDirekte(e.target.checked)} /> Direkte kommentar med flag til bestemte personer eller roller</label>
      {direkte && (
        <div className="direkte-valg">
          <div className="chips">{FLAG_ROLLER.map((r) => (
            <button key={r.kode} type="button" className={"chip" + (roller.includes(r.kode) ? " valgt" : "")} aria-pressed={roller.includes(r.kode)} onClick={() => setRoller((l) => skift(l, r.kode))}>{r.navn}</button>
          ))}</div>
          <div className="chips">{folk.map((p) => (
            <button key={p.id} type="button" className={"chip" + (personer.includes(p.id) ? " valgt" : "")} aria-pressed={personer.includes(p.id)} onClick={() => setPersoner((l) => skift(l, p.id))}>{p.fulde_navn || p.initialer}</button>
          ))}</div>
        </div>
      )}
      {!direkte && <p className="muted" style={{ margin: "0.2rem 0" }}>Kommentaren giver flag til journalisten, redaktørerne og dem, der har kommenteret (korrekturlæsere ved Korrektur, layoutere ved XML og Klar til tryk).</p>}
      {fejl && <p className="error">{fejl}</p>}
      <button type="button" className="btn btn-inline" disabled={!ny.trim() || sender} onClick={send}>{direkte ? "Send med flag" : "Send kommentar"}</button>
    </div>
  );
}

type LogLinje = { tidspunkt: string; hvem: string; slags: string; foer: Record<string, unknown> | null; efter: Record<string, unknown> | null; tekst: string | null };
const FELTER: Record<string, string> = {
  titel: "Titel", journalist_id: "Journalist", status: "Status", kategori: "Kategori", udgave_id: "Avis", sidenummer: "Side",
  til_side: "Opslag", cm_til_side: "Cm på højre side", broedtekst_cm: "Brødtekst cm", andet_cm: "Andet cm", rigtig_cm: "Rigtig cm",
  vent: "Vent", saet_op_som: "Sat op som", hoved_id: "Serie", bogstav: "Bogstav", nummer: "Nummer",
};

export function TekstLog({ tekstId, folk, udgaver }: { tekstId: string; folk: Person[]; udgaver: Udgave[] }) {
  const [l, setL] = useState<LogLinje[] | null>(null);
  useEffect(() => { supabase.rpc("tekst_log", { p_tekst_id: tekstId }).then(({ data }) => setL((data ?? []) as LogLinje[])); }, [tekstId]);
  const vaerdi = (felt: string, v: unknown): string => {
    if (v === null || v === undefined || v === "") return "–";
    if (felt === "status") return STATUSSER.find((s) => s.kode === v)?.navn ?? String(v);
    if (felt === "kategori") return KATEGORIER.find((k) => k.kode === v)?.navn ?? String(v);
    if (felt === "journalist_id") return pnavn(folk, String(v));
    if (felt === "udgave_id") { const u = udgaver.find((x) => x.id === v); return u ? `avis ${avisNr(u.udgivelsesdato)}` : "anden avis"; }
    if (felt === "til_side") return `side ${v}`;
    if (felt === "hoved_id") return "ja";
    if (typeof v === "boolean") return v ? "ja" : "nej";
    if (typeof v === "number") return v.toLocaleString("da-DK");
    return String(v);
  };
  const beskriv = (x: LogLinje): string[] => {
    if (x.slags === "oprettet") return ["Oprettede teksten"];
    if (x.slags === "slettet") return ["Slettede teksten"];
    if (x.slags === "kommentar") return [`Kommentar: »${x.tekst}«`];
    if (x.slags === "direkte") {
      const til = [...((x.efter?.roller as string[] | null) ?? []), ...((x.efter?.til as string[] | null) ?? [])];
      return [til.length ? `Kommentar med flag til ${til.join(", ")}: »${x.tekst}«` : `Kommentar: »${x.tekst}«`];
    }
    if (x.slags === "flag_loest") return [`Løste flaget til ${x.efter?.modtager ?? "–"}`];
    const f = x.foer ?? {}, e = x.efter ?? {};
    return Object.keys(FELTER).filter((k) => JSON.stringify(f[k] ?? null) !== JSON.stringify(e[k] ?? null))
      .map((k) => (k === "hoved_id" ? (e[k] ? "Kom med i en serie" : "Fjernet fra serien") : `${FELTER[k]}: ${vaerdi(k, f[k])} → ${vaerdi(k, e[k])}`));
  };
  if (!l) return <p className="muted small">Indlæser …</p>;
  const linjer = l.map((x) => ({ x, d: beskriv(x) })).filter((y) => y.d.length > 0);
  if (!linjer.length) return <p className="muted small">Ingen ændringer endnu.</p>;
  return (
    <table className="tekstlog small" data-testid="tekst-log">
      <thead><tr><th>Tidspunkt</th><th>Hvem</th><th>Hvad</th></tr></thead>
      <tbody>{linjer.map(({ x, d }, i) => (
        <tr key={i}><td className="nowrap">{tidspunkt(x.tidspunkt)}</td><td>{x.hvem}</td><td>{d.map((s) => <div key={s}>{s}</div>)}</td></tr>
      ))}</tbody>
    </table>
  );
}
