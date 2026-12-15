// Signs a person in from their personal link (#/l/<token>). No login needed to call it.
// Returns a one-time magic-link token hash; the app exchanges it for a session with verifyOtp.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { token } = await req.json()
    if (typeof token !== 'string' || token.length < 30) return json({ error: 'This link is not valid.' }, 400)
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: link } = await admin.from('personal_links').select('user_id').eq('token', token).maybeSingle()
    if (!link) return json({ error: 'This link is not valid any more. Ask for your new link or sign in with your password.' }, 404)
    const { data: prof } = await admin.from('profiles').select('active').eq('id', link.user_id).single()
    if (!prof?.active) return json({ error: 'This account is inactive.' }, 403)
    const { data: u, error: ue } = await admin.auth.admin.getUserById(link.user_id)
    if (ue || !u?.user?.email) return json({ error: 'Account not found.' }, 404)
    const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: u.user.email })
    if (error) return json({ error: error.message }, 400)
    await admin.from('personal_links').update({ last_used_at: new Date().toISOString() }).eq('user_id', link.user_id)
    return json({ token_hash: data.properties.hashed_token })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
