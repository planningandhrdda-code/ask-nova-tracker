-- An assistant can only submit a daily report for a shift they checked in to
drop policy "submit report" on assistant_daily_reports;
create policy "submit report" on assistant_daily_reports for insert to authenticated
with check (assistant_id = auth.uid() and exists (
  select 1 from attendance a where a.user_id = auth.uid() and a.work_date = assistant_daily_reports.work_date and a.shift = assistant_daily_reports.shift));
