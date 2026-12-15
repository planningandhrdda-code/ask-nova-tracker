-- Reporters can remove their own uploaded files (used when deleting an open incident)
create policy "delete own evidence" on storage.objects for delete to authenticated
using (bucket_id = 'evidence' and (storage.foldername(name))[1] = auth.uid()::text);
