import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Rating, Success, avg, pct, shiftBadge } from '../../lib/ui'
import { addDays, fmtDate, fmtDateTime, fmtTime, todayCairo, weekStart } from '../../lib/time'
import { exportExcel } from '../../lib/export'

const SHIFT_HOURS = { morning: 9, night: 7 }
const shiftStartUtc = (d: string, sh: string) => new Date(`${d}T${sh === 'night' ? '20:00' : '09:00'}:00+02:00`)
const shiftEndUtc = (d: string, sh: string) => sh === 'night' ? new Date(`${addDays(d, 1)}T03:00:00+02:00`) : new Date(`${d}T18:00:00+02:00`)

export default function Supervisors() {
  const team = useTeam()
  const people = byId(team.data)
  const [from, setFrom] = useState(weekStart(todayCairo()))
  const [to, setTo] = useState(todayCairo())
  const [spotFor, setSpotFor] = useState<string | null>(null)
  const [detail, setDetail] = useState<any>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const { data, loading, reload } = useLoad(async () => {
    const [ss, sched, att, reps, spots, settings] = await Promise.all([
      supabase.from('supervisor_shifts').select('*, supervisor_updates(*), supervision_records(*, chat_reviews(*))').gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }),
      supabase.from('schedule_entries').select('user_id, work_date, shift').gte('work_date', from).lte('work_date', to).neq('shift', 'off'),
      supabase.from('attendance').select('user_id, work_date, shift').gte('work_date', from).lte('work_date', to),
      supabase.from('assistant_daily_reports').select('assistant_id, work_date, shift, chats_resolved').gte('work_date', from).lte('work_date', to),
      supabase.from('spot_checks').select('*').gte('sent_at', from).order('sent_at', { ascending: false }),
      supabase.from('app_settings').select('*').single(),
    ])
    return { ss: ss.data ?? [], sched: sched.data ?? [], att: att.data ?? [], reps: reps.data ?? [], spots: spots.data ?? [], settings: settings.data }
  }, [from, to])

  if (loading || team.loading || !data) return <Loading />
  const interval = data.settings?.update_interval_minutes ?? 60
  const supervisors = (team.data ?? []).filter((p) => p.role === 'supervisor')

  const shiftStats = (s: any) => {
    const onShift = new Set([...data.sched, ...data.att].filter((x: any) => x.work_date === s.work_date && x.shift === s.shift && people[x.user_id]?.role === 'assistant').map((x: any) => x.user_id))
    const covered = new Set(s.supervision_records.map((r: any) => r.assistant_id))
    const end = shiftEndUtc(s.work_date, s.shift).getTime()
    // While the shift is still running, only the hours that have passed are expected so far.
    const fullMin = SHIFT_HOURS[s.shift as 'morning' | 'night'] * 60
    const passedMin = s.final_submitted_at ? fullMin : Math.max(0, Math.min(fullMin, (Date.now() - shiftStartUtc(s.work_date, s.shift).getTime()) / 60000))
    const expected = Math.floor(passedMin / interval)
    const lateEntries = s.supervision_records.filter((r: any) => end - new Date(r.created_at).getTime() < 30 * 60000).length
    const chats = s.supervision_records.reduce((n: number, r: any) => n + r.chat_reviews.length, 0)
    // Assistants for whom the supervisor reviewed more resolved chats than the assistant reported (counted once per assistant).
    const inconsistent = [...covered].filter((aid: any) => {
      const rep = data.reps.find((x: any) => x.assistant_id === aid && x.work_date === s.work_date && x.shift === s.shift)
      const reviewed = s.supervision_records.filter((y: any) => y.assistant_id === aid).reduce((n: number, y: any) => n + y.chat_reviews.filter((c: any) => c.resolved === true).length, 0)
      return rep && reviewed > rep.chats_resolved
    }).length
    return {
      onShift: onShift.size, covered: [...covered].filter((id) => onShift.has(id)).length, expected, updates: s.supervisor_updates.length,
      missed: Math.max(0, expected - s.supervisor_updates.length), chats, lateMin: Math.round((new Date(s.check_in_at).getTime() - shiftStartUtc(s.work_date, s.shift).getTime()) / 60000),
      batch: s.supervision_records.length >= 3 && lateEntries / s.supervision_records.length > 0.7,
      ack: pct(s.supervision_records.filter((r: any) => r.acknowledged_at).length, s.supervision_records.length), inconsistent,
    }
  }

  const summary = supervisors.map((sup) => {
    const shifts = data.ss.filter((s: any) => s.supervisor_id === sup.id)
    const st = shifts.map(shiftStats)
    const spots = data.spots.filter((s: any) => s.supervisor_id === sup.id)
    const onTime = spots.filter((s: any) => s.responded_at && s.responded_at <= s.due_at).length
    const reviews = shifts.flatMap((s: any) => s.supervision_records.flatMap((r: any) => r.chat_reviews))
    const calibrated = reviews.filter((c: any) => c.manager_accuracy && c.accuracy)
    return {
      sup, shifts: shifts.length, final: shifts.filter((s: any) => s.final_submitted_at).length,
      updates: st.reduce((n, x) => n + x.updates, 0), missed: st.reduce((n, x) => n + x.missed, 0),
      coverage: pct(st.reduce((n, x) => n + x.covered, 0), st.reduce((n, x) => n + x.onShift, 0)),
      chats: st.reduce((n, x) => n + x.chats, 0), avgLate: avg(st.map((x) => Math.max(0, x.lateMin))),
      ack: avg(st.map((x) => x.ack)), batch: st.filter((x) => x.batch).length, inconsistent: st.reduce((n, x) => n + x.inconsistent, 0),
      spots: spots.length, spotsOnTime: onTime,
      calibration: calibrated.length ? avg(calibrated.map((c: any) => Math.abs(c.accuracy - c.manager_accuracy))) : null,
    }
  })

  return (
    <>
      <PageHeader title="Supervision" subtitle="Evidence of real supervision: updates, coverage, Student IDs, spot checks, and consistency with assistants' reports."
        actions={<>
          <input type="date" className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
          <button className="btn-secondary" onClick={() => exportExcel(`supervision-${from}-to-${to}`, [{ name: 'Supervisors', rows: summary.map((s) => ({ Supervisor: s.sup.full_name, Shifts: s.shifts, 'Final reports': s.final, Updates: s.updates, 'Missed updates': s.missed, 'Coverage %': s.coverage, 'Chats reviewed': s.chats, 'Avg late check-in (min)': s.avgLate, 'Feedback acknowledged %': s.ack, 'Batch-entry shifts': s.batch, 'Inconsistent records': s.inconsistent, 'Spot checks': s.spots, 'Answered on time': s.spotsOnTime })) }])}>Export Excel</button>
        </>} />
      {msg && <Success>{msg}</Success>}
      <div className="grid md:grid-cols-2 gap-4 mb-6">
        {summary.map((s) => (
          <Card key={s.sup.id} title={s.sup.full_name} actions={<button className="btn-secondary !py-1" onClick={() => setSpotFor(s.sup.id)}>Send spot check</button>}>
            <div className="grid grid-cols-3 gap-3 text-sm">
              <Metric label="Shifts / final reports" hint="Shifts the supervisor checked in to / shifts closed with the final report. A running shift has no final report yet." value={`${s.shifts} / ${s.final}`} bad={s.final < s.shifts} />
              <Metric label="Updates (missed)" hint="Hourly updates sent (and how many are missing so far). Only hours that already passed are counted." value={`${s.updates} (${s.missed})`} bad={s.missed > 0} />
              <Metric label="Coverage" hint="Of the assistants on the supervisor's shifts, how many were reviewed at least once." value={`${s.coverage}%`} bad={s.coverage < 80} />
              <Metric label="Chats reviewed" hint="Number of chats (Student IDs) the supervisor reviewed and rated." value={s.chats} />
              <Metric label="Avg late check-in" hint="On average, how many minutes after the shift start the supervisor checked in." value={`${s.avgLate} min`} bad={s.avgLate > 15} />
              <Metric label="Feedback acknowledged" hint="Share of the supervisor's reviews where the assistant pressed &quot;Got it&quot; to confirm reading the feedback." value={`${s.ack}%`} bad={s.ack < 60} />
              <Metric label="Spot checks on time" hint="Surprise checks you sent with &quot;Send spot check&quot; that were answered before the deadline / checks sent." value={`${s.spotsOnTime}/${s.spots}`} bad={s.spotsOnTime < s.spots} />
              <Metric label="Batch-entry shifts" hint="Shifts where most reviews were entered in the last 30 minutes, which suggests they were filled in at the end and not live." value={s.batch} bad={s.batch > 0} />
              <Metric label="Count mismatch (assistants)" hint="Assistants for whom the supervisor marked more chats as resolved than the assistant reported. Worth checking who is right." value={s.inconsistent} bad={s.inconsistent > 0} />
              {s.calibration != null && <Metric label="Calibration gap" value={s.calibration} bad={s.calibration > 1} />}
            </div>
          </Card>
        ))}
      </div>

      <Card title="Shift history">
        {!data.ss.length ? <Empty>No supervisor shifts in this period.</Empty> : (
          <div className="overflow-x-auto -m-5"><table className="tbl">
            <thead><tr><th>Date</th><th>Shift</th><th>Supervisor</th><th>Check-in</th><th>Updates</th><th>Coverage</th><th>Chats</th><th>Ack.</th><th>Flags</th><th>Final</th></tr></thead>
            <tbody>{data.ss.map((s: any) => {
              const x = shiftStats(s)
              return <tr key={s.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => setDetail(s)}>
                <td>{fmtDate(s.work_date)}</td><td>{shiftBadge(s.shift)}</td><td className="font-medium">{people[s.supervisor_id]?.full_name}</td>
                <td>{fmtTime(s.check_in_at)} {x.lateMin > 15 && <Badge tone="amber">+{x.lateMin}m</Badge>}</td>
                <td>{x.updates}/{x.expected}</td><td>{x.covered}/{x.onShift}</td><td>{x.chats}</td><td>{x.ack}%</td>
                <td className="space-x-1">{x.batch && <Badge tone="red">Batch entry</Badge>}{x.inconsistent > 0 && <Badge tone="red">Mismatch</Badge>}{x.missed > 0 && <Badge tone="amber">{x.missed} missed</Badge>}</td>
                <td>{s.final_submitted_at ? <Badge tone="green">{fmtTime(s.final_submitted_at)}</Badge> : <Badge tone="red">Missing</Badge>}</td>
              </tr>
            })}</tbody></table></div>
        )}
      </Card>

      <Calibration from={from} to={to} people={people} />

      <Card title="Spot checks" className="mt-6">
        {!data.spots.length ? <Empty>No spot checks sent.</Empty> : (
          <table className="tbl -m-5"><thead><tr><th>Sent</th><th>Supervisor</th><th>Question</th><th>Answer</th><th>Answered</th></tr></thead>
            <tbody>{data.spots.map((s: any) => <tr key={s.id}><td>{fmtDateTime(s.sent_at)}</td><td>{people[s.supervisor_id]?.full_name}</td><td className="max-w-xs">{s.question}</td><td className="max-w-xs">{s.response ?? '—'}</td>
              <td>{s.responded_at ? <Badge tone={s.responded_at <= s.due_at ? 'green' : 'amber'}>{fmtTime(s.responded_at)}</Badge> : new Date(s.due_at) < new Date() ? <Badge tone="red">No answer</Badge> : <Badge>Waiting</Badge>}</td></tr>)}</tbody></table>
        )}
      </Card>

      <SpotModal supervisorId={spotFor} minutes={data.settings?.spot_check_response_minutes ?? 10} people={people} onClose={() => setSpotFor(null)} onDone={() => { setSpotFor(null); setMsg('Spot check sent.'); reload() }} />
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `${people[detail.supervisor_id]?.full_name} · ${fmtDate(detail.work_date)} ${detail.shift}` : ''}>
        {detail && <div className="space-y-3 text-sm">
          {detail.issues_detected && <p><b>Issues:</b> {detail.issues_detected}</p>}
          {detail.actions_taken && <p><b>Actions:</b> {detail.actions_taken}</p>}
          {detail.observations && <p><b>Observations:</b> {detail.observations}</p>}
          <div className="label mt-3">Timeline</div>
          <ul className="space-y-1">
            {[...detail.supervisor_updates.map((u: any) => ({ t: u.created_at, txt: `Update: ${u.online_assistant_ids.length} online, ${u.absent_assistant_ids.length} absent${u.open_chats != null ? `, ${u.open_chats} open chats` : ''}${u.problems ? ` · ${u.problems}` : ''}${u.needs_intervention ? ' · NEEDS MANAGER' : ''}` })),
              ...detail.supervision_records.map((r: any) => ({ t: r.created_at, txt: `Review of ${people[r.assistant_id]?.full_name}: student IDs ${r.chat_reviews.map((c: any) => c.chat_ref).join(', ')}${r.notes ? ` · ${r.notes}` : ''}` }))]
              .sort((a, b) => a.t.localeCompare(b.t)).map((x, i) => <li key={i}><span className="text-slate-400 mr-2">{fmtTime(x.t)}</span>{x.txt}</li>)}
          </ul>
        </div>}
      </Modal>
    </>
  )
}

