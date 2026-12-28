-- Backup (S4a): log over natlige kopier til SharePoint og månedlige prøve-gendannelser i deskflow-test.
-- Skrives af serverens backup-script (deploy/deskflow-backup.sh). Kun administrator kan se den.

create table public.backup_log (
  id          bigint generated always as identity primary key,
  tidspunkt   timestamptz not null default now(),
  type        text not null check (type in ('backup', 'gendannelse')),
  ok          boolean not null,
  besked      text not null default '',
  stoerrelse  bigint,
  fil         text
);
create index backup_log_tid on public.backup_log (type, tidspunkt desc);

alter table public.backup_log enable row level security;
revoke all on public.backup_log from anon, authenticated;
grant select on public.backup_log to authenticated;
create policy "backup_log: administrator ser" on public.backup_log for select to authenticated using (public.er_admin());
