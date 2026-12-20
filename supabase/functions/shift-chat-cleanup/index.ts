// Deletes shift-chat messages (and their photos / voice notes) once their shift is over.
// Announcements are kept. Called hourly by pg_cron (job "shift-chat-cleanup") with the x-cleanup-key header.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cairo = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) }
}
const addDays = (d: string, n: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

Deno.serve(async (req) => {
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  // The key lives in private.app_secrets; pg_cron sends it.
  const { data: ok } = await sb.rpc('shift_chat_cleanup_key_ok', { k: req.headers.get('x-cleanup-key') ?? '' })
  if (ok !== true) return new Response('forbidden', { status: 403 })
  // Current shift (same rule as the app): before 6 AM = last night's shift; from 7 PM = tonight; else morning.
  const { date, hour } = cairo()
  const cur = hour < 6 ? { d: addDays(date, -1), s: 'night' } : hour >= 19 ? { d: date, s: 'night' } : { d: date, s: 'morning' }
  const old = `work_date.lt.${cur.d}` + (cur.s === 'night' ? `,and(work_date.eq.${cur.d},shift.eq.morning)` : '')

  let removedMsgs = 0, removedFiles = 0
  for (;;) {
    const { data, error } = await sb.from('shift_chat_messages').select('id, media_path').eq('is_announcement', false).or(old).limit(500)
    if (error) return new Response(error.message, { status: 500 })
    if (!data?.length) break
    const files = data.map((m) => m.media_path).filter(Boolean) as string[]
    for (let i = 0; i < files.length; i += 100) { const r = await sb.storage.from('shift-chat').remove(files.slice(i, i + 100)); if (!r.error) removedFiles += r.data?.length ?? 0 }
    // Replies pointing at a deleted message just lose the quote (on delete set null).
    const { error: e2 } = await sb.from('shift_chat_messages').delete().in('id', data.map((m) => m.id))
    if (e2) return new Response(e2.message, { status: 500 })
    removedMsgs += data.length
    if (data.length < 500) break
  }
  await sb.from('shift_chat_reads').delete().or(old)
  return Response.json({ current: cur, removedMsgs, removedFiles })
})