const Metric = ({ label, value, bad, hint }: { label: string; value: any; bad?: boolean; hint?: string }) => (
  <div title={hint} className={hint ? 'cursor-help' : ''}><div className="text-xs text-slate-500">{label}{hint && <span className="ml-1 text-slate-300">ⓘ</span>}</div><div className={`font-semibold ${bad ? 'text-rose-600' : 'text-slate-800'}`}>{value}</div></div>
)

function SpotModal({ supervisorId, minutes, people, onClose, onDone }: any) {
  const [q, setQ] = useState('Send the Student ID of the chat you are reviewing right now and the number of open chats.')
  const [m, setM] = useState(minutes)
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal open={!!supervisorId} onClose={onClose} title={`Spot check · ${people[supervisorId]?.full_name ?? ''}`}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        const { error } = await supabase.from('spot_checks').insert({ supervisor_id: supervisorId, question: q, due_at: new Date(Date.now() + m * 60000).toISOString() })
        if (error) setErr(error.message); else onDone()
      }}>
        <Field label="Question"><textarea className="input" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Must answer within (minutes)"><input className="input" type="number" min={1} value={m} onChange={(e) => setM(Number(e.target.value))} /></Field>
        <ErrorBox error={err} />
        <button className="btn-primary">Send now</button>
      </form>
    </Modal>
  )
}

