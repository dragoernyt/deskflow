# Arbejdsregler for Deskflow

- Thomas er redaktionschef, ikke udvikler. Forklar på almindeligt dansk, hold svar korte.
- Byg intet, før Thomas har sagt go. Afklar før et trin, ikke efter.
- Åbne punkter stilles som korte valg med ☐, Thomas svarer med nummer.
- Adgangskoder og nøgler aldrig i chat eller i arkivet. De ligger kun på serveren (/etc/deskflow/*.env) eller i Supabase.
- Én ting ad gangen. Alt testes mod Supabase-testprojektet deskflow-test med opdigtede data, før noget rører projektet backbone.
- Ingen rigtige fakturaer (kun kladder i e-conomic) og ingen rigtige mails under test.
- Databaseændringer kun som nye filer i supabase/migrations/. Kørte filer ændres aldrig.
- Brugerfladen er på dansk.
- Testversioner hedder beta 1.01, 1.02 …; første version til kollegerne hedder v1.
