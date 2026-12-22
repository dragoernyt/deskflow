import { useCallback, useEffect, useMemo, useState } from "react";
import { useMe, type Profil, type Rolle } from "../me";
import { supabase } from "../supabase";
import GemBar from "../GemBar";

type RolleDef = { kode: Rolle; navn: string; beskrivelse: string };
type Bruger = Profil & { roller: Rolle[] };

function fejltekst(msg: string) {
  if (msg.includes("mindst én aktiv administrator")) return "Der skal altid være mindst én aktiv administrator.";
  return "Noget kunne ikke gemmes. Siden er genindlæst, så du kan se, hvad der faktisk er gemt.";
}

const sammeRoller = (a: Rolle[], b: Rolle[]) => a.length === b.length && a.every((r) => b.includes(r));
function erAendret(a: Bruger, b: Bruger) {
  return a.aktiv !== b.aktiv || a.fulde_navn !== b.fulde_navn || a.initialer !== b.initialer
    || a.signatur !== b.signatur || !sammeRoller(a.roller, b.roller);
}

export default function Administration() {
  const { profil: mig, reload: reloadMig } = useMe();
  const [roller, setRoller] = useState<RolleDef[]>([]);
  const [original, setOriginal] = useState<Bruger[]>([]);
  const [kladde, setKladde] = useState<Bruger[]>([]);
  const [redigerId, setRedigerId] = useState<string | null>(null);
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  const hent = useCallback(async () => {
    const [r, p, br] = await Promise.all([
      supabase.from("roller").select("kode, navn, beskrivelse").order("raekkefoelge"),
      supabase.from("profiler").select("*").order("fulde_navn"),
      supabase.from("bruger_roller").select("bruger_id, rolle"),
    ]);
    if (r.error || p.error || br.error) { setBesked({ tekst: "Kunne ikke hente brugerne.", fejl: true }); return; }
    setRoller(r.data as RolleDef[]);
    const map = new Map<string, Rolle[]>();
    for (const x of br.data as { bruger_id: string; rolle: Rolle }[]) {
      map.set(x.bruger_id, [...(map.get(x.bruger_id) ?? []), x.rolle]);
    }
    const liste = (p.data as Profil[]).map((b) => ({ ...b, roller: map.get(b.id) ?? [] }));
    setOriginal(liste);
    setKladde(liste);
  }, []);
  useEffect(() => { hent(); }, [hent]);

  const orig = useMemo(() => new Map(original.map((b) => [b.id, b])), [original]);
  const aendrede = kladde.filter((b) => { const o = orig.get(b.id); return o && erAendret(o, b); });

  const ret = (id: string, f: (b: Bruger) => Bruger) => {
    setBesked(null);
    setKladde((k) => k.map((b) => (b.id === id ? f(b) : b)));
  };

  async function gem() {
    setGemmer(true);
    let fejl: string | null = null;
    // Rækkefølge: nye roller først, så fjernede, så profiler. Så kan administratorrollen flyttes uden at systemet står uden administrator.
    const tilfoej = aendrede.flatMap((b) => b.roller.filter((r) => !orig.get(b.id)!.roller.includes(r)).map((rolle) => ({ bruger_id: b.id, rolle })));
    const fjern = aendrede.flatMap((b) => orig.get(b.id)!.roller.filter((r) => !b.roller.includes(r)).map((rolle) => ({ bruger_id: b.id, rolle })));
    if (tilfoej.length) {
      const { error } = await supabase.from("bruger_roller").insert(tilfoej);
      if (error) fejl = error.message;
    }
    for (const x of fejl ? [] : fjern) {
      const { error } = await supabase.from("bruger_roller").delete().eq("bruger_id", x.bruger_id).eq("rolle", x.rolle);
      if (error) { fejl = error.message; break; }
    }
    for (const b of fejl ? [] : aendrede) {
      const o = orig.get(b.id)!;
      if (o.aktiv === b.aktiv && o.fulde_navn === b.fulde_navn && o.initialer === b.initialer && o.signatur === b.signatur) continue;
      const { error } = await supabase.from("profiler").update({
        aktiv: b.aktiv, fulde_navn: b.fulde_navn.trim(), initialer: b.initialer.trim().toUpperCase(), signatur: b.signatur,
      }).eq("id", b.id);
      if (error) { fejl = error.message; break; }
    }
    await hent();
    reloadMig();
    setRedigerId(null);
    setBesked(fejl ? { tekst: fejltekst(fejl), fejl: true } : { tekst: "Alle ændringer er gemt.", fejl: false });
    setGemmer(false);
  }

  const redig = kladde.find((b) => b.id === redigerId);

  return (
    <>
      <h1>Administration</h1>
      <p className="muted">
        Sæt flueben for at give en rolle, og tryk <strong>Gem ændringer</strong> nederst. Nye kolleger inviteres foreløbig via
        Studios administration (eller Supabase i testprojektet) og dukker op her, når de er oprettet.
      </p>
      <div className="table-wrap scroll">
        <table className="table kort">
          <thead>
            <tr>
              <th>Navn</th><th>Init.</th>
              {roller.map((r) => <th key={r.kode} title={r.beskrivelse} className="c">{r.navn}</th>)}
              <th className="c">Aktiv</th><th />
            </tr>
          </thead>
          <tbody>
            {kladde.map((b) => {
              const aendret = erAendret(orig.get(b.id) ?? b, b);
              return (
                <tr key={b.id} className={aendret ? "aendret" : b.aktiv ? "" : "inaktiv"}>
                  <td className="kort-titel">{b.fulde_navn || <span className="muted">(intet navn)</span>}
                    {b.id === mig?.id && <span className="muted small"> (dig)</span>}
                    <div className="small muted">{b.email}</div></td>
                  <td data-label="Initialer">{b.initialer}</td>
                  {roller.map((r) => (
                    <td key={r.kode} className="c" data-label={r.navn}>
                      <input type="checkbox" aria-label={`${r.navn} for ${b.fulde_navn || b.email}`}
                        checked={b.roller.includes(r.kode)}
                        onChange={(e) => ret(b.id, (x) => ({
                          ...x, roller: e.target.checked ? [...x.roller, r.kode] : x.roller.filter((y) => y !== r.kode),
                        }))} />
                    </td>
                  ))}
                  <td className="c" data-label="Aktiv"><input type="checkbox" checked={b.aktiv} aria-label={`Aktiv: ${b.fulde_navn || b.email}`}
                    onChange={(e) => ret(b.id, (x) => ({ ...x, aktiv: e.target.checked }))} /></td>
                  <td className="kort-handling"><button className="btn-link" onClick={() => setRedigerId(b.id)}>Ret navn og signatur</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {redig && (
        <div className="panel form" style={{ marginTop: "1.5rem" }}>
          <h2>Ret {redig.fulde_navn || redig.email}</h2>
          <label>Navn<input value={redig.fulde_navn} onChange={(e) => ret(redig.id, (x) => ({ ...x, fulde_navn: e.target.value }))} /></label>
          <label>Initialer<input value={redig.initialer} maxLength={5} onChange={(e) => ret(redig.id, (x) => ({ ...x, initialer: e.target.value }))} /></label>
          <label>Signatur<textarea rows={4} value={redig.signatur} onChange={(e) => ret(redig.id, (x) => ({ ...x, signatur: e.target.value }))} /></label>
          <button className="btn-link" onClick={() => setRedigerId(null)}>Luk</button>
        </div>
      )}

      <GemBar antal={aendrede.length} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setKladde(original); setRedigerId(null); setBesked(null); }} />
    </>
  );
}
