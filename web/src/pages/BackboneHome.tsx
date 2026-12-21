import { Link } from "react-router-dom";

export default function BackboneHome() {
  return (
    <>
      <p><Link to="/">← Dashboard</Link></p>
      <h1>Backbone</h1>
      <p className="muted">Kommer snart. Annoncer og kunder bygges her trin for trin.</p>
    </>
  );
}
