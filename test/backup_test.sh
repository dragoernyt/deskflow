#!/bin/bash
# Lokal test af deploy/backup: kopi til (efterlignet) SharePoint, oprydning og prøve-gendannelse i "test".
set -u
cd /home/claude/deskflow
P="psql -h /tmp/pg -p 5433 -U postgres -q -X"
ok=0; fejl=0
tjek() { if eval "$1"; then echo "OK   $2"; ok=$((ok+1)); else echo "FEJL $2"; fejl=$((fejl+1)); fi; }
for d in prodsim testsim; do
  $P -c "drop database if exists $d" -c "create database $d" 2>/dev/null
  $P -d $d -f supabase/tests/00_supabase_stub.sql >/dev/null 2>&1
  for f in supabase/migrations/*.sql; do $P -d $d -1 -v ON_ERROR_STOP=1 -f $f >/dev/null 2>&1 || echo "migrering fejl $f"; done
  $P -d $d -v ON_ERROR_STOP=1 -f test/e2e/seed.sql >/dev/null 2>&1
  $P -d $d -c "create table if not exists auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users on delete cascade, provider text)" \
         -c "create schema if not exists deskflow_meta; create table deskflow_meta.migreringer (fil text primary key)" -c "insert into deskflow_meta.migreringer select 'fil-$d'" >/dev/null
done
$P -d prodsim -c "insert into auth.identities (user_id, provider) values ('00000000-0000-0000-0000-00000000000a', 'email')" \
  -c "insert into kunder (navn, saelger_id) values ('Prod Kunde', '00000000-0000-0000-0000-00000000000a')" >/dev/null
$P -d testsim -c "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000aa', 'kun-test@test.dk')" \
  -c "insert into kunder (navn) values ('Kun i test')" >/dev/null

E=/tmp/bk/env; rm -rf /tmp/bk; mkdir -p $E
echo "DATABASE_URL=postgresql://postgres@/prodsim?host=/tmp/pg&port=5433" > $E/prod-db.env
echo "DATABASE_URL=postgresql://postgres@/testsim?host=/tmp/pg&port=5433" > $E/test-db.env
printf 'MS_TENANT_ID=t\nMS_CLIENT_ID=c\nMS_CLIENT_SECRET=s\nGRAPH_URL=http://localhost:8790\nMS_LOGIN_URL=http://localhost:8790\n' > $E/prod-studio.env
pkill -f mock_studio_omverden; (setsid nohup python3 test/e2e/mock_studio_omverden.py > /tmp/mockstudio.log 2>&1 < /dev/null &); sleep 1
export DESKFLOW_ENVDIR=$E BACKUP_PYTHON=python3 BACKUP_MILJOEFIL=$E/prod-studio.env
B=deploy/backup/deskflow-backup.sh

$B ny-kode >/dev/null
tjek '[[ $(stat -c %a $E/backup.key) == 600 && $(wc -c < $E/backup.key) -ge 40 ]]' "Ny kode laves med adgang kun for root"
tjek '$B koer | grep -q "^OK: deskflow-backup-"' "Kopien tages og lægges i SharePoint"
tjek '$B liste | grep -q "deskflow-backup-.*MB"' "Kopien ligger i mappen Deskflow backup"
tjek '[[ $($P -d prodsim -At -c "select count(*) from backup_log where type = '"'"'backup'"'"' and ok and fil like '"'"'deskflow-backup-%'"'"' and stoerrelse > 0") == 1 ]]' "backup_log har en OK-linje med størrelse"
python3 - <<'PY'
import json
l=[json.loads(x) for x in open('/tmp/studio_mock.jsonl')]
up=[x for x in l if x['type']=='sharepoint' and 'Deskflow' in x['sti']]
import sys; sys.exit(0 if up else 1)
PY
tjek '[[ $? -eq 0 ]]' "Upload rammer stien Deskflow backup/…"
for i in 1 2; do sleep 1.1; BACKUP_BEHOLD=2 $B koer >/dev/null; done
tjek '[[ $($B liste | wc -l) -eq 2 ]]' "Oprydning: kun de nyeste kopier bliver (BEHOLD=2)"
# Prøve-gendannelse
tjek '$B gendan test | grep -q "^OK: .* er lagt ind i test"' "Prøve-gendannelse i test lykkes"
tjek '[[ $($P -d testsim -At -c "select count(*) from kunder where navn = '"'"'Prod Kunde'"'"'") == 1 && $($P -d testsim -At -c "select count(*) from kunder where navn = '"'"'Kun i test'"'"'") == 0 ]]' "Test har nu de rigtige data, de gamle testdata er væk"
tjek '[[ $($P -d testsim -At -c "select count(*) from auth.users where email = '"'"'kun-test@test.dk'"'"'") == 0 && $($P -d testsim -At -c "select count(*) from auth.users") == $($P -d prodsim -At -c "select count(*) from auth.users") && $($P -d testsim -At -c "select count(*) from auth.identities") == 1 ]]' "Brugere og logins er udskiftet"
tjek '[[ $($P -d testsim -At -c "select count(*) from pg_trigger where tgname like '"'"'deskflow_%'"'"' and tgrelid = '"'"'auth.users'"'"'::regclass") == 2 ]]' "Triggerne på brugerne er lagt på igen"
tjek '[[ $($P -d testsim -At -c "select fil from deskflow_meta.migreringer") == fil-prodsim ]]' "Listen over kørte databaseændringer følger med"
tjek '[[ $($P -d testsim -At -c "select relrowsecurity from pg_class where oid = '"'"'public.kunder'"'"'::regclass") == t && $($P -d testsim -At -c "select has_table_privilege('"'"'authenticated'"'"', '"'"'public.kunder'"'"', '"'"'select'"'"')") == t ]]' "Adgangsregler og rettigheder følger med"
$P -d testsim -c "create table public.ny_efter_gendan (x int)" >/dev/null
tjek '[[ $($P -d testsim -At -c "select has_table_privilege('"'"'authenticated'"'"', '"'"'public.ny_efter_gendan'"'"', '"'"'select'"'"')::text || has_table_privilege('"'"'anon'"'"', '"'"'public.ny_efter_gendan'"'"', '"'"'select'"'"')::text") == truefalse ]]' "Nye tabeller får de rigtige standardrettigheder"
$P -d testsim -c "insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000bb', 'ny@test.dk', '{\"full_name\":\"Ny Person\"}')" >/dev/null
tjek '[[ $($P -d testsim -At -c "select fulde_navn from profiler where id = '"'"'00000000-0000-0000-0000-0000000000bb'"'"'") == "Ny Person" ]]' "En ny bruger får stadig en profil (triggeren virker)"
tjek '[[ $($P -d prodsim -At -c "select count(*) from backup_log where type = '"'"'gendannelse'"'"' and ok and besked like '"'"'OK · % kunder%'"'"'") == 1 ]]' "Gendannelsen logges i den rigtige database"
# Forkert kode
cp $E/backup.key /tmp/bk/rigtig.key; echo forkert > $E/backup.key
tjek '! $B gendan test 2>/dev/null' "Med forkert kode stopper gendannelsen"
tjek '[[ $($P -d prodsim -At -c "select count(*) from backup_log where type = '"'"'gendannelse'"'"' and not ok") == 1 ]]' "... og fejlen logges"
cp /tmp/bk/rigtig.key $E/backup.key
# Ny kode: den gamle gemmes
$B ny-kode >/dev/null
tjek '[[ $(ls $E/backup.key.* | wc -l) -eq 1 ]]' "Ny kode gemmer den gamle med dato"
# SharePoint nede -> fejl logges
echo "Deskflow" > /tmp/studio_mock_fejl
tjek '! $B koer 2>/dev/null' "Fejl ved upload stopper backuppen"
tjek '[[ $($P -d prodsim -At -c "select count(*) from backup_log where type = '"'"'backup'"'"' and not ok and besked like '"'"'Upload til SharePoint fejlede%'"'"'") == 1 ]]' "... og fejlen logges, så forsiden kan vise den"
rm -f /tmp/studio_mock_fejl
tjek '[[ -z "$(ls -A /tmp/tmp.* 2>/dev/null | grep -l db.dump 2>/dev/null)" ]]' "Ingen ulåste kopier efterlades"
echo "BACKUP-TEST: OK=$ok FEJL=$fejl"
