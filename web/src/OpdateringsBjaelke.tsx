import { useEffect, useState } from "react";

/**
 * Tjekker jævnligt, om der er lagt en ny version ud på serveren (version.json).
 * Hvis ja, vises en bjælke. Siden genindlæses først, når man trykker, så man ikke mister noget, man er ved at skrive.
 */
export default function OpdateringsBjaelke() {
  const [ny, setNy] = useState(false);

  useEffect(() => {
    const denne = __DESKFLOW_VERSION__;
    if (denne === "lokal") return;
    let aktiv = true;
    const tjek = async () => {
      try {
        const r = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return;
        const { version } = await r.json();
        if (aktiv && version && version !== denne) setNy(true);
      } catch { /* ingen forbindelse lige nu – prøv igen senere */ }
    };
    tjek();
    const timer = setInterval(tjek, 5 * 60 * 1000);
    const synlig = () => { if (document.visibilityState === "visible") tjek(); };
    document.addEventListener("visibilitychange", synlig);
    window.addEventListener("focus", tjek);
    return () => { aktiv = false; clearInterval(timer); document.removeEventListener("visibilitychange", synlig); window.removeEventListener("focus", tjek); };
  }, []);

  if (!ny) return null;
  return (
    <button className="opdatering" onClick={() => window.location.reload()}>
      Ny version af Deskflow er klar – <strong>tryk for at opdatere</strong>
    </button>
  );
}
