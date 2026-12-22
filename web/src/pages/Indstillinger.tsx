import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import { UGEDAGE, datoKort, fraInput, tidspunkt, tilInput } from "../format";
import GemBar from "../GemBar";

type Publikation = {
  id: string; kode: string; navn: string; type: string; har_print: boolean;
  udgivelsesdag: number | null; deadline_ugedag: number | null;
  deadline_klokken: string | null; deadline_uger_foer: number;
};
type Udgave = {
  id: string; udgivelsesdato: string; deadline_afvigende: string | null;
  aflyst: boolean; note: string; deadline: string | null; uge: number | null; ny?: boolean;
};

const UGER_FOER = [{ v: 0, t: "samme uge" }, { v: 1, t: "ugen før" }, { v: 2, t: "2 uger før" }];
const PUB_FELTER = ["udgivelsesdag", "deadline_ugedag", "deadline_klokken", "deadline_uger_foer"] as const;
const UDG_FELTER = ["udgivelsesdato", "deadline_afvigende", "aflyst", "note"] as const;

const klok = (t: string | null) => (t ?? "").slice(0, 5);
const pubAendret = (a: Publikation, b: Publikation) =>
  PUB_FELTER.some((k) => (k === "deadline_klokken" ? klok(a[k]) !== klok(b[k]) : a[k] !== b[k]));
const udgAendret = (a: Udgave, b: Udgave) => UDG_FELTER.some((k) => a[k] !== b[k]);

/** Ugenummer (ISO) og standard-deadline for en dato, så nye/flyttede rækker viser rigtige tal før de gemmes. */
function isoUge(dato: string) {
  const d = new Date(dato + "T12:00:00Z");
  const dag = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dag + 3);
  const foersteTorsdag = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - foersteTorsdag.getTime()) / 864e5 - 3 + ((foersteTorsdag.getUTCDay() + 6) % 7)) / 7);
}
function beregnDeadline(p: Publikation | undefined, dato: string) {
  if (!p || !p.deadline_ugedag || !p.deadline_klokken || !dato) return null;
  const d = new Date(dato + "T12:00:00Z");
  const isodow = ((d.getUTCDay() + 6) % 7) + 1;
  d.setUTCDate(d.getUTCDate() - (isodow - p.deadline_ugedag) - 7 * p.deadline_uger_foer);
  return fraInput(d.toISOString().slice(0, 10) + "T" + klok(p.deadline_klokken));
}

function fejltekst(msg: string) {
  if (msg.includes("udgaver_publikation_id_udgivelsesdato_key") || msg.includes("duplicate key"))
    return "Der findes allerede en udgave på en af datoerne. Ret datoen, og prøv igen.";
  return "Noget kunne ikke gemmes. Siden er genindlæst, så du kan se, hvad der faktisk er gemt.";
}

