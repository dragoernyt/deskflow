// Studio: billeder til SharePoint (original + webversion med metadata) og loggen over uploads.
import { useEffect, useRef, useState, type DragEvent } from "react";
import { useMe } from "../me";
import { studio } from "./studioApi";
import StudioLog from "./StudioLog";

type Status = "venter" | "sender" | "faerdig" | "fejl";
type Billede = { id: number; fil: File; url: string; status: Status; fejl?: string; mappe?: string; nr?: number; forsoegt: boolean };
const FELTER = ["titel", "initialer", "noegleord", "person", "sted", "copyright"] as const;
type Felt = (typeof FELTER)[number];
const SIDSTE = "deskflow-studio-sidste";
const ACCEPT = "image/*,.nef,.cr2,.cr3,.arw,.dng,.raf,.orf,.rw2,.heic,.heif";

export default function Studio() {
  const { profil } = useMe();
  const [fane, setFane] = useState<"studio" | "log">("studio");
  return (
    <>
      <h1>Studio</h1>
      <nav className="faner" role="tablist">
        <button role="tab" aria-selected={fane === "studio"} className={`fane-knap ${fane === "studio" ? "active" : ""}`} onClick={() => setFane("studio")}>Studio</button>
        <button role="tab" aria-selected={fane === "log"} className={`fane-knap ${fane === "log" ? "active" : ""}`} onClick={() => setFane("log")}>Log</button>
      </nav>
      {/* Studio-fanen skjules kun, så billederne ikke forsvinder, når man kigger i loggen */}
      <div hidden={fane !== "studio"}>{profil && <StudioUpload standardInit={profil.initialer} standardCopyright={profil.fulde_navn} />}</div>
      {fane === "log" && <StudioLog />}
    </>
  );
}

