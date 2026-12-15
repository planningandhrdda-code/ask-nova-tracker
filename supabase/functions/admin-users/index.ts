// Manager-only user administration: create accounts and reset passwords.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const DOMAIN = 'ask-nova.team'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: u } = await admin.auth.getUser(token)
    if (!u?.user) return json({ error: 'Not signed in' }, 401)
    const { data: me } = await admin.from('profiles').select('role, active').eq('id', u.user.id).single()
    if (me?.role !== 'manager' || !me.active) return json({ error: 'Only the Academic Manager can do this' }, 403)

    const body = await req.json()
    if (body.action === 'create') {
      const username = String(body.username ?? '').trim().toLowerCase()
      if (!/^[a-z0-9._-]{2,40}$/.test(username)) return json({ error: 'Username: lowercase letters, numbers, dot, dash' }, 400)
      if (String(body.password ?? '').length < 8) return json({ error: 'Password must be at least 8 characters' }, 400)
      const { data, error } = await admin.auth.admin.createUser({ email: `${username}@${DOMAIN}`, password: body.password, email_confirm: true })
      if (error) return json({ error: error.message.includes('already') ? 'This username is taken' : error.message }, 400)
      const p = body.profile ?? {}
      const { error: e2 } = await admin.from('profiles').insert({
        id: data.user.id, username, full_name: p.full_name, role: p.role ?? 'assistant', category: p.category ?? null,
        discussion_supervisor_id: p.discussion_supervisor_id ?? null, is_newcomer: !!p.is_newcomer,
        daily_resolved_target: p.daily_resolved_target ?? null, active: p.active !== false,
      })
      if (e2) { await admin.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400) }
      return json({ id: data.user.id })
    }
    if (body.action === 'reset_password') {
      if (String(body.password ?? '').length < 8) return json({ error: 'Password must be at least 8 characters' }, 400)
      const { error } = await admin.auth.admin.updateUserById(body.user_id, { password: body.password })
      if (error) return json({ error: error.message }, 400)
      return json({ ok: true })
    }
    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
