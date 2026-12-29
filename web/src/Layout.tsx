import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { displayName, useAuth } from "./auth";
import { useMe } from "./me";
import { deskflowEnv, supabase } from "./supabase";
import OpdateringsBjaelke from "./OpdateringsBjaelke";
import { useTema } from "./tema";
import { INDSTILLINGER_MENU, MENU, type MenuPunkt } from "./menu";
import { STUDIO_ROLLER } from "./me";
import { hentIndstillinger } from "./byline/plads";
import TirsdagsBjaelke from "./byline/TirsdagsBjaelke";

export default function Layout() {
  const { session } = useAuth();
  const { profil, har } = useMe();
  const [mobil, setMobil] = useState(false);
  const [aaben, setAaben] = useState<string | null>(null);
  const { pathname } = useLocation();
  const tema = useTema();
  const skiftTema = () => tema.saet(tema.aktivt === "lys" ? "moerk" : "lys");
  const navn = profil?.fulde_navn || (session ? displayName(session) : "");
  const bar = useRef<HTMLElement>(null);
  const intern = har(...STUDIO_ROLLER);
  const [cmsUrl, setCmsUrl] = useState("");
  useEffect(() => { if (intern) hentIndstillinger().then((i) => setCmsUrl(i.cms_url)); }, [intern]);

  // Luk menuerne, når man har valgt en side, ved klik udenfor og ved Escape
  useEffect(() => { setMobil(false); setAaben(null); }, [pathname]);
  useEffect(() => {
    if (!aaben) return;
    const klik = (e: MouseEvent) => { if (bar.current && !bar.current.contains(e.target as Node)) setAaben(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAaben(null); };
    document.addEventListener("mousedown", klik); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", klik); document.removeEventListener("keydown", esc); };
  }, [aaben]);

  const synlige = (l: MenuPunkt[]) => l.filter((p) => har(...p.roller));
  const grupper = MENU.map((g) => ({ ...g, synlige: g.punkter ? synlige(g.punkter) : [] }))
    .filter((g) => (g.til ? har(...(g.roller ?? [])) : g.synlige.length > 0));
  const indst = synlige(INDSTILLINGER_MENU);
  const personlig: { til: string; navn: string }[] = [
    { til: "/profil", navn: "Min profil" }, { til: "/arbejdstid", navn: "Min arbejdstid" }, { til: "/profil#ferie", navn: "Ferie og fridage" },
  ];
  const aktivGruppe = (punkter: { til: string; genvej?: boolean }[]) => punkter.some((p) => !p.genvej && (pathname === p.til || pathname.startsWith(p.til + "/")));

  const Dropdown = ({ id, titel, punkter, klasse = "", hoejre = false, aria }: { id: string; titel: React.ReactNode; punkter: { til: string; navn: string }[]; klasse?: string; hoejre?: boolean; aria?: string }) => (
    <div className={`menugruppe ${klasse} ${aaben === id ? "aaben" : ""} ${aktivGruppe(punkter) ? "aktiv" : ""}`} data-menu={id}>
      <button type="button" className="menuknap" aria-expanded={aaben === id} aria-haspopup="true" aria-label={aria}
        onClick={() => setAaben(aaben === id ? null : id)}>{titel}</button>
      <div className={`menuliste ${hoejre ? "hoejre" : ""}`} role="menu">
        {punkter.map((p) => <NavLink key={p.til} to={p.til} role="menuitem" end={p.til === "/profil"}>{p.navn}</NavLink>)}
        {id === "bruger" && <button type="button" role="menuitem" className="menulog" onClick={() => supabase.auth.signOut()}>Log ud</button>}
      </div>
    </div>
  );

  return (
    <div className="app">
      <header className="topbar" ref={bar}>
        <Link to="/" className="brand" aria-label="Deskflow – forsiden">
          <span className="logo-plade"><img src="/logo-dragoer-nyt.svg" alt="Dragør Nyt" /></span>
          <span className="brand-navn">Deskflow</span>
        </Link>
        {deskflowEnv !== "prod" && <span className="env-badge">{deskflowEnv.toUpperCase()}</span>}
        <nav className="hovedmenu kun-stor" aria-label="Hovedmenu">
          <NavLink to="/" end className="menulink">Dashboard</NavLink>
          {grupper.map((g) => g.til
            ? <NavLink key={g.id} to={g.til} className="menulink">{g.navn}</NavLink>
            : <Dropdown key={g.id} id={g.id} titel={<>{g.navn} <span className="pil">▾</span></>} punkter={g.synlige} />)}
        </nav>
        <div className="spacer" />
        <button className="tema-knap" onClick={skiftTema} aria-label={tema.aktivt === "lys" ? "Skift til mørkt" : "Skift til lyst"} data-tip={tema.aktivt === "lys" ? "Skift til mørkt" : "Skift til lyst"}>
          {tema.aktivt === "lys" ? "☾" : "☀"}
        </button>
        {intern && cmsUrl && (
          <a className="cms-knap kun-stor" href={cmsUrl} target="_blank" rel="noopener" data-testid="cms-knap" title="Åbn CMS'et på dragoernyt.dk">
            <span className="logo-plade lille"><img src="/logo-dragoer-nyt.svg" alt="" /></span><span>Til hjemmesiden</span>
          </a>
        )}
        <nav className="hovedmenu kun-stor" aria-label="Personlig menu">
          <Dropdown id="bruger" titel={<>{navn} <span className="pil">▾</span></>} punkter={personlig} klasse="brugermenu" hoejre />
          {indst.length > 0 && <Dropdown id="indst" titel="⚙" punkter={indst} klasse="tandhjul" hoejre aria="Indstillinger, administration og log" />}
        </nav>
        <button className="menu-knap kun-mobil" aria-expanded={mobil} aria-label="Menu" onClick={() => setMobil(!mobil)}>
          {mobil ? "✕" : "☰"}
        </button>
      </header>
      {mobil && (
        <nav className="mobilmenu kun-mobil">
          <NavLink to="/" end>Dashboard</NavLink>
          {intern && cmsUrl && <a href={cmsUrl} target="_blank" rel="noopener">Til hjemmesiden (CMS) ↗</a>}
          {grupper.map((g) => g.til ? <NavLink key={g.id} to={g.til}>{g.navn}</NavLink> : (
            <div key={g.id} className="mobilgruppe"><div className="mobilgruppe-titel">{g.navn}</div>
              {g.synlige.map((p) => <NavLink key={p.til} to={p.til}>{p.navn}</NavLink>)}</div>
          ))}
          <div className="mobilgruppe"><div className="mobilgruppe-titel">{navn}</div>
            {personlig.map((p) => <NavLink key={p.til} to={p.til}>{p.navn}</NavLink>)}</div>
          {indst.length > 0 && <div className="mobilgruppe"><div className="mobilgruppe-titel">⚙ Indstillinger</div>
            {indst.map((p) => <NavLink key={p.til} to={p.til}>{p.navn}</NavLink>)}</div>}
          <button className="btn-link" onClick={() => supabase.auth.signOut()}>Log ud</button>
        </nav>
      )}
      <OpdateringsBjaelke />
      {intern && <TirsdagsBjaelke />}
      <main className="content">
        <Outlet />
      </main>
      <footer className="footer muted">Deskflow · version {__DESKFLOW_VERSION__}</footer>
    </div>
  );
}
