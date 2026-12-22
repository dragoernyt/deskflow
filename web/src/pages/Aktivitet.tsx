import { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { tidspunkt } from "../format";

type Linje = {
  id: number; tidspunkt: string; bruger_id: string | null; tabel: string;
  handling: "oprettet" | "aendret" | "slettet"; foer: Record<string, unknown> | null; efter: Record<string, unknown> | null;
};

const TABELNAVN: Record<string, string> = {
  profiler: "Bruger", bruger_roller: "Rolle", publikationer: "Publikation", udgaver: "Udgave",
};
const HANDLING = { oprettet: "oprettet", aendret: "ændret", slettet: "slettet" };
const SKJUL = new Set(["opdateret", "oprettet", "tildelt"]);

function beskriv(l: Linje, navne: Map<string, string>) {
  const r = (l.efter ?? l.foer ?? {}) as Record<string, unknown>;
  if (l.tabel === "bruger_roller") {
    const hvem = navne.get(String(r.bruger_id)) ?? "?";
    return `${r.rolle} ${l.handling === "slettet" ? "fjernet fra" : "givet til"} ${hvem}`;
  }
  if (l.tabel === "udgaver") return `Udgave ${r.udgivelsesdato}`;
  if (l.tabel === "profiler") return String(r.fulde_navn || r.email || "");
  if (l.tabel === "publikationer") return String(r.navn ?? "");
  return "";
}

function felter(l: Linje) {
  if (l.handling !== "aendret" || !l.foer || !l.efter) return "";
  return Object.keys(l.efter)
    .filter((k) => !SKJUL.has(k) && JSON.stringify(l.foer![k]) !== JSON.stringify(l.efter![k]))
    .map((k) => `${k}: ${fmt(l.foer![k])} → ${fmt(l.efter![k])}`)
    .join(" · ");
}
const fmt = (v: unknown) => (v === null || v === "" ? "–" : String(v));

export default function Aktivitet() {
  const [linjer, setLinjer] = useState<Linje[]>([]);
  const [navne, setNavne] = useState(new Map<string, string>());
  const [fejl, setFejl] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [l, p] = await Promise.all([
        supabase.from("aktivitetslog").select("*").order("tidspunkt", { ascending: false }).limit(200),
        supabase.from("profiler").select("id, fulde_navn, email"),
      ]);
      if (l.error || p.error) { setFejl("Kunne ikke hente aktivitetsloggen."); return; }
      setLinjer(l.data as Linje[]);
      setNavne(new Map((p.data as { id: string; fulde_navn: string; email: string }[])
        .map((x) => [x.id, x.fulde_navn || x.email])));
    })();
  }, []);

  return (
    <>
      <h1>Aktivitet</h1>
      <p className="muted">De seneste 200 ændringer.</p>
      {fejl && <p className="error">{fejl}</p>}
      <div className="table-wrap scroll">
        <table className="table kort">
          <thead><tr><th>Tidspunkt</th><th>Hvem</th><th>Hvad</th><th>Ændring</th></tr></thead>
          <tbody>
            {linjer.map((l) => (
              <tr key={l.id}>
                <td className="nowrap kort-titel">{tidspunkt(l.tidspunkt)}</td>
                <td data-label="Hvem">{l.bruger_id ? navne.get(l.bruger_id) ?? "?" : <span className="muted">System</span>}</td>
                <td data-label="Hvad">{TABELNAVN[l.tabel] ?? l.tabel} {HANDLING[l.handling]}: {beskriv(l, navne)}</td>
                <td className="small muted" data-label="Ændring">{felter(l)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
