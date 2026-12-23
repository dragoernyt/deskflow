import { useState } from "react";
import { supabase } from "../supabase";
import { tidspunkt } from "../format";

export type Note = {
  id: string; aftale_id: string; type: "note" | "flag"; overskrift: string; tekst: string;
  bruger_id: string | null; tidspunkt: string; loest: boolean; loest_af: string | null; loest_tid: string | null;
};

const linjer = (t: string, n = 3) => t.split("\n").slice(0, n).join("\n") + (t.split("\n").length > n ? " …" : "");

/** To ikoner til højre i listen: flag og note. Holder man musen over, vises den seneste overskrift og et par linjer. */
export function NoteIkoner({ noter, onAabn }: { noter: Note[]; onAabn: (type: "flag" | "note") => void }) {
  const flag = noter.filter((n) => n.type === "flag");
  const aabneFlag = flag.filter((n) => !n.loest);
  const notes = noter.filter((n) => n.type === "note");
  const senesteFlag = aabneFlag[0] ?? flag[0];
  const senesteNote = notes[0];
  return (
    <span className="noteikoner" onClick={(e) => e.stopPropagation()}>
      <button className={`noteikon flag ${aabneFlag.length ? "aktiv" : flag.length ? "loest" : "tom"}`} onClick={() => onAabn("flag")}
        aria-label={aabneFlag.length ? `${aabneFlag.length} åbne flag` : "Sæt flag"}>
        ⚑{aabneFlag.length > 1 && <sup>{aabneFlag.length}</sup>}
        {senesteFlag && (
          <span className="noteboble" role="tooltip">
            <strong>{senesteFlag.overskrift}</strong>{senesteFlag.loest && <em> (løst)</em>}
            {senesteFlag.tekst && <span className="boble-tekst">{linjer(senesteFlag.tekst)}</span>}
            <span className="boble-meta">{tidspunkt(senesteFlag.tidspunkt)}{flag.length > 1 && ` · ${flag.length} flag i alt`}</span>
          </span>
        )}
      </button>
      <button className={`noteikon note ${notes.length ? "aktiv" : "tom"}`} onClick={() => onAabn("note")} aria-label={notes.length ? `${notes.length} noter` : "Skriv note"}>
        ✎{notes.length > 1 && <sup>{notes.length}</sup>}
        {senesteNote && (
          <span className="noteboble" role="tooltip">
            <strong>{senesteNote.overskrift}</strong>
            {senesteNote.tekst && <span className="boble-tekst">{linjer(senesteNote.tekst)}</span>}
            <span className="boble-meta">{tidspunkt(senesteNote.tidspunkt)}{notes.length > 1 && ` · ${notes.length} noter i alt`}</span>
          </span>
        )}
      </button>
    </span>
  );
}

/** Hele historikken for en aftale, og mulighed for at skrive en note eller sætte et flag. */
export function NoteDialog({ aftaleId, titel, noter, navne, startType, migId, erAdmin, onLuk, onAendret }: {
  aftaleId: string; titel: string; noter: Note[]; navne: Map<string, string>; startType: "flag" | "note";
  migId: string; erAdmin: boolean; onLuk: () => void; onAendret: () => void;
}) {
  const [type, setType] = useState<"flag" | "note">(startType);
  const [overskrift, setOverskrift] = useState("");
  const [tekst, setTekst] = useState("");
  const [fejl, setFejl] = useState<string | null>(null);
  const [gemmer, setGemmer] = useState(false);

  async function gem() {
    if (!overskrift.trim()) { setFejl("Skriv en overskrift."); return; }
    setGemmer(true);
    const { error } = await supabase.from("aftale_noter").insert({ aftale_id: aftaleId, type, overskrift: overskrift.trim(), tekst: tekst.trim() });
    setGemmer(false);
    if (error) { setFejl("Kunne ikke gemmes."); return; }
    setOverskrift(""); setTekst(""); setFejl(null);
    onAendret();
  }
  async function loes(n: Note) {
    await supabase.from("aftale_noter").update({ loest: !n.loest }).eq("id", n.id);
    onAendret();
  }
  async function slet(n: Note) {
    if (!window.confirm("Er du helt sikker?\n\nNoten bliver slettet med det samme. Den står stadig i kundens journal.")) return;
    await supabase.from("aftale_noter").delete().eq("id", n.id);
    onAendret();
  }

  return (
    <div className="dialog-baggrund" onClick={onLuk}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={`Noter og flag: ${titel}`} onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2 style={{ margin: 0 }}>{titel}</h2><div className="spacer" /><button className="btn-link" onClick={onLuk} aria-label="Luk">✕</button></div>
        <div className="ny-note">
          <div className="row" role="radiogroup" aria-label="Type">
            <label className={`chip ${type === "flag" ? "valgt" : ""}`}><input type="radio" checked={type === "flag"} onChange={() => setType("flag")} />⚑ Flag (skal følges op)</label>
            <label className={`chip ${type === "note" ? "valgt" : ""}`}><input type="radio" checked={type === "note"} onChange={() => setType("note")} />✎ Note</label>
          </div>
          <input value={overskrift} placeholder={type === "flag" ? "Hvad skal følges op? fx Mangler logo" : "Overskrift"} aria-label="Overskrift"
            onChange={(e) => setOverskrift(e.target.value)} style={{ width: "100%", margin: "0.5rem 0" }} autoFocus />
          <textarea rows={3} value={tekst} placeholder="Uddyb (valgfrit)" aria-label="Tekst" onChange={(e) => setTekst(e.target.value)} />
          {fejl && <p className="error">{fejl}</p>}
          <div className="row"><span className="muted small">Kommer også i kundens journal.</span><div className="spacer" />
            <button className="btn btn-inline" onClick={gem} disabled={gemmer}>{type === "flag" ? "Sæt flag" : "Gem note"}</button></div>
        </div>
        {noter.length === 0 ? <p className="muted small">Ingen noter eller flag endnu.</p> : (
          <ul className="journal">
            {noter.map((n) => (
              <li key={n.id} className={n.type === "flag" ? (n.loest ? "flag-loest" : "flag-aaben") : ""}>
                <div className="small muted">{n.type === "flag" ? "⚑ Flag" : "✎ Note"} · {tidspunkt(n.tidspunkt)} · {n.bruger_id ? navne.get(n.bruger_id) ?? "?" : ""}
                  {n.loest && n.loest_tid && <> · løst {tidspunkt(n.loest_tid)}{n.loest_af && ` af ${navne.get(n.loest_af) ?? "?"}`}</>}</div>
                <strong>{n.overskrift}</strong>
                {n.tekst && <div className="journaltekst">{n.tekst}</div>}
                <div className="row small">
                  {n.type === "flag" && <label className="inline"><input type="checkbox" checked={n.loest} onChange={() => loes(n)} /> Løst</label>}
                  <div className="spacer" />
                  {(n.bruger_id === migId || erAdmin) && <button className="btn-link small danger" onClick={() => slet(n)}>Slet</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Henter noter og flag for en række aftaler, grupperet pr. aftale (nyeste først). */
export async function hentNoter(aftaleIds: string[]) {
  const map = new Map<string, Note[]>();
  if (!aftaleIds.length) return map;
  for (let i = 0; i < aftaleIds.length; i += 150) {
    const { data } = await supabase.from("aftale_noter").select("*").in("aftale_id", aftaleIds.slice(i, i + 150)).order("tidspunkt", { ascending: false });
    for (const n of (data ?? []) as Note[]) map.set(n.aftale_id, [...(map.get(n.aftale_id) ?? []), n]);
  }
  return map;
}
