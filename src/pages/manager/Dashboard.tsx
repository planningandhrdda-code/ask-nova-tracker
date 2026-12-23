import { chatTypeLabel } from '../../lib/coverage'
import { cleanShift } from '../../lib/coverage'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, RefreshCw } from 'lucide-react'
import { usePending } from '../../lib/pending'
import { supabase } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, Loading, Modal, PageHeader, Stat, avg, categoryLabel, shiftBadge } from '../../lib/ui'
import { coverWindow, currentShift, fmtDate, fmtTime, minutesSince, monthStart, nightEndLabel, shiftLive } from '../../lib/time'

export default function ManagerDashboard() {
  const team = useTeam()
  const people = byId(team.data)
  const cur = currentShift()
  const live = shiftLive()
  const [details, setDetails] = useState<string | null>(null)
  const { data, loading, reload } = useLoad(async () => {
    const [sched, att, reps, sups, inc, settings, liveCounts, asg, chat, chatReads] = await Promise.all([
      supabase.from('schedule_entries').select('*').eq('work_date', cur.work_date).neq('shift', 'off'),
      supabase.from('attendance').select('*').eq('work_date', cur.work_date),
      supabase.from('assistant_daily_reports').select('*').eq('work_date', cur.work_date),
      supabase.from('supervisor_shifts').select('*, supervisor_updates(created_at), supervision_records(assistant_id, created_at, chat_reviews(id))').eq('work_date', cur.work_date),
      supabase.from('incidents').select('id, status, severity, type, title, created_at').order('created_at', { ascending: false }).limit(300),
      supabase.from('app_settings').select('*').single(),
      supabase.from('live_counts').select('*').eq('work_date', cur.work_date),
      supabase.from('shift_assignments').select('assistant_id, supervisor_id').eq('work_date', cur.work_date).eq('shift', cur.shift),
      supabase.from('shift_chat_messages').select('supervisor_id, sender_id, kind, body, is_announcement, seen_at, created_at').eq('work_date', cur.work_date).eq('shift', cur.shift).order('created_at').limit(3000),
      supabase.from('shift_chat_reads').select('supervisor_id, user_id, read_at').eq('work_date', cur.work_date).eq('shift', cur.shift),
    ])
    return { sched: sched.data ?? [], att: att.data ?? [], reps: reps.data ?? [], sups: (sups.data ?? []).map(cleanShift), inc: inc.data ?? [], settings: settings.data, live: liveCounts.data ?? [], asg: asg.data ?? [], chat: chat.data ?? [], chatReads: chatReads.data ?? [] }
  })
  if (team.loading || !data) return <Loading />

  const assistants = (team.data ?? []).filter((p) => p.role === 'assistant' && p.active)
  const supervisors = (team.data ?? []).filter((p) => p.role === 'supervisor' && p.active)
  const onShiftIds = Array.from(new Set([...data.sched.filter((s: any) => s.shift === cur.shift).map((s: any) => s.user_id), ...data.att.filter((a: any) => a.shift === cur.shift).map((a: any) => a.user_id)]))
    .filter((id) => people[id]?.role === 'assistant')
  const workingNow = data.att.filter((a: any) => a.shift === cur.shift && !a.check_out_at && people[a.user_id]?.role === 'assistant')
  // After 1 AM on a night shift, people who leave at 1 AM are no longer expected (unless still checked in).
  const cairoHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
  const afterOne = cur.shift === 'night' && cairoHour >= 1 && cairoHour < 12
  // The shift shown hasn't started yet (7–8 PM before the night, 6–9 AM before the morning)
  const notStarted = !live && ((cur.shift === 'night' && cairoHour >= 19) || (cur.shift === 'morning' && cairoHour < 9))
  const startsAt = cur.shift === 'night' ? '8 PM' : '9 AM'
  const expectedNow = onShiftIds.filter((id) => !afterOne || workingNow.some((a: any) => a.user_id === id)
    || !data.sched.some((s: any) => s.user_id === id && s.shift === 'night' && s.end_time?.startsWith('01')))
  const interval = data.settings?.update_interval_minutes ?? 60
  const grace = data.settings?.update_grace_minutes ?? 15
  const supNow = data.sups.filter((s: any) => s.shift === cur.shift)
  // Supervisors working right now: checked in, final report not submitted, and (if hours are split) inside their own hours.
  const activeSups = supNow.filter((s: any) => !s.final_submitted_at)
  const inHours = activeSups.filter((s: any) => { const w = coverWindow(s); return !w.split || (Date.now() >= w.start.getTime() && Date.now() < w.end.getTime()) })
  const supOf = (id: string) => {
    const taker = data.asg.find((x: any) => x.assistant_id === id)?.supervisor_id
    if (taker && activeSups.some((s: any) => s.supervisor_id === taker)) return [taker]
    return (inHours.length ? inHours : activeSups).map((s: any) => s.supervisor_id)
  }
  const unresolved = data.inc.filter((i: any) => !['resolved', 'rejected'].includes(i.status))
  // Assistants only (supervisors are counted separately): on the schedule or checked in for that shift.
  const shiftPeople = (sh: string, role: string) => new Set([...data.sched.filter((s: any) => s.shift === sh).map((s: any) => s.user_id), ...data.att.filter((a: any) => a.shift === sh).map((a: any) => a.user_id)].filter((id) => people[id]?.role === role))
  const morningIds = shiftPeople('morning', 'assistant'), nightIds = shiftPeople('night', 'assistant')
  const supMorning = shiftPeople('morning', 'supervisor').size, supNight = shiftPeople('night', 'supervisor').size
  // Resolved on this work day (night after midnight still belongs to the day it started): submitted report, else the live count so far.
  const dayCounts: Record<string, number> = {}
  for (const l of data.live) dayCounts[`${l.assistant_id}|${l.shift}`] = l.chats_resolved ?? 0
  for (const r of data.reps) dayCounts[`${r.assistant_id}|${r.shift}`] = r.chats_resolved ?? 0
  const dayTotal = (sh?: string) => Object.entries(dayCounts).filter(([k]) => !sh || k.endsWith('|' + sh)).reduce((t, [, n]) => t + n, 0)
  const noReport = (live ? [] : onShiftIds).filter((id) => !data.reps.some((r: any) => r.assistant_id === id && r.shift === cur.shift))

  return (
    <>
      <PageHeader title="Dashboard" subtitle={<>Current shift: {shiftBadge(cur.shift)} {fmtDate(cur.work_date)} {live ? <Badge tone="green">Live</Badge> : notStarted ? <Badge tone="blue">Starts {startsAt}</Badge> : <Badge>Between shifts</Badge>}</>}
        actions={<button className="btn-secondary" disabled={loading} onClick={() => reload()}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> {loading ? 'Refreshing…' : 'Refresh'}</button>} />
      <PendingBanner />
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3 mb-6">
        <Stat label="Assistants" value={assistants.length} hint={`${assistants.filter((a) => a.category === 'online').length} online · ${assistants.filter((a) => a.category === 'on_ground').length} on-ground`} />
        <Stat label="Working now" value={workingNow.length} hint={notStarted ? `${expectedNow.length} expected · starts ${startsAt}` : `of ${expectedNow.length} expected${afterOne ? ' (1–3 AM)' : ''}`} tone={workingNow.length < expectedNow.length && live ? 'warn' : 'default'} />
        <Stat label="Assistants morning / night" value={`${morningIds.size} / ${nightIds.size}`} hint={`+ supervisors ${supMorning} / ${supNight}`} />
        <Stat label="Supervisors active" value={supNow.filter((s: any) => !s.final_submitted_at).length} hint={`of ${supervisors.length}`} />
        <Stat label="Resolved today" value={dayTotal()} hint={`Morning ${dayTotal('morning')} · Night ${dayTotal('night')} · ${data.reps.length} reports`} tone="good" />
        <Stat label="Open incidents" value={unresolved.length} hint={`${data.inc.length} total`} tone={unresolved.some((i: any) => i.severity === 'critical') ? 'bad' : 'default'} />
      </div>

      {details && <ShiftDetails assistantId={details} name={people[details]?.full_name ?? ''} workDate={cur.work_date} shift={cur.shift} people={people} onClose={() => setDetails(null)} />}
      <div className="grid xl:grid-cols-3 gap-6">
        <Card title={notStarted ? `Next shift: assistants (starts ${startsAt})` : 'Live shift: assistants'} className="xl:col-span-2">
          {!onShiftIds.length ? <Empty>No assistants scheduled for this shift.</Empty> : (
            <div className="overflow-x-auto -m-5"><table className="tbl">
              <thead><tr><th>Assistant</th><th>Category</th><th>Supervisor</th><th>Check-in</th><th>Status</th><th>Supervised</th><th className="whitespace-nowrap">Resolved <span className="ml-1 rounded-full bg-emerald-100 text-emerald-700 px-2 py-0.5 normal-case">{onShiftIds.reduce((t, id) => {
                const r = data.reps.find((x: any) => x.assistant_id === id && x.shift === cur.shift)
                const lc = data.live.find((x: any) => x.assistant_id === id && x.shift === cur.shift)
                return t + (r ? r.chats_resolved : lc?.chats_resolved ?? 0)
              }, 0)} total</span></th><th></th></tr></thead>
              <tbody>{onShiftIds.map((id) => {
                const a = data.att.find((x: any) => x.user_id === id && x.shift === cur.shift)
                const rep = data.reps.find((r: any) => r.assistant_id === id && r.shift === cur.shift)
                const supd = supNow.some((s: any) => s.supervision_records.some((r: any) => r.assistant_id === id))
                const p = people[id]
                return <tr key={id}>
                  <td className="font-medium">{p?.full_name}</td><td>{categoryLabel(p?.category)}</td><td className="whitespace-nowrap">{supOf(id).map((x: string) => people[x]?.full_name?.split(' ')[0]).join(' / ') || <span className="text-slate-400">—</span>}</td>
                  <td>{a ? fmtTime(a.check_in_at) : notStarted ? <Badge tone="blue">Starts {data.sched.find((x: any) => x.user_id === id && x.shift === cur.shift)?.start_time?.slice(0, 5) ?? startsAt}</Badge> : <Badge tone="red">Not checked in</Badge>}</td>
                  <td>{a && !a.check_out_at ? <Badge tone="green">Working</Badge> : a ? <Badge>Checked out</Badge> : '—'}</td>
                  <td>{supd ? <Badge tone="green">Yes</Badge> : notStarted && !a ? <span className="text-slate-400">—</span> : <Badge tone="amber">Not yet</Badge>}</td>
                  <td>{(() => {
                    // While the assistant is still working the number keeps changing (even after they pressed Submit), so it's "so far".
                    // It becomes final once they check out or the shift ends.
                    const lc = data.live.find((x: any) => x.assistant_id === id && x.shift === cur.shift)
                    const n = rep?.chats_resolved ?? lc?.chats_resolved
                    const working = live && a && !a.check_out_at
                    if (n == null && !a) return notStarted ? <span className="text-slate-400">—</span> : <Badge tone={live ? 'gray' : 'red'}>Missing</Badge>
                    return <span className="whitespace-nowrap"><span className="font-semibold">{n ?? 0}</span>{' '}
                      {working ? <span className="text-xs text-slate-400">so far</span> : rep ? <span className="text-xs text-emerald-600">final</span> : <Badge tone="red">No report</Badge>}
                      {rep && <span className="block text-[10px] text-emerald-600">✓ report sent</span>}</span>
                  })()}</td>
                  <td><button className="text-xs text-brand-700 underline whitespace-nowrap" onClick={() => setDetails(id)}>See details</button></td>
                </tr>
              })}</tbody></table></div>
          )}
        </Card>

        <Card title="Supervisors now">
          {!activeSups.length ? <Empty>{notStarted ? `The shift starts at ${startsAt}. Supervisors show here once they check in.` : "No supervisor is on shift right now."}</Empty> : (
            <ul className="space-y-3">{supervisors.filter((s) => activeSups.some((x: any) => x.supervisor_id === s.id)).map((s) => {
              const ss = activeSups.find((x: any) => x.supervisor_id === s.id)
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

        <Card title="Shift chats" actions={<Link to="/shift-chat" className="text-sm text-brand-700 underline">Open</Link>}>
          {(() => {
            const bySup: Record<string, any[]> = {}
            for (const m of data.chat) (bySup[m.supervisor_id] ??= []).push(m)
            const ids = [...new Set([...activeSups.map((s: any) => s.supervisor_id), ...Object.keys(bySup)])]
            if (!ids.length) return <Empty>No shift chats on this shift yet.</Empty>
            return <ul className="space-y-3">{ids.map((id) => {
              const ms = bySup[id] ?? []
              const last = ms[ms.length - 1]
              const fromAsst = ms.filter((m: any) => m.sender_id !== id)
              const supRead = data.chatReads.find((r: any) => r.supervisor_id === id && r.user_id === id)?.read_at
              const unseen = fromAsst.filter((m: any) => !supRead || new Date(m.created_at) > new Date(supRead)).length
              return <li key={id}><Link to="/shift-chat" className="block rounded-lg border border-slate-200 p-3 text-sm hover:bg-slate-50">
                <div className="flex justify-between gap-2"><span className="font-medium">{people[id]?.full_name}</span><span className="text-xs text-slate-500">{ms.length} messages{unseen ? <> · <span className="font-semibold text-amber-600">{unseen} not seen by supervisor</span></> : ''}</span></div>
                <div className="mt-1 truncate text-xs text-slate-500">{last ? <>{last.is_announcement ? '📢 ' : ''}<b>{people[last.sender_id]?.full_name?.split(' ')[0]}:</b> {last.kind === 'photo' ? '📷 Photo' : last.kind === 'voice' ? '🎤 Voice note' : last.body} · {fmtTime(last.created_at)}</> : 'No messages yet'}</div>
              </Link></li>
            })}</ul>
          })()}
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

function ShiftDetails({ assistantId, name, workDate, shift, people, onClose }: { assistantId: string; name: string; workDate: string; shift: string; people: Record<string, any>; onClose: () => void }) {
  const { data, loading } = useLoad(async () => {
    const dayStart = new Date(`${workDate}T00:00:00+02:00`).toISOString()
    const [sched, att, rep, lc, recs, taken, help, inc, month] = await Promise.all([
      supabase.from('schedule_entries').select('*').eq('user_id', assistantId).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('attendance').select('*').eq('user_id', assistantId).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('assistant_daily_reports').select('*').eq('assistant_id', assistantId).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('live_counts').select('*').eq('assistant_id', assistantId).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('supervision_records').select('*, supervisor_shifts!inner(supervisor_id, work_date, shift), chat_reviews(*)').eq('assistant_id', assistantId)
        .eq('supervisor_shifts.work_date', workDate).eq('supervisor_shifts.shift', shift).order('created_at'),
      supabase.from('shift_assignments').select('supervisor_id').eq('assistant_id', assistantId).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('help_requests').select('*').eq('requester_id', assistantId).gte('created_at', dayStart).order('created_at'),
      supabase.from('incidents').select('id, title, severity, status, created_at').eq('reported_by', assistantId).gte('created_at', dayStart).order('created_at'),
      supabase.from('assistant_daily_reports').select('chats_resolved').eq('assistant_id', assistantId).gte('work_date', monthStart(workDate)).lte('work_date', workDate),
    ])
    return { sched: sched.data, att: att.data, rep: rep.data, lc: lc.data, recs: recs.data ?? [], taken: taken.data, help: help.data ?? [], inc: inc.data ?? [], month: month.data ?? [] }
  }, [assistantId, workDate, shift])
  const p = people[assistantId]
  const reviews = (data?.recs ?? []).flatMap((r: any) => r.chat_reviews.map((c: any) => ({ ...c, sup: r.supervisor_shifts.supervisor_id, ack: r.acknowledged_at, notes: r.notes })))
  const worked = data?.att ? Math.round(((data.att.check_out_at ? new Date(data.att.check_out_at).getTime() : Date.now()) - new Date(data.att.check_in_at).getTime()) / 60000) : 0
  const row = (k: string, v: any) => <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100 text-sm"><span className="text-slate-500">{k}</span><span className="text-right">{v}</span></div>
  return (
    <Modal open onClose={onClose} title={`${name}: ${shift} shift, ${fmtDate(workDate)}`}>
      {loading || !data ? <Loading /> : <div className="space-y-5">
        <div className="text-center rounded-lg bg-emerald-50 py-4">
          <div className="text-5xl font-bold text-emerald-600 tabular-nums">{data.rep ? data.rep.chats_resolved : data.lc?.chats_resolved ?? 0}</div>
          <div className="text-sm text-emerald-800 mt-1">resolved chats {data.rep ? <>(report submitted {fmtTime(data.rep.submitted_at)}{data.rep.edited_at ? `, edited ${fmtTime(data.rep.edited_at)}` : ''})</> : data.lc ? <>so far (last + at {fmtTime(data.lc.updated_at)}, report not submitted yet)</> : '(nothing counted yet)'}</div>
          {p?.daily_resolved_target ? <div className="text-xs text-slate-500 mt-1">Daily target: {p.daily_resolved_target}</div> : null}
        </div>
        <div>
          <h3 className="font-semibold text-sm mb-1">Shift</h3>
          {row('Schedule', data.sched ? <>{shiftBadge(data.sched.shift)} {data.sched.start_time?.slice(0, 5)}–{data.sched.shift === 'night' ? nightEndLabel(data.sched.end_time) : data.sched.end_time?.slice(0, 5)} {data.sched.approved ? '' : <Badge tone="amber">not approved</Badge>}</> : 'Not scheduled')}
          {row('Check-in', data.att ? fmtTime(data.att.check_in_at) : <Badge tone="red">Not checked in</Badge>)}
          {row('Check-out', data.att?.check_out_at ? fmtTime(data.att.check_out_at) : data.att ? <Badge tone="green">Still working</Badge> : '—')}
          {data.att && row('Time worked', `${Math.floor(worked / 60)}h ${worked % 60}m`)}
          {row('Supervisor', data.taken ? people[data.taken.supervisor_id]?.full_name : 'Not taken by a supervisor yet')}
          {row('Report note', data.rep?.notes || '—')}
          {row('Resolved this month', data.month.reduce((n: number, r: any) => n + r.chats_resolved, 0))}
        </div>
        <div>
          <h3 className="font-semibold text-sm mb-2">Supervisor reviews ({reviews.length} chats{reviews.length ? `, avg accuracy ${avg(reviews.filter((c: any) => c.accuracy).map((c: any) => c.accuracy))}` : ''})</h3>
          {!reviews.length ? <p className="text-sm text-slate-400">No chats reviewed yet in this shift.</p> : (
            <div className="overflow-x-auto"><table className="tbl text-xs">
              <thead><tr><th>Time</th><th>Student ID</th><th>Type</th><th>Resolved</th><th>Acc.</th><th>Clar.</th><th>Tone</th><th>By</th></tr></thead>
              <tbody>{reviews.map((c: any) => <tr key={c.id}>
                <td>{fmtTime(c.created_at)}</td><td>{c.chat_ref}</td><td className="whitespace-nowrap">{chatTypeLabel(c)}</td><td>{c.resolved == null ? '—' : c.resolved ? 'Yes' : 'No'}</td>
                <td>{c.accuracy ?? '—'}</td><td>{c.clarity ?? '—'}</td><td>{c.tone ?? '—'}</td><td>{people[c.sup]?.full_name?.split(' ')[0]}</td>
              </tr>)}</tbody></table></div>)}
          {reviews.filter((c: any) => c.comment).map((c: any) => <p key={'c' + c.id} className="text-xs text-slate-600 mt-1"><b>{c.chat_ref}:</b> {c.comment}</p>)}
          {data.recs.filter((r: any) => r.notes || r.issues).map((r: any) => <p key={'n' + r.id} className="text-xs text-slate-600 mt-1"><b>Supervisor note:</b> {[r.notes, r.issues].filter(Boolean).join(' · ')}</p>)}
          {data.recs.length > 0 && <p className="text-xs text-slate-400 mt-1">{data.recs.every((r: any) => r.acknowledged_at) ? 'Assistant confirmed reading the feedback ✓' : 'Assistant has not confirmed reading all feedback yet.'}</p>}
        </div>
        {(data.help.length > 0 || data.inc.length > 0) && <div>
          <h3 className="font-semibold text-sm mb-1">Requests & reports today</h3>
          {data.help.map((h: any) => row(`Help: ${h.category}`, <>{fmtTime(h.created_at)} <Badge tone={h.status === 'done' ? 'green' : 'amber'}>{h.status.replace('_', ' ')}</Badge></>))}
          {data.inc.map((i: any) => row(`Report: ${i.title}`, <>{fmtTime(i.created_at)} <Badge>{i.status.replace('_', ' ')}</Badge></>))}
        </div>}
      </div>}
    </Modal>
  )
}

function PendingBanner() {
  const p = usePending(true)
  if (!p.total) return null
  const items = [
    { n: p.schedule, label: 'schedule change request', to: '/requests' },
    { n: p.corrections, label: 'report correction request', to: '/requests' },
    { n: p.help, label: 'Manager help request', to: '/help-requests' },
    { n: p.incidents, label: 'open incident', to: '/incidents' },
  ].filter((x) => x.n > 0)
  return (
    <div className="mb-6 rounded-xl border-2 border-rose-200 bg-rose-50 px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="flex items-center gap-2 font-semibold text-rose-700"><BellRing size={18} /> {p.total} new request{p.total > 1 ? 's' : ''} waiting for you</span>
      {items.map((x) => <Link key={x.label} to={x.to} className="rounded-full bg-white border border-rose-200 px-3 py-1 text-sm text-rose-700 hover:bg-rose-100"><b>{x.n}</b> {x.label}{x.n > 1 ? 's' : ''} →</Link>)}
    </div>
  )
}
