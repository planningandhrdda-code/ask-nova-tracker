import { useState } from 'react'
import { pendingChanged } from '../../lib/pending'
import { supabase } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, Loading, PageHeader } from '../../lib/ui'
import { fmtDateTime } from '../../lib/time'
import { HELP_CATEGORIES, statusTone } from '../shared/Help'

export default function HelpRequests() {
  const team = useTeam()
  const people = byId(team.data)
  const [status, setStatus] = useState('active')
  const [role, setRole] = useState('')
  const [cat, setCat] = useState('')
  const { data, loading, reload } = useLoad(async () => {
    let q = supabase.from('help_requests').select('*').order('created_at', { ascending: false }).limit(500)
    if (status === 'active') q = q.neq('status', 'done'); else if (status) q = q.eq('status', status)
    if (cat) q = q.eq('category', cat)
    return (await q).data ?? []
  }, [status, cat])
  if (loading || team.loading || !data) return <Loading />
  const list = data.filter((r: any) => !role || people[r.requester_id]?.role === role)
  return (
    <>
      <PageHeader title="Assistants Requests" subtitle="Help requests from assistants and supervisors."
        actions={<>
          <select className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">Open & in progress</option><option value="open">Open</option><option value="in_progress">In progress</option><option value="done">Done</option><option value="">All</option></select>
          <select className="input !w-auto" value={role} onChange={(e) => setRole(e.target.value)}><option value="">Everyone</option><option value="assistant">Assistants</option><option value="supervisor">Supervisors</option></select>
          <select className="input !w-auto" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All topics</option>{HELP_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        </>} />
      {!list.length ? <Card><Empty>No requests.</Empty></Card> : <div className="space-y-4">{list.map((r: any) => <RequestCard key={r.id} r={r} who={people[r.requester_id]} onSaved={reload} />)}</div>}
    </>
  )
}

function RequestCard({ r, who, onSaved }: any) {
  const [reply, setReply] = useState(r.manager_reply ?? '')
  const [status, setStatus] = useState(r.status)
  return (
    <Card>
      <div className="flex flex-wrap justify-between gap-2">
        <div><span className="font-semibold">{who?.full_name}</span> <Badge tone="purple">{who?.role}</Badge> <span className="text-slate-500 text-sm">· {r.category}</span> {r.urgency === 'urgent' && <Badge tone="red">Urgent</Badge>}</div>
        <div className="flex items-center gap-2"><span className="text-xs text-slate-400">{fmtDateTime(r.created_at)}</span><Badge tone={statusTone[r.status]}>{r.status.replace('_', ' ')}</Badge></div>
      </div>
      <p className="text-sm mt-2 whitespace-pre-wrap">{r.message}</p>
      <div className="mt-3 flex flex-wrap gap-2 items-start">
        <textarea className="input flex-1 min-w-64" rows={2} placeholder="Reply (the requester gets a notification)" value={reply} onChange={(e) => setReply(e.target.value)} />
        <select className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="done">Done</option></select>
        <button className="btn-primary" onClick={async () => {
          await supabase.from('help_requests').update({ manager_reply: reply || null, status, replied_at: reply !== (r.manager_reply ?? '') ? new Date().toISOString() : r.replied_at }).eq('id', r.id)
          pendingChanged(); onSaved()
        }}>Save</button>
      </div>
    </Card>
  )
}
