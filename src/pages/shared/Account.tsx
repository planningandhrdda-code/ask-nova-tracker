import { useEffect, useState } from 'react'
import { Copy, Link2, RefreshCw } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { adminCall } from '../../lib/admin'
import { supabase, usernameToEmail } from '../../lib/supabase'
import { Card, ErrorBox, Field, PageHeader, Success } from '../../lib/ui'
import { PushCard } from '../../components/PushCard'

export default function Account() {
  const { profile } = useAuth()
  const [cur, setCur] = useState(''); const [n1, setN1] = useState(''); const [n2, setN2] = useState('')
  const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false)
  return (
    <>
      <PageHeader title="My Account" subtitle={`${profile?.full_name} · username: ${profile?.username}`} />
      <div className="mb-6"><PushCard /></div>
      <Card title="Change password" className="max-w-md">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault(); setErr(null); setOk(false)
          if (n1 !== n2) return setErr('The two new passwords do not match.')
          setBusy(true)
          try {
            await adminCall({ action: 'change_own_password', current_password: cur, new_password: n1 })
            // Changing the password ends all logins on the server, so sign in again right away with the new one.
            await supabase.auth.signInWithPassword({ email: usernameToEmail(profile!.username), password: n1 })
            setOk(true); setCur(''); setN1(''); setN2('')
          }
          catch (e: any) { setErr(e.message) } finally { setBusy(false) }
        }}>
          <Field label="Current password"><input className="input" type="password" required value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
          <Field label="New password" hint="At least 8 characters. Don't reuse a password from your email or social accounts."><input className="input" type="password" required minLength={8} value={n1} onChange={(e) => setN1(e.target.value)} /></Field>
          <Field label="Repeat new password"><input className="input" type="password" required minLength={8} value={n2} onChange={(e) => setN2(e.target.value)} /></Field>
          <ErrorBox error={err} />{ok && <Success>Password changed.</Success>}
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
        </form>
      </Card>
      <PersonalLink />
    </>
  )
}

function PersonalLink() {
  const [link, setLink] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const url = link ? `${window.location.origin}${import.meta.env.BASE_URL}#/l/${link.token}` : ''
  const load = (action: 'my_link' | 'new_link') => adminCall({ action }).then(setLink).catch((e) => setErr(e.message))
  useEffect(() => { load('my_link') }, [])
  return (
    <Card title={<span className="flex items-center gap-2"><Link2 size={18} /> My personal link</span>} className="max-w-xl mt-6">
      <p className="text-sm text-slate-600">Open this link to go straight into <b>your</b> account, without typing your username and password. Save it in your browser bookmarks or in your notes, and use it whenever you are signed out.</p>
      {link ? (
        <div className="mt-3 space-y-3">
          <div className="flex gap-2">
            <input className="input font-mono text-xs" readOnly value={url} onFocus={(e) => e.target.select()} />
            <button className="btn-secondary" onClick={async () => { await navigator.clipboard.writeText(url); setMsg('Link copied.') }}><Copy size={16} /> Copy</button>
          </div>
          <p className="text-xs text-slate-500">Created {new Date(link.created_at).toLocaleDateString('en-GB')}{link.last_used_at && ` · last used ${new Date(link.last_used_at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })}`}</p>
          <p className="text-xs text-amber-700 bg-amber-50 rounded-md px-3 py-2">Keep it private: anyone with this link can open your account. If you shared it by mistake, press <b>Make a new link</b> and the old one stops working.</p>
          <button className="btn-secondary" onClick={async () => {
            if (!window.confirm('Make a new link? The old link will stop working.')) return
            setMsg(null); await load('new_link'); setMsg('New link created. The old link no longer works.')
          }}><RefreshCw size={16} /> Make a new link</button>
        </div>
      ) : !err && <p className="text-sm text-slate-400 mt-3">Loading…</p>}
      <div className="mt-3"><ErrorBox error={err} />{msg && <Success>{msg}</Success>}</div>
    </Card>
  )
}
