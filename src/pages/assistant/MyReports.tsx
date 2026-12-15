import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Stat, Success, avg, shiftBadge } from '../../lib/ui'
import { fmtDate, fmtTime, monthStart, todayCairo, addDays } from '../../lib/time'

export default function MyReports() {
  const { profile } = useAuth()
  const me = profile!
  const [from, setFrom] = useState(monthStart(todayCairo()))
  const [to, setTo] = useState(todayCairo())
  const [fix, setFix] = useState<any>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const { data, loading, reload } = useLoad(async () => {
    const [r, c, a] = await Promise.all([
      supabase.from('assistant_daily_reports').select('*').eq('assistant_id', me.id).gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }),
      supabase.from('report_corrections').select('*').eq('requested_by', me.id).order('created_at', { ascending: false }),
      supabase.from('attendance').select('*').eq('user_id', me.id).gte('work_date', from).lte('work_date', to),
    ])
    return { reports: r.data ?? [], corrections: c.data ?? [], attendance: a.data ?? [] }
  }, [from, to])
  if (loading || !data) return <Loading />
  const res = data.reports.map((r: any) => r.chats_resolved)
  return (
    <>
      <PageHeader title="My Reports" actions={<>
        <input type="date" className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn-secondary" onClick={() => { setFrom(addDays(todayCairo(), -6)); setTo(todayCairo()) }}>Last 7 days</button>
      </>} />
      {msg && <Success>{msg}</Success>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Stat label="Shifts reported" value={data.reports.length} />
        <Stat label="Total handled" value={data.reports.reduce((s: number, r: any) => s + r.chats_handled, 0)} />
        <Stat label="Total resolved" value={res.reduce((s: number, x: number) => s + x, 0)} tone="good" />
        <Stat label="Avg resolved / shift" value={avg(res)} />
      </div>
      <Card title="Daily reports">
        {!data.reports.length ? <Empty>No reports in this period.</Empty> : (
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th>Date</th><th>Shift</th><th>Check-in</th><th>Handled</th><th>Resolved</th><th>Notes</th><th>Submitted</th><th /></tr></thead>
            <tbody>{data.reports.map((r: any) => {
              const att = data.attendance.find((a: any) => a.work_date === r.work_date && a.shift === r.shift)
                            return <tr key={r.id}><td>{fmtDate(r.work_date)}</td><td>{shiftBadge(r.shift)}</td><td>{fmtTime(att?.check_in_at)}</td><td>{r.chats_handled}</td><td className="font-semibold">{r.chats_resolved}</td>
                <td className="max-w-xs">{r.notes}</td><td>{fmtTime(r.submitted_at)}</td>
                <td className="whitespace-nowrap space-x-2">{r.edited_at && <Badge tone="amber">edited</Badge>}
                  <button className="text-xs text-brand-700 underline" onClick={() => setFix(r)}>Edit</button>
                  <button className="text-xs text-rose-600 underline" onClick={async () => {
                    if (!window.confirm(`Delete your ${r.shift} shift on ${fmtDate(r.work_date)} (check-in and report)?`)) return
                    await supabase.from('assistant_daily_reports').delete().eq('id', r.id)
                    await supabase.from('attendance').delete().eq('user_id', me.id).eq('work_date', r.work_date).eq('shift', r.shift)
                    setMsg('Shift deleted.'); reload()
                  }}>Delete</button></td></tr>
            })}</tbody></table></div>
        )}
      </Card>
      <Correction report={fix} onClose={() => setFix(null)} onDone={() => { setFix(null); setMsg('Report updated.'); reload() }} />
    </>
  )
}

function Correction({ report, onClose, onDone }: { report: any; onClose: () => void; onDone: () => void }) {
  const [h, setH] = useState(''); const [r, setR] = useState(''); const [notes, setNotes] = useState(''); const [err, setErr] = useState<string | null>(null)
  const [loadedFor, setLoadedFor] = useState<any>(null)
  if (report && loadedFor !== report) { setLoadedFor(report); setH(String(report.chats_handled)); setR(String(report.chats_resolved)); setNotes(report.notes ?? ''); setErr(null) }
  return (
    <Modal open={!!report} onClose={onClose} title={report ? `Edit report · ${fmtDate(report.work_date)} ${report.shift}` : ''}>
      {report && <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        if (Number(r) > Number(h)) return setErr('Resolved cannot be more than handled.')
        const { error } = await supabase.from('assistant_daily_reports').update({ chats_handled: Number(h), chats_resolved: Number(r), notes: notes || null }).eq('id', report.id)
        if (error) setErr(error.message); else onDone()
      }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Chats handled"><input className="input" type="number" min={0} required value={h} onChange={(e) => setH(e.target.value)} /></Field>
          <Field label="Chats resolved"><input className="input" type="number" min={0} required value={r} onChange={(e) => setR(e.target.value)} /></Field>
        </div>
        <Field label="Notes"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <p className="text-xs text-slate-400">The manager can see that the report was edited.</p>
        <ErrorBox error={err} />
        <button className="btn-primary">Save changes</button>
      </form>}
    </Modal>
  )
}
