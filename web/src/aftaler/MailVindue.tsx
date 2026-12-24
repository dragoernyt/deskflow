import { useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "../supabase";
import { useMe } from "../me";

type Tone = "venlig" | "neutral" | "formel";
type Kontakt = { id: string; navn: string; email: string; hovedkontakt: boolean; faar_rykkere: boolean; tone: Tone };
type Skabelon = { noegle: string; navn: string; emne: string; tekst: string };
export type MailData = Record<string, string>; // flettefelter: uge, udgivelsesdato, deadline, annoncer, ordrenummer, aftale

const TONER: { v: Tone; t: string }[] = [{ v: "venlig", t: "Venlig" }, { v: "neutral", t: "Neutral" }, { v: "formel", t: "Formel" }];
const flet = (tekst: string, felter: MailData) => tekst.replace(/\{(\w+)\}/g, (m, k) => (k in felter ? felter[k] : m));

/**
 * Laver en mail ud fra en standardtekst og åbner den i brugerens eget mailprogram.
 * Deskflow sender ikke selv. Bagefter spørges der, om mailen blev sendt; ja logger den i journalen.
 */
export default function MailVindue({ type, kundeId, kundeNavn, kundeEmail, aftaleId, felter, indrykninger, ekstra, onLuk, onSendt }: {
  type: "rykker" | "ordrebekraeftelse"; kundeId: string; kundeNavn: string; kundeEmail: string; aftaleId: string | null;
  felter: MailData; indrykninger?: string[]; ekstra?: ReactNode; onLuk: () => void; onSendt?: () => void;
}) {
  const { profil } = useMe();
  const [kontakter, setKontakter] = useState<Kontakt[] | null>(null);
  const [skabeloner, setSkabeloner] = useState<Skabelon[]>([]);
  const [modtagere, setModtagere] = useState<string[]>([]);
  const [tone, setTone] = useState<Tone>("neutral");
  const [emne, setEmne] = useState("");
  const [tekst, setTekst] = useState("");
  const [rettet, setRettet] = useState(false);
  const [allerede, setAllerede] = useState(0);
  const [trin, setTrin] = useState<"skriv" | "sendt?">("skriv");
  const [fejl, setFejl] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const idag = new Date(); idag.setHours(0, 0, 0, 0);
      const [k, s, m] = await Promise.all([
        supabase.from("kontaktpersoner").select("id, navn, email, hovedkontakt, faar_rykkere, tone").eq("kunde_id", kundeId).order("navn"),
        supabase.from("mailskabeloner").select("noegle, navn, emne, tekst"),
        type === "rykker" ? supabase.from("sendte_mails").select("id").eq("kunde_id", kundeId).eq("type", "rykker").gte("tidspunkt", idag.toISOString()) : Promise.resolve({ data: [] }),
      ]);
      const l = ((k.data ?? []) as Kontakt[]).filter((c) => c.email);
      setKontakter(l);
      setSkabeloner((s.data ?? []) as Skabelon[]);
      setAllerede((m.data ?? []).length);
      // Rykker: dem, der får rykkere, ellers hovedkontakten. Ordrebekræftelse: hovedkontakten. Ellers kundens e-mail.
      const valgt = type === "rykker" ? l.filter((c) => c.faar_rykkere) : [];
      const hk = l.find((c) => c.hovedkontakt) ?? l[0];
      const start = valgt.length ? valgt : hk ? [hk] : [];
      setModtagere(start.length ? start.map((c) => c.id) : kundeEmail ? ["kunde"] : []);
      setTone(start[0]?.tone ?? "neutral");
    })();
  }, [kundeId, kundeEmail, type]);

  const noegle = type === "rykker" ? `rykker_${tone}` : "ordrebekraeftelse";
  const foerste = kontakter?.find((c) => c.id === modtagere[0]);
  const alleFelter = useMemo<MailData>(() => ({
    ...felter,
    fornavn: foerste ? foerste.navn.trim().split(/\s+/)[0] : kundeNavn,
    navn: foerste?.navn ?? kundeNavn,
    kunde: kundeNavn,
    afsender: profil?.fulde_navn ?? "",
    signatur: profil?.signatur?.trim() || `${profil?.fulde_navn ?? ""}\nDragør Nyt`,
  }), [felter, foerste, kundeNavn, profil]);

  // Udfyld teksten, når skabelon, tone eller modtager skifter (medmindre brugeren selv har rettet)
  useEffect(() => {
    const s = skabeloner.find((x) => x.noegle === noegle);
    if (!s || rettet) return;
    setEmne(flet(s.emne, alleFelter)); setTekst(flet(s.tekst, alleFelter));
  }, [noegle, skabeloner, alleFelter, rettet]);

  const adresser = modtagere.map((id) => (id === "kunde" ? kundeEmail : kontakter?.find((c) => c.id === id)?.email ?? "")).filter(Boolean);
  const mailto = `mailto:${adresser.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(emne)}&body=${encodeURIComponent(tekst)}`;

  async function registrer() {
    const { error } = await supabase.rpc("registrer_mail", {
      p_kunde_id: kundeId, p_aftale_id: aftaleId, p_type: type, p_skabelon: noegle, p_modtager: adresser.join(", "),
      p_emne: emne, p_tekst: tekst, p_indrykninger: indrykninger ?? [],
    });
    if (error) { setFejl("Kunne ikke gemmes i journalen."); return; }
    onSendt?.(); onLuk();
  }

  return (
    <div className="dialog-baggrund" onClick={onLuk}>
      <div className="dialog mailvindue" role="dialog" aria-modal="true" aria-label={type === "rykker" ? "Send rykker" : "Send ordrebekræftelse"} onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2 style={{ margin: 0 }}>{type === "rykker" ? "Send rykker" : "Send ordrebekræftelse"} · {kundeNavn}</h2><div className="spacer" />
          <button className="btn-link" onClick={onLuk} aria-label="Luk">✕</button></div>
        {kontakter === null ? <p className="muted">Indlæser …</p> : trin === "skriv" ? (
          <>
            {allerede > 0 && <p className="notice small">Kunden er allerede rykket {allerede === 1 ? "én gang" : `${allerede} gange`} i dag.</p>}
            <div className="feltnavn">Til</div>
            <div className="chips">
              {kontakter.map((c) => (
                <label key={c.id} className={`chip ${modtagere.includes(c.id) ? "valgt" : ""}`}>
                  <input type="checkbox" checked={modtagere.includes(c.id)}
                    onChange={(e) => { setRettet(false); setModtagere(e.target.checked ? [...modtagere, c.id] : modtagere.filter((x) => x !== c.id)); if (e.target.checked && modtagere.length === 0) setTone(c.tone); }} />
                  {c.navn} <span className="muted small">{c.email}</span></label>
              ))}
              {kundeEmail && <label className={`chip ${modtagere.includes("kunde") ? "valgt" : ""}`}>
                <input type="checkbox" checked={modtagere.includes("kunde")} onChange={(e) => setModtagere(e.target.checked ? [...modtagere, "kunde"] : modtagere.filter((x) => x !== "kunde"))} />
                Kundens e-mail <span className="muted small">{kundeEmail}</span></label>}
            </div>
            {adresser.length === 0 && <p className="error small">Kunden har ingen e-mail. Tilføj en på kundekortet.</p>}
            {type === "rykker" && (
              <div className="row" role="radiogroup" aria-label="Tone" style={{ marginTop: "0.6rem" }}>
                <span className="feltnavn" style={{ margin: 0 }}>Tone</span>
                {TONER.map((x) => <label key={x.v} className={`chip ${tone === x.v ? "valgt" : ""}`}>
                  <input type="radio" checked={tone === x.v} onChange={() => { setRettet(false); setTone(x.v); }} />{x.t}</label>)}
              </div>
            )}
            {ekstra}
            <label className="blok">Emne<input value={emne} onChange={(e) => { setRettet(true); setEmne(e.target.value); }} /></label>
            <label className="blok">Tekst<textarea rows={14} value={tekst} onChange={(e) => { setRettet(true); setTekst(e.target.value); }} /></label>
            {rettet && <button className="btn-link small" onClick={() => setRettet(false)}>Tilbage til standardteksten</button>}
            <p className="muted small">Mailen åbnes i dit eget mailprogram, hvor du læser den igennem og selv trykker send. Vælg <strong>annoncer@dragoer-nyt.dk</strong> i "Fra"-feltet.</p>
            <div className="row">
              <div className="spacer" />
              <button className="btn-link" onClick={onLuk}>Annuller</button>
              <a className={`btn btn-inline ${adresser.length === 0 ? "deaktiveret" : ""}`} href={adresser.length ? mailto : undefined}
                onClick={() => adresser.length && setTimeout(() => setTrin("sendt?"), 300)}>Åbn i mailprogram</a>
            </div>
          </>
        ) : (
          <>
            <p><strong>Har du sendt mailen?</strong></p>
            <p className="muted small">Hvis ja, skrives den i kundens journal{type === "rykker" ? ", og annoncens status skifter til \"Kunde rykket\"" : ""}.</p>
            {fejl && <p className="error small">{fejl}</p>}
            <div className="row">
              <button className="btn-link" onClick={() => setTrin("skriv")}>Tilbage</button>
              <div className="spacer" />
              <button className="btn-link" onClick={onLuk}>Nej, ikke sendt</button>
              <button className="btn btn-inline" onClick={registrer}>Ja, den er sendt</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
