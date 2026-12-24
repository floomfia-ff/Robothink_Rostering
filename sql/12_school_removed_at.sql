-- When a preschool was removed (schools.active = false), so the roster can keep it on the weeks before that and leave
-- it off the week it was removed in and every later one.
--
-- `schools` is shared with the feedback site, whose Schools tab can hide a preschool too. A trigger fills this in, so
-- it is right whichever site did it, and neither site has to send it.
--
-- Run this BEFORE deploying the roster Edge Function that reads it. Only adds a column and a trigger: no existing value
-- changes, and it is safe to run twice.

alter table public.schools add column if not exists removed_at timestamptz;

create or replace function public.schools_set_removed_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(new.active, false) then
    new.removed_at := null;                              -- in use, or brought back
  elsif tg_op = 'INSERT' or coalesce(old.active, false) then
    new.removed_at := now();                             -- just removed
  else
    new.removed_at := old.removed_at;                    -- already removed: keep the first date
  end if;
  return new;
end $$;

drop trigger if exists schools_removed_at on public.schools;
create trigger schools_removed_at before insert or update on public.schools
  for each row execute function public.schools_set_removed_at();

-- What it looks like afterwards: removed_at is empty for every preschool in use.
select id, name, active, removed_at from public.schools order by name;
