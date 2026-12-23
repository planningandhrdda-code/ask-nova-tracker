// Phone notifications (Web Push) for Ask Nova Tracker.
//  - action 'notification' (from the DB trigger on notifications, header x-hook-key): push that notification to the person's devices.
//  - action 'push' (from DB triggers, header x-hook-key): push {title, body, link, tag} to user_ids (e.g. a shift chat message).
//  - action 'keys' (signed-in user): make sure the VAPID key pair exists and return the public key.
//  - action 'test' (signed-in user): send a test notification to the caller's devices.
// Keys live in push_secret (service role only). The private key is made here and never leaves the server.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const SITE = 'https://planningandhrdda-code.github.io/ask-nova-tracker/'
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

async function keys() {
  const { data } = await db.from('push_secret').select('*').eq('id', 1).single()
  if (data?.vapid_public && data?.vapid_private) return data
  const k = webpush.generateVAPIDKeys()
  // Only fill them in if still empty (two first calls at once must not make two different pairs).
  await db.from('push_secret').update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq('id', 1).is('vapid_public', null)
  return (await db.from('push_secret').select('*').eq('id', 1).single()).data
}

async function sendTo(userId: string, payload: Record<string, unknown>) {
  const k = await keys()
  webpush.setVapidDetails(SITE, k.vapid_public, k.vapid_private)
  const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', userId)
  let sent = 0
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 6 * 3600, urgency: 'high' })
      sent++
      await db.from('push_subscriptions').update({ last_ok_at: new Date().toISOString() }).eq('id', s.id)
    } catch (e: any) {
      // 404 / 410 = the phone or browser dropped this subscription: forget it.
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from('push_subscriptions').delete().eq('id', s.id)
      else console.error('push failed', e?.statusCode, e?.body ?? e?.message)
    }
  }
  return { sent, devices: subs?.length ?? 0 }
}

const linkUrl = (link?: string | null) => SITE + '#' + (link && link.startsWith('/') ? link : '/notifications')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const body = await req.json().catch(() => ({}))
    if (body.action === 'notification' || body.action === 'push') {
      const { data: sec } = await db.from('push_secret').select('hook_key').eq('id', 1).single()
      if (!sec || req.headers.get('x-hook-key') !== sec.hook_key) return json({ error: 'forbidden' }, 403)
      if (body.action === 'push') {
        let sent = 0
        for (const uid of (body.user_ids ?? []) as string[]) sent += (await sendTo(uid, { title: body.title, body: body.body ?? '', url: linkUrl(body.link), tag: body.tag })).sent
        return json({ sent })
      }
      const { data: n } = await db.from('notifications').select('*').eq('id', body.id).single()
      if (!n) return json({ error: 'not found' }, 404)
      const { count } = await db.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', n.user_id).is('read_at', null)
      return json(await sendTo(n.user_id, { title: n.title, body: n.body ?? '', url: linkUrl(n.link), tag: n.kind + ':' + n.id, badge: count ?? 0 }))
    }
    // Signed-in user actions.
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: u } = await db.auth.getUser(token)
    if (!u?.user) return json({ error: 'Please sign in again' }, 401)
    if (body.action === 'keys') return json({ publicKey: (await keys()).vapid_public })
    if (body.action === 'test') return json(await sendTo(u.user.id, { title: 'Ask Nova ✓', body: 'Phone notifications are on. You will get your app notifications here.', url: linkUrl('/notifications'), tag: 'test' }))
    return json({ error: 'unknown action' }, 400)
  } catch (e: any) {
    console.error(e)
    return json({ error: e?.message ?? String(e) }, 500)
  }
})
