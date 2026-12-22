import { Link, NavLink, Outlet } from "react-router-dom";
import { displayName, useAuth } from "./auth";
import { useMe } from "./me";
import { deskflowEnv, supabase } from "./supabase";

export default function Layout() {
  const { session } = useAuth();
  const { profil, har } = useMe();
  const navn = profil?.fulde_navn || (session ? displayName(session) : "");
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">Deskflow</Link>
        {deskflowEnv !== "prod" && <span className="env-badge">{deskflowEnv.toUpperCase()}</span>}
        <nav className="nav">
          {har("administrator") && (
            <>
              <NavLink to="/administration">Administration</NavLink>
              <NavLink to="/indstillinger">Indstillinger</NavLink>
              <NavLink to="/aktivitet">Aktivitet</NavLink>
            </>
          )}
        </nav>
        <div className="spacer" />
        <NavLink to="/profil" className="user">{navn}</NavLink>
        <button className="btn-link" onClick={() => supabase.auth.signOut()}>Log ud</button>
      </header>
      <main className="content">
        <Outlet />
      </main>
      <footer className="footer muted">Deskflow · version {__DESKFLOW_VERSION__}</footer>
    </div>
  );
}
