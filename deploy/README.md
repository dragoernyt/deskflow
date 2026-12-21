# Udrulning på serveren (Hetzner, "studio-online")

Studio og deskflow.dk røres ikke af noget her.

## Engangsopsætning af test.deskflow.dk

1. **DNS hos Simply:** opret en A-post `test` → samme IP som `deskflow.dk` (og en AAAA-post, hvis deskflow.dk har en).
2. **Node og git på serveren** (tjek først med `node -v`; version 22 eller nyere er fint):
   ```
   apt-get update && apt-get install -y git
   curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs
   ```
3. **Læseadgang til GitHub (deploy key):**
   ```
   ssh-keygen -t ed25519 -f /root/.ssh/deskflow_deploy -N "" -C "deskflow-server"
   cat /root/.ssh/deskflow_deploy.pub
   ```
   Den viste linje (den offentlige nøgle) indsættes på GitHub: arkivet deskflow → Settings → Deploy keys → Add deploy key. Sæt **ikke** flueben i "Allow write access".
   ```
   printf 'Host github-deskflow\n  HostName github.com\n  User git\n  IdentityFile /root/.ssh/deskflow_deploy\n  IdentitiesOnly yes\n' >> /root/.ssh/config
   mkdir -p /opt/deskflow && git clone github-deskflow:dragoernyt/deskflow.git /opt/deskflow/repo
   install -m 755 /opt/deskflow/repo/deploy/deskflow-deploy.sh /usr/local/bin/deskflow-deploy
   ```
4. **Miljøfil:** `mkdir -p /etc/deskflow && nano /etc/deskflow/test.env`. Indhold som `web/.env.example`, med URL og publishable key fra Supabase-projektet deskflow-test (Project Settings → API Keys). Derefter `chmod 600 /etc/deskflow/test.env`.
5. **Caddy:** tilføj indholdet af `deploy/Caddyfile.test` nederst i `/etc/caddy/Caddyfile`, og kør
   `caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy`
6. **Første udrulning:** `deskflow-deploy test`

## Daglig brug

- `deskflow-deploy test` – læg nyeste version ud på test
- `deskflow-deploy rollback test` – gå tilbage til forrige version
- `deskflow-deploy status test` – se hvad der kører

Ændres selve scriptet, installeres det igen med `install -m 755 …` fra trin 3.
