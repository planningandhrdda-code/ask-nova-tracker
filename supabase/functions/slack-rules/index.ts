// "Shift rules" picture posted by Ask Nova Bot in the team channel at the start of each shift.
//  - action 'tick' (pg_cron every 5 min, header x-cron-key = slack_secret.cron_key)
//  - action 'post_now' (signed-in manager): post it now (test)
// Options in slack_config (rules_enabled, rules_lang, rules_morning_time, rules_night_time).
// Pictures are served by the site: public/slack/shift-rules-<lang>.png
import { createClient } from 'npm:@supabase/supabase-js@2'

const APP_URL = 'https://planningandhrdda-code.github.io/ask-nova-tracker/'
const TZ = 'Africa/Cairo'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

function cairo(d = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` }
}
const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))

async function slack(token: string, method: string, body: Record<string, unknown>, form = false) {
  const r = await fetch(`https://slack.com/api/${method}`, form
    ? { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body as Record<string, string>) }
    : { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) })
  const j = await r.json()
  if (!j.ok) throw new Error(`${method}: ${j.error}`)
  return j
}

async function postRules(token: string, channel: string, lang: string, shift: 'morning' | 'night') {
  const l = lang === 'en' ? 'en' : 'mix'
  const r = await fetch(`${APP_URL}slack/shift-rules-${l}.png?v=${Date.now()}`)
  if (!r.ok) throw new Error('rules picture not found ' + r.status)
  const png = new Uint8Array(await r.arrayBuffer())
  const night = shift === 'night'
  const text = l === 'en'
    ? `:pushpin: *Shift rules* ${night ? ':crescent_moon: Good evening' : ':sunny: Good morning'} team! Please read the rules before you start, and check in on the app first: ${APP_URL}`
    : `:pushpin: *Shift Rules* ${night ? ':crescent_moon: مساء الخير' : ':sunny: صباح الخير'} يا team! اقروا الـ rules قبل ما تبدأوا، واعملوا check-in على الـ app الأول: ${APP_URL}`
  const u = await slack(token, 'files.getUploadURLExternal', { filename: `shift-rules-${l}.png`, length: String(png.length) }, true)
  const up = await fetch(u.upload_url, { method: 'POST', body: png })
  if (!up.ok) throw new Error('upload failed ' + up.status)
  await slack(token, 'files.completeUploadExternal', { files: [{ id: u.file_id, title: 'Shift rules' }], channel_id: channel, initial_comment: text })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const [{ data: secret }, { data: cfg }] = await Promise.all([
      db.from('slack_secret').select('*').eq('id', 1).single(),
      db.from('slack_config').select('*').eq('id', 1).single(),
    ])
    const body = await req.json().catch(() => ({}))
    const { date: today, hm } = cairo()

    if (body.action === 'tick') {
      if (req.headers.get('x-cron-key') !== secret?.cron_key) return json({ error: 'bad key' }, 401)
      if (!cfg?.enabled || !cfg.rules_enabled || !secret?.bot_token) return json({ ok: true, skipped: true })
      const sent: string[] = []
      for (const [shift, t] of [['morning', cfg.rules_morning_time], ['night', cfg.rules_night_time]] as const) {
        if (!t) continue
        const late = mins(hm) - mins(String(t))
        if (late < 0 || late >= 180) continue // post within 3 hours of the set time
        const key = `rules:${shift}:${today}`
        const { data: ins } = await db.from('slack_sent').insert({ key, user_id: null, kind: 'rules' }).select('key').maybeSingle()
        if (!ins) continue // already posted
        try { await postRules(secret.bot_token, cfg.channel_id, cfg.rules_lang, shift); sent.push(shift) } catch (e) {
          await db.from('slack_sent').delete().eq('key', key) // retry on the next tick
          return json({ ok: false, error: String((e as Error).message ?? e) })
        }
      }
      return json({ ok: true, sent })
    }

    // manager only
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: u } = await db.auth.getUser(jwt)
    if (!u?.user) return json({ error: 'Not signed in' }, 401)
    const { data: me } = await db.from('profiles').select('role, active').eq('id', u.user.id).single()
    if (me?.role !== 'manager' || !me.active) return json({ error: 'Manager only' }, 403)
    if (!secret?.bot_token) return json({ error: 'Save the bot token first' }, 400)
    if (body.action === 'post_now') {
      await postRules(secret.bot_token, cfg.channel_id, body.lang ?? cfg.rules_lang, hm >= '15:00' || hm < '06:00' ? 'night' : 'morning')
      return json({ ok: true })
    }
    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500)
  }
})
