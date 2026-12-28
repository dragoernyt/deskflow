import { useState, type FormEvent } from "react";
import { danishAuthError } from "../auth";
import { deskflowEnv, linkFejl, supabase } from "../supabase";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(linkFejl);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function glemt() {
    setError(null); setInfo(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setError("Skriv din e-mail i feltet ovenfor først."); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/` });
    if (error) setError(danishAuthError(error.message));
    else setInfo(`Hvis ${email.trim()} har en bruger, er der sendt en mail med et link til at vælge en ny adgangskode.`);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setError(danishAuthError(error.message));
    setBusy(false);
  }

  return (
    <div className="center-page">
      <form className="card login" onSubmit={submit}>
        <div className="login-logo"><img src="/logo-dragoer-nyt.svg" alt="Dragør Nyt" /></div>
        <h1>
          Deskflow
          {deskflowEnv !== "prod" && <span className="env-badge">{deskflowEnv.toUpperCase()}</span>}
        </h1>
        <p className="muted">Log ind med din arbejdsmail.</p>
        <label>
          E-mail
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Adgangskode
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        {info && <p className="ok-boks" role="status">{info}</p>}
        <button type="submit" className="btn" disabled={busy}>{busy ? "Logger ind …" : "Log ind"}</button>
        <p className="login-glemt"><button type="button" className="btn-link" onClick={glemt}>Glemt adgangskode?</button></p>
      </form>
    </div>
  );
}
