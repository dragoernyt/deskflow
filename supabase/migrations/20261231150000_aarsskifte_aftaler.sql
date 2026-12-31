-- Aftaler, der stopper ved årsskiftet (fx årsaftaler fra annoncesystem.dk, der slutter i uge 53),
-- så salg kan krydse af, hvilke der fortsætter. "Fortsæt" gør aftalen løbende og giver den uger i det nye år.

create function public.aftaler_ved_aarsskifte()
returns table (aftale_id uuid, ordrenummer bigint, kunde_id uuid, kunde text, titel text, moenster text, fra_dato date, til_dato date,
               spalter int, hoejde_mm numeric, placering text, importeret boolean)
language sql stable security definer set search_path = '' as $$
  select a.id, a.ordrenummer::bigint, k.id, k.navn, a.titel, a.moenster, a.fra_dato, a.til_dato, a.spalter::int, a.hoejde_mm::numeric,
         p.navn, a.importeret_fra is not null
    from public.aftaler a
    join public.kunder k on k.id = a.kunde_id
    left join public.placeringer p on p.id = a.placering_id
   where public.kan_se_salg()
     and a.status in ('aktiv', 'accepteret') and a.type <> 'engang' and not a.fyld and not a.fyldannonce and a.rubrik_linjer is null
     and a.til_dato is not null
     and extract(month from a.til_dato) = 12 and extract(day from a.til_dato) >= 20
     and a.til_dato between public.i_dag() - 45 and public.i_dag() + 60
     and (a.til_dato - a.fra_dato) >= 150
   order by k.navn, a.titel
$$;

create function public.fortsaet_aftaler(p_ids uuid[]) returns table (aftale_id uuid, nye_uger int)
language plpgsql security definer set search_path = '' as $$
declare a public.aftaler; n int;
begin
  if not public.kan_se_salg() then raise exception 'Kun salg kan forlænge aftaler'; end if;
  for a in select * from public.aftaler where id = any(p_ids) and til_dato is not null loop
    update public.aftaler set til_dato = null, type = 'loebende' where id = a.id;
    n := 0;
    if a.moenster <> 'valgte' then
      insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id, side_id)
        select a.id, u.id, a.spalter, a.hoejde_mm, a.placering_id, a.side_id from public.udgaver u
         where u.publikation_id = a.publikation_id and u.udgivelsesdato > a.til_dato and not u.aflyst
           and public.passer_moenster(a.moenster, a.fra_dato, u.udgivelsesdato)
           and not exists (select 1 from public.indrykninger i where i.aftale_id = a.id and i.udgave_id = u.id)
         order by u.udgivelsesdato;
      get diagnostics n = row_count;
    end if;
    aftale_id := a.id; nye_uger := n;
    return next;
  end loop;
end $$;

revoke execute on function public.aftaler_ved_aarsskifte(), public.fortsaet_aftaler(uuid[]) from public, anon;
grant execute on function public.aftaler_ved_aarsskifte(), public.fortsaet_aftaler(uuid[]) to authenticated;
