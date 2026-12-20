import { pendingChanged } from '../../lib/pending'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, Loading, PageHeader, shiftBadge } from '../../lib/ui'
import { fmtDate, fmtDateTime } from '../../lib/time'

export default function Requests() {
  const { profile } = useAuth()
  const team = useTeam()
  const people = byId(team.data)
  const { data, loading, reload } = useLoad(async () => {
    const [s, c] = await Promise.all([
      supabase.from('schedule_change_requests').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('report_corrections').select('*, assistant_daily_reports(*)').order('created_at', { ascending: false }).limit(100),
    ])
    return { sched: s.data ?? [], corr: c.data ?? [] }
  })
  if (loading || !data) return <Loading />

  async function decideSchedule(r: any, ok: boolean) {
    if (ok && r.swap_date) {
      const { error } = await supabase.rpc('apply_schedule_swap', { p_id: r.id })
      if (error) window.alert(error.message)
      pendingChanged(); reload(); return
    }
    if (ok) {
      await supabase.from('schedule_entries').delete().eq('user_id', r.user_id).eq('work_date', r.work_date).eq('shift', r.from_shift)
      const cat = people[r.user_id]?.category
      await supabase.from('schedule_entries').insert({ user_id: r.user_id, work_date: r.work_date, shift: r.to_shift, approved: true, approved_by: profile!.id,
        start_time: r.to_shift === 'night' ? '20:00' : r.to_shift === 'morning' ? (cat === 'on_ground' ? '10:00' : '09:00') : null, end_time: r.to_shift === 'night' ? '03:00' : r.to_shift === 'morning' ? '18:00' : null })
    }
    await supabase.from('schedule_change_requests').update({ status: ok ? 'approved' : 'rejected', reviewed_by: profile!.id, reviewed_at: new Date().toISOString() }).eq('id', r.id); pendingChanged()
    reload()
  }
  async function decideCorrection(c: any, ok: boolean) {
    await supabase.from('report_corrections').update({ status: ok ? 'approved' : 'rejected' }).eq('id', c.id); pendingChanged()
    reload()
  }
  const tone = (s: string) => (s === 'approved' ? 'green' : s === 'rejected' ? 'red' : 'amber')

  return (
    <>
      <PageHeader title="Requests" subtitle="Schedule changes and report corrections waiting for you." />
      <Card title="Schedule change requests" className="mb-6">
        {!data.sched.length ? <Empty>None.</Empty> : (
          <div className="overflow-x-auto -m-5"><table className="tbl"><thead><tr><th>Sent</th><th>Name</th><th>Day</th><th>From</th><th>To</th><th>Reason</th><th>Status</th></tr></thead>
            <tbody>{data.sched.map((r: any) => <tr key={r.id}><td>{fmtDateTime(r.created_at)}</td><td className="font-medium">{people[r.user_id]?.full_name}{people[r.user_id]?.role === 'supervisor' && <> <Badge tone="purple">Supervisor</Badge></>}</td><td>{fmtDate(r.work_date)}{r.swap_date && r.swap_date !== r.work_date && <div className="text-xs font-medium text-brand-700">⇄ moves to {fmtDate(r.swap_date)}</div>}</td><td>{shiftBadge(r.from_shift)}</td><td>{shiftBadge(r.to_shift)}{r.to_shift === 'night' && r.to_end_time && <span className="text-xs text-slate-500"> until {r.to_end_time.slice(0, 2) === '01' ? '1 AM' : '3 AM'}</span>}{r.swap_date && r.swap_date !== r.work_date && <div className="text-xs text-slate-500">on {fmtDate(r.swap_date)}</div>}</td><td>{r.reason}</td>
              <td>{r.status === 'pending' ? <div className="flex gap-1"><button className="btn-primary !py-1 !px-2" onClick={() => decideSchedule(r, true)}>Approve</button><button className="btn-secondary !py-1 !px-2" onClick={() => decideSchedule(r, false)}>Reject</button></div> : <Badge tone={tone(r.status)}>{r.status}</Badge>}</td></tr>)}</tbody></table></div>
        )}
      </Card>
      <Card title="Report corrections">
        {!data.corr.length ? <Empty>None.</Empty> : (
          <div className="overflow-x-auto -m-5"><table className="tbl"><thead><tr><th>Sent</th><th>Assistant</th><th>Report</th><th>Original</th><th>Requested</th><th>Reason</th><th>Status</th></tr></thead>
            <tbody>{data.corr.map((c: any) => { const r = c.assistant_daily_reports; return <tr key={c.id}><td>{fmtDateTime(c.created_at)}</td><td className="font-medium">{people[c.requested_by]?.full_name}</td>
              <td>{fmtDate(r?.work_date)} {shiftBadge(r?.shift)}</td><td>{r?.chats_resolved}</td><td>{c.new_chats_resolved ?? r?.chats_resolved}</td><td>{c.reason}</td>
              <td>{c.status === 'pending' ? <div className="flex gap-1"><button className="btn-primary !py-1 !px-2" onClick={() => decideCorrection(c, true)}>Approve</button><button className="btn-secondary !py-1 !px-2" onClick={() => decideCorrection(c, false)}>Reject</button></div> : <Badge tone={tone(c.status)}>{c.status}</Badge>}</td></tr> })}</tbody></table></div>
        )}
        <p className="text-xs text-slate-400 mt-6">Approved corrections update the report. The original numbers are kept in the audit log.</p>
      </Card>
    </>
  )
}
