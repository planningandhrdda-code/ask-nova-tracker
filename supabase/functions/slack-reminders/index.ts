// Slack shift reminders ("Ask Nova Bot").
//  - action 'tick' (pg_cron every 5 min, header x-cron-key): daily channel picture + personal DMs
//    (before shift, late check-in, idle: no resolved-count change / no supervisor review or update,
//    report: shift ended but daily / final report not submitted, repeated until it is;
//    update: supervisor's periodic update overdue by the grace minutes;
//    lesson: new weekly lesson posted in the channel with its watch-by deadline).
//  - manager actions (signed-in manager): status, slack_users, auto_link, test_dm, post_today, preview.
// Bot token lives in slack_secret (service role only). Options in slack_config. Sent log in slack_sent.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2'
import satori from 'npm:satori@0.12.2'
import { initWasm, Resvg } from 'npm:@resvg/resvg-wasm@2.6.2'
import { dayCard, starsCard } from './card.js'

const APP_URL = 'https://planningandhrdda-code.github.io/ask-nova-tracker/'
const TZ = 'Africa/Cairo'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// ---------- time (Cairo) ----------
function cairo(d = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` }
}
const addDays = (date: string, n: number) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
/** Cairo wall-clock date + HH:MM -> real instant */
function at(date: string, hm: string) {
  const guess = new Date(`${date}T${hm.slice(0, 5)}:00Z`)
  const c = cairo(guess)
  const shown = new Date(`${c.date}T${c.hm}:00Z`)
  return new Date(guess.getTime() - (shown.getTime() - guess.getTime()))
}
const fmt12 = (hm: string) => { const [h, m] = hm.split(':').map(Number); const h12 = h % 12 || 12; return `${h12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}` }
const dayLabel = (date: string) => new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const first = (name: string) => name.split(' ')[0]

// ---------- Slack ----------
async function slack(token: string, method: string, body: Record<string, unknown>, form = false) {
  const r = await fetch(`https://slack.com/api/${method}`, form
    ? { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body as Record<string, string>) }
    : { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) })
  const j = await r.json()
  if (!j.ok) throw new Error(`${method}: ${j.error}`)
  return j
}
async function uploadPng(token: string, channel: string, png: Uint8Array, filename: string, title: string, comment: string) {
  const u = await slack(token, 'files.getUploadURLExternal', { filename, length: String(png.length) }, true)
  const up = await fetch(u.upload_url, { method: 'POST', body: png })
  if (!up.ok) throw new Error('upload failed ' + up.status)
  await slack(token, 'files.completeUploadExternal', { files: [{ id: u.file_id, title }], channel_id: channel, initial_comment: comment })
}

// ---------- picture ----------
let ready: Promise<{ name: string; data: ArrayBuffer; weight: number; style: string }[]> | null = null
function assets() {
  if (!ready) ready = (async () => {
    const wasm = await fetch('https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm')
    await initWasm(wasm)
    return Promise.all([400, 600, 700, 800].map(async (w) => ({
      name: 'Inter', weight: w, style: 'normal',
      data: await (await fetch(`https://cdn.jsdelivr.net/npm/@fontsource/inter@5.1.0/files/inter-latin-${w}-normal.woff`)).arrayBuffer(),
    })))
  })()
  return ready
}
async function renderDay(db: SupabaseClient, date: string, which: 'both' | 'night') {
  const { data } = await db.from('schedule_entries').select('shift, end_time, work_place, profiles!schedule_entries_user_id_fkey(full_name, role, category, active)')
    .eq('work_date', date).eq('approved', true).neq('shift', 'off')
  const rows = (data ?? []).map((r: any) => ({ ...r, p: r.profiles })).filter((r) => r.p?.active !== false)
  const by = (f: (r: any) => boolean) => rows.filter(f).sort((a, b) => a.p.full_name.localeCompare(b.p.full_name))
  const nm = (r: any) => ({ name: r.p.full_name })
  const card: any = { dateLabel: dayLabel(date) }
  if (which === 'both') card.morning = {
    sup: by((r) => r.shift === 'morning' && r.p.role === 'supervisor').map(nm),
    office: by((r) => r.shift === 'morning' && r.p.role === 'assistant' && r.p.category === 'on_ground').map((r) => ({ name: r.p.full_name, tag: r.work_place === 'home' ? 'From home' : 'Office' })),
    online: by((r) => r.shift === 'morning' && r.p.role === 'assistant' && r.p.category !== 'on_ground').map(nm),
  }
  card.night = {
    sup: by((r) => r.shift === 'night' && r.p.role === 'supervisor').map(nm),
    till3: by((r) => r.shift === 'night' && r.p.role === 'assistant' && String(r.end_time ?? '03').slice(0, 2) === '03').map(nm),
    till1: by((r) => r.shift === 'night' && r.p.role === 'assistant' && String(r.end_time ?? '03').slice(0, 2) !== '03').map(nm),
  }
  const fonts = await assets()
  const svg = await satori(dayCard(card) as any, { width: 1200, fonts: fonts as any })
  return { png: new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng(), empty: rows.length === 0 }
}

