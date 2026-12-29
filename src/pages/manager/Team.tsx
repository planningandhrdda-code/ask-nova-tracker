import { useState } from 'react'
import { BellRing, Plus } from 'lucide-react'
import { supabase, type Profile } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { adminCall } from '../../lib/admin'
import { Badge, Card, ErrorBox, Field, Loading, Modal, PageHeader, Success, categoryLabel } from '../../lib/ui'

export default function Team() {
  const team = useTeam()
  const people = byId(team.data)
  const [edit, setEdit] = useState<Partial<Profile> | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [show, setShow] = useState<'active' | 'all'>('active')
  const push = useLoad(async () => { const { data, error } = await supabase.rpc('push_status'); if (error) throw error; return Object.fromEntries((data ?? []).map((r: any) => [r.user_id, r])) as Record<string, any> })
  if (team.loading) return <Loading />
  const sups = (team.data ?? []).filter((p) => p.role === 'supervisor')
  const list = (team.data ?? []).filter((p) => show === 'all' || p.active)
  // One card per discussion group: the supervisor first, then their assistants. Trainees stay in their own card until they are active.
  const assistants = list.filter((p) => p.role === 'assistant')
  const noGroup = assistants.filter((p) => people[p.discussion_supervisor_id ?? '']?.role !== 'supervisor')
  const groups: { key: string; title: string; note?: string; rows: Profile[]; showGroup?: boolean }[] = [
    { key: 'manager', title: 'Academic Manager', rows: list.filter((p) => p.role === 'manager') },
    ...sups.map((s) => ({ s, members: assistants.filter((p) => p.discussion_supervisor_id === s.id) })).filter(({ s, members }) => s.active || show === 'all' || members.length)
      .map(({ s, members }) => ({ key: s.id, title: `${s.full_name}'s group`, note: `${members.length} assistant${members.length === 1 ? '' : 's'}`, rows: [s, ...members] })),
    { key: 'none', title: 'No discussion group', note: `${noGroup.length} assistant${noGroup.length === 1 ? '' : 's'}`, rows: noGroup },
    { key: 'trainee', title: 'In training', rows: list.filter((p) => p.role === 'trainee'), showGroup: true },
  ].filter((g) => g.rows.length)
  return (
    <>
      <PageHeader title="Team" subtitle={(() => { const act = (team.data ?? []).filter((p) => p.active && p.role === 'assistant'); const og = act.filter((p) => p.category === 'on_ground').length
        const tr = (team.data ?? []).filter((p) => p.active && p.role === 'trainee').length
        return `${act.length} active assistants (${og} on ground · ${act.length - og} online) · ${sups.filter((s) => s.active).length} supervisors${tr ? ` · ${tr} in training` : ''}` })()}
        actions={<>
          <select className="input !w-auto" value={show} onChange={(e) => setShow(e.target.value as any)}><option value="active">Active only</option><option value="all">Include inactive</option></select>
          <button className="btn-primary" onClick={() => setEdit({ role: 'assistant', category: 'online', active: true })}><Plus size={16} /> Add member</button>
        </>} />
      {msg && <Success>{msg}</Success>}
      {push.data && <PushSummary people={(team.data ?? []).filter((p) => p.active && p.role !== 'manager')} on={push.data} />}
      {groups.map((g) => (
        <Card key={g.key} title={g.title} actions={g.note && <span className="text-sm text-slate-500">{g.note}</span>} className="mb-6">
          <div className="overflow-x-auto -m-5"><table className="tbl">
            <thead><tr><th>Name</th><th>Username</th>{g.key !== 'manager' && <><th>Category</th>{g.showGroup && <th>Discussion group</th>}<th>Daily target</th></>}<th>Status</th><th>Phone notifications</th><th /></tr></thead>
            <tbody>{g.rows.map((p) => (
              <tr key={p.id} className={p.role === 'supervisor' ? 'bg-brand-50/60' : ''}>
                <td className="font-medium">{p.full_name} {p.role === 'supervisor' && <Badge tone="blue">Supervisor</Badge>} {p.is_newcomer && <Badge tone="purple">New</Badge>} {p.training_lead && <Badge tone="purple">Training lead</Badge>}</td><td className="text-slate-500">{p.username}</td>
                {g.key !== 'manager' && <><td>{p.role === 'supervisor' ? '—' : categoryLabel(p.category)}</td>{g.showGroup && <td>{people[p.discussion_supervisor_id ?? '']?.full_name ?? <span className="text-rose-500">none</span>}</td>}<td>{p.daily_resolved_target ?? '—'}</td></>}
                <td>{!p.active ? <Badge>Inactive</Badge> : p.role === 'trainee' ? <Badge tone="purple">Training</Badge> : <Badge tone="green">Active</Badge>}</td>
                <td>{!push.data ? '…' : push.data[p.id] ? <span title={`Since ${new Date(push.data[p.id].since).toLocaleDateString('en-GB')}${push.data[p.id].last_ok_at ? ` · last sent ${new Date(push.data[p.id].last_ok_at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })}` : ''}`}><Badge tone="green">On</Badge> <span className="text-xs text-slate-500">{push.data[p.id].device_names}</span></span> : <Badge tone="red">Off</Badge>}</td>
                <td><button className="text-xs text-brand-700 underline" onClick={() => setEdit(p)}>Edit</button></td>
              </tr>))}</tbody></table></div>
        </Card>
      ))}
      <EditMember value={edit} sups={sups} onClose={() => setEdit(null)} onDone={(m) => { setEdit(null); setMsg(m); team.reload() }} />
    </>
  )
}

