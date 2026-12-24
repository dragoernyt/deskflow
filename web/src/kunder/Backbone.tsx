import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { AVIS_ROLLER, KUNDE_ROLLER, SALG_ROLLER, useMe } from "../me";
import Avisen from "../sider/Avisen";
import Kundeliste from "./Kundeliste";
import Kundekort from "./Kundekort";
import Salg from "./Salg";
import Aftaler from "../aftaler/Aftaler";
import Aftale from "../aftaler/Aftale";
import HurtigAnnonce from "../aftaler/HurtigAnnonce";

export default function Backbone() {
  const { har, loading } = useMe();
  if (loading) return <p className="muted">Indlæser …</p>;
  const kunder = har(...KUNDE_ROLLER);
  const salg = har(...SALG_ROLLER);
  const avis = har(...AVIS_ROLLER);

  return (
    <>
      <nav className="undermenu">
        <span className="undermenu-titel">Backbone</span>
        {kunder && <NavLink to="/backbone/kunder">Kunder</NavLink>}
        {kunder && <NavLink to="/backbone/aftaler">Aftaler</NavLink>}
        {salg && <NavLink to="/backbone/salg">Salg</NavLink>}
        {avis && <NavLink to="/backbone/avisen">Avisen</NavLink>}
      </nav>
      <Routes>
        <Route index element={kunder ? <Navigate to="kunder" replace /> : avis ? <Navigate to="avisen" replace /> : <KommerSnart />} />
        {avis && <Route path="avisen" element={<Avisen />} />}
        {kunder && <Route path="kunder" element={<Kundeliste />} />}
        {kunder && <Route path="kunder/:id" element={<Kundekort />} />}
        {salg && <Route path="salg" element={<Salg />} />}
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
