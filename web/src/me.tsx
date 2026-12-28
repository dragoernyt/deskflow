import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import { useAuth } from "./auth";

export type Profil = {
  id: string;
  email: string | null;
  fulde_navn: string;
  initialer: string;
  signatur: string;
  aktiv: boolean;
  visninger?: Record<string, unknown>;
};

export type Rolle =
  | "administrator" | "redaktor" | "saelger" | "journalist"
  | "korrekturlaeser" | "layouter" | "moderator" | "ekstern_grafiker" | "chef" | "loen";

type MeState = {
  profil: Profil | null;
  roller: Rolle[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  har: (...r: Rolle[]) => boolean;
};

const MeContext = createContext<MeState>({
  profil: null, roller: [], loading: true, error: null,
  reload: async () => {}, har: () => false,
});

export function MeProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [profil, setProfil] = useState<Profil | null>(null);
  const [roller, setRoller] = useState<Rolle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const uid = session?.user.id;

  const reload = useCallback(async () => {
    if (!uid) return;
    const [p, r] = await Promise.all([
      supabase.from("profiler").select("*").eq("id", uid).maybeSingle(),
      supabase.from("bruger_roller").select("rolle").eq("bruger_id", uid),
    ]);
    if (p.error || r.error) setError("Kunne ikke hente din profil. Prøv at genindlæse siden.");
    setProfil((p.data as Profil) ?? null);
    setRoller(((r.data ?? []) as { rolle: Rolle }[]).map((x) => x.rolle));
    setLoading(false);
  }, [uid]);

  useEffect(() => { reload(); }, [reload]);

  const aktiv = profil?.aktiv !== false;
  const har = (...r: Rolle[]) => aktiv && r.some((x) => roller.includes(x));

  return (
    <MeContext.Provider value={{ profil, roller: aktiv ? roller : [], loading, error, reload, har }}>
      {children}
    </MeContext.Provider>
  );
}

export const useMe = () => useContext(MeContext);

/** Har brugeren mindst én rolle ud over Moderator og Ekstern grafiker? */
export const erIntern = (roller: Rolle[]) => roller.some((r) => r !== "moderator" && r !== "ekstern_grafiker");
/** Studio: alle interne (alle roller undtagen Moderator og Ekstern grafiker) */
export const STUDIO_ROLLER: Rolle[] = ["administrator", "redaktor", "saelger", "journalist", "korrekturlaeser", "layouter", "chef", "loen"];

export const ROLLENAVNE: Record<Rolle, string> = {
  administrator: "Administrator", redaktor: "Redaktør", saelger: "Sælger", journalist: "Journalist",
  korrekturlaeser: "Korrekturlæser", layouter: "Layouter", moderator: "Moderator", ekstern_grafiker: "Ekstern grafiker",
  chef: "Chef", loen: "Løn",
};

/** Samme regler som i databasen */
export const KUNDE_ROLLER: Rolle[] = ["administrator", "saelger", "redaktor", "layouter"];
export const SALG_ROLLER: Rolle[] = ["administrator", "saelger", "redaktor"];
/** Ser Avisen (sideplanen): alle, der ser aftaler, og journalister */
export const AVIS_ROLLER: Rolle[] = ["administrator", "saelger", "redaktor", "layouter", "journalist"];
