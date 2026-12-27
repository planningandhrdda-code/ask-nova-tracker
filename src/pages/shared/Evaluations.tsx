import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, ErrorBox, Field, LoadError, Loading, PageHeader, RefreshButton, Success } from '../../lib/ui'
import { fmtDate, todayCairo, workMonthKey } from '../../lib/time'
import { loadMonth, statsFor } from '../../lib/monthly'

const FIELDS: [string, string][] = [
  ['student_support', 'Student Support & Guidance'], ['overall_performance', 'Overall Performance'], ['supervisor_responsiveness', 'Supervisor Responsiveness'],
  ['discussion_participation', 'Weekly Discussion Participation'], ['weaknesses', 'Weaknesses'], ['extra_work', 'Extra work'],
]

export default function Evaluations() {
  const { profile } = useAuth()
  const me = profile!
  const team = useTeam()
  const people = byId(team.data)
  const [month, setMonth] = useState(workMonthKey(todayCairo()))
  const [group, setGroup] = useState(me.role === 'supervisor' ? me.id : '')
  const [msg, setMsg] = useState<string | null>(null)
  const { data, loading, error, reload } = useLoad(() => loadMonth(month), [month])
  const failed = error ?? team.error
  const busy = loading || team.loading
  const refresh = () => { team.reload(); reload() }
  // Refreshing the same month keeps the page on screen; the first load and a new month show the loading screen.
  if (!team.data || data?.month !== month) return failed && !busy ? <LoadError error={failed} onRetry={refresh} /> : <Loading />
  const assistants = (team.data ?? []).filter((p) => p.role === 'assistant' && p.active && (!group || p.discussion_supervisor_id === group))
  const done = assistants.filter((a) => data.evals.some((e: any) => e.assistant_id === a.id)).length
  return (
    <>
      <PageHeader title="Monthly Evaluations" subtitle={`${fmtDate(data.from)} – ${fmtDate(data.to)} · ${done}/${assistants.length} evaluated. Numbers are filled automatically; write your notes and the students' rating.`}
        actions={<>
          <RefreshButton busy={busy} onClick={refresh} />
          <input type="month" className="input !w-auto" value={month.slice(0, 7)} onChange={(e) => { if (e.target.value) setMonth(e.target.value + '-01') }} />
          <select className="input !w-auto" value={group} onChange={(e) => setGroup(e.target.value)}><option value="">All groups</option>{team.data?.filter((p) => p.role === 'supervisor').map((s) => <option key={s.id} value={s.id}>{s.full_name}'s group</option>)}</select>
        </>} />
      {!busy && <ErrorBox error={failed && `Could not refresh: ${failed}`} />}
      {msg && <Success>{msg}</Success>}
      <div className="space-y-6">{assistants.map((a) => <EvalCard key={a.id + month} a={a} month={data.month} stats={statsFor(data, a.id)} supName={people[a.discussion_supervisor_id ?? '']?.full_name} onSaved={() => { setMsg(`Saved ${a.full_name}.`); reload() }} />)}</div>
    </>
  )
}

function EvalCard({ a, month, stats, supName, onSaved }: any) {
  const e = stats.evaluation ?? {}
  const saved = () => ({ student_rating: e.student_rating ?? '', ...Object.fromEntries(FIELDS.map(([k]) => [k, e[k] ?? ''])) })
  const [v, setV] = useState<any>(saved)
  const [version, setVersion] = useState(e.updated_at)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  // Someone may have saved this evaluation since the form was last filled: open it with the newest text.
  const toggle = () => { if (!open && e.updated_at !== version) { setV(saved()); setVersion(e.updated_at) } setOpen(!open) }
  return (
    <Card title={<span>{a.full_name} {stats.evaluation ? <Badge tone="green">Evaluated</Badge> : <Badge tone="amber">Pending</Badge>}</span>} actions={<button className="text-sm text-brand-700 underline" onClick={toggle}>{open ? 'Close' : 'Write evaluation'}</button>}>
      <div className="grid grid-cols-3 md:grid-cols-7 gap-3 text-sm">
        <Mini label="Resolved chats" value={stats.resolved} /><Mini label="Shifts/week" value={stats.shiftsPerWeek} />
        <Mini label="Quality (1-5)" value={stats.quality || '—'} /><Mini label="Discussions" value={stats.discussion} /><Mini label="Lessons watched" value={stats.lessonsWatched} />
        <Mini label={stats.ednuva?.rating != null ? "Students' rating (Ednuva)" : "Students' rating"} value={stats.studentRating ?? '—'} />
      </div>
      {open && (
        <form className="mt-4 space-y-3" onSubmit={async (ev) => {
          ev.preventDefault()
          const row = { assistant_id: a.id, month, ...Object.fromEntries(FIELDS.map(([k]) => [k, v[k] || null])), student_rating: v.student_rating ? Number(v.student_rating) : null, updated_at: new Date().toISOString() }
          const { error } = await supabase.from('monthly_evaluations').upsert(row, { onConflict: 'assistant_id,month' })
          if (error) setErr(error.message); else { setOpen(false); onSaved() }
        }}>
          {stats.ednuva?.rating != null
            ? <p className="text-sm text-slate-500">Students' rating comes automatically from the Ednuva import: <b>{stats.ednuva.rating}</b></p>
            : <Field label="Students' rating (1–5, from the Support Chat Dashboard)" hint="Filled automatically once the manager imports Ednuva KPIs for this month."><input className="input !w-32" type="number" step="0.01" min={1} max={5} value={v.student_rating} onChange={(x) => setV({ ...v, student_rating: x.target.value })} /></Field>}
          <div className="grid md:grid-cols-2 gap-3">{FIELDS.map(([k, label]) => <Field key={k} label={label}><textarea className="input" rows={2} value={v[k]} onChange={(x) => setV({ ...v, [k]: x.target.value })} /></Field>)}</div>
          <ErrorBox error={err} />
          <button className="btn-primary">Save evaluation</button>
          <span className="text-xs text-slate-400 ml-3">Discussion group: {supName ?? '—'}</span>
        </form>
      )}
    </Card>
  )
}
const Mini = ({ label, value }: any) => <div><div className="text-xs text-slate-500">{label}</div><div className="font-semibold">{value}</div></div>
