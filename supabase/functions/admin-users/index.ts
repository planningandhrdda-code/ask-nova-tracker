// Account administration.
//  - create / reset_password: Academic Manager only.
//  - change_own_password: any signed-in user (must confirm the current password).
//  - my_link / new_link: any signed-in user gets (or replaces) their personal sign-in link token.
// Every password set here is also saved in account_passwords (readable by the manager only).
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
    if (!me?.active) return json({ error: 'Account inactive' }, 403)
    const body = await req.json()
    const savePw = (user_id: string, password: string) =>
      admin.from('account_passwords').upsert({ user_id, password, updated_at: new Date().toISOString(), updated_by: u.user.id })
    const pwOk = (p: unknown) => String(p ?? '').length >= 8

    if (body.action === 'change_own_password') {
      if (!pwOk(body.new_password)) return json({ error: 'Password must be at least 8 characters' }, 400)
      const anon = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!)
      const { error: bad } = await anon.auth.signInWithPassword({ email: u.user.email!, password: String(body.current_password ?? '') })
      if (bad) return json({ error: 'Current password is wrong' }, 400)
      const { error } = await admin.auth.admin.updateUserById(u.user.id, { password: body.new_password })
      if (error) return json({ error: error.message }, 400)
      await savePw(u.user.id, body.new_password)
      return json({ ok: true })
    }

    if (body.action === 'my_link' || body.action === 'new_link') {
      const fresh = () => { const b = new Uint8Array(32); crypto.getRandomValues(b); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
      if (body.action === 'my_link') {
        const { data } = await admin.from('personal_links').select('token, created_at, last_used_at').eq('user_id', u.user.id).maybeSingle()
        if (data) return json(data)
      }
      const row = { user_id: u.user.id, token: fresh(), created_at: new Date().toISOString(), last_used_at: null }
      const { error } = await admin.from('personal_links').upsert(row)
      if (error) return json({ error: error.message }, 400)
      return json(row)
    }

    if (me.role !== 'manager') return json({ error: 'Only the Academic Manager can do this' }, 403)

    if (body.action === 'create') {
      const username = String(body.username ?? '').trim().toLowerCase()
      if (!/^[a-z0-9._-]{2,40}$/.test(username)) return json({ error: 'Username: lowercase letters, numbers, dot, dash' }, 400)
      if (!pwOk(body.password)) return json({ error: 'Password must be at least 8 characters' }, 400)
      const { data, error } = await admin.auth.admin.createUser({ email: `${username}@${DOMAIN}`, password: body.password, email_confirm: true })
      if (error) return json({ error: error.message.includes('already') ? 'This username is taken' : error.message }, 400)
      const p = body.profile ?? {}
      const { error: e2 } = await admin.from('profiles').insert({
        id: data.user.id, username, full_name: p.full_name, role: p.role ?? 'assistant', category: p.category ?? null,
        discussion_supervisor_id: p.discussion_supervisor_id ?? null, is_newcomer: !!p.is_newcomer,
        daily_resolved_target: p.daily_resolved_target ?? null, active: p.active !== false,
      })
      if (e2) { await admin.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400) }
      await savePw(data.user.id, body.password)
      return json({ id: data.user.id })
    }
    if (body.action === 'reset_password') {
      if (!pwOk(body.password)) return json({ error: 'Password must be at least 8 characters' }, 400)
      const { error } = await admin.auth.admin.updateUserById(body.user_id, { password: body.password })
      if (error) return json({ error: error.message }, 400)
      await savePw(body.user_id, body.password)
      return json({ ok: true })
    }
    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
