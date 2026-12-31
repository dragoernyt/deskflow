// Print af én avis: siderne grafisk øverst, derefter annoncer, fyldannoncer og tekster. Åbnes fra Avisen → Alle sider → Print.
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../supabase";
import { isoUge, type Placering, avisNr } from "../aftaler/typer";
import Sideoversigt from "./Sideoversigt";

type Udgave = { id: string; udgivelsesdato: string; antal_sider: number | null };

export default function AvisPrint() {
  const [sp] = useSearchParams();
  const dato = sp.get("uge") ?? "";
  const [u, setU] = useState<Udgave | null | undefined>(undefined);
  const [pl, setPl] = useState<Placering[]>([]);
  useEffect(() => {
    (async () => {
      const { data: p } = await supabase.from("publikationer").select("id").eq("har_print", true).limit(1);
      const pubId = (p ?? [])[0]?.id;
      const [ur, plr] = await Promise.all([
        supabase.from("udgaver").select("id, udgivelsesdato, antal_sider").eq("publikation_id", pubId ?? "").eq("udgivelsesdato", dato).maybeSingle(),
        supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv, position_type, position"),
      ]);
      setU((ur.data as Udgave | null) ?? null); setPl((plr.data ?? []) as Placering[]);
    })();
  }, [dato]);
  useEffect(() => { document.body.classList.add("print-tilstand"); return () => document.body.classList.remove("print-tilstand"); }, []);
  if (u === undefined) return <p className="muted">Indlæser …</p>;
  if (!u) return <p>Avisen findes ikke.</p>;
  return (
    <div className="print-side">
      <div className="row print-skjul" style={{ marginBottom: "0.6rem" }}>
        <button type="button" className="btn btn-inline" onClick={() => window.print()} data-testid="print-knap">Print</button>
        <span className="muted small">Bliver det mere end én A4-side, fortsætter det på næste side.</span>
      </div>
      <h1 className="print-titel">Dragør Nyt · avis {avisNr(u.udgivelsesdato)} · {new Date(u.udgivelsesdato + "T12:00:00").toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h1>
      <Sideoversigt udgaver={[u]} placeringer={pl} print />
    </div>
  );
}
