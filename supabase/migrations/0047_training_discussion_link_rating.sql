-- Training discussions: meeting link (added by whoever runs the discussion, or the training lead / manager)
-- and a 1-5 rating for each trainee who attended.
alter table public.training_items add column if not exists discussion_link text;
alter table public.training_items drop constraint if exists training_items_discussion_link_url;
alter table public.training_items add constraint training_items_discussion_link_url check (discussion_link is null or discussion_link ~* '^https?://');
alter table public.training_progress add column if not exists rating smallint;
alter table public.training_progress drop constraint if exists training_progress_rating_range;
alter table public.training_progress add constraint training_progress_rating_range check (rating between 1 and 5);

-- Supervisors can't edit training_items, so the person running the discussion sets only its link through this function.
create or replace function public.set_training_discussion_link(p_item uuid, p_link text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare i training_items; v_link text := nullif(trim(p_link), '');
begin
  select * into i from training_items where id = p_item;
  if not found then raise exception 'This session no longer exists.'; end if;
  if not (can_edit_training() or (is_staff() and i.discussion_by = auth.uid())) then
    raise exception 'Only the person running this discussion or the training lead can change its link.';
  end if;
  update training_items set discussion_link = v_link where id = p_item;
end $$;
revoke execute on function public.set_training_discussion_link(uuid, text) from public, anon;
grant execute on function public.set_training_discussion_link(uuid, text) to authenticated;

-- Tell the trainees when a meeting link is added or changed (from the function above or the edit form).
create or replace function public.notify_training_link() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare t record;
begin
  if new.discussion_link is null or (tg_op = 'UPDATE' and new.discussion_link is not distinct from old.discussion_link) then return new; end if;
  for t in select trainee_id from training_plan_trainees where plan_id = new.plan_id loop
    perform notify(t.trainee_id, 'training', 'Meeting link for the discussion: ' || new.title,
      to_char(new.discussion_at at time zone 'Africa/Cairo', 'Dy DD Mon, HH12:MI AM'), '/training',
      'train-link:' || new.id || ':' || t.trainee_id || ':' || md5(new.discussion_link));
  end loop;
  return new;
end $$;
revoke execute on function public.notify_training_link() from public, anon, authenticated;
drop trigger if exists training_items_notify_link on public.training_items;
create trigger training_items_notify_link after insert or update of discussion_link on public.training_items
  for each row execute function public.notify_training_link();

-- Trainees may only mark "watched" on their own row; attendance, note and rating come from staff,
-- and the rating only from the person running the discussion, the training lead or the manager.
create or replace function public.guard_training_progress() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare o training_progress;
begin
  if tg_op = 'UPDATE' then o := old; end if;
  if auth.uid() is null then return new; end if;
  if not is_staff() and (new.attended is distinct from o.attended or new.note is distinct from o.note or new.rating is distinct from o.rating) then
    raise exception 'Only the training team can set attendance and ratings.';
  end if;
  if new.attended is not true then new.rating := null; end if;
  if new.rating is not null and new.rating is distinct from o.rating
     and not (can_edit_training() or exists (select 1 from training_items where id = new.item_id and discussion_by = auth.uid())) then
    raise exception 'Only the person running this discussion or the training lead can rate it.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_training_progress() from public, anon, authenticated;
drop trigger if exists training_progress_guard on public.training_progress;
create trigger training_progress_guard before insert or update on public.training_progress
  for each row execute function public.guard_training_progress();
