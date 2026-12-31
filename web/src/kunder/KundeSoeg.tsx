// Hurtig søgning efter en anden kunde øverst på kundekortet (navn, kundenummer eller gammelt nummer).
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../supabase";

type K = { id: string; navn: string; kundenummer: number | null; by: string | null };

export default function KundeSoeg() {
  const [q, setQ] = useState("");
  const [l, setL] = useState<K[]>([]);
  const [aaben, setAaben] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  useEffect(() => {
    const s = q.trim().replace(/[%,()*]/g, " ").trim();
    if (s.length < 2) { setL([]); return; }
    const t = setTimeout(async () => {
      const tal = /^\d+$/.test(s);
      let req = supabase.from("kunder").select("id, navn, kundenummer, by").neq("status", "emne").order("navn").limit(8);
      req = tal ? req.or(`kundenummer.eq.${s},gammelt_kundenummer.ilike.%${s}%,dublet_kundenumre.ilike.%${s}%`) : req.ilike("navn", `%${s}%`);
      const { data } = await req;
      setL((data ?? []) as K[]); setAaben(true);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const luk = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAaben(false); };
    document.addEventListener("mousedown", luk); return () => document.removeEventListener("mousedown", luk);
  }, []);
  return (
    <div className="kundesoeg" ref={ref}>
      <input type="search" placeholder="Find kunde …" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => l.length && setAaben(true)}
        onKeyDown={(e) => { if (e.key === "Enter" && l[0]) { navigate(`/backbone/kunder/${l[0].id}`); setQ(""); setAaben(false); } if (e.key === "Escape") setAaben(false); }}
        aria-label="Find kunde" data-testid="kundesoeg" />
      {aaben && l.length > 0 && (
        <ul className="kundesoeg-liste" role="listbox">
          {l.map((k) => <li key={k.id}><Link to={`/backbone/kunder/${k.id}`} onClick={() => { setQ(""); setAaben(false); }}>{k.navn} <span className="muted small">{k.kundenummer ?? ""}{k.by ? ` · ${k.by}` : ""}</span></Link></li>)}
        </ul>
      )}
    </div>
  );
}
