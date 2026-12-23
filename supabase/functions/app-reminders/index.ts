// Personal shift reminders as app notifications (each one is also pushed to the phone by the notifications trigger).
// Replaces the Slack DMs (Dec 23); the Slack channel posts stay in slack-reminders.
//  - action 'tick' (pg_cron every 5 min, header x-hook-key = push_secret.hook_key):
//    before: X min before the shift · late: no check-in X min after the start · idle: no activity for X min ·
//    update: supervisor's periodic update overdue · report: shift ended, report missing (repeats) ·
//    checkout: report sent but not checked out (repeats; the manager is told once).
// Timing comes from slack_config (before_minutes, late_minutes, idle_minutes, report_*), switches app_* in slack_config.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2'

const TZ = 'Africa/Cairo'
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
function cairo(d = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` }
}
const addDays = (date: string, n: number) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
function at(date: string, hm: string) {
  const guess = new Date(`${date}T${hm.slice(0, 5)}:00Z`)
  const c = cairo(guess)
  return new Date(guess.getTime() - (new Date(`${c.date}T${c.hm}:00Z`).getTime() - guess.getTime()))
}
const fmt12 = (hm: string) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}` }
const hm12 = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })
const day = (date: string) => new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const first = (name: string) => name.split(' ')[0]

type Entry = { user_id: string; work_date: string; shift: 'morning' | 'night'; start_time: string | null; end_time: string | null; work_place: string | null; p: any }

/** Sends once per key (log in slack_sent with an "app:" key). */
async function note(db: SupabaseClient, key: string, userId: string, kind: string, title: string, body: string, link = '/') {
  const { data } = await db.from('slack_sent').insert({ key: 'app:' + key, user_id: userId, kind: 'app_' + kind }).select('key').maybeSingle()
  if (!data) return false
  const { error } = await db.from('notifications').insert({ user_id: userId, kind: 'reminder', title, body, link, dedupe_key: 'rem:' + key })
  if (error) await db.from('slack_sent').update({ ok: false, error: error.message.slice(0, 300) }).eq('key', 'app:' + key)
  return !error
}

