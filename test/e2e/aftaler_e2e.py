import re
# Ende-til-ende-test af trin 4 (aftaler). Kør efter test/e2e/nulstil.sh.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
# Testpriser
sql("insert into priser (placering_id, mm_pris) select id, v from (values ('Fri placering', 4.50), ('Højreside', 5.50), ('Forside', 9.00)) t(n, v) join placeringer p on p.navn = t.n")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page()
    ugemt_advarsler = []
    # Rabatforslag afvises her (sætter et flag), så priserne i testen ikke ændres af en ny rabat
    pg.on("dialog", lambda d: (ugemt_advarsler.append(d.message) if "ikke er gemt" in d.message else None, d.dismiss() if "rabat" in d.message.lower() and "Vil du" in d.message else d.accept()))
    kid = sql("select id from kunder where kundenummer=10001")
    pg.goto(f"{U}/backbone/kunder/{kid}?fane=aftaler"); pg.wait_for_timeout(1200)
    tjek("Ingen aftaler endnu" in pg.inner_text(".faneindhold"), "Aftaler-fanen på kundekortet")
    pg.click("text=+ Ny aftale"); pg.wait_for_timeout(1500)
    tjek("Dragør Blomster ApS" in pg.inner_text(".panel >> nth=0"), "Ny aftale med kunden udfyldt")
    tjek(pg.locator("table.uger tbody tr.ny").count() == 1, "Ny aftale starter med én uge")
    tjek(pg.locator(".type-maerke").inner_text() == "Engangsannonce", "Én uge = Engangsannonce")
    pg.locator("select[aria-label='Til: uge']").select_option(""); pg.wait_for_timeout(300)
    tjek(pg.locator(".type-maerke").inner_text() == "Løbende aftale", "Ingen slutdato = Løbende aftale")
    tjek(sum(1 for o in pg.locator("select[aria-label='Til: uge'] option").all_inner_texts() if re.match(r"^\d\d28", o)) >= 52, "Til-ugen kan vælges i 2028")
    pg.locator("input[aria-label='Til: dato']").fill("2027-12-29"); pg.wait_for_timeout(300)
    tjek(pg.locator(".type-maerke").inner_text() == "Kampagne", "Flere uger med slutdato = Kampagne")
    tjek(pg.locator("table.uger tbody tr.ny").count() == 52, "Hver uge i 2027 (52)")
    pg.fill("input[placeholder^='fx Årsaftale']", "Årsaftale 2027")
    pg.locator("label:has-text('Købt placering (pris)') select").select_option(label="Højreside")
    pg.locator("label:has-text('Hvilke uger') select").select_option(label="Lige uger"); pg.wait_for_timeout(300)
    tjek(pg.locator("table.uger tbody tr.ny").count() == 26, "Lige uger: 26")
    pg.wait_for_timeout(700)
    tjek("Pris pr. uge: 825,00 kr." in pg.inner_text(".aftale"), "Pris pr. uge 2 × 100 × 5,50 − 25 % = 825,00 kr.")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(2500)
    tjek(sql("select ordrenummer from aftaler where titel='Årsaftale 2027'") == "70001", "Aftale 70001 oprettet")
    tjek(sql("select count(*) from indrykninger") == "26", "26 annoncer oprettet")
    tjek("Aftale 70001" in pg.content() and "70001-01" in pg.content(), "Annoncenumre vises (70001-01)")
    tjek(pg.locator("table.uger td[data-label='Pris']", has_text="825,00 kr.").count() == 26, "Pris på hver uge")
    pg.screenshot(path="/tmp/shots/a1-aftale.png", full_page=True)
    # Afvigende uge
    foerste = pg.locator("table.uger tbody tr", has_text="70001-01").first
    foerste.locator("input[aria-label='Spalter i ugen']").fill("4"); foerste.locator("input[aria-label='Højde i ugen']").fill("516")
    tjek("Afvigende" in foerste.inner_text(), "Ugen markeres afvigende")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1800)
    tjek(sql("select afvigende::text || spalter || '/' || hoejde_mm from indrykninger where loebenummer=1") == "true4/516.0", "Afvigende uge gemt")
    # 4×516 højreside 11.352 kr., halv side 15 % + 25 % = 40 % → 6.811,20
    tjek("6.811,20 kr." in pg.locator("table.uger tbody tr", has_text="70001-01").first.inner_text(), "Afvigende uge prissat med kvantum + kunderabat (6.811,20)")
    # Aftalen ændres: kun ikke-afvigende følger med
    pg.locator("input[aria-label='Spalter']").first.fill("3"); pg.wait_for_timeout(200)
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1800)
    tjek(sql("select string_agg(distinct spalter::text, ',') from indrykninger where not afvigende") == "3" and sql("select spalter from indrykninger where afvigende") == "4", "Ikke-afvigende uger følger aftalen, afvigende beholdes")
    # Flyt side: prisen følger det købte
    anden = pg.locator("table.uger tbody tr", has_text="70001-02").first
    anden.locator("select[aria-label='Side i avisen']").select_option(label="Side 10 · Kommunesiden")
    tjek("Pris som Højreside" in anden.inner_text(), "Flyttet side viser 'Pris som Højreside'")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1500)
    tjek(sql("select sidenummer from indrykninger where loebenummer=2") == "10", "Faktisk side gemt (side 10)")
    tjek("1.237,50 kr." in pg.locator("table.uger tbody tr", has_text="70001-02").first.inner_text(), "Pris uændret efter flytning (3 × 100 × 5,50 − 25 % = 1.237,50)")
    # Tillæg i en udgave
    sql("insert into tillaeg (udgave_id, navn) select i.udgave_id, 'Havetillæg' from indrykninger i where loebenummer = 3")
    pg.reload(); pg.wait_for_timeout(1500)
    pg.click("text=+ Havetillæg"); pg.click("text=Gem ændringer"); pg.wait_for_timeout(1500)
    tjek(sql("select count(*) from indrykninger where tillaeg_id is not null") == "1", "Annonce i tillæg oprettet")

    # Pakkepris på en kampagne
    kid3 = sql("select id from kunder where kundenummer=10003")
    pg.goto(f"{U}/backbone/aftaler/ny?kunde={kid3}"); pg.wait_for_timeout(1500)
    pg.locator("input[aria-label='Til: dato']").fill("2027-01-20"); pg.wait_for_timeout(300)
    tjek(pg.locator("table.uger tbody tr.ny").count() == 3, "Kampagne 6/1–20/1: 3 uger")
    pg.check("text=Aftalen har en samlet pakkepris"); pg.fill("input[aria-label='Pakkepris']", "3000")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(2500)
    tjek(sql("select pakkepris || ' ' || fakturaplan from aftale_oekonomi") == "3000.00 delt", "Pakkepris og fakturaplan gemt")
    tjek(pg.locator("table.uger td[data-label='Pris']", has_text="1.000,00 kr.").count() == 3, "Pakkepris delt: 1.000 kr. pr. uge")

    # Hurtig annonce (dødsannonce)
    pg.goto(f"{U}/backbone/hurtig"); pg.wait_for_timeout(1200)
    tjek(pg.locator("select:has(option:text('Hvor der er plads'))").locator("option:checked").inner_text() == "Kommunesiden", "Dødsannonce står som standard på Kommunesiden")
    pg.get_by_label("Navn", exact=True).fill("Jens Hansen"); pg.get_by_label("E-mail (faktura)").fill("jens@example.dk")
    pg.fill("input[placeholder^='fx Dødsannonce']", "Dødsannonce for Karen Hansen"); pg.wait_for_timeout(900)
    tjek("Pris: 900,00 kr." in pg.inner_text("body"), "Pris vises (2 × 100 × 4,50)")
    pg.click("text=Opret annonce"); pg.wait_for_timeout(2500)
    tjek("Annoncen er oprettet" in pg.content() and "70003-01" in pg.content(), "Hurtig annonce oprettet (70003-01)")
    tjek(sql("select kundenummer || ' ' || kategori from kunder where navn='Jens Hansen'") == "910001 doedsannonce", "Kunde oprettet som dødsannonce 910001")
    tjek(sql("select a.type || ' ' || p.navn from aftaler a join indrykninger i on i.aftale_id=a.id join placeringer p on p.id=i.side_id where a.ordrenummer=70003") == "engang Kommunesiden", "Engangsaftale på Kommunesiden")
    pg.screenshot(path="/tmp/shots/a2-hurtig.png")
    # Aftalelisten
    pg.goto(f"{U}/backbone/aftaler"); pg.wait_for_timeout(1500)
    tjek(pg.locator("button[role=tab][aria-selected=true]").inner_text() == "Uge", "Aftaler åbner på Uge")
    pg.click("button[role=tab]:has-text('Liste')"); pg.wait_for_timeout(1200)
    pg.select_option("select[aria-label=Status]", "alle"); pg.wait_for_timeout(300)
    tjek(pg.locator("tbody tr").count() == 3, "Aftalelisten viser 3 aftaler")
    pg.screenshot(path="/tmp/shots/a3-liste.png")
    # Rabataftale-flag
    kid2 = sql("select id from kunder where kundenummer=10002")
    sql(f"insert into kunde_rabatter (kunde_id, trin_id, gyldig_fra) select '{kid2}', id, current_date from rabattrin where navn='6 indrykninger'")
    pg.goto(f"{U}/backbone/kunder/{kid2}?fane=salg"); pg.wait_for_timeout(1500)
    tjek("0 af 6 annoncer booket" in pg.content() and "Mangler" in pg.content(), "Flag: rabataftale ikke opfyldt")
    tjek(pg.locator("button[role=tab]:has-text('Salg') .tal.advar").count() == 1, "Salg-fanen har advarselsmærke")

    # Layouter: kan flytte side, ikke ændre størrelse; ser ikke pakkepris
    lp = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    aid = sql("select id from aftaler where ordrenummer=70001")
    lp.goto(f"{U}/backbone/aftaler/{aid}"); lp.wait_for_timeout(1500)
    tjek(lp.locator("input[aria-label='Spalter']").first.is_disabled() and "Pakkepris" not in lp.content(), "Layouter: størrelse låst, ingen pakkepris")
    r3 = lp.locator("table.uger tbody tr", has_text="70001-03").first
    r3.locator("select[aria-label='Side i avisen']").select_option(label="Side 6 · Det sker-siden")
    lp.click("text=Gem ændringer"); lp.wait_for_timeout(1500)
    tjek(sql("select sidenummer from indrykninger i where i.loebenummer=3 and i.tillaeg_id is null and i.aftale_id='" + aid + "'") == "6", "Layouter flyttede side (side 6)")
    # Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", 393, 852, True).new_page()
    m.goto(f"{U}/backbone/aftaler/{aid}"); m.wait_for_timeout(1500)
    tjek(m.evaluate("innerWidth") == 393, "Aftale: ingen vandret scroll på mobil")
    m.screenshot(path="/tmp/shots/a4-mobil.png")
    m.goto(f"{U}/backbone/hurtig"); m.wait_for_timeout(1000)
    tjek(m.evaluate("innerWidth") == 393, "Hurtig annonce: ingen vandret scroll på mobil")
    b.close()
tjek(not ugemt_advarsler, "Ingen 'ikke gemt'-advarsel efter Gem")
print("\nFEJL:", fejl if fejl else "ingen")
