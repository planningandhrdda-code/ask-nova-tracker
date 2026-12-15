import { useState } from 'react'
import { useAuth } from '../../lib/auth'
import { adminCall } from '../../lib/admin'
import { supabase, usernameToEmail } from '../../lib/supabase'
import { Card, ErrorBox, Field, PageHeader, Success } from '../../lib/ui'

export default function Account() {
  const { profile } = useAuth()
  const [cur, setCur] = useState(''); const [n1, setN1] = useState(''); const [n2, setN2] = useState('')
  const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false)
  return (
    <>
      <PageHeader title="My Account" subtitle={`${profile?.full_name} · username: ${profile?.username}`} />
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
    </>
  )
}
