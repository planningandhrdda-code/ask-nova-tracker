import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Link2 } from 'lucide-react'
import { supabase, usernameToEmail } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import NovaSky from '../components/NovaSky'

// Light-on-dark controls for this page only. 16px text: iPhones zoom the page in on anything smaller.
const lab = 'mb-1.5 block text-[13px] font-semibold text-violet-100'
const field = 'dark-field h-12 w-full rounded-2xl border border-white/25 bg-white/10 px-4 text-base text-white outline-none placeholder:text-white/50 focus:border-white focus:ring-2 focus:ring-white/30'
const main = 'flex h-12 w-full items-center justify-center rounded-2xl bg-white text-base font-bold text-brand-700 transition hover:bg-brand-50 focus-visible:ring-4 focus-visible:ring-white/40 disabled:opacity-60'
const second = 'flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-white/30 text-sm font-semibold text-white transition hover:bg-white/10'
const problem = 'rounded-xl bg-rose-500/25 px-3 py-2 text-sm text-rose-50 ring-1 ring-rose-300/50'

export default function Login() {
  const { session } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showLink, setShowLink] = useState(false)
  const [link, setLink] = useState('')
  const [linkErr, setLinkErr] = useState<string | null>(null)
  const nav = useNavigate()
  if (session) return <Navigate to="/" replace />

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(username), password })
    if (error) setError('Wrong username or password.')
    setBusy(false)
  }

  return (
    <NovaSky>
      <form onSubmit={submit} className="space-y-4">
        <div className="mb-4 text-center lg:mb-7 lg:text-left">
          <h1 className="text-[26px] max-[359px]:text-[23px] font-bold leading-[1.08] tracking-tight lg:text-[42px]">Ask Nova <br className="hidden lg:block" />Team Tracker</h1>
          <p className="mt-1.5 text-sm text-violet-200 lg:mt-2">Daif Academy · Academic Support</p>
        </div>
        <label className="block"><span className={lab}>Username</span>
          <input className={field} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" autoFocus required /></label>
        <label className="block"><span className={lab}>Password</span>
          <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
        {error && <div role="alert" className={problem}>{error}</div>}
        <button className={main} disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {!showLink ? <button type="button" className={second} onClick={() => setShowLink(true)}><Link2 size={16} /> Sign in with my personal link</button> : <div className="space-y-3 border-t border-white/15 pt-4">
          <label className="block"><span className={lab}>Paste your personal link</span>
            <input className={field} value={link} onChange={(e) => { setLink(e.target.value); setLinkErr(null) }} placeholder="https://…/#/l/…" autoCapitalize="none" autoCorrect="off" /></label>
          {linkErr && <div role="alert" className={problem}>{linkErr}</div>}
          <button type="button" className={second} onClick={() => {
            const m = link.trim().match(/#\/l\/([A-Za-z0-9_-]+)/) ?? link.trim().match(/^([A-Za-z0-9_-]{16,})$/)
            if (!m) return setLinkErr('This is not a personal link. Copy it again from where you got it.')
            nav('/l/' + m[1])
          }}>Sign in with this link</button>
        </div>}
        <p className="text-center text-[13px] text-violet-200">Forgot your password? Ask the Academic Manager.</p>
      </form>
    </NovaSky>
  )
}
