import { useEffect } from "react";
import { useBlocker } from "react-router-dom";

/** Advarer, hvis man forlader siden (eller lukker fanen) med ugemte ændringer. */
export function useAdvarVedUgemt(ugemt: boolean) {
  // Et sideskift lige efter Gem (fx fra /ny til den nye aftale) sendes med state { gemt: true } og advares aldrig
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    ugemt && currentLocation.pathname !== nextLocation.pathname && !(nextLocation.state as { gemt?: boolean } | null)?.gemt);

  useEffect(() => {
    if (blocker.state === "blocked") {
      if (window.confirm("Du har ændringer, der ikke er gemt. Vil du forlade siden og kassere dem?")) blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);

  useEffect(() => {
    if (!ugemt) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [ugemt]);
}

type Props = {
  antal: number;
  gemmer: boolean;
  besked: string | null;
  fejl: boolean;
  onGem: () => void;
  onFortryd: () => void;
};

/** Fast bjælke i bunden: "3 ændringer ikke gemt  [Fortryd] [Gem ændringer]" */
export default function GemBar({ antal, gemmer, besked, fejl, onGem, onFortryd }: Props) {
  useAdvarVedUgemt(antal > 0);
  if (antal === 0 && !besked) return null;
  return (
    <div className={`gembar ${antal > 0 ? "aktiv" : ""}`} role="status">
      <span className={fejl ? "error" : ""}>
        {antal > 0 ? `${antal} ${antal === 1 ? "ændring" : "ændringer"} ikke gemt` : besked}
        {antal > 0 && besked && fejl && <> · {besked}</>}
      </span>
      {antal > 0 && (
        <>
          <button className="btn-link" onClick={onFortryd} disabled={gemmer}>Fortryd</button>
          <button className="btn btn-inline" onClick={onGem} disabled={gemmer}>
            {gemmer ? "Gemmer …" : "Gem ændringer"}
          </button>
        </>
      )}
    </div>
  );
}
