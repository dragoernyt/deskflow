import { useEffect, useState, type FormEvent } from "react";
import { useMe } from "../me";
import { supabase } from "../supabase";

export default function MinProfil() {
  const { profil, roller, reload } = useMe();
  const [form, setForm] = useState({ fulde_navn: "", initialer: "", signatur: "" });
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (profil) setForm({ fulde_navn: profil.fulde_navn, initialer: profil.initialer, signatur: profil.signatur });
  }, [profil]);

  if (!profil) return <p className="muted">Indlæser …</p>;

  async function gem(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("profiler").update({
      fulde_navn: form.fulde_navn.trim(),
      initialer: form.initialer.trim().toUpperCase(),
      signatur: form.signatur,
    }).eq("id", profil!.id);
    setStatus(error ? "Kunne ikke gemme. Prøv igen." : "Gemt.");
    if (!error) reload();
  }

  return (
    <>
      <h1>Min profil</h1>
      <p className="muted">{profil.email} · Roller: {roller.length ? roller.join(", ") : "ingen endnu"}</p>
      <form className="panel form" onSubmit={gem}>
        <label>Navn<input value={form.fulde_navn} onChange={(e) => setForm({ ...form, fulde_navn: e.target.value })} /></label>
        <label>Initialer<input value={form.initialer} maxLength={5} onChange={(e) => setForm({ ...form, initialer: e.target.value })} /></label>
        <label>Signatur til mails
          <textarea rows={5} value={form.signatur} onChange={(e) => setForm({ ...form, signatur: e.target.value })}
            placeholder={"Med venlig hilsen\nNavn\nDragør Nyt · tlf. …"} />
        </label>
        <div className="row">
          <button className="btn btn-inline" type="submit">Gem</button>
          {status && <span className="muted">{status}</span>}
        </div>
      </form>
    </>
  );
}
