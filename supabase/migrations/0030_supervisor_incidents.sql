-- Applied 2026-12-20 (user request) as two MCP migrations: 0030_supervisor_incident_type + 0031_supervisor_incident_policies.
alter type incident_type add value if not exists 'supervisor';
-- (separate transaction)
alter policy "report incident" on incidents
  with check (reported_by = auth.uid() and (type not in ('misconduct', 'supervisor') or is_staff()));
alter policy "read incidents" on incidents
  using (reported_by = auth.uid() or is_manager() or assigned_to = auth.uid() or (is_staff() and type <> 'supervisor'));
alter policy "read attachments" on incident_attachments
  using (is_manager() or exists (select 1 from incidents i where i.id = incident_attachments.incident_id
    and (i.reported_by = auth.uid() or i.assigned_to = auth.uid() or (is_staff() and i.type <> 'supervisor'))));
