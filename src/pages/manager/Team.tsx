import { useState } from 'react'
import { Plus } from 'lucide-react'
import { supabase, type Profile } from '../../lib/supabase'
import { byId, useTeam } from '../../lib/hooks'
import { Badge, Card, ErrorBox, Field, Loading, Modal, PageHeader, Success, categoryLabel } from '../../lib/ui'

async function adminCall(body: any) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body })
  if (error) {
    let msg = error.message
    try { msg = (await (error as any).context.json()).error ?? msg } catch { /* keep */ }
    throw new Error(msg)
  }
  return data
}

export default function Team() {
  const team = useTeam()
  const people = byId(team.data)
  const [edit, setEdit] = useState<Partial<Profile> | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [show, setShow] = useState<'active' | 'all'>('active')
  if (team.loading) return <Loading />
  const sups = (team.data ?? []).filter((p) => p.role === 'supervisor')
  const list = (team.data ?? []).filter((p) => show === 'all' || p.active)
  const groups = [...['manager', 'supervisor', 'assistant']]
  return (
    <>
      <PageHeader title="Team" subtitle={`${(team.data ?? []).filter((p) => p.active && p.role === 'assistant').length} active assistants · ${sups.filter((s) => s.active).length} supervisors`}
        actions={<>
          <select className="input !w-auto" value={show} onChange={(e) => setShow(e.target.value as any)}><option value="active">Active only</option><option value="all">Include inactive</option></select>
          <button className="btn-primary" onClick={() => setEdit({ role: 'assistant', category: 'online', active: true })}><Plus size={16} /> Add member</button>
        </>} />
      {msg && <Success>{msg}</Success>}
      {groups.map((g) => (
        <Card key={g} title={g === 'manager' ? 'Academic Manager' : g === 'supervisor' ? 'Supervisors' : 'Assistants'} className="mb-6">
          <div className="overflow-x-auto -m-5"><table className="tbl">
            <thead><tr><th>Name</th><th>Username</th>{g === 'assistant' && <><th>Category</th><th>Discussion group</th><th>Daily target</th></>}<th>Status</th><th /></tr></thead>
            <tbody>{list.filter((p) => p.role === g).map((p) => (
              <tr key={p.id}>
                <td className="font-medium">{p.full_name} {p.is_newcomer && <Badge tone="purple">New</Badge>}</td><td className="text-slate-500">{p.username}</td>
                {g === 'assistant' && <><td>{categoryLabel(p.category)}</td><td>{people[p.discussion_supervisor_id ?? '']?.full_name ?? <span className="text-rose-500">none</span>}</td><td>{p.daily_resolved_target ?? '—'}</td></>}
                <td>{p.active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</td>
                <td><button className="text-xs text-brand-700 underline" onClick={() => setEdit(p)}>Edit</button></td>
              </tr>))}</tbody></table></div>
        </Card>
      ))}
      <EditMember value={edit} sups={sups} onClose={() => setEdit(null)} onDone={(m) => { setEdit(null); setMsg(m); team.reload() }} />
    </>
  )
}

function EditMember({ value, sups, onClose, onDone }: { value: Partial<Profile> | null; sups: Profile[]; onClose: () => void; onDone: (m: string) => void }) {
  const [v, setV] = useState<any>({})
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadedFor, setLoadedFor] = useState<any>(null)
  if (value && loadedFor !== value) { setLoadedFor(value); setV({ ...value }); setPassword(''); setErr(null) }
  const isNew = !value?.id
  const set = (k: string, x: any) => setV({ ...v, [k]: x })
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      const profile = { full_name: v.full_name, role: v.role, category: v.role === 'assistant' ? v.category : null, discussion_supervisor_id: v.role === 'assistant' ? v.discussion_supervisor_id || null : null,
        is_newcomer: !!v.is_newcomer, daily_resolved_target: v.daily_resolved_target ? Number(v.daily_resolved_target) : null, active: v.active !== false }
      if (isNew) {
        await adminCall({ action: 'create', username: v.username, password, profile })
        onDone(`${v.full_name} added. Username: ${v.username}`)
      } else {
        const { error } = await supabase.from('profiles').update(profile).eq('id', v.id)
        if (error) throw error
        if (password) await adminCall({ action: 'reset_password', user_id: v.id, password })
        onDone(password ? `Saved and password reset for ${v.full_name}.` : 'Saved.')
      }
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open={!!value} onClose={onClose} title={isNew ? 'Add team member' : `Edit ${value?.full_name}`}>
      <form className="space-y-3" onSubmit={save}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Full name"><input className="input" required value={v.full_name ?? ''} onChange={(e) => set('full_name', e.target.value)} /></Field>
          <Field label="Username"><input className="input" required disabled={!isNew} pattern="[a-z0-9._-]+" title="lowercase letters, numbers, dot, dash" value={v.username ?? ''} onChange={(e) => set('username', e.target.value.toLowerCase())} /></Field>
          <Field label="Role"><select className="input" value={v.role} onChange={(e) => set('role', e.target.value)}><option value="assistant">Assistant</option><option value="supervisor">Supervisor</option><option value="manager">Manager</option></select></Field>
          {v.role === 'assistant' && <Field label="Category"><select className="input" value={v.category ?? 'online'} onChange={(e) => set('category', e.target.value)}><option value="online">Online</option><option value="on_ground">On-ground</option></select></Field>}
          {v.role === 'assistant' && <Field label="Discussion group"><select className="input" value={v.discussion_supervisor_id ?? ''} onChange={(e) => set('discussion_supervisor_id', e.target.value)}><option value="">—</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></Field>}
          {v.role === 'assistant' && <Field label="Daily resolved target"><input className="input" type="number" min={0} value={v.daily_resolved_target ?? ''} onChange={(e) => set('daily_resolved_target', e.target.value)} /></Field>}
          <Field label={isNew ? 'Password' : 'New password (leave empty to keep)'}><input className="input" required={isNew} minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        </div>
        <div className="flex gap-6 text-sm">
          {v.role === 'assistant' && <label className="flex items-center gap-2"><input type="checkbox" checked={!!v.is_newcomer} onChange={(e) => set('is_newcomer', e.target.checked)} /> Newcomer (in training)</label>}
          <label className="flex items-center gap-2"><input type="checkbox" checked={v.active !== false} onChange={(e) => set('active', e.target.checked)} /> Active</label>
        </div>
        <p className="text-xs text-slate-400">Deactivating someone keeps all their history but blocks them from signing in.</p>
        <ErrorBox error={err} />
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Modal>
  )
}
