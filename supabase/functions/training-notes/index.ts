// Training notes <-> Google Drive. The app uploads the file to the private bucket training-notes first, then calls this.
//  - send {id}:    copy one note to Drive (the trainee who owns it, or staff)
//  - delete {id}:  remove the note from the app and move its Drive copy to the bin (owner, manager or training lead)
//  - test:         manager checks the Drive connection
//  - sync:         manager / training lead sends every note that isn't in Drive yet
// Drive is reached through a Google Apps Script web app (drive_config.script_url) that runs as the folder's owner.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const BUCKET = 'training-notes'

async function callDrive(cfg: any, body: Record<string, unknown>) {
  if (!cfg?.script_url || !cfg?.folder_id) throw new Error('Google Drive is not connected yet')
  const r = await fetch(cfg.script_url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: cfg.script_key, folder: cfg.folder_id, ...body }), signal: AbortSignal.timeout(100000),
  })
  const text = await r.text()
  let out: any
  try { out = JSON.parse(text) } catch { throw new Error('Google did not answer as expected. Check that the script is deployed with access "Anyone".') }
  if (!out.ok) throw new Error(out.error ?? 'Google Drive refused the file')
  return out
}

async function sendNote(db: SupabaseClient, cfg: any, note: any) {
  if (note.drive_file_id) return { ok: true, drive_url: note.drive_url }
  try {
    const { data: file, error } = await db.storage.from(BUCKET).download(note.storage_path)
    if (error || !file) throw new Error('The uploaded file was not found')
    const data = encodeBase64(new Uint8Array(await file.arrayBuffer()))
    const out = await callDrive(cfg, {
      action: 'upload', note: note.id, subfolder: note.trainee.full_name, name: `${note.item.title} - ${note.file_name}`,
      mime: note.mime || 'application/octet-stream', data,
    })
    await db.from('training_notes').update({ drive_file_id: out.id, drive_url: out.url, drive_error: null }).eq('id', note.id)
    return { ok: true, drive_url: out.url }
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300)
    await db.from('training_notes').update({ drive_error: msg }).eq('id', note.id)
    return { ok: false, error: msg }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: u } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace('Bearer ', ''))
    if (!u?.user) return json({ error: 'Not signed in' }, 401)
    const { data: me } = await db.from('profiles').select('id, role, active, training_lead').eq('id', u.user.id).single()
    if (!me?.active) return json({ error: 'Account inactive' }, 403)
    const staff = me.role === 'manager' || me.role === 'supervisor'
    const editor = me.role === 'manager' || !!me.training_lead
    const body = await req.json()
    const { data: cfg } = await db.from('drive_config').select('*').eq('id', 1).single()
    const cols = '*, item:training_items(title), trainee:profiles(full_name)'

    if (body.action === 'test') {
      if (me.role !== 'manager') return json({ error: 'Only the Academic Manager can do this' }, 403)
      try { const out = await callDrive(cfg, { action: 'test' }); return json({ ok: true, folder: out.folder }) }
      catch (e) { return json({ ok: false, error: (e as Error).message }) }
    }
    if (body.action === 'sync') {
      if (!editor) return json({ error: 'Only the training team can do this' }, 403)
      const { data: notes } = await db.from('training_notes').select(cols).is('drive_file_id', null).order('created_at').limit(10)
      let sent = 0; let error: string | null = null
      for (const n of notes ?? []) { const r = await sendNote(db, cfg, n); if (r.ok) sent++; else error = r.error ?? null }
      return json({ ok: !error, sent, error })
    }

    const { data: note } = await db.from('training_notes').select(cols).eq('id', String(body.id ?? '')).maybeSingle()
    if (!note) return json({ error: 'This file no longer exists' }, 404)
    if (body.action === 'send') {
      if (note.trainee_id !== me.id && !staff) return json({ error: 'Not allowed' }, 403)
      return json(await sendNote(db, cfg, note))
    }
    if (body.action === 'delete') {
      if (note.trainee_id !== me.id && !editor) return json({ error: 'Not allowed' }, 403)
      if (note.drive_file_id) {
        try { await callDrive(cfg, { action: 'trash', id: note.drive_file_id, note: note.id }) }
        catch (e) { return json({ error: `Could not remove it from Google Drive: ${(e as Error).message}` }, 502) }
      }
      await db.storage.from(BUCKET).remove([note.storage_path])
      const { error } = await db.from('training_notes').delete().eq('id', note.id)
      if (error) return json({ error: error.message }, 400)
      return json({ ok: true })
    }
    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
