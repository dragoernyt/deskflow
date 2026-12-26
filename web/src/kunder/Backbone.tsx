import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { AVIS_ROLLER, KUNDE_ROLLER, SALG_ROLLER, useMe } from "../me";
import Avisen from "../sider/Avisen";
import Kundeliste from "./Kundeliste";
import Kundekort from "./Kundekort";
import Salg from "./Salg";
import Aftaler from "../aftaler/Aftaler";
import Aftale from "../aftaler/Aftale";
import HurtigAnnonce from "../aftaler/HurtigAnnonce";
import Grafikerliste from "../online/Grafikerliste";
import Rettighedsskema from "../online/Rettighedsskema";
import Fakturering from "../faktura/Fakturering";
import Omsaetning from "../omsaetning/Omsaetning";
import Prisaendring from "../prisaendring/Prisaendring";
import Sovende from "../sovende/Sovende";

export default function Backbone() {
  const { har, loading } = useMe();
  if (loading) return <p className="muted">Indlæser …</p>;
  const kunder = har(...KUNDE_ROLLER);
  const salg = har(...SALG_ROLLER);
  const avis = har(...AVIS_ROLLER);
  const grafiker = har(...KUNDE_ROLLER, "ekstern_grafiker");
  const moderator = har("moderator", "administrator");
  const admin = har("administrator");
  const omsaetning = har("administrator", "chef", "saelger");

  return (
    <>
      <nav className="undermenu">
        <span className="undermenu-titel">Backbone</span>
        {kunder && <NavLink to="/backbone/kunder">Kunder</NavLink>}
        {kunder && <NavLink to="/backbone/aftaler">Aftaler</NavLink>}
        {salg && <NavLink to="/backbone/salg">Salg</NavLink>}
        {kunder && <NavLink to="/backbone/sovende">Sovende</NavLink>}
        {avis && <NavLink to="/backbone/avisen">Avisen</NavLink>}
        {grafiker && <NavLink to="/backbone/onlineannoncer">Onlineannoncer</NavLink>}
        {moderator && <NavLink to="/backbone/some-annoncer">SoMe-annoncer</NavLink>}
        {omsaetning && <NavLink to="/backbone/omsaetning">Omsætning</NavLink>}
        {salg && <NavLink to="/backbone/prisaendring">Prisændring</NavLink>}
        {admin && <NavLink to="/backbone/fakturering">Fakturering</NavLink>}
      </nav>
      <Routes>
        <Route index element={kunder ? <Navigate to="kunder" replace /> : moderator ? <Navigate to="some-annoncer" replace /> : grafiker ? <Navigate to="onlineannoncer" replace /> : avis ? <Navigate to="avisen" replace /> : <KommerSnart />} />
        {grafiker && <Route path="onlineannoncer" element={<Grafikerliste />} />}
        {moderator && <Route path="some-annoncer" element={<Rettighedsskema />} />}
        <Route path="grafikerliste" element={<Navigate to="/backbone/onlineannoncer" replace />} />
        <Route path="rettighedsskema" element={<Navigate to="/backbone/some-annoncer" replace />} />
        {admin && <Route path="fakturering" element={<Fakturering />} />}
        {omsaetning && <Route path="omsaetning" element={<Omsaetning />} />}
        {salg && <Route path="prisaendring" element={<Prisaendring />} />}
        {avis && <Route path="avisen" element={<Avisen />} />}
        {kunder && <Route path="kunder" element={<Kundeliste />} />}
        {kunder && <Route path="kunder/:id" element={<Kundekort />} />}
        {salg && <Route path="salg" element={<Salg />} />}
        {kunder && <Route path="sovende" element={<Sovende />} />}
        {kunder && <Route path="aftaler" element={<Aftaler />} />}
        {kunder && <Route path="aftaler/:id" element={<Aftale />} />}
        {salg && <Route path="hurtig" element={<HurtigAnnonce />} />}
        <Route path="*" element={<Navigate to="/backbone" replace />} />
      </Routes>
    </>
  );
}

function KommerSnart() {
  return <p className="muted">Her kommer din del af Backbone, fx rettighedsskemaet eller grafikerlisten. Den bygges i et senere trin.</p>;
}