function PushSummary({ people, on }: { people: Profile[]; on: Record<string, any> }) {
  const [open, setOpen] = useState(false)
  const off = people.filter((p) => !on[p.id]).sort((a, b) => a.role.localeCompare(b.role) || a.full_name.localeCompare(b.full_name))
  const n = people.length - off.length
  return (
    <Card className="mb-6" title={<span className="flex items-center gap-2"><BellRing size={18} className="text-brand-600" /> Phone notifications</span>}
      actions={off.length > 0 && <button className="btn-secondary !py-1 text-sm" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} who hasn't turned them on</button>}>
      <div className="flex flex-wrap items-center gap-4">
        <div className="text-3xl font-bold text-emerald-600">{n}<span className="text-lg text-slate-400"> / {people.length}</span></div>
        <div className="text-sm text-slate-600 flex-1 min-w-[200px]">turned on phone notifications (supervisors, assistants, trainees).
          <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${people.length ? (n / people.length) * 100 : 0}%` }} /></div></div>
        {off.length > 0 && <Badge tone="red">{off.length} not yet</Badge>}
      </div>
      {open && <div className="mt-4 flex flex-wrap gap-2">{off.map((p) => <span key={p.id} className="rounded-full bg-rose-50 px-3 py-1 text-sm text-rose-700 ring-1 ring-rose-100">{p.full_name}{p.role !== 'assistant' && <span className="text-xs text-rose-400"> · {p.role}</span>}</span>)}</div>}
    </Card>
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
  // Assistants have 3 states: Active, Training (role 'trainee': sees only Training + My Account, not counted anywhere) and Inactive.
  const isAsst = v.role === 'assistant' || v.role === 'trainee'
  const status = v.active === false ? 'inactive' : v.role === 'trainee' ? 'training' : 'active'
  const setStatus = (x: string) => setV({ ...v, active: x !== 'inactive', role: !isAsst ? v.role : x === 'training' ? 'trainee' : x === 'active' ? 'assistant' : v.role })
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      const profile = { full_name: v.full_name, role: v.role, category: isAsst ? v.category ?? 'online' : null, discussion_supervisor_id: isAsst ? v.discussion_supervisor_id || null : null,
        is_newcomer: !!v.is_newcomer, daily_resolved_target: v.daily_resolved_target ? Number(v.daily_resolved_target) : null, active: v.active !== false,
        training_lead: v.role === 'supervisor' && !!v.training_lead }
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
          <Field label="Role"><select className="input" value={isAsst ? 'assistant' : v.role} onChange={(e) => set('role', e.target.value === 'assistant' && v.role === 'trainee' ? 'trainee' : e.target.value)}><option value="assistant">Assistant</option><option value="supervisor">Supervisor</option><option value="manager">Manager</option></select></Field>
          <Field label="Status"><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option>{isAsst && <option value="training">Training</option>}<option value="inactive">Inactive</option></select></Field>
          {isAsst && <Field label="Category"><select className="input" value={v.category ?? 'online'} onChange={(e) => set('category', e.target.value)}><option value="online">Online</option><option value="on_ground">On-ground</option></select></Field>}
          {isAsst && <Field label="Discussion group"><select className="input" value={v.discussion_supervisor_id ?? ''} onChange={(e) => set('discussion_supervisor_id', e.target.value)}><option value="">—</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></Field>}
          {v.role === 'assistant' && <Field label="Daily resolved target"><input className="input" type="number" min={0} value={v.daily_resolved_target ?? ''} onChange={(e) => set('daily_resolved_target', e.target.value)} /></Field>}
          <Field label={isNew ? 'Password' : 'New password (leave empty to keep)'}><input className="input" required={isNew} minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        </div>
        <div className="flex gap-6 text-sm">
          {v.role === 'assistant' && <label className="flex items-center gap-2"><input type="checkbox" checked={!!v.is_newcomer} onChange={(e) => set('is_newcomer', e.target.checked)} /> Newcomer (new, already working)</label>}
          {v.role === 'supervisor' && <label className="flex items-center gap-2"><input type="checkbox" checked={!!v.training_lead} onChange={(e) => set('training_lead', e.target.checked)} /> Training lead (makes the training plans)</label>}
        </div>
        {status === 'training' ? <p className="text-xs text-purple-600">In training: they only see Training and My Account. They aren't counted in schedules, shifts or reports. Switch to Active when the training ends.</p>
          : <p className="text-xs text-slate-400">Deactivating someone keeps all their history but blocks them from signing in.</p>}
        <ErrorBox error={err} />
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Modal>
  )
}
