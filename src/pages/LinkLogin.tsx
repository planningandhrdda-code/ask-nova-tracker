import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import NovaSky from '../components/NovaSky'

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
    <NovaSky>
      <div className="space-y-4 text-center lg:text-left">
        <h1 className="text-[26px] max-[359px]:text-[23px] font-bold leading-[1.08] tracking-tight lg:text-[42px]">Ask Nova <br className="hidden lg:block" />Team Tracker</h1>
        {err ? <>
          <p role="alert" className="rounded-xl bg-rose-500/25 px-3 py-2 text-sm text-rose-50 ring-1 ring-rose-300/50">{err}</p>
          <Link to="/login" className="flex h-12 items-center justify-center rounded-2xl bg-white font-bold text-brand-700">Sign in with password</Link>
        </> : <p className="text-lg text-violet-100">Signing you in…</p>}
      </div>
    </NovaSky>
  )
}
