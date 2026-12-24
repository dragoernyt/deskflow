import { useEffect, useState } from "react";
import { supabase } from "../supabase";
import GemBar from "../GemBar";
import IndstillingerFaner from "./IndstillingerFaner";

type Skabelon = { noegle: string; navn: string; emne: string; tekst: string };
const RAEKKE = ["rykker_venlig", "rykker_neutral", "rykker_formel", "ordrebekraeftelse"];
const FELTER: [string, string][] = [
  ["{fornavn}", "kontaktpersonens fornavn"], ["{navn}", "kontaktpersonens fulde navn"], ["{kunde}", "kundens navn"],
  ["{uge}", "ugenummer"], ["{udgivelsesdato}", "udgivelsesdato"], ["{deadline}", "materiale-deadline"],
  ["{annoncer}", "listen over annoncerne (rykker)"], ["{ordrenummer}", "ordrenummer"], ["{aftale}", "aftalens uger og priser (ordrebekræftelse)"],
  ["{afsender}", "dit navn"], ["{signatur}", "din signatur fra Min profil"],
];

export default function Mailtekster() {
  const [orig, setOrig] = useState<Skabelon[]>([]);
  const [l, setL] = useState<Skabelon[]>([]);
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  const hent = async () => {
    const { data } = await supabase.from("mailskabeloner").select("noegle, navn, emne, tekst");
    const s = ((data ?? []) as Skabelon[]).sort((a, b) => RAEKKE.indexOf(a.noegle) - RAEKKE.indexOf(b.noegle));
    setOrig(s); setL(s);
  };
  useEffect(() => { hent(); }, []);

  const aendret = l.filter((s, i) => s.emne !== orig[i]?.emne || s.tekst !== orig[i]?.tekst);
  const ret = (noegle: string, ae: Partial<Skabelon>) => { setBesked(null); setL(l.map((s) => (s.noegle === noegle ? { ...s, ...ae } : s))); };

  async function gem() {
    setGemmer(true);
    let fejl = false;
    for (const s of aendret) {
      const { error } = await supabase.from("mailskabeloner").update({ emne: s.emne, tekst: s.tekst, opdateret: new Date().toISOString() }).eq("noegle", s.noegle);
      if (error) fejl = true;
    }
    setGemmer(false);
    setBesked(fejl ? { tekst: "Noget kunne ikke gemmes.", fejl: true } : { tekst: "Gemt.", fejl: false });
    await hent();
  }

  return (
    <>
      <IndstillingerFaner />
      <h1>Mailtekster</h1>
      <p className="muted">Standardteksterne til rykkere og ordrebekræftelser. Mailen åbnes i brugerens eget mailprogram, hvor den kan rettes, før den sendes.</p>
      <details className="panel"><summary>Flettefelter, du kan bruge</summary>
        <ul className="enkel small">{FELTER.map(([f, t]) => <li key={f}><code>{f}</code> – {t}</li>)}</ul></details>
      {l.map((s) => (
        <section key={s.noegle} className="panel form-gitter" aria-label={s.navn}>
          <h2 className="bred">{s.navn}</h2>
          <label className="bred">Emne<input value={s.emne} onChange={(e) => ret(s.noegle, { emne: e.target.value })} /></label>
          <label className="bred">Tekst<textarea rows={11} value={s.tekst} onChange={(e) => ret(s.noegle, { tekst: e.target.value })} /></label>
        </section>
      ))}
      <GemBar antal={aendret.length} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setL(orig); setBesked(null); }} />
    </>
  );
}
