# Backup af Deskflow

- **Hver nat kl. 3** tages en kopi af den rigtige database (data, brugere og listen over databaseændringer). Kopien låses med en kode og lægges i SharePoint, Teamwebsted, mappen **Deskflow backup**. De seneste 30 kopier gemmes.
- **Den 1. i hver måned kl. 4** lægges den nyeste kopi ind i testprojektet deskflow-test (prøve-gendannelse). Så ved vi, at kopierne virker. Testprojektets data og brugere bliver erstattet af de rigtige.
- Resultatet står i tabellen `backup_log` og vises for administrator på forsiden. Fejler noget, står der et rødt flag øverst på forsiden.
- Supabase Pro tager desuden selv en backup hver nat (7 dage). Den bruges først, hvis den rigtige database skal gendannes.

## Opsætning (én gang, som root)
```
ln -sf /opt/deskflow/repo/deploy/backup/deskflow-backup.sh /usr/local/bin/deskflow-backup
deskflow-backup ny-kode
cat /etc/deskflow/backup.key
```
Kopiér koden ind i din adgangskodemanager som "Deskflow backup-kode" med dags dato. Send den aldrig i chatten.
```
cp /opt/deskflow/repo/deploy/backup/*.service /opt/deskflow/repo/deploy/backup/*.timer /etc/systemd/system/
systemctl daemon-reload
deskflow-backup koer
systemctl enable --now deskflow-backup.timer deskflow-gendan-test.timer
systemctl list-timers 'deskflow-*' --no-pager
```

## Daglig brug
- `deskflow-backup liste` – viser kopierne i SharePoint
- `deskflow-backup koer` – tager en kopi nu
- `deskflow-backup gendan test` – lægger den nyeste kopi ind i deskflow-test nu
- `journalctl -u deskflow-backup --since today` – se, hvad nattens backup skrev

## Skift kode
```
deskflow-backup ny-kode
cat /etc/deskflow/backup.key
```
Nye kopier låses med den nye kode. Den gamle gemmes på serveren som `/etc/deskflow/backup.key.<dato>`. **Behold også den gamle kode i adgangskodemanageren**, til de gamle kopier er slettet (30 dage), for de kan kun låses op med den kode, de blev låst med.

## Gendan
1. **Først Supabase:** Projektet backbone → Database → Backups. Vælg en nat og tryk Restore. Det dækker de seneste 7 dage.
2. **En kopi fra SharePoint** (ældre end 7 dage, eller hvis Supabase-projektet er væk):
   - Prøv den først i test: `deskflow-backup gendan test /sti/til/deskflow-backup-….dump.gpg`
   - Lås den op: `deskflow-backup laas-op deskflow-backup-….dump.gpg kopi.dump`. Bliver den gamle kode brugt, så læg den i `/etc/deskflow/backup.key` midlertidigt.
   - Den rigtige database gendannes ikke automatisk. Det gøres sammen med Claude, efter kopien er prøvet i test.
