import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, Loading, PageHeader, Stat, categoryLabel, shiftBadge } from '../../lib/ui'
import { currentShift, fmtDate, fmtTime, minutesSince, shiftLive, todayCairo } from '../../lib/time'

export default function ManagerDashboard() {
  const team = useTeam()
  const people = byId(team.data)
  const cur = currentShift()
  const live = shiftLive()
  const { data, loading } = useLoad(async () => {
    const today = todayCairo()
    const [sched, att, reps, sups, inc, settings, todayReps] = await Promise.all([
      supabase.from('schedule_entries').select('*').eq('work_date', cur.work_date).neq('shift', 'off'),
      supabase.from('attendance').select('*').eq('work_date', cur.work_date),
      supabase.from('assistant_daily_reports').select('*').eq('work_date', cur.work_date),
      supabase.from('supervisor_shifts').select('*, supervisor_updates(created_at), supervision_records(assistant_id, created_at, chat_reviews(id))').eq('work_date', cur.work_date),
      supabase.from('incidents').select('id, status, severity, type, title, created_at').order('created_at', { ascending: false }).limit(300),
      supabase.from('app_settings').select('*').single(),
      supabase.from('assistant_daily_reports').select('chats_handled, chats_resolved').eq('work_date', today),
    ])
    return { sched: sched.data ?? [], att: att.data ?? [], reps: reps.data ?? [], sups: sups.data ?? [], inc: inc.data ?? [], settings: settings.data, todayReps: todayReps.data ?? [] }
  })
  if (loading || team.loading || !data) return <Loading />

  const assistants = (team.data ?? []).filter((p) => p.role === 'assistant' && p.active)
  const supervisors = (team.data ?? []).filter((p) => p.role === 'supervisor' && p.active)
  const onShiftIds = Array.from(new Set([...data.sched.filter((s: any) => s.shift === cur.shift).map((s: any) => s.user_id), ...data.att.filter((a: any) => a.shift === cur.shift).map((a: any) => a.user_id)]))
    .filter((id) => people[id]?.role === 'assistant')
  const workingNow = data.att.filter((a: any) => a.shift === cur.shift && !a.check_out_at && people[a.user_id]?.role === 'assistant')
  const interval = data.settings?.update_interval_minutes ?? 60
  const grace = data.settings?.update_grace_minutes ?? 15
  const supNow = data.sups.filter((s: any) => s.shift === cur.shift)
  const unresolved = data.inc.filter((i: any) => !['resolved', 'rejected'].includes(i.status))
  const morningIds = new Set(data.sched.filter((s: any) => s.shift === 'morning').map((s: any) => s.user_id))
  const nightIds = new Set(data.sched.filter((s: any) => s.shift === 'night').map((s: any) => s.user_id))
  const noReport = (live ? [] : onShiftIds).filter((id) => !data.reps.some((r: any) => r.assistant_id === id && r.shift === cur.shift))

  return (
    <>
      <PageHeader title="Dashboard" subtitle={<>Current shift: {shiftBadge(cur.shift)} {fmtDate(cur.work_date)} {live ? <Badge tone="green">Live</Badge> : <Badge>Between shifts</Badge>}</>} />
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3 mb-6">
        <Stat label="Assistants" value={assistants.length} hint={`${assistants.filter((a) => a.category === 'online').length} online · ${assistants.filter((a) => a.category === 'on_ground').length} on-ground`} />
        <Stat label="Working now" value={workingNow.length} hint={`of ${onShiftIds.length} expected`} tone={workingNow.length < onShiftIds.length && live ? 'warn' : 'default'} />
        <Stat label="Morning / Night today" value={`${morningIds.size} / ${nightIds.size}`} />
        <Stat label="Supervisors active" value={supNow.filter((s: any) => !s.final_submitted_at).length} hint={`of ${supervisors.length}`} />
        <Stat label="Resolved today" value={data.todayReps.reduce((s: number, r: any) => s + r.chats_resolved, 0)} hint={`${data.todayReps.reduce((s: number, r: any) => s + r.chats_handled, 0)} handled`} tone="good" />
        <Stat label="Open incidents" value={unresolved.length} hint={`${data.inc.length} total`} tone={unresolved.some((i: any) => i.severity === 'critical') ? 'bad' : 'default'} />
      </div>

      <div className="grid xl:grid-cols-3 gap-6">
        <Card title="Live shift: assistants" className="xl:col-span-2">
          {!onShiftIds.length ? <Empty>No assistants scheduled for this shift.</Empty> : (
            <div className="overflow-x-auto -m-5"><table className="tbl">
              <thead><tr><th>Assistant</th><th>Category</th><th>Group</th><th>Check-in</th><th>Status</th><th>Supervised</th><th>Report</th></tr></thead>
              <tbody>{onShiftIds.map((id) => {
                const a = data.att.find((x: any) => x.user_id === id && x.shift === cur.shift)
                const rep = data.reps.find((r: any) => r.assistant_id === id && r.shift === cur.shift)
                const supd = supNow.some((s: any) => s.supervision_records.some((r: any) => r.assistant_id === id))
                const p = people[id]
                return <tr key={id}>
                  <td className="font-medium">{p?.full_name}</td><td>{categoryLabel(p?.category)}</td><td>{people[p?.discussion_supervisor_id ?? '']?.full_name?.split(' ')[0] ?? '—'}</td>
                  <td>{a ? fmtTime(a.check_in_at) : <Badge tone="red">Not checked in</Badge>}</td>
                  <td>{a && !a.check_out_at ? <Badge tone="green">Working</Badge> : a ? <Badge>Checked out</Badge> : '—'}</td>
                  <td>{supd ? <Badge tone="green">Yes</Badge> : <Badge tone="amber">Not yet</Badge>}</td>
                  <td>{rep ? <span className="font-semibold">{rep.chats_resolved}<span className="text-slate-400 font-normal">/{rep.chats_handled}</span></span> : <Badge tone={live ? 'gray' : 'red'}>Missing</Badge>}</td>
                </tr>
              })}</tbody></table></div>
          )}
        </Card>

        <Card title="Supervisors now">
          {!supervisors.length ? <Empty>No supervisors.</Empty> : (
            <ul className="space-y-3">{supervisors.map((s) => {
              const ss = supNow.find((x: any) => x.supervisor_id === s.id)
              if (!ss) return <li key={s.id} className="flex justify-between text-sm"><span className="font-medium">{s.full_name}</span><Badge>Not checked in</Badge></li>
              const last = [...ss.supervisor_updates.map((u: any) => u.created_at), ...ss.supervision_records.map((r: any) => r.created_at), ss.check_in_at].sort().pop()
              const lastUpd = [...ss.supervisor_updates.map((u: any) => u.created_at)].sort().pop() ?? ss.check_in_at
              const late = !ss.final_submitted_at && minutesSince(lastUpd) > interval + grace
              const cover = new Set(ss.supervision_records.map((r: any) => r.assistant_id)).size
              return <li key={s.id} className="text-sm rounded-lg border border-slate-200 p-3">
                <div className="flex justify-between"><span className="font-medium">{s.full_name}</span>{ss.final_submitted_at ? <Badge tone="green">Shift completed</Badge> : late ? <Badge tone="red">Update overdue</Badge> : <Badge tone="blue">On shift</Badge>}</div>
                <div className="text-xs text-slate-500 mt-1">In {fmtTime(ss.check_in_at)} · {ss.supervisor_updates.length} updates · {cover} assistants · {ss.supervision_records.reduce((n: number, r: any) => n + r.chat_reviews.length, 0)} chats · last activity {fmtTime(last)}</div>
              </li>
            })}</ul>
          )}
          <Link to="/supervisors" className="text-sm text-brand-700 underline mt-4 inline-block">Supervision details & spot checks →</Link>
        </Card>

        <Card title="Needs attention" className="xl:col-span-3">
          <ul className="text-sm space-y-2">
            {onShiftIds.filter((id) => live && !data.att.some((a: any) => a.user_id === id && a.shift === cur.shift)).map((id) => <li key={'a' + id}><Badge tone="red">No check-in</Badge> {people[id]?.full_name}</li>)}
            {noReport.map((id) => <li key={'r' + id}><Badge tone="amber">No daily report</Badge> {people[id]?.full_name}</li>)}
            {unresolved.filter((i: any) => ['high', 'critical'].includes(i.severity)).map((i: any) => <li key={i.id}><Badge tone="red">{i.severity}</Badge> <Link className="underline" to="/incidents">{i.title}</Link></li>)}
            {!onShiftIds.length && !unresolved.length && <li className="text-slate-400">All good.</li>}
          </ul>
        </Card>
      </div>
    </>
  )
}
