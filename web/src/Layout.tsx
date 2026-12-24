import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { displayName, useAuth } from "./auth";
import { AVIS_ROLLER, useMe } from "./me";
import { deskflowEnv, supabase } from "./supabase";
import OpdateringsBjaelke from "./OpdateringsBjaelke";
import { useTema } from "./tema";

export default function Layout() {
  const { session } = useAuth();
  const { profil, har } = useMe();
  const [aaben, setAaben] = useState(false);
  const { pathname } = useLocation();
  const tema = useTema();
  const skiftTema = () => tema.saet(tema.aktivt === "lys" ? "moerk" : "lys");
  const navn = profil?.fulde_navn || (session ? displayName(session) : "");

  // Luk mobilmenuen, når man har valgt en side
  useEffect(() => setAaben(false), [pathname]);

  const links = (
    <>
      <NavLink to="/arbejdstid">Arbejdstid</NavLink>
      {har(...AVIS_ROLLER) && <NavLink to="/avisen">Avisen</NavLink>}
      {har("administrator") && <>
      <NavLink to="/administration">Administration</NavLink>
      <NavLink to="/indstillinger">Indstillinger</NavLink>
      <NavLink to="/aktivitet">Aktivitet</NavLink></>}
    </>
  );

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">Deskflow</Link>
        {deskflowEnv !== "prod" && <span className="env-badge">{deskflowEnv.toUpperCase()}</span>}
        <nav className="nav kun-stor">{links}</nav>
        <div className="spacer" />
        <button className="tema-knap" onClick={skiftTema} aria-label={tema.aktivt === "lys" ? "Skift til mørkt" : "Skift til lyst"} data-tip={tema.aktivt === "lys" ? "Skift til mørkt" : "Skift til lyst"}>
          {tema.aktivt === "lys" ? "☾" : "☀"}
        </button>
        <NavLink to="/profil" className="user kun-stor">{navn}</NavLink>
        <button className="btn-link kun-stor" onClick={() => supabase.auth.signOut()}>Log ud</button>
        <button className="menu-knap kun-mobil" aria-expanded={aaben} aria-label="Menu" onClick={() => setAaben(!aaben)}>
          {aaben ? "✕" : "☰"}
        </button>
      </header>
      {aaben && (
        <nav className="mobilmenu kun-mobil">
          <NavLink to="/" end>Forside</NavLink>
          {links}
          <NavLink to="/profil">Min profil <span className="muted small">· {navn}</span></NavLink>
          <button className="btn-link" onClick={() => supabase.auth.signOut()}>Log ud</button>
        </nav>
      )}
      <OpdateringsBjaelke />
      <main className="content">
        <Outlet />
      </main>
      <footer className="footer muted">Deskflow · version {__DESKFLOW_VERSION__}</footer>
    </div>
  );
}