function Calibration({ from, to, people }: { from: string; to: string; people: Record<string, any> }) {
  const { data, reload } = useLoad(async () => {
    const { data } = await supabase.from('chat_reviews').select('*, supervision_records(assistant_id, supervisor_shifts(supervisor_id))').gte('created_at', from).lte('created_at', addDays(to, 1)).is('manager_reviewed_at', null).limit(300)
    const xs = (data ?? []).sort(() => Math.random() - 0.5).slice(0, 5)
    return xs
  }, [from, to])
  return (
    <Card title="Calibration: re-check a random sample" className="mt-6" actions={<button className="btn-secondary !py-1" onClick={reload}>New sample</button>}>
      <p className="text-sm text-slate-500 mb-3">Look up each Student ID's chat in the Support Chat Dashboard and rate its accuracy yourself. The gap between your rating and the supervisor's shows how reliable their reviews are.</p>
      {!data?.length ? <Empty>No unchecked reviews in this period.</Empty> : (
        <ul className="divide-y divide-slate-100">{data.map((c: any) => (
          <li key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div><div className="font-medium">Student ID {c.chat_ref}{c.is_academic === true ? ' (academic)' : c.is_academic === false ? ' (not academic)' : ''}</div><div className="text-xs text-slate-500">{people[c.supervision_records?.supervisor_shifts?.supervisor_id]?.full_name} rated {people[c.supervision_records?.assistant_id]?.full_name}: accuracy {c.accuracy ?? '—'}/5</div></div>
            <Rating value={null} onChange={async (v) => { await supabase.from('chat_reviews').update({ manager_accuracy: v, manager_reviewed_at: new Date().toISOString() }).eq('id', c.id); reload() }} />
          </li>
        ))}</ul>
      )}
    </Card>
  )
}
