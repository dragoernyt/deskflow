import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import { AVIS_ROLLER, STUDIO_ROLLER, MeProvider, useMe, type Rolle } from "./me";
import Avisen from "./sider/Avisen";
import AvisPrint from "./sider/AvisPrint";
import Studio from "./studio/Studio";
import Byline from "./byline/Byline";
import BylineIndstillinger from "./byline/BylineIndstillinger";
import Arbejdstid from "./arbejdstid/Arbejdstid";
import ArbejdstidOversigt from "./arbejdstid/Oversigt";
import AvisSkaering from "./arbejdstid/AvisSkaering";
import MedierIndstillinger from "./online/MedierIndstillinger";
import EconomicIndstillinger from "./faktura/EconomicIndstillinger";
import OnlinePriser from "./online/OnlinePriser";
import { configOk, NY_KODE } from "./supabase";
import NyAdgangskode from "./pages/NyAdgangskode";
import { useState } from "react";
import Layout from "./Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Backbone from "./kunder/Backbone";
import MinProfil from "./pages/MinProfil";
import Administration from "./pages/Administration";
import Indstillinger from "./pages/Indstillinger";
import Hastighed from "./pages/Hastighed";
import Aktivitet from "./pages/Aktivitet";
import Mailtekster from "./pages/Mailtekster";
import Valglister from "./pages/Valglister";
import Rabatter from "./pages/Rabatter";
import IndstillingerMenu from "./pages/IndstillingerMenu";
import Priser from "./pages/Priser";
import Sider from "./pages/Sider";
import type { ReactNode } from "react";

function Kraever({ roller, children }: { roller: Rolle[]; children: ReactNode }) {
  const { har, loading } = useMe();
  if (loading) return <p className="muted">Indlæser …</p>;
  return har(...roller) ? <>{children}</> : <Navigate to="/" replace />;
}

export default function App() {
  const { session, loading } = useAuth();
  const [nyKode, setNyKode] = useState(() => { try { return sessionStorage.getItem(NY_KODE); } catch { return null; } });

  if (!configOk) {
    return (
      <div className="center-page">
        <div className="card">
          <h1>Opsætning mangler</h1>
          <p>Siden er bygget uden forbindelse til databasen. Tjek miljøfilen på serveren.</p>
        </div>
      </div>
    );
  }
  if (loading) return <div className="center-page muted">Indlæser …</div>;
  if (!session) return <Login />;
  if (nyKode) return <NyAdgangskode type={nyKode} onFaerdig={() => { try { sessionStorage.removeItem(NY_KODE); } catch { /* ok */ } setNyKode(null); }} />;

  return (
    <MeProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="backbone/*" element={<Backbone />} />
          <Route path="avisen" element={<Kraever roller={AVIS_ROLLER}><Avisen /></Kraever>} />
          <Route path="avisen/print" element={<Kraever roller={AVIS_ROLLER}><AvisPrint /></Kraever>} />
          <Route path="byline" element={<Kraever roller={STUDIO_ROLLER}><Byline /></Kraever>} />
          <Route path="hastighed" element={<Kraever roller={["administrator"]}><Hastighed /></Kraever>} />
          <Route path="indstillinger/byline" element={<Kraever roller={["administrator"]}><BylineIndstillinger /></Kraever>} />
          <Route path="studio" element={<Kraever roller={STUDIO_ROLLER}><Studio /></Kraever>} />
          <Route path="arbejdstid" element={<Arbejdstid />} />
          <Route path="arbejdstid/oversigt" element={<Kraever roller={["chef", "loen"]}><ArbejdstidOversigt /></Kraever>} />
          <Route path="indstillinger/online-priser" element={<Kraever roller={["administrator"]}><OnlinePriser /></Kraever>} />
          <Route path="indstillinger/economic" element={<Kraever roller={["administrator"]}><EconomicIndstillinger /></Kraever>} />
          <Route path="indstillinger/medier" element={<Kraever roller={["administrator"]}><MedierIndstillinger /></Kraever>} />
          <Route path="indstillinger/arbejdstid" element={<Kraever roller={["administrator"]}><AvisSkaering /></Kraever>} />
          <Route path="profil" element={<MinProfil />} />
          <Route path="administration" element={<Kraever roller={["administrator"]}><Administration /></Kraever>} />
          <Route path="indstillinger" element={<Kraever roller={["administrator"]}><IndstillingerMenu /></Kraever>} />
          <Route path="indstillinger/udgaver" element={<Kraever roller={["administrator"]}><Indstillinger /></Kraever>} />
          <Route path="indstillinger/priser" element={<Kraever roller={["administrator"]}><Priser /></Kraever>} />
          <Route path="indstillinger/sider" element={<Kraever roller={["administrator"]}><Sider /></Kraever>} />
          <Route path="indstillinger/rabatter" element={<Kraever roller={["administrator"]}><Rabatter /></Kraever>} />
          <Route path="indstillinger/lister" element={<Kraever roller={["administrator"]}><Valglister /></Kraever>} />
          <Route path="indstillinger/mailtekster" element={<Kraever roller={["administrator"]}><Mailtekster /></Kraever>} />
          <Route path="aktivitet" element={<Kraever roller={["administrator"]}><Aktivitet /></Kraever>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </MeProvider>
  );
}
