-- The Monthly Report reads every chat review of the month. The read rules on these three tables asked "is this a manager
-- or supervisor?" once for every row (3,349 reviews and growing), so the page took about 18 seconds to open.
-- Written as (select …) the database asks once per request. Who can see what does not change.
-- These are three of the rules in the wider "faster reads" work (0057), which is on hold.
set local lock_timeout = '3s';

alter policy "read chat reviews" on chat_reviews using ((select is_staff()) or exists (select 1 from supervision_records r where r.id = chat_reviews.record_id and r.assistant_id = (select auth.uid())));
alter policy "read records" on supervision_records using (assistant_id = (select auth.uid()) or (select is_staff()));
alter policy "read sup shifts" on supervisor_shifts using ((select is_staff()));
