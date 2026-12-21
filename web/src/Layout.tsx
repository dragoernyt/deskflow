import { Link, Outlet } from "react-router-dom";
import { displayName, useAuth } from "./auth";
import { deskflowEnv, supabase } from "./supabase";

export default function Layout() {
  const { session } = useAuth();
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">Deskflow</Link>
        {deskflowEnv !== "prod" && <span className="env-badge">{deskflowEnv.toUpperCase()}</span>}
        <div className="spacer" />
        {session && <span className="user">{displayName(session)}</span>}
        <button className="btn-link" onClick={() => supabase.auth.signOut()}>Log ud</button>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
