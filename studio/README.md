# Studio (billeder)

Kopi af Studio, som det kører på serveren i /var/www/studio (hentet 28/12 2026).

- `api/` – billedtjenesten (Python/FastAPI, systemd-tjenesten `studio-api`): konvertering, metadata, SharePoint, log og administration. Hemmeligheder ligger kun i `.env` på serveren.
- `gammel/` – den nuværende webside (én HTML-fil). Den offentlige Supabase-nøgle er erstattet af `%SUPABASE_PUBLISHABLE_KEY%` i arkivet.

Studio flyttes ind i Deskflow (B3). Indtil skiftet kører serveren videre på sine egne filer; intet her udrulles af sig selv.