function StudioUpload({ standardInit, standardCopyright }: { standardInit: string; standardCopyright: string }) {
  const [felter, setFelter] = useState<Record<Felt, string>>(() => {
    let sidste: Partial<Record<Felt, string>> = {};
    try { sidste = JSON.parse(localStorage.getItem(SIDSTE) || "{}"); } catch { /* tom */ }
    return { titel: sidste.titel ?? "", noegleord: sidste.noegleord ?? "", person: sidste.person ?? "", sted: sidste.sted ?? "",
      initialer: standardInit, copyright: standardCopyright };
  });
  const [billeder, setBilleder] = useState<Billede[]>([]);
  const [aktiv, setAktiv] = useState<number | null>(null);
  const [visFejl, setVisFejl] = useState<string | null>(null);
  const [sender, setSender] = useState(false);
  const [sp, setSp] = useState<boolean | null>(null);
  const [dialog, setDialog] = useState<null | "ingen-forbindelse" | "serie">(null);
  const [traekOver, setTraekOver] = useState(false);
  const [kanIkkeVise, setKanIkkeVise] = useState(false);
  const filvalg = useRef<HTMLInputElement>(null);
  const naesteId = useRef(1);
  const parti = useRef<string>("");
  const svar = useRef<(v: boolean) => void>(() => {});

  const ret = (f: Felt, v: string) => setFelter((x) => ({ ...x, [f]: v }));
  const opdater = (id: number, d: Partial<Billede>) => setBilleder((l) => l.map((b) => (b.id === id ? { ...b, ...d } : b)));

  async function tjekSharePoint() {
    try { const r = await studio<{ connected: boolean }>("/api/sharepoint/health"); setSp(r.connected); return r.connected; }
    catch { setSp(false); return false; }
  }
  useEffect(() => {
    tjekSharePoint();
    const t = setInterval(tjekSharePoint, 60000);
    return () => clearInterval(t);
  }, []);

  // Advarsel, hvis man lukker siden med billeder, der ikke er sendt
  const ventende = billeder.some((b) => b.status === "venter");
  useEffect(() => {
    if (!ventende) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [ventende]);

  function tilfoej(filer: FileList | null) {
    if (!filer?.length) return;
    const nye = Array.from(filer).map((fil) => ({ id: naesteId.current++, fil, url: URL.createObjectURL(fil), status: "venter" as Status, forsoegt: false }));
    setBilleder((l) => [...l, ...nye]);
    if (aktiv === null) { setAktiv(nye[0].id); setKanIkkeVise(false); }
  }
  function fjern(id: number) {
    setBilleder((l) => {
      const rest = l.filter((b) => b.id !== id || b.status === "sender");
      if (aktiv === id) setAktiv(rest[0]?.id ?? null);
      return rest;
    });
  }
  function rydListen() {
    if (billeder.some((b) => b.status === "sender")) return;
    billeder.forEach((b) => URL.revokeObjectURL(b.url));
    setBilleder([]); setAktiv(null);
  }
  const rydSerie = () => setFelter((x) => ({ ...x, titel: "", noegleord: "", person: "", sted: "" }));

  async function sendEt(b: Billede) {
    opdater(b.id, { status: "sender", fejl: undefined });
    const fd = new FormData();
    fd.append("title", felter.titel.trim()); fd.append("initials", felter.initialer.trim());
    fd.append("keywords", felter.noegleord.trim()); fd.append("person", felter.person.trim());
    fd.append("location", felter.sted.trim()); fd.append("copyright_notice", felter.copyright.trim());
    fd.append("batch_time", parti.current); fd.append("index", String(b.nr));
    fd.append("retry", b.forsoegt ? "true" : "false"); fd.append("file", b.fil);
    try {
      const r = await studio<{ mappe: string }>("/api/upload-to-sharepoint", { form: fd });
      opdater(b.id, { status: "faerdig", mappe: r.mappe, forsoegt: true });
      return true;
    } catch (e) {
      opdater(b.id, { status: "fejl", fejl: (e as Error).message, forsoegt: true });
      return false;
    }
  }

  async function send() {
    setVisFejl(null);
    const liste = billeder.filter((b) => b.status === "venter");
    if (!liste.length) { setVisFejl("Vælg mindst ét billede, der ikke allerede er sendt."); return; }
    if (!felter.titel.trim() || !felter.initialer.trim()) { setVisFejl("Udfyld både titel og initialer."); return; }
    if (!(await tjekSharePoint())) {
      const videre = await new Promise<boolean>((res) => { svar.current = res; setDialog("ingen-forbindelse"); });
      setDialog(null);
      if (!videre) return;
    }
    parti.current = new Date().toISOString();
    const nummereret = liste.map((b, i) => ({ ...b, nr: i + 1 }));
    setBilleder((l) => l.map((b) => nummereret.find((n) => n.id === b.id) ?? b));
    setSender(true);
    let alleOk = true;
    for (const b of nummereret) alleOk = (await sendEt(b)) && alleOk;
    setSender(false);
    if (alleOk) {
      try { localStorage.setItem(SIDSTE, JSON.stringify({ titel: felter.titel.trim(), noegleord: felter.noegleord.trim(), person: felter.person.trim(), sted: felter.sted.trim() })); } catch { /* ok */ }
      setDialog("serie");
    }
  }

  async function aabnSharePoint() {
    const vindue = window.open("about:blank", "_blank");
    try {
      const r = await studio<{ webUrl: string }>("/api/sharepoint/site-url");
      if (vindue) vindue.location.href = r.webUrl; else window.open(r.webUrl, "_blank");
    } catch (e) { vindue?.close(); setVisFejl((e as Error).message); }
  }

  const drop = (e: DragEvent) => { e.preventDefault(); setTraekOver(false); tilfoej(e.dataTransfer.files); };
  const vist = billeder.find((b) => b.id === aktiv);
  const sendt = billeder.length > 0 && billeder.every((b) => b.status === "faerdig");
  const navne: Record<Felt, [string, string]> = {
    titel: ["Titel", "fx Julekoncert"], initialer: ["Initialer", "fx TM"], noegleord: ["Nøgleord", "fx havnefest, musik"],
    person: ["Person", "fx Jens Hansen"], sted: ["Sted", "fx Dragør Havn"], copyright: ["Copyright", "fx Thomas Mose"],
  };

  return (
    <>
      <div className="studio-bjaelke">
        <button type="button" className={`sp-status ${sp === null ? "" : sp ? "ok" : "fejl"}`} onClick={aabnSharePoint}
          title={sp ? "Forbindelsen til SharePoint virker. Klik for at åbne mappen." : "Ingen forbindelse til SharePoint lige nu. Klik for at åbne mappen."}>
          <span className="sp-prik" aria-hidden /> SharePoint{sp === false ? ": ingen forbindelse" : ""}
        </button>
        <div className="spacer" />
        <button type="button" className="btn-link" onClick={rydListen} disabled={sender}>Ryd listen</button>
        <button type="button" className="btn btn-inline" onClick={send} disabled={sender}>{sender ? "Sender til SharePoint …" : "Send til SharePoint"}</button>
      </div>

      <div className="panel">
        <div className="form-gitter studio-felter">
          {FELTER.map((f) => (
            <label key={f}>{navne[f][0]}
              <input value={felter[f]} placeholder={navne[f][1]} onChange={(e) => ret(f, e.target.value)} data-felt={f} />
            </label>
          ))}
        </div>
        <button type="button" className="btn-link" onClick={rydSerie}>Ryd titel, nøgleord, person og sted</button>
        {visFejl && <p className="error" role="alert">{visFejl}</p>}
        {sendt && !sender && <p className="ok-boks">✓ Alle billeder er sendt til SharePoint</p>}
      </div>

      <div className={`panel studio-drop ${traekOver ? "over" : ""} ${vist ? "har-billede" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setTraekOver(true); }} onDragLeave={() => setTraekOver(false)} onDrop={drop}
        onClick={() => { if (!vist) filvalg.current?.click(); }}>
        <input ref={filvalg} type="file" multiple accept={ACCEPT} hidden data-testid="studio-filer"
          onChange={(e) => { tilfoej(e.target.files); e.target.value = ""; }} />
        {!vist && (
          <div className="studio-prompt">
            <div className="studio-ikon" aria-hidden>📷</div>
            <strong>Træk billeder hertil</strong>
            <span className="muted">eller klik for at vælge filer</span>
          </div>
        )}
        {vist && !kanIkkeVise && <img src={vist.url} alt={vist.fil.name} onError={() => setKanIkkeVise(true)} />}
        {vist && kanIkkeVise && (
          <div className="studio-prompt"><div className="studio-ikon" aria-hidden>📷</div><span className="muted">Kan ikke vise en forhåndsvisning af denne filtype</span></div>
        )}
        {vist && <button type="button" className="btn-link studio-flere" onClick={(e) => { e.stopPropagation(); filvalg.current?.click(); }}>+ Tilføj flere billeder</button>}
      </div>

      <div className="panel">
        <div className="row"><h2 style={{ margin: 0 }}>Billeder</h2><span className="maerke">{billeder.length === 1 ? "1 billede" : `${billeder.length} billeder`}</span></div>
        {billeder.length === 0
          ? <p className="muted">Ingen billeder endnu. Træk filer ind ovenfor.</p>
          : (
            <div className="studio-gitter">
              {billeder.map((b) => (
                <div key={b.id} className={`studio-kort ${b.id === aktiv ? "aktiv" : ""}`} data-status={b.status} title={b.mappe ? `Mappe: ${b.mappe}` : b.fil.name}
                  onClick={() => { setAktiv(b.id); setKanIkkeVise(false); }}>
                  {b.status !== "sender" && b.status !== "faerdig" && !sender && (
                    <button type="button" className="studio-fjern" aria-label={`Fjern ${b.fil.name}`} onClick={(e) => { e.stopPropagation(); fjern(b.id); }}>×</button>
                  )}
                  <div className="studio-thumb"><img src={b.url} alt="" onError={(e) => { (e.target as HTMLImageElement).style.visibility = "hidden"; }} /></div>
                  <div className="studio-filnavn">{b.fil.name}</div>
                  <div className={`studio-status ${b.status}`}>
                    {b.status === "venter" ? "Venter" : b.status === "sender" ? "Sender …" : b.status === "faerdig" ? "Færdig" : `Fejl: ${b.fejl}`}
                  </div>
                  {b.status === "fejl" && !sender && (
                    <button type="button" className="btn-lille" onClick={(e) => { e.stopPropagation(); sendEt(b); }}>Prøv igen</button>
                  )}
                </div>
              ))}
            </div>
          )}
      </div>

      {dialog === "ingen-forbindelse" && (
        <div className="dialog-baggrund">
          <div className="dialog" role="dialog" aria-label="Ingen forbindelse til SharePoint">
            <h2>Ingen forbindelse til SharePoint</h2>
            <p>Serveren kan lige nu ikke få forbindelse til SharePoint. Hvis du sender nu, vil billederne sandsynligvis fejle.</p>
            <div className="row">
              <button type="button" className="btn btn-inline" onClick={() => svar.current(true)}>Prøv alligevel</button>
              <button type="button" className="btn-link" onClick={() => svar.current(false)}>Annullér</button>
            </div>
          </div>
        </div>
      )}
      {dialog === "serie" && (
        <div className="dialog-baggrund">
          <div className="dialog" role="dialog" aria-label="Ny serie?">
            <h2>Ny serie?</h2>
            <p>Fortsæt i samme serie, så titel, nøgleord, person, sted og billederne bliver stående. Eller start en ny serie, så de ryddes, og initialer og copyright sættes tilbage til dine egne.</p>
            <div className="row">
              <button type="button" className="btn btn-inline" onClick={() => setDialog(null)}>Fortsæt samme serie</button>
              <button type="button" className="btn-link" onClick={() => {
                rydSerie(); rydListen(); setFelter((x) => ({ ...x, titel: "", noegleord: "", person: "", sted: "", initialer: standardInit, copyright: standardCopyright }));
                setDialog(null);
              }}>Ny serie</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
