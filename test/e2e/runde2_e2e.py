# Ende-til-ende-test af runde 2: Uge/År/Liste, ugeovaler, kolonner, flag/noter, rabatforslag, kundeboks, filtre.
# Kør efter test/e2e/nulstil.sh.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"

# ── Testdata: to aftaler med annoncer i de kommende udgaver
sql("insert into priser (placering_id, mm_pris) select id, v from (values ('Fri placering', 4.50), ('Højreside', 5.50), ('Forside', 9.00)) t(n, v) join placeringer p on p.navn = t.n")
PUB = sql("select id from publikationer where navn='Dragør Nyt'")
FRI = sql("select id from placeringer where navn='Fri placering'")
FORSIDE = sql("select id from placeringer where navn='Forside'")
UDG = sql("select string_agg(id::text, ',' order by udgivelsesdato) from (select id, udgivelsesdato from udgaver where udgivelsesdato > current_date and not aflyst order by udgivelsesdato limit 10) x").split(",")
FOERSTE = sql(f"select udgivelsesdato from udgaver where id='{UDG[0]}'")
UGE1 = int(sql(f"select extract(week from date '{FOERSTE}')"))
def aftale(kundenr, titel, type_, pl, n, spalter, h):
    aid = sql(f"""insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id)
      select id, '{PUB}', '{titel}', '{type_}', '{FOERSTE}', {spalter}, {h}, '{pl}' from kunder where kundenummer={kundenr} returning id""").splitlines()[0]
    for i, u in enumerate(UDG[:n]):
        sql(f"insert into indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id) values ('{aid}', '{u}', {i+1}, {spalter}, {h}, '{pl}')")
    return aid
