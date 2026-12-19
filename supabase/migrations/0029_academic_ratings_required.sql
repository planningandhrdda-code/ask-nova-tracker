-- Applied 2026-12-19 (user request): academic chats must have accuracy, clarity and tone ratings (new reviews only; old rows untouched).
create or replace function public.require_academic_ratings() returns trigger language plpgsql as $$
begin
  if new.is_academic is true and (new.accuracy is null or new.clarity is null or new.tone is null) then
    raise exception 'Academic question: Scientific accuracy, Clarity and Tone ratings are required.';
  end if;
  return new;
end $$;
create trigger require_academic_ratings before insert on public.chat_reviews
  for each row execute function public.require_academic_ratings();