export default function Indstillinger() {
  const [pubOrig, setPubOrig] = useState<Publikation[]>([]);
  const [pubs, setPubs] = useState<Publikation[]>([]);
  const [pubId, setPubId] = useState("");
  const [aar, setAar] = useState(new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0));
  const [udgOrig, setUdgOrig] = useState<Udgave[]>([]);
  const [udg, setUdg] = useState<Udgave[]>([]);
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  const hentPubs = useCallback(async () => {
    const { data, error } = await supabase.from("publikationer").select("*").order("navn");
    if (error) { setBesked({ tekst: "Kunne ikke hente publikationerne.", fejl: true }); return; }
    setPubOrig(data as Publikation[]); setPubs(data as Publikation[]);
    setPubId((cur) => cur || (data as Publikation[]).find((p) => p.udgivelsesdag)?.id || "");
  }, []);

  const hentUdg = useCallback(async () => {
    if (!pubId) return;
    const { data, error } = await supabase.from("udgaver")
      .select("id, udgivelsesdato, deadline_afvigende, aflyst, note, deadline, uge")
      .eq("publikation_id", pubId)
      .gte("udgivelsesdato", `${aar}-01-01`).lte("udgivelsesdato", `${aar}-12-31`)
      .order("udgivelsesdato");
    if (error) { setBesked({ tekst: "Kunne ikke hente udgaverne.", fejl: true }); return; }
    setUdgOrig(data as Udgave[]); setUdg(data as Udgave[]);
  }, [pubId, aar]);

  useEffect(() => { hentPubs(); }, [hentPubs]);
  useEffect(() => { hentUdg(); }, [hentUdg]);

  const pOrig = useMemo(() => new Map(pubOrig.map((p) => [p.id, p])), [pubOrig]);
  const uOrig = useMemo(() => new Map(udgOrig.map((u) => [u.id, u])), [udgOrig]);
  const aendredePubs = pubs.filter((p) => pOrig.has(p.id) && pubAendret(pOrig.get(p.id)!, p));
  const nyeUdg = udg.filter((u) => u.ny);
  const aendredeUdg = udg.filter((u) => !u.ny && uOrig.has(u.id) && udgAendret(uOrig.get(u.id)!, u));
  const antal = aendredePubs.length + nyeUdg.length + aendredeUdg.length;
  const aktivPub = pubs.find((p) => p.id === pubId);

  const retPub = (id: string, ae: Partial<Publikation>) => { setBesked(null); setPubs((l) => l.map((p) => (p.id === id ? { ...p, ...ae } : p))); };
  const retUdg = (id: string, ae: Partial<Udgave>) => { setBesked(null); setUdg((l) => l.map((u) => (u.id === id ? { ...u, ...ae } : u))); };

  function tilfoej() {
    setBesked(null);
    setUdg((l) => [...l, {
      id: "ny-" + crypto.randomUUID(), udgivelsesdato: "", deadline_afvigende: null,
      aflyst: false, note: "", deadline: null, uge: null, ny: true,
    }]);
  }

  function skiftVisning(fn: () => void) {
    if (antal > 0 && !window.confirm("Du har ændringer, der ikke er gemt. Vil du kassere dem?")) return;
    fn();
  }

  async function gem() {
    if (nyeUdg.some((u) => !u.udgivelsesdato) || aendredeUdg.some((u) => !u.udgivelsesdato)) {
      setBesked({ tekst: "Alle udgaver skal have en udgivelsesdato.", fejl: true }); return;
    }
    const datoer = udg.map((u) => u.udgivelsesdato);
    if (new Set(datoer).size !== datoer.length) {
      setBesked({ tekst: "To udgaver har samme dato. Ret den ene, og prøv igen.", fejl: true }); return;
    }
    setGemmer(true);
    let fejl: string | null = null;
    for (const p of aendredePubs) {
      const { error } = await supabase.from("publikationer").update({
        udgivelsesdag: p.udgivelsesdag, deadline_ugedag: p.deadline_ugedag,
        deadline_klokken: p.deadline_klokken, deadline_uger_foer: p.deadline_uger_foer,
      }).eq("id", p.id);
      if (error) { fejl = error.message; break; }
    }
    for (const u of fejl ? [] : aendredeUdg) {
      const { error } = await supabase.from("udgaver").update({
        udgivelsesdato: u.udgivelsesdato, deadline_afvigende: u.deadline_afvigende, aflyst: u.aflyst, note: u.note,
      }).eq("id", u.id);
      if (error) { fejl = error.message; break; }
    }
    if (!fejl && nyeUdg.length) {
      const { error } = await supabase.from("udgaver").insert(nyeUdg.map((u) => ({
        publikation_id: pubId, udgivelsesdato: u.udgivelsesdato,
        deadline_afvigende: u.deadline_afvigende, aflyst: u.aflyst, note: u.note,
      })));
      if (error) fejl = error.message;
    }
    await hentPubs(); await hentUdg();
    setBesked(fejl ? { tekst: fejltekst(fejl), fejl: true } : { tekst: "Alle ændringer er gemt.", fejl: false });
    setGemmer(false);
  }

  async function opretAar() {
    if (antal > 0) { setBesked({ tekst: "Gem eller fortryd dine ændringer først.", fejl: true }); return; }
    const { data, error } = await supabase.rpc("opret_udgaver", { p_publikation_id: pubId, p_aar: aar });
    setBesked(error ? { tekst: "Udgaverne kunne ikke oprettes.", fejl: true }
      : { tekst: data ? `${data} udgaver oprettet for ${aar}.` : `Alle udgaver for ${aar} findes allerede.`, fejl: false });
    hentUdg();
  }

  return (
    <>
      <h1>Indstillinger</h1>
      <p className="muted">Kun administratorer kan se og ændre indstillinger. Ændringer gemmes først, når du trykker <strong>Gem ændringer</strong>.</p>

      <h2>Publikationer</h2>
      {pubs.map((p) => p.har_print ? (
        <div key={p.id} className={`panel ${pOrig.has(p.id) && pubAendret(pOrig.get(p.id)!, p) ? "aendret" : ""}`}>
          <strong>{p.navn}</strong>
          <div className="row wrap" style={{ marginTop: "0.8rem" }}>
            <label className="inline">Udkommer
              <select value={p.udgivelsesdag ?? ""} onChange={(e) => retPub(p.id, { udgivelsesdag: +e.target.value })}>
                {UGEDAGE.slice(1).map((d, i) => <option key={i} value={i + 1}>{d}</option>)}
              </select>
            </label>
            <label className="inline">Materiale-deadline
              <select value={p.deadline_ugedag ?? ""} onChange={(e) => retPub(p.id, { deadline_ugedag: +e.target.value })}>
                {UGEDAGE.slice(1).map((d, i) => <option key={i} value={i + 1}>{d}</option>)}
              </select>
            </label>
            <label className="inline">kl.
              <input type="time" value={klok(p.deadline_klokken)} onChange={(e) => retPub(p.id, { deadline_klokken: e.target.value })} />
            </label>
            <select aria-label="Hvilken uge" value={p.deadline_uger_foer} onChange={(e) => retPub(p.id, { deadline_uger_foer: +e.target.value })}>
              {UGER_FOER.map((u) => <option key={u.v} value={u.v}>{u.t}</option>)}
            </select>
          </div>
          <p className="muted small">Gælder alle udgaver uden afvigende deadline. "Udkommer" bruges, når der oprettes udgaver for et nyt år.</p>
        </div>
      ) : (
        <div key={p.id} className="panel">
          <strong>{p.navn}</strong> <span className="muted">· kun web. Deadlines for online følger aftalens fra-dato.</span>
        </div>
      ))}

      <h2>Udgaver</h2>
      <div className="panel">
        <div className="row wrap">
          {pubs.filter((p) => p.udgivelsesdag).length > 1 && (
            <select value={pubId} onChange={(e) => skiftVisning(() => setPubId(e.target.value))}>
              {pubs.filter((p) => p.udgivelsesdag).map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}
            </select>
          )}
          <button className="btn-link" onClick={() => skiftVisning(() => setAar(aar - 1))}>← {aar - 1}</button>
          <strong>{aar}</strong>
          <button className="btn-link" onClick={() => skiftVisning(() => setAar(aar + 1))}>{aar + 1} →</button>
          <div className="spacer" />
          <button className="btn-link" onClick={tilfoej}>+ Tilføj udgave</button>
          <button className="btn btn-inline" onClick={opretAar}>Opret alle udgaver for {aar}</button>
        </div>
        {udg.length === 0 ? (
          <p className="muted">Ingen udgaver i {aar}.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Uge</th><th>Udkommer</th><th>Deadline</th><th>Afvigende deadline</th><th className="c">Aflyst</th><th>Note</th></tr>
              </thead>
              <tbody>
                {udg.map((u) => {
                  const o = uOrig.get(u.id);
                  const aendret = !u.ny && o && udgAendret(o, u);
                  const datoFlyttet = !u.ny && o && o.udgivelsesdato !== u.udgivelsesdato;
                  const deadline = u.deadline_afvigende
                    ?? (u.ny || datoFlyttet ? beregnDeadline(aktivPub, u.udgivelsesdato) : u.deadline);
                  const uge = u.udgivelsesdato ? (u.ny || datoFlyttet ? isoUge(u.udgivelsesdato) : u.uge) : null;
                  return (
                    <tr key={u.id} className={u.ny ? "ny" : aendret ? "aendret" : u.aflyst ? "inaktiv" : u.deadline_afvigende ? "afviger" : ""}>
                      <td>{uge ?? "–"}</td>
                      <td>
                        <input type="date" value={u.udgivelsesdato} aria-label="Udgivelsesdato"
                          onChange={(e) => retUdg(u.id, { udgivelsesdato: e.target.value })} />
                        {u.udgivelsesdato && <div className="small muted">{datoKort(u.udgivelsesdato)}</div>}
                      </td>
                      <td className="nowrap">{tidspunkt(deadline)}</td>
                      <td>
                        <input type="datetime-local" value={tilInput(u.deadline_afvigende)} aria-label="Afvigende deadline"
                          onChange={(e) => retUdg(u.id, { deadline_afvigende: fraInput(e.target.value) })} />
                        {u.deadline_afvigende && (
                          <button className="btn-link small" onClick={() => retUdg(u.id, { deadline_afvigende: null })}>Nulstil</button>
                        )}
                      </td>
                      <td className="c">
                        <input type="checkbox" checked={u.aflyst} aria-label="Aflyst" onChange={(e) => retUdg(u.id, { aflyst: e.target.checked })} />
                      </td>
                      <td>
                        <input value={u.note} placeholder="fx Påske" aria-label="Note" onChange={(e) => retUdg(u.id, { note: e.target.value })} />
                        {u.ny && <button className="btn-link small" onClick={() => setUdg((l) => l.filter((x) => x.id !== u.id))}>Fjern</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <GemBar antal={antal} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setPubs(pubOrig); setUdg(udgOrig); setBesked(null); }} />
    </>
  );
}
