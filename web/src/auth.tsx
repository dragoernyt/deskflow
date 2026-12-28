import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { NY_KODE, supabase } from "./supabase";

type AuthState = { session: Session | null; loading: boolean };
const AuthContext = createContext<AuthState>({ session: null, loading: true });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, loading: true });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setState({ session: data.session, loading: false }));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") { try { sessionStorage.setItem(NY_KODE, "recovery"); } catch { /* ok */ } }
      setState({ session, loading: false });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

/** Oversætter Supabases fejlbeskeder til dansk. */
export function danishAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Forkert e-mail eller adgangskode.";
  if (m.includes("email not confirmed")) return "Din e-mail er ikke bekræftet endnu. Tjek din indbakke.";
  if (m.includes("rate limit") || m.includes("too many")) return "For mange forsøg. Vent et øjeblik, og prøv igen.";
  if (m.includes("failed to fetch") || m.includes("network")) return "Ingen forbindelse til serveren. Tjek din internetforbindelse.";
  return "Login mislykkedes. Prøv igen, eller kontakt en administrator.";
}

export function displayName(session: Session): string {
  const meta = session.user.user_metadata ?? {};
  return (meta.full_name as string) || session.user.email || "Bruger";
}
