import { Link } from "react-router-dom";
import { displayName, useAuth } from "../auth";
import { studioUrl } from "../supabase";

export default function Dashboard() {
  const { session } = useAuth();
  const first = session ? displayName(session).split(" ")[0] : "";
  return (
    <>
      <h1>Hej {first}</h1>
      <p className="muted">Vælg, hvad du vil arbejde med.</p>
      <div className="tiles">
        <a className="tile" href={studioUrl}>
          <span className="tile-title">Studio</span>
          <span className="tile-text">Billeder: konvertering og upload</span>
        </a>
        <Link className="tile" to="/backbone">
          <span className="tile-title">Backbone</span>
          <span className="tile-text">Annoncer og kunder</span>
        </Link>
      </div>
    </>
  );
}