A = aftale(10002, "Brød hver uge", "loebende", FRI, 10, 2, 100)
B = aftale(10001, "Forårskampagne", "kampagne", FORSIDE, 3, 4, 120)
C = aftale(10003, "Bilsalg", "kampagne", FRI, 6, 3, 80)
sql(f"update aftaler set til_dato = (select udgivelsesdato from udgaver where id='{UDG[5]}') where id='{C}'")
ORDRE_A = sql(f"select ordrenummer from aftaler where id='{A}'")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page()
    svar = {"accept": True}; dialoger = []
    def dlg(d):
        dialoger.append(d.message); d.accept() if svar["accept"] else d.dismiss()
    pg.on("dialog", dlg)

    # ── Uge
    pg.goto(f"{U}/backbone/aftaler"); pg.wait_for_timeout(1800)
    tjek(pg.locator("button[role=tab][aria-selected=true]").inner_text() == "Uge", "Aftaler åbner på Uge")
    tjek(pg.locator(".uge-titel .uge").inner_text().strip().startswith(f"{int(UGE1):02d}"), f"Ugebjælken viser næste udgaves uge ({UGE1})")
    tjek(pg.locator("tbody tr").count() == 3, "Næste uge: 3 annoncer (alle sælgeres)")
    tjek("Højreside" not in pg.text_content("thead") and "Størrelse" in pg.text_content("thead") and "Side" in pg.text_content("thead"), "Størrelse og side er med som standard")
    tjek("kr." in pg.inner_text("tbody"), "Pris vises for salg")
    pg.screenshot(path="/tmp/shots/r1-uge.png")
    pg.click("button[aria-label='Næste uge']"); pg.wait_for_timeout(1000)
    pg.click("button[aria-label='Næste uge']"); pg.wait_for_timeout(1000)
    pg.click("button[aria-label='Næste uge']"); pg.wait_for_timeout(1000)
    tjek(pg.locator("tbody tr").count() == 2, "Tre uger frem: kampagnen på forsiden er slut (2 annoncer)")
    pg.click("text=Næste udgave"); pg.wait_for_timeout(1000)
    tjek(pg.locator(".uge-titel .uge").inner_text().strip().startswith(f"{int(UGE1):02d}"), "Næste udgave springer tilbage")
    pg.check("text=Kun mine kunder"); pg.wait_for_timeout(300)
    tjek(pg.locator("tbody tr").count() == 2, "Kun mine kunder: Thomas' 2 annoncer")
    pg.uncheck("text=Kun mine kunder"); pg.wait_for_timeout(300)
    # Hover på ugeoval giver datoen
    pg.hover(".uge-titel .uge"); tjek(pg.locator(".uge-titel .uge").get_attribute("data-dato") not in (None, "") and pg.locator(".uge-titel .uge").get_attribute("title") is None, "Ugeovalen har dato ved hover (kun én hjælpetekst)")

    # ── Kolonner og sortering huskes
    pg.click("text=Kolonner ▾"); pg.wait_for_timeout(200)
    pg.check(".kolonnevalg-boks label:has-text('Telefon') input"); pg.wait_for_timeout(1200)
    pg.keyboard.press("Escape")
    pg.click("th:has-text('Kunde')"); pg.wait_for_timeout(800)
    foerste_op = pg.locator("tbody tr").first.inner_text()
    pg.click("th:has-text('Kunde')"); pg.wait_for_timeout(800)
    foerste_ned = pg.locator("tbody tr").first.inner_text()
    tjek("Store Magleby" in foerste_op and "Bageriet" in foerste_ned, "Sortering på kunde ned og op")
    pg.reload(); pg.wait_for_timeout(1800)
    tjek("Telefon" in pg.text_content("thead"), "Valgt kolonne er husket efter genindlæsning")
    tjek("Bageriet" in pg.locator("tbody tr").first.inner_text() and "▲" in pg.text_content("thead"), "Sortering er husket")
    tjek("aftaler.uge" in sql(f"select visninger::text from profiler where id='{THOMAS}'"), "Visningen er gemt på brugeren")

    # ── Flag og note fra listen
    raekke = pg.locator("tbody tr", has_text="Bageriet").first
    raekke.locator("button.noteikon.flag").click(); pg.wait_for_timeout(400)
    tjek(pg.locator(".dialog").count() == 1, "Flag-vinduet åbner")
    pg.fill(".dialog input[aria-label=Overskrift]", "Mangler logo")
    pg.fill(".dialog textarea[aria-label=Tekst]", "Ring til Bente\nHun sender det mandag")
    pg.click(".dialog button:has-text('Sæt flag')"); pg.wait_for_timeout(800)
    tjek(sql(f"select count(*) from aftale_noter where aftale_id='{A}' and type='flag' and not loest") == "1", "Flag gemt")
    tjek(sql(f"select count(*) from kunde_journal j join kunder k on k.id=j.kunde_id where k.kundenummer=10002 and j.tekst like '⚑%Mangler logo%'") == "1", "Flaget står i kundens journal")
    pg.click(".dialog label:has-text('Note') input"); pg.fill(".dialog input[aria-label=Overskrift]", "Vil gerne have farver")
    pg.click(".dialog button:has-text('Gem note')"); pg.wait_for_timeout(800)
    tjek(pg.locator(".dialog .journal li").count() == 2, "Historikken viser flag og note")
    pg.screenshot(path="/tmp/shots/r2-flag.png")
    pg.click(".dialog button[aria-label=Luk]"); pg.wait_for_timeout(300)
    ikon = pg.locator("tbody tr", has_text="Bageriet").first.locator("button.noteikon.flag")
    tjek("aktiv" in ikon.get_attribute("class"), "Flag-ikonet er rødt")
    ikon.hover(); pg.wait_for_timeout(200)
    tjek(ikon.locator(".noteboble").is_visible() and "Mangler logo" in ikon.locator(".noteboble").inner_text() and "Ring til Bente" in ikon.locator(".noteboble").inner_text(), "Hover viser overskrift og linjer")
    pg.screenshot(path="/tmp/shots/r3-hover.png")
    ikon.click(); pg.wait_for_timeout(400)
    pg.locator(".dialog li.flag-aaben input[type=checkbox]").click(); pg.wait_for_timeout(800)
    tjek(sql(f"select loest and loest_af is not null from aftale_noter where aftale_id='{A}' and type='flag'") == "t", "Flag markeret som løst")
    pg.click(".dialog button[aria-label=Luk]")

    # ── År
    pg.click("button[role=tab]:has-text('År')"); pg.wait_for_timeout(1500)
    tjek(pg.locator(".aartavle tbody tr").count() == 3, "Årstavlen har en række pr. aftale")
    tjek(pg.locator(".aartavle tbody tr", has_text="Bageriet").locator("i.prik").count() == 10, "Løbende aftale: 10 prikker")
    tjek(pg.locator(".aartavle thead th").count() >= 53, "Uge 1–52 som kolonner")
    pg.screenshot(path="/tmp/shots/r4-aar.png")
    pg.locator(".aartavle tbody tr", has_text="Forårskampagne").click(); pg.wait_for_timeout(1500)
    tjek("/backbone/aftaler/" in pg.url, "Klik på række åbner aftalen")

    # ── Liste
    pg.goto(f"{U}/backbone/aftaler"); pg.wait_for_timeout(1500)
    tjek(pg.locator("button[role=tab][aria-selected=true]").inner_text() == "År", "Valgt visning huskes (År)")
    pg.click("button[role=tab]:has-text('Liste')"); pg.wait_for_timeout(1500)
    tjek(pg.locator("tbody tr").count() == 3 and "Størrelse" in pg.text_content("thead"), "Listen viser aftalerne med størrelse")
    tjek(pg.locator("tbody .uge").count() >= 3, "Listen bruger ugeovaler")
    pg.screenshot(path="/tmp/shots/r5-liste.png")

    # ── Aftalen: kundeboks og rabatforslag (ja)
    pg.goto(f"{U}/backbone/aftaler/{A}"); pg.wait_for_timeout(1800)
    boks = pg.inner_text(".kundeboks")
    tjek("Sælger" in boks and "Ingen rabataftale" in boks, "Kundeboks: sælger og ingen rabat")
    tjek(pg.locator("button.noteknap", has_text="Note").count() == 1 and pg.locator("button.noteknap", has_text="1 noter").count() == 1, "Topbjælken har flag og noter")
    tjek(pg.locator("td .uge").count() >= 10, "Ugetabellen bruger ugeovaler")
    pg.locator("section textarea").first.fill("Gerne på højreside")
    svar["accept"] = True; dialoger.clear()
    pg.click("button:has-text('Gem')"); pg.wait_for_timeout(2500)
    tjek(any("ingen rabataftale" in d for d in dialoger) and any("Årskunde" in d for d in dialoger), "Spørger om Årskunde ved gem")
    tjek(sql("select t.navn from kunde_rabatter r join rabattrin t on t.id=r.trin_id join kunder k on k.id=r.kunde_id where k.kundenummer=10002") == "Årskunde", "Årskunde-rabat givet")
    tjek("Ved start" in pg.inner_text(".kundeboks") and "40 %" in pg.inner_text(".kundeboks"), "Kundeboksen viser rabatten fra start")
    tjek("rabat 40" in pg.locator("p", has_text="Pris pr. uge").inner_text(), "Prisen pr. uge er opdateret med rabatten uden genindlæsning")
    pg.screenshot(path="/tmp/shots/r6-aftale.png", full_page=True)

    # ── Rabatforslag (nej) → flag, og ingen ny spørgsmål
    pg.goto(f"{U}/backbone/aftaler/{C}"); pg.wait_for_timeout(1800)
    pg.locator("section textarea").first.fill("Tjek pris")
    svar["accept"] = False; dialoger.clear()
    pg.click("button:has-text('Gem')"); pg.wait_for_timeout(2500)
    tjek(any("6 indrykninger" in d for d in dialoger), "Foreslår 6 indrykninger for 6 annoncer")
    tjek(sql(f"select count(*) from aftale_noter where aftale_id='{C}' and type='flag' and overskrift='Kunden har ingen rabataftale'") == "1", "Nej → flaget 'Kunden har ingen rabataftale'")
    pg.locator("section textarea").first.fill("Tjek pris igen"); dialoger.clear()
    pg.click("button:has-text('Gem')"); pg.wait_for_timeout(2500)
    tjek(not any("rabataftale" in d for d in dialoger), "Spørger ikke igen, når flaget er åbent")

    # ── Kundekort: næste annoncer
    k2 = sql("select id from kunder where kundenummer=10002")
    pg.goto(f"{U}/backbone/kunder/{k2}"); pg.wait_for_timeout(1800)
    na = pg.locator("section[aria-label='Næste annoncer']")
    tjek(na.locator("li").count() == 6 and na.locator(".uge").count() == 6, "Næste annoncer: 6 med ugeoval")
    tjek(f"{ORDRE_A}-01" in na.inner_text(), "Næste annonce har annoncenummer")
    pg.screenshot(path="/tmp/shots/r7-kundekort.png", full_page=True)

    # ── Kundeliste: filtre og kolonner
    pg.goto(f"{U}/backbone/kunder"); pg.wait_for_timeout(1800)
    tjek(pg.locator("tbody tr").count() == 4, "Kundelisten viser alle kunder")
    tjek(pg.locator("tbody .uge").count() == 3, "Næste annonce vises som ugeoval")
    pg.click("text=Flere filtre"); pg.wait_for_timeout(200)
    pg.select_option("select[aria-label=Branche]", label="Detailhandel"); pg.wait_for_timeout(1200)
    tjek(pg.locator("tbody tr").count() == 1 and "Dragør Blomster" in pg.inner_text("tbody"), "Filter på branche")
    pg.reload(); pg.wait_for_timeout(1800)
    tjek(pg.locator("tbody tr").count() == 1, "Filteret er husket")
    pg.click("text=Nulstil filtre"); pg.wait_for_timeout(300)
    tjek(pg.locator("tbody tr").count() == 4, "Nulstil filtre")
    pg.click("text=Kolonner ▾"); pg.check(".kolonnevalg-boks label:has-text('CVR') input"); pg.wait_for_timeout(300)
    tjek("CVR" in pg.text_content("thead"), "Ekstra kolonne CVR")
    pg.click(".kolonnevalg-boks >> text=Tilbage til standard"); pg.wait_for_timeout(300)
    tjek("CVR" not in pg.text_content("thead"), "Tilbage til standard")
    pg.screenshot(path="/tmp/shots/r8-kunder.png")

    # ── Layouter: ingen priser
    lp = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    lp.goto(f"{U}/backbone/aftaler"); lp.wait_for_timeout(1800)
    tjek(lp.locator("tbody tr").count() == 3 and "Pris" not in lp.text_content("thead") and "kr." not in lp.inner_text("main"), "Layouter ser ugen uden priser")

    # ── Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", 393, 852, True).new_page()
    for sti, navn in [("/backbone/aftaler", "uge"), ("/backbone/kunder", "kunder"), (f"/backbone/aftaler/{A}", "aftale"), (f"/backbone/kunder/{k2}", "kundekort")]:
        m.goto(U + sti); m.wait_for_timeout(1800)
        if navn == "uge": m.click("button[role=tab]:has-text('Uge')"); m.wait_for_timeout(1200)
        tjek(m.evaluate("document.documentElement.scrollWidth") <= 393, f"Mobil: ingen vandret scroll ({navn})")
        m.screenshot(path=f"/tmp/shots/r9-mobil-{navn}.png", full_page=True)
    m.goto(U + "/backbone/aftaler"); m.wait_for_timeout(1200); m.click("button[role=tab]:has-text('År')"); m.wait_for_timeout(1500)
    tjek(m.evaluate("document.documentElement.scrollWidth") <= 393, "Mobil: ingen vandret scroll (år)")
    m.screenshot(path="/tmp/shots/r9-mobil-aar.png")
    b.close()

print("\nFEJL:", fejl or "ingen")
