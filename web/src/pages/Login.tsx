import { useState, type FormEvent } from "react";
import { danishAuthError } from "../auth";
import { deskflowEnv, supabase } from "../supabase";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
        <button type="submit" className="btn" disabled={busy}>{busy ? "Logger ind …" : "Log ind"}</button>
      </form>
    </div>
  );
}
