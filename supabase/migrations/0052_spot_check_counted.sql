-- The manager can count a late spot check as if it was answered on time (the real answer time stays as it is).
alter table public.spot_checks add column if not exists counted_at timestamptz, add column if not exists counted_by uuid references public.profiles(id) on delete set null;

create or replace function public.set_spot_counted(p_id uuid, p_counted boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_manager() then raise exception 'Only the Academic Manager can count a spot check'; end if;
  update spot_checks set counted_at = case when p_counted then now() end, counted_by = case when p_counted then auth.uid() end
  where id = p_id and responded_at is not null;
  if not found then raise exception 'This spot check has no answer yet'; end if;
end $$;
revoke execute on function public.set_spot_counted(uuid, boolean) from public, anon;
grant execute on function public.set_spot_counted(uuid, boolean) to authenticated;

-- Supervisors may update their own spot check to answer it, so make sure they can't count it themselves.
create or replace function public.trg_spot_counted_guard() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if auth.uid() is not null and not is_manager() and (new.counted_at, new.counted_by) is distinct from (old.counted_at, old.counted_by) then
    raise exception 'Only the Academic Manager can count a spot check';
  end if;
  return new;
end $$;
drop trigger if exists spot_checks_counted_guard on public.spot_checks;
create trigger spot_checks_counted_guard before update on public.spot_checks for each row execute function public.trg_spot_counted_guard();
