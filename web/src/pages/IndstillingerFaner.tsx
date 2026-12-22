import { Link } from "react-router-dom";

/** Tilbage-link øverst på hver indstillingsside */
export default function IndstillingerFaner() {
  return <p className="tilbage"><Link to="/indstillinger">← Indstillinger</Link></p>;
}
