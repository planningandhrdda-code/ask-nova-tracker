import { useState } from 'react'
import { Copy, Eye, EyeOff } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Loading, PageHeader } from '../../lib/ui'
import { fmtDateTime } from '../../lib/time'
import { exportExcel } from '../../lib/export'

export default function Accounts() {
  const team = useTeam()
  const people = byId(team.data)
  const [show, setShow] = useState(false)
  const [q, setQ] = useState('')
  const [role, setRole] = useState('')
  const { data, loading } = useLoad(async () => (await supabase.from('account_passwords').select('*')).data ?? [])
  if (loading || team.loading || !data) return <Loading />
  const pw = Object.fromEntries(data.map((r: any) => [r.user_id, r]))
  const list = (team.data ?? []).filter((p) => (!role || p.role === role) && (!q || (p.full_name + p.username).toLowerCase().includes(q.toLowerCase())))
  const order = { manager: 0, supervisor: 1, assistant: 2 } as Record<string, number>
  list.sort((a, b) => order[a.role] - order[b.role] || a.full_name.localeCompare(b.full_name))
  return (
    <>
      <PageHeader title="Accounts" subtitle="Usernames and current passwords. Updates automatically when someone changes their password."
        actions={<>
          <input className="input !w-48" placeholder="Search name" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="input !w-auto" value={role} onChange={(e) => setRole(e.target.value)}><option value="">Everyone</option><option value="assistant">Assistants</option><option value="supervisor">Supervisors</option><option value="manager">Manager</option></select>
          <button className="btn-secondary" onClick={() => setShow(!show)}>{show ? <EyeOff size={16} /> : <Eye size={16} />} {show ? 'Hide' : 'Show'} passwords</button>
          <button className="btn-secondary" onClick={() => exportExcel('accounts', [{ name: 'Accounts', rows: list.map((p) => ({ Name: p.full_name, Role: p.role, Username: p.username, Password: pw[p.id]?.password ?? '', 'Last changed': fmtDateTime(pw[p.id]?.updated_at), 'Changed by': people[pw[p.id]?.updated_by]?.full_name ?? '' })) }])}>Export Excel</button>
        </>} />
      <Card>
        <div className="overflow-x-auto -m-5"><table className="tbl">
          <thead><tr><th>Name</th><th>Role</th><th>Username</th><th>Password</th><th>Last changed</th><th>Changed by</th></tr></thead>
          <tbody>{list.map((p) => {
            const r = pw[p.id]
            return <tr key={p.id} className={p.active ? '' : 'opacity-50'}>
              <td className="font-medium">{p.full_name}</td><td><Badge tone={p.role === 'assistant' ? 'gray' : 'purple'}>{p.role}</Badge></td>
              <td className="font-mono text-xs">{p.username}</td>
              <td className="font-mono text-xs">{r ? <span className="inline-flex items-center gap-2">{show ? r.password : '••••••••'}
                <button title="Copy" className="text-slate-400 hover:text-brand-700" onClick={() => navigator.clipboard.writeText(r.password)}><Copy size={13} /></button></span> : '—'}</td>
              <td className="whitespace-nowrap">{fmtDateTime(r?.updated_at)}</td>
              <td>{r?.updated_by ? (r.updated_by === p.id ? 'Themselves' : people[r.updated_by]?.full_name) : 'Initial'}</td>
            </tr>
          })}</tbody></table></div>
      </Card>
    </>
  )
}
