import { useCallback, useEffect, useRef, useState } from "react";
import { useMe } from "./me";
import { supabase } from "./supabase";

/**
 * Husker et valg på skærmen (kolonner, sortering, filtre) pr. bruger.
 * Gemmes på brugerens profil, så det følger med mellem computer og mobil.
 */
export function useVisning<T>(noegle: string, standard: T): [T, (v: T | ((f: T) => T)) => void] {
  const { profil } = useMe();
  const gemt = (profil?.visninger ?? {})[noegle] as T | undefined;
  const [vaerdi, setVaerdi] = useState<T>(gemt ?? standard);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hentet = useRef(false);

  // Når profilen er hentet første gang, bruges det gemte valg
  useEffect(() => {
    if (!hentet.current && profil) { hentet.current = true; if (gemt !== undefined) setVaerdi(gemt); }
  }, [profil, gemt]);

  const saet = useCallback((v: T | ((f: T) => T)) => {
    setVaerdi((f) => {
      const ny = typeof v === "function" ? (v as (f: T) => T)(f) : v;
      if (profil) {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(async () => {
          // Hent de nyeste visninger først, så valg fra andre skærme ikke overskrives
          const { data } = await supabase.from("profiler").select("visninger").eq("id", profil.id).maybeSingle();
          const alle = { ...((data as { visninger: Record<string, unknown> } | null)?.visninger ?? {}), [noegle]: ny };
          if (profil.visninger) profil.visninger[noegle] = ny;
          await supabase.from("profiler").update({ visninger: alle }).eq("id", profil.id);
        }, 600);
      }
      return ny;
    });
  }, [profil, noegle]);

  return [vaerdi, saet];
}
