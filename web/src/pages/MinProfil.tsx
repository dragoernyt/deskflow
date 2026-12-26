import { useEffect, useState } from "react";
import { ROLLENAVNE, useMe } from "../me";
import { supabase } from "../supabase";
import GemBar from "../GemBar";
import Ferie from "./Ferie";
import { useLocation } from "react-router-dom";
import MinAftale from "../arbejdstid/MinAftale";
import { useTema, type TemaValg } from "../tema";


export default function MinProfil() {
  const { profil, roller, reload } = useMe();
  const tom = { fulde_navn: "", initialer: "", signatur: "" };
  const [orig, setOrig] = useState(tom);
  const [form, setForm] = useState(tom);
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  useEffect(() => {
    if (!profil) return;
    const v = { fulde_navn: profil.fulde_navn, initialer: profil.initialer, signatur: profil.signatur };
    setOrig(v); setForm(v);
  }, [profil]);

  const tema = useTema();
  const { hash } = useLocation();
  useEffect(() => { if (hash) setTimeout(() => document.querySelector(hash)?.scrollIntoView({ behavior: "smooth", block: "start" }), 300); }, [hash]);
  if (!profil) return <p className="muted">Indlæser …</p>;
  const antal = (Object.keys(form) as (keyof typeof form)[]).filter((k) => form[k] !== orig[k]).length;

  async function gem() {
    setGemmer(true);
    const { error } = await supabase.from("profiler").update({
      fulde_navn: form.fulde_navn.trim(), initialer: form.initialer.trim().toUpperCase(), signatur: form.signatur,
    }).eq("id", profil!.id);
    setBesked(error ? { tekst: "Kunne ikke gemme. Prøv igen.", fejl: true } : { tekst: "Gemt.", fejl: false });
    if (!error) await reload();
    setGemmer(false);
  }

  return (
    <>
      <h1>Min profil</h1>
      <p className="muted">{profil.email} · Roller: {roller.length ? roller.map((r) => ROLLENAVNE[r] ?? r).join(", ") : "ingen endnu"}</p>
      <div className="panel form">
        <label>Navn<input value={form.fulde_navn} onChange={(e) => { setBesked(null); setForm({ ...form, fulde_navn: e.target.value }); }} /></label>
        <label>Initialer<input value={form.initialer} maxLength={5} onChange={(e) => { setBesked(null); setForm({ ...form, initialer: e.target.value }); }} /></label>
        <label>Signatur til mails
          <textarea rows={5} value={form.signatur} onChange={(e) => { setBesked(null); setForm({ ...form, signatur: e.target.value }); }}
            placeholder={"Med venlig hilsen\nNavn\nDragør Nyt · tlf. …"} />
        </label>
      </div>
      <div className="panel">
        <h2>Udseende</h2>
        <div className="chips" role="radiogroup" aria-label="Udseende">
          {([["auto", "Følg computeren"], ["lys", "Lyst"], ["moerk", "Mørkt"]] as [TemaValg, string][]).map(([v, t]) => (
            <button key={v} type="button" role="radio" aria-checked={tema.valg === v} className={"chip" + (tema.valg === v ? " valgt" : "")} onClick={() => tema.saet(v)}>{t}</button>
          ))}
        </div>
        <p className="muted small">Valget huskes på denne computer eller telefon.</p>
      </div>
      <div id="arbejdstid"><MinAftale /></div>
      <div id="ferie"><Ferie /></div>
      <GemBar antal={antal} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setForm(orig); setBesked(null); }} />
    </>
  );
}
