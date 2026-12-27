-- Speed: the read rules asked "who is this person?" (is_staff(), is_manager(), auth.uid() …) once for EVERY row.
-- Written as (select …) the database asks once per request. Who can see what does not change.
-- Measured on the live data (rolled back): reviews list 614 -> 11 ms, supervision list 649 -> 63 ms, audit log 2244 -> 14 ms,
-- with the same number of visible rows in every table for the manager, a supervisor, an assistant and a trainee.
set local lock_timeout = '3s';

alter policy "manager reads passwords" on account_passwords using ((select is_manager()));
alter policy "read reports" on assistant_daily_reports using (assistant_id = (select auth.uid()) or (select is_staff()));
alter policy "manager folders" on attachment_folders using ((select is_manager()));
alter policy "read attendance" on attendance using (user_id = (select auth.uid()) or (select is_staff()));
alter policy "manager reads audit" on audit_log using ((select is_manager()));
alter policy "read chat reviews" on chat_reviews using ((select is_staff()) or exists (select 1 from supervision_records r where r.id = chat_reviews.record_id and r.assistant_id = (select auth.uid())));
alter policy "manager reads custom notifications" on custom_notifications using ((select is_manager()));
alter policy "read disc attendance" on discussion_attendance using (assistant_id = (select auth.uid()) or (select is_staff()));
alter policy "write disc attendance" on discussion_attendance using (exists (select 1 from discussion_sessions d where d.id = discussion_attendance.session_id and (d.supervisor_id = (select auth.uid()) or (select is_manager()))));
alter policy "manager reads drive config" on drive_config using ((select is_manager()));
alter policy "manager writes ednuva stats" on ednuva_agent_stats using ((select is_manager()));
alter policy "read ednuva stats" on ednuva_agent_stats using (assistant_id = (select auth.uid()) or (select is_staff()));
alter policy "manager writes ednuva imports" on ednuva_imports using ((select is_manager()));
alter policy "staff read ednuva imports" on ednuva_imports using ((select is_staff()));
alter policy "read own or manager" on help_requests using (requester_id = (select auth.uid()) or (select is_manager()));
alter policy "read attachments" on incident_attachments using ((select is_manager()) or exists (select 1 from incidents i where i.id = incident_attachments.incident_id and (i.reported_by = (select auth.uid()) or i.assigned_to = (select auth.uid()) or ((select is_staff()) and i.type <> 'supervisor'))));
alter policy "read incidents" on incidents using (reported_by = (select auth.uid()) or (select is_manager()) or assigned_to = (select auth.uid()) or ((select is_staff()) and type <> 'supervisor'));
alter policy "read views" on lesson_views using (user_id = (select auth.uid()) or (select is_staff()));
alter policy "manage lessons" on lessons using ((select is_manager()));
alter policy "read own or staff" on live_counts using (assistant_id = (select auth.uid()) or (select is_staff()));
alter policy "read low shift" on low_shift_requests using (user_id = (select auth.uid()) or (select is_staff()));
alter policy "manager material links" on material_links using ((select is_manager()));
alter policy "read material links" on material_links using ((select is_manager()) or (visible_to in ('staff', 'team') and (select is_staff())) or (visible_to = 'team' and (select my_role()) = 'assistant'));
alter policy "read evals" on monthly_evaluations using (assistant_id = (select auth.uid()) or (select is_staff()));
alter policy "read own notifications" on notifications using (user_id = (select auth.uid()));
alter policy "manager writes profiles" on profiles using ((select is_manager()));
alter policy "own push read" on push_subscriptions using (user_id = (select auth.uid()) or (select is_manager()));
alter policy "read corrections" on report_corrections using (requested_by = (select auth.uid()) or (select is_staff()));
alter policy "staff read count log" on resolved_count_log using ((select is_staff()));
alter policy "read change req" on schedule_change_requests using (user_id = (select auth.uid()) or (select is_staff()));
alter policy "read schedule" on schedule_entries using (user_id = (select auth.uid()) or (select is_staff()));
alter policy "staff read assignments" on shift_assignments using ((select is_staff()));
alter policy "manager reads slack config" on slack_config using ((select is_manager()));
alter policy "manager reads slack log" on slack_sent using ((select is_manager()));
alter policy "read spot checks" on spot_checks using (supervisor_id = (select auth.uid()) or (select is_manager()));
alter policy "manager student files" on student_files using ((select is_manager()));
alter policy "read records" on supervision_records using (assistant_id = (select auth.uid()) or (select is_staff()));
alter policy "read sup shifts" on supervisor_shifts using ((select is_staff()));
alter policy "read updates" on supervisor_updates using ((select is_staff()));
alter policy "edit items" on training_items using ((select can_edit_training()));
alter policy "read items" on training_items using ((select is_staff()) or in_training_plan(plan_id));
alter policy "read notes" on training_notes using (trainee_id = (select auth.uid()) or (select is_staff()));
alter policy "edit plan trainees" on training_plan_trainees using ((select can_edit_training()));
alter policy "read plan trainees" on training_plan_trainees using (trainee_id = (select auth.uid()) or (select is_staff()));
alter policy "edit plans" on training_plans using ((select can_edit_training()));
alter policy "read plans" on training_plans using ((select is_staff()) or in_training_plan(id));
alter policy "read progress" on training_progress using (trainee_id = (select auth.uid()) or (select is_staff()));
