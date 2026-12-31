// Topmenuen: grupper og punkter. Hver bruger ser kun det, han har adgang til.
import { AVIS_ROLLER, KUNDE_ROLLER, SALG_ROLLER, STUDIO_ROLLER, type Rolle } from "./me";

/** genvej: samme side findes også i en anden gruppe (gruppen markeres ikke som aktiv for den) */
export type MenuPunkt = { til: string; navn: string; roller: Rolle[]; genvej?: boolean };
export type MenuGruppe = { id: string; navn: string; til?: string; roller?: Rolle[]; punkter?: MenuPunkt[] };

export const MENU: MenuGruppe[] = [
  { id: "avisen", navn: "Avisen", til: "/avisen", roller: AVIS_ROLLER },
  { id: "byline", navn: "Byline", til: "/byline", roller: STUDIO_ROLLER },
  { id: "studio", navn: "Studio", til: "/studio", roller: STUDIO_ROLLER },
  { id: "salg", navn: "Salg", punkter: [
    { til: "/backbone/kunder", navn: "Kunder", roller: KUNDE_ROLLER },
    { til: "/backbone/salg", navn: "Salgstavle", roller: SALG_ROLLER },
    { til: "/backbone/sovende", navn: "Sovende kunder", roller: KUNDE_ROLLER },
    { til: "/backbone/prisaendring", navn: "Prisændring", roller: SALG_ROLLER },
    { til: "/backbone/aftaler", navn: "Aftaler", roller: KUNDE_ROLLER, genvej: true },
  ] },
  { id: "annoncer", navn: "Annoncer", punkter: [
    { til: "/backbone/aftaler", navn: "Aftaler", roller: KUNDE_ROLLER },
    { til: "/backbone/onlineannoncer", navn: "Onlineannoncer", roller: [...KUNDE_ROLLER, "ekstern_grafiker"] },
    { til: "/backbone/some-annoncer", navn: "SoMe-annoncer", roller: ["moderator", "administrator"] },
    { til: "/backbone/kunder", navn: "Kunder", roller: KUNDE_ROLLER, genvej: true },
  ] },
  { id: "oekonomi", navn: "Økonomi", punkter: [
    { til: "/backbone/omsaetning", navn: "Omsætning", roller: ["administrator", "chef", "saelger"] },
    { til: "/backbone/fakturering", navn: "Fakturering", roller: ["administrator"] },
    { til: "/arbejdstid/oversigt", navn: "Arbejdstid for alle", roller: ["chef", "loen"] },
  ] },
];
export const INDSTILLINGER_MENU: MenuPunkt[] = [
  { til: "/indstillinger", navn: "Indstillinger", roller: ["administrator"] },
  { til: "/administration", navn: "Administration", roller: ["administrator"] },
  { til: "/aktivitet", navn: "Aktivitetslog", roller: ["administrator"] },
  { til: "/hastighed", navn: "Hastighed", roller: ["administrator"] },
];
