// Backup (S4a): status for administrator. Boksen kan vælges på forsiden. Flaget vises altid ved problemer.
import { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { tidspunkt } from "../format";

type Linje = { tidspunkt: string; type: "backup" | "gendannelse"; ok: boolean; besked: string; stoerrelse: number | null; fil: string | null };
type Status = { backup: Linje | null; sidsteOk: Linje | null; gendan: Linje | null; sidsteGendanOk: Linje | null };

const TIMER_36 = 36 * 3600 * 1000;

function useBackupStatus() {
  const [s, setS] = useState<Status | null>(null);
  useEffect(() => {
    (async () => {
      const hent = (type: string, kunOk: boolean) => {
        let q = supabase.from("backup_log").select("tidspunkt, type, ok, besked, stoerrelse, fil").eq("type", type);
        if (kunOk) q = q.eq("ok", true);
        return q.order("tidspunkt", { ascending: false }).limit(1).maybeSingle();
      };
      const [a, b, c, d] = await Promise.all([hent("backup", false), hent("backup", true), hent("gendannelse", false), hent("gendannelse", true)]);
      setS({ backup: a.data as Linje | null, sidsteOk: b.data as Linje | null, gendan: c.data as Linje | null, sidsteGendanOk: d.data as Linje | null });
    })();
  }, []);
  return s;
}

/** Problemer, administrator skal se. Tom liste = alt er i orden. */
function problemer(s: Status): string[] {
  const p: string[] = [];
  if (!s.backup) p.push("Backup er ikke sat op endnu. Se deploy/backup/README.md.");
  else if (!s.backup.ok) p.push(`Nattens backup fejlede: ${s.backup.besked}`);
  else if (Date.now() - new Date(s.backup.tidspunkt).getTime() > TIMER_36) p.push(`Der er ikke taget backup siden ${tidspunkt(s.backup.tidspunkt)}.`);
  if (s.gendan && !s.gendan.ok) p.push(`Prøve-gendannelsen i test fejlede: ${s.gendan.besked}`);
  return p;
}

const mb = (b: number | null) => (b == null ? "" : ` · ${(b / 1e6).toLocaleString("da-DK", { maximumFractionDigits: 1 })} MB`);

export function BackupBoks() {
  const s = useBackupStatus();
  if (!s) return <p className="muted small">Indlæser …</p>;
  const p = problemer(s);
  return (
    <div className="small" data-testid="backup-boks">
      <p style={{ marginTop: 0 }}>
        <b>Seneste backup:</b> {s.sidsteOk ? <>{tidspunkt(s.sidsteOk.tidspunkt)}{mb(s.sidsteOk.stoerrelse)}</> : <span className="muted">ingen endnu</span>}
      </p>
      <p><b>Seneste prøve-gendannelse:</b> {s.sidsteGendanOk ? <>{tidspunkt(s.sidsteGendanOk.tidspunkt)} <span className="muted">· {s.sidsteGendanOk.besked.replace(/^OK · /, "")}</span></> : <span className="muted">ingen endnu</span>}</p>
      {p.length === 0 ? <p className="ok-boks" style={{ marginBottom: 0 }}>✓ Backup kører, som den skal</p> : p.map((t) => <p key={t} className="error" style={{ marginTop: "0.3rem" }}>{t}</p>)}
    </div>
  );
}

export function BackupFlag() {
  const s = useBackupStatus();
  if (!s) return null;
  const p = problemer(s);
  if (!p.length) return null;
  return (
    <div className="fejl-boks" role="alert" data-testid="backup-flag">
      <b>Backup:</b> {p.join(" ")}
    </div>
  );
}
