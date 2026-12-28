import { useCallback, useEffect, useMemo, useState } from "react";
import { useMe, type Profil, type Rolle } from "../me";
import { supabase } from "../supabase";
import GemBar from "../GemBar";
import { studio, type StudioBruger } from "../studio/studioApi";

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
  const [loginStatus, setLoginStatus] = useState<Map<string, StudioBruger> | null>(null);
  const [handling, setHandling] = useState<string | null>(null);
  const [sletId, setSletId] = useState<string | null>(null);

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
    // Om brugeren har accepteret invitationen, hentes fra login-systemet via billedtjenesten
    studio<{ users: StudioBruger[] }>("/api/admin/users")
      .then((r) => setLoginStatus(new Map(r.users.map((u) => [u.id, u]))))
      .catch(() => setLoginStatus(null));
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
  const afventer = (id: string) => loginStatus?.has(id) && !loginStatus.get(id)!.confirmed_at;

  async function udfoer(tekst: string, f: () => Promise<unknown>) {
    setHandling(tekst); setBesked(null);
    try { await f(); setBesked({ tekst, fejl: false }); }
    catch (e) { setBesked({ tekst: (e as Error).message, fejl: true }); }
    setHandling(null);
  }

  return (
    <>
      <h1>Administration</h1>
      <p className="muted">
        Sæt flueben for at give en rolle, og tryk <strong>Gem ændringer</strong> nederst. En kollega, der holder op, slås fra
        (fjern fluebenet ved Aktiv). Så kan vedkommende ikke længere logge ind i Deskflow og Studio.
      </p>
      <Invitation roller={roller} onInviteret={(t) => { hent(); setBesked({ tekst: t, fejl: false }); }} />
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
                    {afventer(b.id) && <span className="maerke" title="Har ikke oprettet en adgangskode endnu">Afventer</span>}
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
                  <td className="kort-handling"><button className="btn-link" onClick={() => setRedigerId(b.id)}>Ret og login</button></td>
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
          <h3>Login</h3>
          <div className="row wrap">
            {afventer(redig.id) && (
              <button type="button" className="btn-lille" disabled={!!handling}
                onClick={() => udfoer(`Invitationen er sendt igen til ${redig.email}.`, () => studio(`/api/admin/users/${redig.id}/resend-invite`, { metode: "POST" }))}>
                Gensend invitation</button>
            )}
            <button type="button" className="btn-lille" disabled={!!handling || !redig.email}
              onClick={() => udfoer(`Der er sendt en mail til ${redig.email} om at vælge en ny adgangskode.`,
                () => studio(`/api/admin/users/${redig.id}/send-password-reset`, { form: { email: redig.email ?? "" } }))}>
              Send mail om ny adgangskode</button>
            {redig.id !== mig?.id && <button type="button" className="btn-lille fare" disabled={!!handling} onClick={() => setSletId(redig.id)}>Slet bruger</button>}
          </div>
          {handling && <p className="muted small">Sender …</p>}
          <button className="btn-link" onClick={() => setRedigerId(null)}>Luk</button>
        </div>
      )}

      {sletId && (() => {
        const b = original.find((x) => x.id === sletId);
        return (
          <div className="dialog-baggrund">
            <div className="dialog" role="dialog" aria-label="Slet bruger">
              <h2>Er du helt sikker?</h2>
              <p><strong>{b?.fulde_navn || b?.email}</strong> slettes og kan ikke logge ind mere. Det kan ikke fortrydes.
                Har brugeren arbejdet i Deskflow, kan brugeren ikke slettes. Slå brugeren fra i stedet.</p>
              <div className="row">
                <button type="button" className="btn btn-inline" disabled={!!handling} onClick={async () => {
                  const id = sletId; setSletId(null);
                  await udfoer(`${b?.fulde_navn || b?.email} er slettet.`, () => studio(`/api/admin/users/${id}`, { metode: "DELETE" }));
                  setRedigerId(null); hent();
                }}>Ja, slet brugeren</button>
                <button type="button" className="btn-link" onClick={() => setSletId(null)}>Annullér</button>
              </div>
            </div>
          </div>
        );
      })()}

      <GemBar antal={aendrede.length} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setKladde(original); setRedigerId(null); setBesked(null); }} />
    </>
  );
}

/** Invitér en ny kollega: mail med link til at oprette adgangskode. Rollerne gives med det samme. */
function Invitation({ roller, onInviteret }: { roller: RolleDef[]; onInviteret: (tekst: string) => void }) {
  const [aaben, setAaben] = useState(false);
  const [email, setEmail] = useState("");
  const [navn, setNavn] = useState("");
  const [init, setInit] = useState("");
  const [valgte, setValgte] = useState<Rolle[]>([]);
  const [sender, setSender] = useState(false);
  const [fejl, setFejl] = useState<string | null>(null);

  if (!aaben) return <p><button type="button" className="btn btn-inline" onClick={() => setAaben(true)}>+ Invitér en kollega</button></p>;

  async function send() {
    setFejl(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setFejl("Skriv en gyldig e-mail."); return; }
    if (!navn.trim() || !init.trim()) { setFejl("Skriv både navn og initialer."); return; }
    setSender(true);
    try {
      const r = await studio<{ id: string | null }>("/api/admin/invite", { form: { email: email.trim(), full_name: navn.trim(), initials: init.trim().toUpperCase() } });
      if (r.id && valgte.length) {
        const { error } = await supabase.from("bruger_roller").insert(valgte.map((rolle) => ({ bruger_id: r.id, rolle })));
        if (error) throw new Error("Invitationen er sendt, men rollerne kunne ikke gemmes. Sæt dem i tabellen nedenfor.");
      }
      onInviteret(`Invitationen er sendt til ${email.trim()}.`);
      setAaben(false); setEmail(""); setNavn(""); setInit(""); setValgte([]);
    } catch (e) { setFejl((e as Error).message); }
    setSender(false);
  }

  return (
    <div className="panel form" data-testid="invitation">
      <h2>Invitér en kollega</h2>
      <p className="muted small">Kollegaen får en mail med et link og vælger selv sin adgangskode.</p>
      <div className="form-gitter">
        <label>E-mail<input type="email" value={email} placeholder="fx navn@dragoer-nyt.dk" onChange={(e) => setEmail(e.target.value)} /></label>
        <label>Fulde navn<input value={navn} placeholder="fx Tim Panduro" onChange={(e) => setNavn(e.target.value)} /></label>
        <label>Initialer<input value={init} maxLength={5} placeholder="fx TP" onChange={(e) => setInit(e.target.value)} /></label>
      </div>
      <span className="feltnavn">Roller</span>
      <div className="chips">
        {roller.map((r) => (
          <label key={r.kode} className={`chip ${valgte.includes(r.kode) ? "valgt" : ""}`} title={r.beskrivelse}>
            <input type="checkbox" checked={valgte.includes(r.kode)}
              onChange={(e) => setValgte((v) => (e.target.checked ? [...v, r.kode] : v.filter((x) => x !== r.kode)))} /> {r.navn}
          </label>
        ))}
      </div>
      {fejl && <p className="error" role="alert">{fejl}</p>}
      <div className="row">
        <button type="button" className="btn btn-inline" disabled={sender} onClick={send}>{sender ? "Sender …" : "Send invitation"}</button>
        <button type="button" className="btn-link" onClick={() => setAaben(false)}>Annullér</button>
      </div>
    </div>
  );
}
