-- Extra line appended to the Shift stars message (editable). Applied via MCP.
alter table slack_config add column if not exists stars_note text not null default ':white_check_mark: Reminder: don''t forget to *check out* on the app and submit your daily report before you leave.';
