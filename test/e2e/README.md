# Ende-til-ende-test (kun på udviklermaskinen)

Kører den rigtige webside mod en lokal Postgres + PostgREST (samme API som Supabase) med opdigtede data.

1. Lokal Postgres på socket /tmp/pg, port 5433. PostgREST v12 i /tmp/pgrst med `postgrest.conf`.
2. `test/e2e/nulstil.sh` – opretter databasen `e2e`, kører alle migreringer og `seed.sql`, starter PostgREST.
3. Byg siden mod den falske adresse og start forhåndsvisning:
   `VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=x VITE_DESKFLOW_ENV=test npm run build && npx vite preview --port 4173`
4. `python3 test/e2e/kunder_e2e.py` – Playwright omdirigerer kald fra siden til PostgREST og tjekker resultaterne i databasen.

JWT-hemmeligheden i postgrest.conf er kun til lokal test og bruges ingen andre steder.