// ---------- the 5-minute tick ----------
// ---------- end-of-shift stars ----------
const hm12 = (ts: string) => new Date(ts).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })
async function computeStars(db: SupabaseClient, date: string, shift: 'morning' | 'night') {
  const { data: att } = await db.from('attendance').select('user_id, check_in_at, check_out_at, profiles!attendance_user_id_fkey(full_name, role, slack_user_id)').eq('work_date', date).eq('shift', shift)
  const rows = (att ?? []).filter((a: any) => a.profiles?.role === 'assistant')
  if (!rows.length) return null
  const ids = rows.map((a: any) => a.user_id)
  const [{ data: reps }, { data: lives }, { data: revs }] = await Promise.all([
    db.from('assistant_daily_reports').select('assistant_id, chats_resolved').eq('work_date', date).eq('shift', shift).in('assistant_id', ids),
    db.from('live_counts').select('assistant_id, chats_resolved').eq('work_date', date).eq('shift', shift).in('assistant_id', ids),
    db.from('chat_reviews').select('accuracy, clarity, tone, supervision_records!inner(assistant_id, supervisor_shifts!inner(work_date, shift))').eq('supervision_records.supervisor_shifts.work_date', date).eq('supervision_records.supervisor_shifts.shift', shift),
  ])
  const rep = Object.fromEntries((reps ?? []).map((r: any) => [r.assistant_id, r.chats_resolved]))
  const live = Object.fromEntries((lives ?? []).map((r: any) => [r.assistant_id, r.chats_resolved]))
  const list = rows.map((a: any) => {
    const mine = (revs ?? []).filter((r: any) => r.supervision_records?.assistant_id === a.user_id)
    const sc = mine.map((r: any) => [r.accuracy, r.clarity, r.tone].filter((x) => x != null)).filter((x: number[]) => x.length).map((x: number[]) => x.reduce((s, v) => s + v, 0) / x.length)
    const outAt = a.check_out_at ?? null
    const mins = outAt ? Math.round((new Date(outAt).getTime() - new Date(a.check_in_at).getTime()) / 60000) : null
    return {
      id: a.user_id, slack: a.profiles.slack_user_id, name: a.profiles.full_name,
      resolved: Number(rep[a.user_id] ?? live[a.user_id] ?? 0),
      inOut: `${hm12(a.check_in_at)} \u2013 ${outAt ? hm12(outAt) : 'now'}`,
      worked: mins == null ? '\u2014' : `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`,
      reviews: mine.length, score: sc.length ? (sc.reduce((s: number, v: number) => s + v, 0) / sc.length).toFixed(1) : null,
    }
  })
  const total = list.reduce((s, x) => s + x.resolved, 0)
  if (!total) return null
  const stars = list.filter((x) => x.resolved > 0).sort((a, b) => b.resolved - a.resolved).slice(0, 2).map((x) => ({ ...x, share: Math.round((x.resolved / total) * 100) }))
  return { stars, total, people: list.length }
}
async function renderStars(db: SupabaseClient, date: string, shift: 'morning' | 'night', note?: string | null) {
  const st = await computeStars(db, date, shift)
  if (!st) return null
  const night = shift === 'night'
  const fonts = await assets()
  const svg = await satori(starsCard({ dark: night, title: night ? 'Thank you, night shift heroes!' : 'Thank you, morning shift heroes!', shiftLabel: night ? 'Night shift' : 'Morning shift', dateLabel: dayLabel(date), stars: st.stars, total: st.total, people: st.people }) as any, { width: 1200, fonts: fonts as any })
  const who = (p: any) => (p.slack ? `<@${p.slack}>` : `*${p.name}*`)
  const [a, b] = st.stars
  const text = `:star2: *Thank you, ${night ? 'night' : 'morning'} shift team!* :clap:\n` +
    `A big thank you to ${who(a)} for leading the ${night ? 'night' : 'morning'} with *${a.resolved}* resolved chats` +
    (b ? ` and to ${who(b)} with *${b.resolved}*` : '') + `. Amazing work! :trophy:\n` +
    `The whole team resolved *${st.total}* chats this shift. Thank you all for your effort :heart:` +
    (note ? `\n\n${note}` : '')
  return { png: new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng(), text }
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const nextSunday = (date: string) => { const d = new Date(date + 'T12:00:00Z').getUTCDay(); return addDays(date, d === 0 ? 7 : 7 - d) }
function lessonText(l: any) {
  const deadline = l.watch_deadline ?? nextSunday(l.released_on)
  const desc = (l.description ?? '').trim()
  return `<!channel> :books: *This week's lesson is out!*\n\n` +
    `*${esc(l.title)}*\nReleased: ${dayLabel(l.released_on)}\n` +
    (desc ? desc.split('\n').map((x: string) => `> ${esc(x)}`).join('\n') + '\n' : '') +
    (l.link ? `\n:arrow_forward: Watch it on Ednuva: <${l.link}|Open the lesson>\n` : '\n') +
    `\n:alarm_clock: *Deadline: finish watching the whole lesson by ${dayLabel(deadline)}.*\n` +
    `Please start watching today. When you finish, press *I watched it* on the app (Today > This week's lesson): ${APP_URL}\n` +
    `Your supervisor will set the discussion time on the app, and you'll see it under the lesson.`
}

type Entry = { user_id: string; work_date: string; shift: 'morning' | 'night'; start_time: string | null; end_time: string | null; work_place: string | null; p: any }

async function once(db: SupabaseClient, key: string, user_id: string | null, kind: string, send: () => Promise<void>) {
  const { data } = await db.from('slack_sent').insert({ key, user_id, kind }).select('key').maybeSingle()
  if (!data) return false // already sent
  try { await send() } catch (e) {
    // the channel picture is retried on the next tick (e.g. bot not invited yet); DMs are logged as failed
    if (kind === 'channel' || kind === 'stars' || kind === 'lesson') { await db.from('slack_sent').delete().eq('key', key); return false }
    await db.from('slack_sent').update({ ok: false, error: String((e as Error).message ?? e).slice(0, 300) }).eq('key', key)
    return false
  }
  return true
}

async function tick(db: SupabaseClient, token: string, cfg: any, settings: any) {
  const now = new Date()
  const { date: today, hm } = cairo(now)
  const out: string[] = []

  // 1) channel picture(s)
  const postAt = (t: string | null, which: 'both' | 'night', hello: string) => t && hm >= t.slice(0, 5) && now.getTime() - at(today, t).getTime() < 3 * 3600e3
    ? once(db, `channel:${which}:${today}`, null, 'channel', async () => {
        const { png, empty } = await renderDay(db, today, which)
        if (empty) throw new Error('No approved schedule for today')
        await uploadPng(token, cfg.channel_id, png, `shifts-${today}.png`, `Shifts ${today}`, hello)
      }).then((ok) => { if (ok) out.push('channel ' + which) })
    : null
  await postAt(cfg.daily_post_time, 'both', `Good morning team :sunny: Here are today's shifts (${dayLabel(today)}). Please check in on the app when your shift starts: ${APP_URL}`)
  await postAt(cfg.night_post_time, 'night', `Good evening team :crescent_moon: Tonight's shift. Please check in on the app at 8 PM: ${APP_URL}`)

  // end-of-shift thank-you for the top 2 assistants
  const starsAt = async (t: string | null, shift: 'morning' | 'night') => {
    if (!cfg.stars_enabled || !t || hm < t.slice(0, 5) || now.getTime() - at(today, t).getTime() >= 3 * 3600e3) return
    const date = shift === 'night' && t.slice(0, 5) < '12:00' ? addDays(today, -1) : today
    const ok = await once(db, `stars:${shift}:${date}`, null, 'stars', async () => {
      const r = await renderStars(db, date, shift, cfg.stars_note)
      if (!r) return // nobody resolved anything: nothing to post
      await uploadPng(token, cfg.channel_id, r.png, `shift-stars-${date}-${shift}.png`, `Shift stars ${date}`, r.text)
    })
    if (ok) out.push('stars ' + shift)
  }
  await starsAt(cfg.stars_morning_time, 'morning')
  await starsAt(cfg.stars_night_time, 'night')

  // new weekly lesson: post its details + the "watch by" deadline in the channel, once
  if (cfg.lesson_announce) {
    const { data: ls } = await db.from('lessons').select('*').gte('released_on', addDays(today, -7)).order('released_on')
    for (const l of ls ?? []) {
      const ok = await once(db, `lesson:${l.id}`, null, 'lesson', async () => {
        await slack(token, 'chat.postMessage', { channel: cfg.channel_id, text: lessonText(l), unfurl_links: false, unfurl_media: false })
      })
      if (ok) out.push('lesson ' + l.title)
    }
  }

  // 2) personal reminders
  const { data: ents } = await db.from('schedule_entries')
    .select('user_id, work_date, shift, start_time, end_time, work_place, profiles!schedule_entries_user_id_fkey(full_name, role, active, slack_user_id)')
    .in('work_date', [addDays(today, -1), today]).eq('approved', true).neq('shift', 'off')
  const all: Entry[] = (ents ?? []).map((r: any) => ({ ...r, p: r.profiles }))
  const mates = (e: Entry, role: string) => all.filter((x) => x.work_date === e.work_date && x.shift === e.shift && x.p?.role === role && x.p?.active !== false).map((x) => x.p.full_name)

  for (const e of all) {
    if (!e.p?.slack_user_id || e.p.active === false) continue
    const isSup = e.p.role === 'supervisor'
    if (isSup && !cfg.supervisors_too) continue
    if (e.p.role === 'manager') continue
    const startHm = e.shift === 'night'
      ? (e.start_time ?? settings.night_start)
      : e.work_place === 'office' ? settings.morning_onground_start : (e.start_time ?? settings.morning_online_start)
    const endHm = e.shift === 'night' ? (e.end_time ?? settings.night_end) : (e.end_time ?? settings.morning_end)
    const start = at(e.work_date, startHm)
    const end = at(e.shift === 'night' && endHm.slice(0, 5) < '12:00' ? addDays(e.work_date, 1) : e.work_date, endHm)
    const mins = (now.getTime() - start.getTime()) / 60000
    const id = `${e.user_id}:${e.work_date}:${e.shift}`
    const shiftName = e.shift === 'night' ? 'night' : 'morning'
    const dm = (kind: string, key: string, text: string) => once(db, key, e.user_id, kind, async () => { await slack(token, 'chat.postMessage', { channel: e.p.slack_user_id, text }) }).then((ok) => { if (ok) out.push(kind + ' ' + e.p.full_name) })

    // d) after the shift: report not submitted -> DM after report_after_minutes, then every report_every_minutes
    if (now > end) {
      const after = (now.getTime() - end.getTime()) / 60000 - (cfg.report_after_minutes ?? 15)
      if (cfg.dm_report && after >= 0 && after < (cfg.report_max_hours ?? 24) * 60) {
        let worked = false, done = false
        if (isSup) {
          const { data: s } = await db.from('supervisor_shifts').select('check_in_at, final_submitted_at').eq('supervisor_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).maybeSingle()
          worked = !!s?.check_in_at; done = !!s?.final_submitted_at
        } else {
          const [{ data: a }, { data: rep }] = await Promise.all([
            db.from('attendance').select('check_in_at').eq('user_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).maybeSingle(),
            db.from('assistant_daily_reports').select('id').eq('assistant_id', e.user_id).eq('work_date', e.work_date).eq('shift', e.shift).maybeSingle(),
          ])
          worked = !!a?.check_in_at; done = !!rep
        }
        if (worked && !done) {
          const n = Math.floor(after / Math.max(15, cfg.report_every_minutes ?? 60))
          const what = isSup ? 'final shift report' : 'daily report'
          const text = (n === 0
            ? `:memo: ${first(e.p.full_name)}, your ${shiftName} shift ended at *${fmt12(endHm)}* and your *${what}* isn't submitted yet.`
            : `:memo: Reminder ${n + 1}: ${first(e.p.full_name)}, your *${what}* for the ${shiftName} shift of ${dayLabel(e.work_date)} is still missing.`) +
            `\nPlease open the app and submit it now: ${APP_URL}` + (isSup ? '' : '\n(Then check out.)') +
            `\nI'll keep reminding you every ${(cfg.report_every_minutes ?? 60) === 60 ? 'hour' : `${cfg.report_every_minutes} minutes`} until it's submitted.`
          await dm('report', `report:${id}:${n}`, text)
        }
      }
      continue
    }
    if (mins < -(cfg.before_minutes + 10)) continue

    // a) before the shift
    if (cfg.dm_before && mins < 0 && mins >= -cfg.before_minutes) {
      const sups = mates(e, 'supervisor').filter((n) => n !== e.p.full_name)
      const text = isSup
        ? `:wave: Hi ${first(e.p.full_name)}! Your ${shiftName} supervision shift starts at *${fmt12(startHm)}* (until ${fmt12(endHm)}).\n` +
          (sups.length ? `With you: ${sups.join(', ')}.\n` : '') +
          `Assistants on this shift (${mates(e, 'assistant').length}): ${mates(e, 'assistant').join(', ') || '—'}.\nPlease check in on the app when you start: ${APP_URL}`
        : `:wave: Hi ${first(e.p.full_name)}! Your ${shiftName} shift starts at *${fmt12(startHm)}* (until ${fmt12(endHm)}).\n` +
          `Supervisor on shift: ${sups.join(', ') || '—'}.\nPlease check in on the app when you start: ${APP_URL}`
      await dm('before', `before:${id}`, text)
    }

    // check-in + activity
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
        lastUpd = Math.max(new Date(s.check_in_at).getTime(), u?.[0] ? new Date(u[0].created_at).getTime() : 0, coverFrom?.getTime() ?? 0)
        last = Math.max(new Date(s.check_in_at).getTime(), u?.[0] ? new Date(u[0].created_at).getTime() : 0, rv?.[0] ? new Date(rv[0].created_at).getTime() : 0, coverFrom?.getTime() ?? 0)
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

    // b) late: no check-in X minutes after start
    if (cfg.dm_late && !checkIn && mins >= cfg.late_minutes) {
      await dm('late', `late:${id}`, `:alarm_clock: ${first(e.p.full_name)}, your ${shiftName} shift started at *${fmt12(startHm)}* and you haven't checked in on the app yet.\nPlease check in now: ${APP_URL}\nIf you can't make it today, tell your supervisor right away.`)
    }

    // e) supervisors: periodic update overdue (same rule as the app: interval + grace minutes)
    if (isSup && cfg.dm_update && checkIn && !finished && lastUpd && !(coverFrom && now < coverFrom) && !(coverTo && now > coverTo)) {
      const every = Number(settings.update_interval_minutes ?? 60), grace = Number(settings.update_grace_minutes ?? 15)
      const late = (now.getTime() - lastUpd) / 60000 - every
      if (late >= grace) {
        const n = Math.floor((late - grace) / every)
        const lastTxt = hm12(new Date(lastUpd).toISOString())
        await dm('update', `update:${id}:${lastUpd}:${n}`,
          `:hourglass_flowing_sand: ${first(e.p.full_name)}, your *periodic update* is *${Math.round(late)} minutes late* (no update since ${lastTxt}).\nPlease send your update on the app now (My Shift > Periodic update): ${APP_URL}`)
      }
    }

    // c) idle: checked in, no activity for idle_minutes
    if (cfg.dm_idle && checkIn && !finished && last) {
      if (coverFrom && now < coverFrom) continue
      if (coverTo && now > coverTo) continue
      const idle = (now.getTime() - last) / 60000
      if (idle >= cfg.idle_minutes) {
        const n = Math.floor(idle / cfg.idle_minutes)
        const text = isSup
          ? `:clipboard: ${first(e.p.full_name)}, there has been no chat review or update from you on the app for *${Math.round(idle)} minutes*.\nPlease log your reviews and your update: ${APP_URL}`
          : `:bar_chart: ${first(e.p.full_name)}, your *Resolved* count on the app hasn't changed for *${Math.round(idle)} minutes*.\nPlease add each chat you resolve on the app right away: ${APP_URL}\n(If no chats came in, you can ignore this.)`
        await dm('idle', `idle:${id}:${last}:${n}`, text)
      }
    }
  }
  return out
}

// ---------- name matching for auto link ----------
const norm = (s: string) => (s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '')
function autoMatch(profiles: any[], users: any[]) {
  const res: { profile_id: string; full_name: string; slack_id: string; slack_name: string }[] = []
  const taken = new Set(profiles.filter((p) => p.slack_user_id).map((p) => p.slack_user_id))
  for (const p of profiles) {
    if (p.slack_user_id) continue
    const toks = p.full_name.split(/\s+/).map(norm).filter((t: string) => t.length >= 3)
    const full = norm(p.full_name)
    const score = (u: any) => {
      const hay = [u.real_name, u.display_name, u.name, (u.email ?? '').split('@')[0]].map(norm)
      if (hay.some((x) => x && x === full)) return 3
      if (toks.length >= 2 && hay.some((x) => toks.every((t: string) => x.includes(t)))) return 2
      return 0
    }
    const best = users.filter((u) => !taken.has(u.id)).map((u) => ({ u, s: score(u) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)
    if (best.length && (best.length === 1 || best[0].s > best[1].s)) {
      taken.add(best[0].u.id)
      res.push({ profile_id: p.id, full_name: p.full_name, slack_id: best[0].u.id, slack_name: best[0].u.real_name || best[0].u.name })
    }
  }
  return res
}
async function slackUsers(token: string) {
  const users: any[] = []
  let cursor = ''
  do {
    const j = await slack(token, 'users.list', { limit: '200', ...(cursor ? { cursor } : {}) }, true)
    for (const m of j.members) if (!m.deleted && !m.is_bot && m.id !== 'USLACKBOT')
      users.push({ id: m.id, name: m.name, real_name: m.real_name ?? m.profile?.real_name ?? '', display_name: m.profile?.display_name ?? '', email: m.profile?.email ?? '' })
    cursor = j.response_metadata?.next_cursor ?? ''
  } while (cursor)
  return users
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const [{ data: secret }, { data: cfg }, { data: settings }] = await Promise.all([
      db.from('slack_secret').select('*').eq('id', 1).single(),
      db.from('slack_config').select('*').eq('id', 1).single(),
      db.from('app_settings').select('*').eq('id', 1).single(),
    ])
    const body = await req.json().catch(() => ({}))

    if (body.action === 'tick') {
      if (req.headers.get('x-cron-key') !== secret?.cron_key) return json({ error: 'bad key' }, 401)
      if (!cfg?.enabled || !secret?.bot_token) return json({ ok: true, skipped: true })
      return json({ ok: true, sent: await tick(db, secret.bot_token, cfg, settings) })
    }
    if (body.action === 'selftest') { // renders today's picture without sending anything
      if (req.headers.get('x-cron-key') !== secret?.cron_key) return json({ error: 'bad key' }, 401)
      const { png, empty } = await renderDay(db, cairo().date, 'both')
      const st = body.date ? await computeStars(db, body.date, body.shift) : null
      const r = body.date ? await renderStars(db, body.date, body.shift, cfg?.stars_note) : null
      return json({ ok: true, bytes: png.length, empty, stars: st, starsBytes: r?.png.length, starsText: r?.text })
    }

    // manager only below
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: u } = await db.auth.getUser(jwt)
    if (!u?.user) return json({ error: 'Not signed in' }, 401)
    const { data: me } = await db.from('profiles').select('role, active').eq('id', u.user.id).single()
    if (me?.role !== 'manager' || !me.active) return json({ error: 'Manager only' }, 403)
    const token = secret?.bot_token
    const { date: today } = cairo()

    if (body.action === 'preview_stars') {
      const r = await renderStars(db, body.date, body.shift, cfg?.stars_note)
      if (!r) return json({ error: 'No resolved chats for that shift' }, 400)
      let s = ''; for (let i = 0; i < r.png.length; i += 0x8000) s += String.fromCharCode(...r.png.subarray(i, i + 0x8000))
      return json({ png: btoa(s), text: r.text })
    }
    if (body.action === 'preview') {
      const { png } = await renderDay(db, body.date ?? today, body.which ?? 'both')
      let s = ''; for (let i = 0; i < png.length; i += 0x8000) s += String.fromCharCode(...png.subarray(i, i + 0x8000))
      return json({ png: btoa(s) })
    }
    if (!token) return json({ error: 'Save the bot token first' }, 400)

    if (body.action === 'status') {
      const auth = await slack(token, 'auth.test', {})
      let inChannel = false, channelName = ''
      try { const c = await slack(token, 'conversations.info', { channel: cfg.channel_id }, true); inChannel = c.channel?.is_member !== false; channelName = c.channel?.name ?? '' } catch { inChannel = false }
      return json({ ok: true, bot: auth.user, team: auth.team, inChannel, channelName })
    }
    if (body.action === 'slack_users') return json({ users: await slackUsers(token) })
    if (body.action === 'auto_link') {
      const users = await slackUsers(token)
      const { data: profiles } = await db.from('profiles').select('id, full_name, slack_user_id').eq('active', true).neq('role', 'manager')
      const matches = autoMatch(profiles ?? [], users)
      for (const m of matches) await db.from('profiles').update({ slack_user_id: m.slack_id }).eq('id', m.profile_id)
      return json({ linked: matches })
    }
    if (body.action === 'test_dm') {
      const { data: p } = await db.from('profiles').select('full_name, slack_user_id').eq('id', body.user_id).single()
      if (!p?.slack_user_id) return json({ error: 'This person has no Slack account linked' }, 400)
      await slack(token, 'chat.postMessage', { channel: p.slack_user_id, text: `:wave: Hi ${first(p.full_name)}! This is Ask Nova Bot. From now on I'll remind you before your shifts and if you forget to check in or update the app.` })
      return json({ ok: true })
    }
    if (body.action === 'post_today') {
      const { png, empty } = await renderDay(db, today, body.which ?? 'both')
      if (empty) return json({ error: 'No approved schedule for today' }, 400)
      await uploadPng(token, cfg.channel_id, png, `shifts-${today}.png`, `Shifts ${today}`, `Here are today's shifts (${dayLabel(today)}). Please check in on the app when your shift starts: ${APP_URL}`)
      await db.from('slack_sent').upsert({ key: `channel:${body.which ?? 'both'}:${today}`, kind: 'channel', user_id: null })
      return json({ ok: true })
    }
    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500)
  }
})
