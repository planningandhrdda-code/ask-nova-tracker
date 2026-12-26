import { supabase } from './supabase'

export type Note = { id: string; item_id: string; trainee_id: string; file_name: string; mime: string | null; size_bytes: number; storage_path: string; drive_file_id: string | null; drive_url: string | null; drive_error: string | null; created_at: string }
export const NOTES_BUCKET = 'training-notes'
export const NOTES_MAX_MB = 25

export async function notesCall(body: any) {
  const { data, error } = await supabase.functions.invoke('training-notes', { body })
  if (error) {
    let msg = error.message
    try { msg = (await (error as any).context.json()).error ?? msg } catch { /* keep */ }
    throw new Error(msg)
  }
  return data
}

/** Save the file in the app, then copy it to Google Drive. A Drive problem never loses the file: it stays in the app and is sent later. */
export async function uploadNote(itemId: string, userId: string, file: File) {
  if (file.size > NOTES_MAX_MB * 1024 * 1024) throw new Error(`${file.name} is bigger than ${NOTES_MAX_MB} MB.`)
  if (!file.size) throw new Error(`${file.name} is empty.`)
  const ext = (file.name.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? '').toLowerCase()
  const path = `${userId}/${itemId}/${crypto.randomUUID()}${ext}`
  const { error } = await supabase.storage.from(NOTES_BUCKET).upload(path, file, { contentType: file.type || undefined })
  if (error) throw error
  const stem = ext ? file.name.slice(0, -ext.length) : file.name
  const { data, error: e2 } = await supabase.from('training_notes')
    .insert({ item_id: itemId, trainee_id: userId, file_name: stem.slice(0, 180) + ext, mime: file.type || null, size_bytes: file.size, storage_path: path }).select('id').single()
  if (e2) throw e2
  await notesCall({ action: 'send', id: data.id }).catch(() => {})
}
