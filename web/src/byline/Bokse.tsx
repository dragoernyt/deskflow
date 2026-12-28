// Byline på forsiden: flag for tekster, der ikke blev klar til tryk, og boksen "Mine tekster".
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";
import { isoUge } from "../aftaler/typer";
import { statusNavn } from "./typer";

type Linje = { id: string; titel: string; status: string; udgave_id: string | null };

/** Tekster på aviser, der er afsluttet i Byline, men som ikke er Klar til tryk */
export function IkkeKlarFlag() {
  const [l, setL] = useState<(Linje & { dato: string })[] | null>(null);
  useEffect(() => {
    (async () => {
      const fra = new Date(); fra.setDate(fra.getDate() - 56);
      const { data: u } = await supabase.from("udgaver").select("id, udgivelsesdato").not("byline_afsluttet", "is", null).gte("udgivelsesdato", fra.toISOString().slice(0, 10));
      const udg = (u ?? []) as { id: string; udgivelsesdato: string }[];
      if (!udg.length) { setL([]); return; }
      const { data } = await supabase.from("tekster").select("id, titel, status, udgave_id").in("udgave_id", udg.map((x) => x.id)).neq("status", "klar").eq("vent", false);
      setL(((data ?? []) as Linje[]).map((t) => ({ ...t, dato: udg.find((x) => x.id === t.udgave_id)!.udgivelsesdato })));
    })();
  }, []);
  if (!l?.length) return null;
  return (
    <div className="fejl-boks" role="alert" data-testid="ikke-klar-flag">
      <b>Tekster, der ikke blev klar til tryk:</b>{" "}
      {l.map((t, i) => <span key={t.id}>{i > 0 && " · "}<Link to={`/byline?avis=${t.udgave_id}`}>{t.titel || "Uden titel"}</Link> (uge {isoUge(t.dato)}, {statusNavn(t.status)})</span>)}
    </div>
  );
}

/** Mine tekster: tekster, hvor jeg er journalist, og som ikke er klar til tryk */
export function MineTekster() {
  const { profil } = useMe();
  const [l, setL] = useState<(Linje & { dato: string | null })[] | null>(null);
  useEffect(() => {
    if (!profil) return;
    (async () => {
      const { data } = await supabase.from("tekster").select("id, titel, status, udgave_id, udgaver!tekster_udgave_id_fkey(udgivelsesdato)").eq("journalist_id", profil.id).neq("status", "klar").limit(30);
      const r = ((data ?? []) as unknown as (Linje & { udgaver: { udgivelsesdato: string } | null })[])
        .map((t) => ({ ...t, dato: t.udgaver?.udgivelsesdato ?? null }))
        .filter((t) => !t.dato || t.dato >= new Date().toISOString().slice(0, 10))
        .sort((a, b) => (a.dato ?? "9999").localeCompare(b.dato ?? "9999"));
      setL(r);
    })();
  }, [profil]);
  if (!l) return <p className="muted small">Indlæser …</p>;
  if (!l.length) return <p className="muted small">Du har ingen tekster, der mangler. <Link to="/byline">Gå til Byline →</Link></p>;
  return (
    <ul className="flagboks small" style={{ margin: 0, padding: 0, listStyle: "none" }}>
      {l.slice(0, 10).map((t) => (
        <li key={t.id}><Link to={t.udgave_id ? `/byline?avis=${t.udgave_id}` : "/byline?avis=bank"}>{t.titel || "Uden titel"}</Link>
          <span className="muted">{t.dato ? `uge ${isoUge(t.dato)}` : "tekstbanken"} · {statusNavn(t.status)}</span></li>
      ))}
    </ul>
  );
}
