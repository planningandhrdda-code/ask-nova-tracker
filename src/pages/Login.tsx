import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Link2 } from 'lucide-react'
import { supabase, usernameToEmail } from '../lib/supabase'
import { useAuth } from '../lib/auth'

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
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-brand-50 via-white to-lime-50 p-4">
      <form onSubmit={submit} className="card w-full max-w-sm p-8 space-y-5">
        <div className="text-center">
          <img src={import.meta.env.BASE_URL + "favicon.svg?v=2"} className="h-12 w-12 mx-auto" />
          <h1 className="text-xl font-bold mt-3">Ask Nova Team Tracker</h1>
          <p className="text-sm text-slate-500">Daif Academy · Academic Support</p>
        </div>
        <label className="block"><span className="label">Username</span>
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoFocus required /></label>
        <label className="block"><span className="label">Password</span>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <div className="text-sm text-rose-600">{error}</div>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="text-xs text-center text-slate-400">Forgot your password? Ask the Academic Manager to reset it.</p>
        <div className="border-t border-slate-100 pt-4">
          {!showLink ? <button type="button" className="btn-secondary w-full" onClick={() => setShowLink(true)}><Link2 size={16} /> Sign in with my personal link</button> : <div className="space-y-2">
            <span className="label">Paste your personal link</span>
            <input className="input" value={link} onChange={(e) => { setLink(e.target.value); setLinkErr(null) }} placeholder="https://…/#/l/…" autoCapitalize="none" autoCorrect="off" />
            {linkErr && <div className="text-sm text-rose-600">{linkErr}</div>}
            <button type="button" className="btn-primary w-full" onClick={() => {
              const m = link.trim().match(/#\/l\/([A-Za-z0-9_-]+)/) ?? link.trim().match(/^([A-Za-z0-9_-]{16,})$/)
              if (!m) return setLinkErr('This is not a personal link. Copy it again from where you got it.')
              nav('/l/' + m[1])
            }}>Sign in with this link</button>
          </div>}
        </div>
      </form>
    </div>
  )
}
