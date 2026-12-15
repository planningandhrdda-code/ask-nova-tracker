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
              const pend = data.corrections.find((c: any) => c.report_id === r.id && c.status === 'pending')
              return <tr key={r.id}><td>{fmtDate(r.work_date)}</td><td>{shiftBadge(r.shift)}</td><td>{fmtTime(att?.check_in_at)}</td><td>{r.chats_handled}</td><td className="font-semibold">{r.chats_resolved}</td>
                <td className="max-w-xs">{r.notes}</td><td>{fmtTime(r.submitted_at)}</td>
                <td>{pend ? <Badge tone="amber">Correction pending</Badge> : <button className="text-xs text-brand-700 underline" onClick={() => setFix(r)}>Request correction</button>}</td></tr>
            })}</tbody></table></div>
        )}
      </Card>
      <Card title="Correction requests" className="mt-6">
        {!data.corrections.length ? <Empty>None.</Empty> : (
          <table className="tbl"><thead><tr><th>Requested</th><th>New handled</th><th>New resolved</th><th>Reason</th><th>Status</th></tr></thead>
            <tbody>{data.corrections.map((c: any) => <tr key={c.id}><td>{fmtDate(c.created_at.slice(0, 10))}</td><td>{c.new_chats_handled ?? '—'}</td><td>{c.new_chats_resolved ?? '—'}</td><td>{c.reason}</td>
              <td><Badge tone={c.status === 'approved' ? 'green' : c.status === 'rejected' ? 'red' : 'amber'}>{c.status}</Badge></td></tr>)}</tbody></table>
        )}
      </Card>
      <Correction report={fix} onClose={() => setFix(null)} onDone={() => { setFix(null); setMsg('Correction request sent to the manager.'); reload() }} />
    </>
  )
}

function Correction({ report, onClose, onDone }: { report: any; onClose: () => void; onDone: () => void }) {
  const [h, setH] = useState(''); const [r, setR] = useState(''); const [reason, setReason] = useState(''); const [err, setErr] = useState<string | null>(null)
  return (
    <Modal open={!!report} onClose={onClose} title="Request a correction">
      {report && <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        const { error } = await supabase.from('report_corrections').insert({ report_id: report.id, new_chats_handled: h ? Number(h) : null, new_chats_resolved: r ? Number(r) : null, reason })
        if (error) setErr(error.message); else onDone()
      }}>
        <p className="text-sm text-slate-500">Current: {report.chats_handled} handled, {report.chats_resolved} resolved ({fmtDate(report.work_date)}). The original numbers stay in the history.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Correct handled"><input className="input" type="number" min={0} value={h} onChange={(e) => setH(e.target.value)} /></Field>
          <Field label="Correct resolved"><input className="input" type="number" min={0} value={r} onChange={(e) => setR(e.target.value)} /></Field>
        </div>
        <Field label="Reason"><textarea className="input" required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <button className="btn-primary">Send</button>
      </form>}
    </Modal>
  )
}
