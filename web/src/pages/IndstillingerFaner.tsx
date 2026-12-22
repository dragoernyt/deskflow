import { NavLink } from "react-router-dom";

export default function IndstillingerFaner() {
  return (
    <nav className="faner">
      <NavLink to="/indstillinger" end>Publikationer og udgaver</NavLink>
      <NavLink to="/indstillinger/rabatter">Rabatter</NavLink>
      <NavLink to="/indstillinger/lister">Valglister</NavLink>
    </nav>
  );
}
