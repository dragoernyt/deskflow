import { Link } from "react-router-dom";
import { KUNDE_ROLLER, erIntern, useMe } from "../me";
import { studioUrl } from "../supabase";
import Flagboks from "./Flagboks";
import ManglerBoks from "../arbejdstid/ManglerBoks";
import SomeFlag from "../online/SomeFlag";
import VarslingsFlag from "../prisaendring/VarslingsFlag";
import SovendeFlag from "../sovende/SovendeFlag";

export default function Dashboard() {
  const { profil, roller, loading, error, har } = useMe();
  if (loading) return <p className="muted">Indlæser …</p>;
  const first = (profil?.fulde_navn || profil?.email || "").split(" ")[0];
  const intern = erIntern(roller);

  return (
    <>
      <h1>Hej {first}</h1>
      {error && <p className="error">{error}</p>}
      {profil && !profil.aktiv && (
        <p className="notice">Din bruger er slået fra. Kontakt en administrator.</p>
      )}
      {profil?.aktiv && roller.length === 0 && (
        <p className="notice">Du har endnu ikke fået en rolle i Deskflow. Kontakt en administrator.</p>
      )}
      {roller.length > 0 && (
        <>
          <p className="muted">Vælg, hvad du vil arbejde med.</p>
          <div className="tiles">
            {intern && (
              <a className="tile" href={studioUrl}>
                <span className="tile-title">Studio</span>
                <span className="tile-text">Billeder: konvertering og upload</span>
              </a>
            )}
            <Link className="tile" to="/backbone">
              <span className="tile-title">Backbone</span>
              <span className="tile-text">{har(...KUNDE_ROLLER) ? "Annoncer og kunder" : roller.includes("ekstern_grafiker") ? "Onlineannoncer" : roller.includes("moderator") ? "SoMe-annoncer" : "Annoncer"}</span>
            </Link>
          </div>
          <ManglerBoks />
          {har("moderator", "administrator") && <SomeFlag link />}
          {har("administrator", "saelger", "redaktor") && <VarslingsFlag />}
          {har(...KUNDE_ROLLER) && <SovendeFlag />}
          {har(...KUNDE_ROLLER) && <Flagboks />}
        </>
      )}
    </>
  );
}
