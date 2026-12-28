import { Link } from "react-router-dom";

const PUNKTER = [
  { til: "/indstillinger/udgaver", navn: "Publikationer og udgaver", tekst: "Udgivelsesdag, deadline, sideformat, udgaver og tillæg" },
  { til: "/indstillinger/priser", navn: "Priser", tekst: "mm-priser pr. placering, særpriser, priser for en udgave og prøv en pris" },
  { til: "/indstillinger/sider", navn: "Sider", tekst: "Sidenavne som Kommunesiden og Kirkesiden, og hvor i avisen de ligger" },
  { til: "/indstillinger/rabatter", navn: "Rabatter", tekst: "Rabataftaler, kvantumrabat og hvordan rabatter kombineres" },
  { til: "/indstillinger/lister", navn: "Valglister", tekst: "Brancher, anledninger og hvordan kunden kom til os" },
  { til: "/indstillinger/online-priser", navn: "Priser for online og SoMe", tekst: "Faste priser pr. bannerplacering, pr. opslag og pakker (valgfrit)" },
  { til: "/indstillinger/medier", navn: "Medier og onlineplaceringer", tekst: "Hjemmesider, SoMe-kanaler og bannerplaceringer med mål i pixel" },
  { til: "/indstillinger/mailtekster", navn: "Mailtekster", tekst: "Rykkere i tre toner og ordrebekræftelse" },
  { til: "/indstillinger/economic", navn: "e-conomic", tekst: "Varenumre, layout, betaling, nye kunder, fakturadato og gebyr" },
  { til: "/indstillinger/byline", navn: "Byline", tekst: "Avishovedet på side 1 og links til Plan og CMS" },
  { til: "/indstillinger/arbejdstid", navn: "Arbejdstid", tekst: "Hvornår \"fra avis til avis\" skærer (fx tirsdag kl. 14)" },
];

export default function IndstillingerMenu() {
  return (
    <>
      <h1>Indstillinger</h1>
      <p className="muted">Kun administratorer kan se og ændre indstillinger.</p>
      <div className="tiles">
        {PUNKTER.map((p) => (
          <Link key={p.til} to={p.til} className="tile">
            <span className="tile-title">{p.navn}</span>
            <span className="tile-text">{p.tekst}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