async function tick(db: SupabaseClient, cfg: any, settings: any) {
  const now = new Date()
  const { date: today } = cairo(now)
  const out: string[] = []
  const { data: ents } = await db.from('schedule_entries')
    .select('user_id, work_date, shift, start_time, end_time, work_place, profiles!schedule_entries_user_id_fkey(full_name, role, active)')
    .in('work_date', [addDays(today, -1), today]).eq('approved', true).neq('shift', 'off')
  const all: Entry[] = (ents ?? []).map((r: any) => ({ ...r, p: r.profiles }))
  const mates = (e: Entry, role: string) => all.filter((x) => x.work_date === e.work_date && x.shift === e.shift && x.p?.role === role && x.p?.active !== false).map((x) => x.p.full_name)
  const everyRep = Math.max(15, cfg.report_every_minutes ?? 60)

  for (const e of all) {
    if (!e.p || e.p.active === false || (e.p.role !== 'assistant' && e.p.role !== 'supervisor')) continue
    const isSup = e.p.role === 'supervisor'
    if (isSup && !cfg.supervisors_too) continue
    const startHm = e.shift === 'night' ? (e.start_time ?? settings.night_start)
      : e.work_place === 'office' ? settings.morning_onground_start : (e.start_time ?? settings.morning_online_start)
    const endHm = e.shift === 'night' ? (e.end_time ?? settings.night_end) : (e.end_time ?? settings.morning_end)
    const start = at(e.work_date, startHm)
    const end = at(e.shift === 'night' && endHm.slice(0, 5) < '12:00' ? addDays(e.work_date, 1) : e.work_date, endHm)
    const mins = (now.getTime() - start.getTime()) / 60000
    const id = `${e.user_id}:${e.work_date}:${e.shift}`
    const sh = e.shift === 'night' ? 'night' : 'morning'
    const send = (kind: string, key: string, title: string, body: string) => note(db, key, e.user_id, kind, title, body).then((ok) => { if (ok) out.push(kind + ' ' + e.p.full_name) })

    // After the shift: report missing / not checked out.
    if (now > end) {
      const after = (now.getTime() - end.getTime()) / 60000 - (cfg.report_after_minutes ?? 15)
      if (after < 0 || after >= (cfg.report_max_hours ?? 24) * 60) continue
      const n = Math.floor(after / everyRep)
      if (isSup) {
        if (!cfg.app_report) continue
        const { data: s } = await db.from('supervisor_shifts').select('check_in_at, final_submitted_at').eq('supervisor_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).maybeSingle()
        if (s?.check_in_at && !s.final_submitted_at)
          await send('report', `report:${id}:${n}`, `📝 ${n ? `Reminder ${n + 1}: your` : 'Your'} final shift report is missing`, `${sh[0].toUpperCase() + sh.slice(1)} shift of ${day(e.work_date)} ended at ${fmt12(endHm)}. Please submit it now.`)
        continue
      }
      const [{ data: a }, { data: rep }] = await Promise.all([
        db.from('attendance').select('check_in_at, check_out_at').eq('user_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).maybeSingle(),
        db.from('assistant_daily_reports').select('id').eq('assistant_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).maybeSingle(),
      ])
      if (!a?.check_in_at) continue
      if (!rep && cfg.app_report)
        await send('report', `report:${id}:${n}`, `📝 ${n ? `Reminder ${n + 1}: your` : 'Your'} daily report is missing`, `Your ${sh} shift (${day(e.work_date)}) ended at ${fmt12(endHm)}. Please submit your report, then check out.`)
      else if (rep && !a.check_out_at && cfg.app_checkout) {
        await send('checkout', `checkout:${id}:${n}`, `🚪 ${n ? `Reminder ${n + 1}: ` : ''}You haven't checked out yet`, `Your ${sh} shift (${day(e.work_date)}) ended at ${fmt12(endHm)}. Please check out on the app now.`)
        if (n === 0) await db.rpc('notify_managers', { p_kind: 'checkout', p_title: `${e.p.full_name} hasn't checked out (${sh}, ${day(e.work_date)})`, p_body: `Shift ended at ${fmt12(endHm)}.`, p_link: '/', p_key: `nocheckout:${id}` })
      }
      continue
    }
    if (mins < -((cfg.before_minutes ?? 5) + 10)) continue

    // Before the shift.
    if (cfg.app_before && mins < 0 && mins >= -(cfg.before_minutes ?? 5)) {
      const sups = mates(e, 'supervisor').filter((x) => x !== e.p.full_name)
      await send('before', `before:${id}`, `⏰ Your ${isSup ? 'supervision ' : ''}${sh} shift starts at ${fmt12(startHm)}`,
        isSup ? `${sups.length ? `With you: ${sups.join(', ')}. ` : ''}${mates(e, 'assistant').length} assistants on this shift. Please check in when you start.`
          : `Until ${fmt12(endHm)}. Supervisor: ${sups.join(', ') || '—'}. Please check in on the app when you start.`)
    }

    // Check-in and activity.
    let checkIn: string | null = null, last: number | null = null, lastUpd: number | null = null, finished = false, coverFrom: Date | null = null, coverTo: Date | null = null
    if (isSup) {
      const { data: s } = await db.from('supervisor_shifts').select('id, check_in_at, final_submitted_at, cover_from, cover_to').eq('supervisor_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).maybeSingle()
      if (s) {
        checkIn = s.check_in_at; finished = !!s.final_submitted_at
        const tAt = (t: string) => at(e.shift === 'night' && t.slice(0, 5) < '12:00' ? addDays(e.work_date, 1) : e.work_date, t)
        if (s.cover_from) coverFrom = tAt(s.cover_from)
        if (s.cover_to) coverTo = tAt(s.cover_to)
        const [{ data: u }, { data: rv }] = await Promise.all([
          db.from('supervisor_updates').select('created_at').eq('supervisor_shift_id', s.id).order('created_at', { ascending: false }).limit(1),
          db.from('chat_reviews').select('created_at, supervision_records!inner(supervisor_shift_id)').eq('supervision_records.supervisor_shift_id', s.id).order('created_at', { ascending: false }).limit(1),
        ])
        const t0 = Math.max(new Date(s.check_in_at).getTime(), coverFrom?.getTime() ?? 0)
        lastUpd = Math.max(t0, u?.[0] ? new Date(u[0].created_at).getTime() : 0)
        last = Math.max(lastUpd, rv?.[0] ? new Date(rv[0].created_at).getTime() : 0)
      }
    } else {
      const { data: a } = await db.from('attendance').select('check_in_at, check_out_at').eq('user_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).maybeSingle()
      if (a) {
        checkIn = a.check_in_at; finished = !!a.check_out_at
        const [{ data: rep }, { data: log }] = await Promise.all([
          db.from('assistant_daily_reports').select('id').eq('assistant_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).maybeSingle(),
          db.from('resolved_count_log').select('at').eq('assistant_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).order('at', { ascending: false }).limit(1),
        ])
        if (rep) finished = true
        last = Math.max(new Date(a.check_in_at).getTime(), log?.[0] ? new Date(log[0].at).getTime() : 0)
      }
    }

    // Late check-in.
    if (cfg.app_late && !checkIn && mins >= (cfg.late_minutes ?? 10))
      await send('late', `late:${id}`, `⏰ You haven't checked in yet`, `Your ${sh} shift started at ${fmt12(startHm)}. Please check in now. If you can't make it, tell your supervisor right away.`)

    const inHours = !(coverFrom && now < coverFrom) && !(coverTo && now > coverTo)
    // Supervisor: periodic update overdue.
    if (isSup && cfg.app_update && checkIn && !finished && lastUpd && inHours) {
      const every = Number(settings.update_interval_minutes ?? 60), grace = Number(settings.update_grace_minutes ?? 15)
      const late = (now.getTime() - lastUpd) / 60000 - every
      if (late >= grace) {
        const n = Math.floor((late - grace) / every)
        await send('update', `update:${id}:${lastUpd}:${n}`, `⏳ Your periodic update is ${Math.round(late)} min late`, `No update since ${hm12(lastUpd)}. Please send it now (My Shift > Periodic update).`)
      }
    }
    // No activity for a while.
    if (cfg.app_idle && checkIn && !finished && last && inHours) {
      const idle = (now.getTime() - last) / 60000
      if (idle >= (cfg.idle_minutes ?? 60)) {
        const n = Math.floor(idle / (cfg.idle_minutes ?? 60))
        await send('idle', `idle:${id}:${last}:${n}`, isSup ? `📋 No review or update for ${Math.round(idle)} min` : `📊 Your Resolved count hasn't changed for ${Math.round(idle)} min`,
          isSup ? 'Please log your chat reviews and your update.' : 'Please add each chat you resolve right away. If no chats came in, ignore this.')
      }
    }
  }
  return out
}

Deno.serve(async (req) => {
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const [{ data: sec }, { data: cfg }, { data: settings }] = await Promise.all([
      db.from('push_secret').select('hook_key').eq('id', 1).single(),
      db.from('slack_config').select('*').eq('id', 1).single(),
      db.from('app_settings').select('*').eq('id', 1).single(),
    ])
    if (!sec || req.headers.get('x-hook-key') !== sec.hook_key) return json({ error: 'forbidden' }, 403)
    if (!cfg?.app_reminders) return json({ ok: true, skipped: true })
    return json({ ok: true, sent: await tick(db, cfg, settings) })
  } catch (e: any) {
    console.error(e)
    return json({ error: e?.message ?? String(e) }, 500)
  }
})
