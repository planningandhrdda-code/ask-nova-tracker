import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

// Opened from a personal link: #/l/<token>. Signs the person in and goes to the app.
export default function LinkLogin() {
  const { token } = useParams()
  const nav = useNavigate()
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.functions.invoke('link-login', { body: { token } })
      let msg = error?.message
      if (error) { try { msg = (await (error as any).context.json()).error ?? msg } catch { /* keep */ } }
      if (msg || !data?.token_hash) return setErr(msg ?? 'This link did not work.')
      const { error: e2 } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: data.token_hash })
      if (e2) return setErr(e2.message)
      nav('/', { replace: true })
    })()
  }, [token])
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="card max-w-sm w-full text-center space-y-3">
        <img src={import.meta.env.BASE_URL + 'favicon.svg?v=2'} className="h-10 w-10 mx-auto" />
        {err ? <>
          <p className="text-rose-600 text-sm">{err}</p>
          <Link to="/login" className="btn-primary inline-flex">Sign in with password</Link>
        </> : <p className="text-slate-500">Signing you in…</p>}
      </div>
    </div>
  )
}
