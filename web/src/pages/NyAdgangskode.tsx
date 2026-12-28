// Efter et link i en mail (invitation eller ny adgangskode): vælg din adgangskode.
import { useState, type FormEvent } from "react";
import { danishAuthError, useAuth } from "../auth";
import { supabase } from "../supabase";

export default function NyAdgangskode({ type, onFaerdig }: { type: string; onFaerdig: () => void }) {
  const [kode, setKode] = useState("");
  const [gentag, setGentag] = useState("");
  const [fejl, setFejl] = useState<string | null>(null);
  const [gemmer, setGemmer] = useState(false);
  const { session } = useAuth();

  async function gem(e: FormEvent) {
    e.preventDefault();
    setFejl(null);
    if (kode.length < 8) { setFejl("Adgangskoden skal være mindst 8 tegn."); return; }
    if (kode !== gentag) { setFejl("De to adgangskoder er ikke ens."); return; }
    setGemmer(true);
    const { error } = await supabase.auth.updateUser({ password: kode });
    setGemmer(false);
    if (error) {
      const m = error.message.toLowerCase();
      setFejl(m.includes("same") || m.includes("different") ? "Vælg en anden adgangskode end den, du havde før."
        : m.includes("weak") || m.includes("short") ? "Adgangskoden er for svag. Vælg en længere." : danishAuthError(error.message));
      return;
    }
    onFaerdig();
  }

  return (
    <div className="center-page">
      <form className="card login" onSubmit={gem}>
        <div className="login-logo"><img src="/logo-dragoer-nyt.svg" alt="Dragør Nyt" /></div>
        <h1>{type === "invite" ? "Velkommen til Deskflow" : "Vælg en ny adgangskode"}</h1>
        <p className="muted">{type === "invite" ? "Vælg den adgangskode, du vil logge ind med." : "Skriv din nye adgangskode to gange."}</p>
        {/* Til adgangskode-programmer: hvilken bruger koden hører til */}
        <input type="email" autoComplete="username" value={session?.user.email ?? ""} readOnly hidden />
        <label>Adgangskode (mindst 8 tegn)
          <input type="password" autoComplete="new-password" value={kode} onChange={(e) => setKode(e.target.value)} required />
        </label>
        <label>Gentag adgangskode
          <input type="password" autoComplete="new-password" value={gentag} onChange={(e) => setGentag(e.target.value)} required />
        </label>
        {fejl && <p className="error" role="alert">{fejl}</p>}
        <button type="submit" className="btn" disabled={gemmer}>{gemmer ? "Gemmer …" : "Gem og fortsæt"}</button>
      </form>
    </div>
  );
}
