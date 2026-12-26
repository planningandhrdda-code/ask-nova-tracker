-- Coverage target per assistant is now 75% (was 50%), matching the app's colours:
-- the "reviews done" alert goes out while the supervisor is still under 75% of the assistant's resolved chats.
-- It is sent in the last hour of the shift (was the last two hours).
do $mig$
declare
  d text := pg_get_functiondef('public.run_alerts()'::regprocedure);
  n text;
begin
  n := replace(d, 'ceil(r.resolved * 0.5)', 'ceil(r.resolved * 0.75)');
  n := replace(n, ''' (half of '' || r.resolved', ''' (75% of '' || r.resolved');
  n := replace(n, 'shift_end_ts(s.work_date, s.shift) - interval ''2 hours''', 'shift_end_ts(s.work_date, s.shift) - interval ''1 hour''');
  if position('r.resolved * 0.75' in n) = 0 or position('(75% of ' in n) = 0
     or position('- interval ''1 hour'' and shift_end_ts' in n) = 0 or position('2 hours' in n) > 0 then
    raise exception 'run_alerts() does not have the expected coverage rule';
  end if;
  execute n;
end $mig$;
