import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, Loading, PageHeader } from '../../lib/ui'
import { fmtDateTime } from '../../lib/time'

export default function Audit() {
  const team = useTeam()
  const people = byId(team.data)
  const [table, setTable] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const { data, loading } = useLoad(async () => {
    let q = supabase.from('audit_log').select('*').order('at', { ascending: false }).limit(300)
    if (table) q = q.eq('table_name', table)
    const { data } = await q
    return data ?? []
  }, [table], { cache: 'audit' })
  return (
    <>
      <PageHeader title="Audit Log" subtitle="Every change to reports, schedules, evaluations, incidents and team members."
        actions={<select className="input !w-auto" value={table} onChange={(e) => setTable(e.target.value)}><option value="">All records</option>
          {['assistant_daily_reports', 'report_corrections', 'schedule_entries', 'supervisor_shifts', 'supervision_records', 'chat_reviews', 'monthly_evaluations', 'incidents', 'profiles'].map((t) => <option key={t}>{t}</option>)}</select>} />
      <Card>
        {loading || !data ? <Loading /> : !data.length ? <Empty>Nothing yet.</Empty> : (
          <div className="overflow-x-auto -m-5"><table className="tbl"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th /></tr></thead>
            <tbody>{data.map((r: any) => <>
              <tr key={r.id}><td className="whitespace-nowrap">{fmtDateTime(r.at)}</td><td>{people[r.actor]?.full_name ?? 'system'}</td>
                <td><Badge tone={r.action === 'DELETE' ? 'red' : r.action === 'UPDATE' ? 'amber' : 'green'}>{r.action}</Badge></td><td>{r.table_name}</td>
                <td><button className="text-xs underline text-brand-700" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Hide' : 'Details'}</button></td></tr>
              {open === r.id && <tr key={r.id + 'd'}><td colSpan={5}><div className="grid md:grid-cols-2 gap-3 text-xs">
                <pre className="bg-slate-50 rounded p-2 overflow-auto">{r.old_data ? JSON.stringify(r.old_data, null, 1) : '—'}</pre>
                <pre className="bg-slate-50 rounded p-2 overflow-auto">{r.new_data ? JSON.stringify(r.new_data, null, 1) : '—'}</pre></div></td></tr>}
            </>)}</tbody></table></div>
        )}
      </Card>
    </>
  )
}
