import { useState } from 'react'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { ErrorBox, LoadError, Loading, PageHeader, RefreshButton } from '../../lib/ui'
import { fmtDate, todayCairo, workMonthKey } from '../../lib/time'
import { loadMonth, statsFor } from '../../lib/monthly'
import { exportExcel } from '../../lib/export'

export default function MonthlyReport() {
  const team = useTeam()
  const people = byId(team.data)
  const [month, setMonth] = useState(workMonthKey(todayCairo()))
  const { data, loading, error, reload } = useLoad(() => loadMonth(month), [month])
  const failed = error ?? team.error
  const busy = loading || team.loading
  const refresh = () => { team.reload(); reload() }
  // Refreshing the same month keeps the page on screen; the first load and a new month show the loading screen.
  if (!team.data || data?.month !== month) return failed && !busy ? <LoadError error={failed} onRetry={refresh} /> : <Loading />
  const sups = (team.data ?? []).filter((p) => p.role === 'supervisor' && p.active)
  // Active assistants + anyone (e.g. now inactive) who has reports or reviews in this month.
  const withData = new Set([...data.reps.map((r: any) => r.assistant_id), ...data.revs.map((r: any) => r.supervision_records?.assistant_id), ...data.past.rows.map((x) => x.assistant_id)])
  const assistants = (team.data ?? []).filter((p) => p.role === 'assistant' && (p.active || withData.has(p.id)))
  const all = assistants.map((a) => ({ a, s: statsFor(data, a.id) }))
  // Chats answered by supervisors: in the team total, listed at the very end
  const others = data.past.rows.filter((x) => people[x.assistant_id ?? '']?.role !== 'assistant').sort((x, y) => y.chats - x.chats)
  const top = [...all].sort((x, y) => y.s.responded - x.s.responded).slice(0, 10)
  const label = new Date(data.month + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  const rows = all.map(({ a, s }) => ({ Assistant: a.full_name, Supervisor: people[a.discussion_supervisor_id ?? '']?.full_name ?? '', "Students' rating": s.studentRating ?? '', 'Ednuva resolved': s.ednuva?.resolved ?? '', 'Resolved chats': s.resolved,
    'Shifts/week': s.shiftsPerWeek, 'Quality (1-5)': s.quality || '', Discussions: s.discussion, 'Lessons watched': s.lessonsWatched,
    'Student support': s.evaluation?.student_support ?? '', 'Overall performance': s.evaluation?.overall_performance ?? '', 'Supervisor responsiveness': s.evaluation?.supervisor_responsiveness ?? '',
    'Discussion participation': s.evaluation?.discussion_participation ?? '', Weaknesses: s.evaluation?.weaknesses ?? '', 'Extra work': s.evaluation?.extra_work ?? '' }))

  return (
    <>
      <div className="print:hidden"><PageHeader title="Monthly Team Report" subtitle="Built automatically from reports, reviews, discussions and supervisors' evaluations."
        actions={<>
          <RefreshButton busy={busy} onClick={refresh} />
          <input type="month" className="input !w-auto" value={month.slice(0, 7)} onChange={(e) => { if (e.target.value) setMonth(e.target.value + '-01') }} />
          <button className="btn-secondary" onClick={() => exportExcel(`team-report-${month.slice(0, 7)}`, [{ name: 'Assistants', rows }])}>Export Excel</button>
          <button className="btn-primary" onClick={() => window.print()}>Print / Save PDF</button>
        </>} />
        {!busy && <ErrorBox error={failed && `Could not refresh: ${failed}`} />}</div>
      <div className="space-y-6 print:space-y-0">
        <section className="card p-10 text-center print:break-after-page print:shadow-none print:border-0">
          <div className="text-sm tracking-widest text-brand-700 font-semibold">ASK NOVA · DAIF ACADEMY</div>
          <h1 className="text-4xl font-bold mt-2">Academic Team Report</h1>
          <div className="text-xl text-slate-500 mt-1">{label}</div>
          <div className="text-sm text-slate-400 mt-1">{fmtDate(data.from)} – {fmtDate(data.to)}</div>
          <div className="grid grid-cols-3 md:grid-cols-5 print:grid-cols-5 gap-x-4 gap-y-6 mt-8 max-w-3xl mx-auto">
            <div><div className="text-3xl font-bold">{assistants.length}</div><div className="text-xs text-slate-500">Assistants</div></div>
            <div><div className="text-3xl font-bold">{sups.length}</div><div className="text-xs text-slate-500">Supervisors</div></div>
            <div><div className="text-3xl font-bold">{(all.reduce((n, x) => n + x.s.responded, 0) + others.reduce((n, x) => n + x.chats, 0)).toLocaleString()}</div><div className="text-xs text-slate-500">Resolved chats</div></div>
            <div><div className="text-3xl font-bold">{(data.revs.length + data.past.total).toLocaleString()}</div><div className="text-xs text-slate-500">Reviewed chats</div></div>
            <div><div className="text-3xl font-bold">{(() => { const r = all.map((x) => Number(x.s.studentRating)).filter((v) => v > 0); return r.length ? (r.reduce((a, b) => a + b, 0) / r.length).toFixed(2) : '—' })()}</div><div className="text-xs text-slate-500">Avg students' rating</div></div>
          </div>
          {data.past.total > 0 && <p className="mt-6 text-xs text-slate-500">Resolved and reviewed chats include {data.past.total.toLocaleString()} from {data.past.period}, before the tracker was in use.</p>}
        </section>
        <section className="card p-6 print:break-after-page print:shadow-none">
          <h2 className="text-xl font-bold mb-4">Teams overview</h2>
          <div className="grid md:grid-cols-2 gap-4">{sups.map((s) => { const g = assistants.filter((a) => a.discussion_supervisor_id === s.id); return (
            <div key={s.id} className="rounded-xl bg-brand-50 p-4"><div className="font-bold">Under supervision: {s.full_name}</div><ul className="text-sm mt-2 space-y-0.5">{g.map((a) => <li key={a.id}>{a.full_name}</li>)}</ul><div className="text-sm font-semibold mt-2">Total {g.length}</div></div>) })}</div>
        </section>
        {all.map(({ a, s }) => (
          <section key={a.id} className="card p-6 print:break-after-page print:shadow-none">
            <div className="flex justify-between items-start"><h2 className="text-xl font-bold">{a.full_name}</h2><span className="text-sm text-brand-700">Supervisor: {people[a.discussion_supervisor_id ?? '']?.full_name ?? '—'}</span></div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 my-4">
              {[["Students' rating", s.studentRating ?? '—'], ['Resolved chats', s.resolved], ...(s.ednuva ? [['Ednuva resolved', s.ednuva.resolved]] : []), ['Shifts / week', s.shiftsPerWeek], ['Quality (1-5)', s.quality || '—']].map(([l, v]) => (
                <div key={l as string} className="rounded-lg bg-brand-50 p-3 text-center"><div className="text-xs font-semibold">{l}</div><div className="text-lg font-bold">{v}</div></div>))}
            </div>
            <div className="text-sm text-slate-500 mb-3">Discussions attended: {s.discussion} · Lessons watched: {s.lessonsWatched}</div>
            {s.evaluation ? (
              <div className="space-y-2 text-sm">{[['Student Support & Guidance', 'student_support'], ['Overall Performance', 'overall_performance'], ['Supervisor Responsiveness', 'supervisor_responsiveness'], ['Weekly Discussion Participation', 'discussion_participation'], ['Weaknesses', 'weaknesses'], ['Extra work', 'extra_work']]
                .filter(([, k]) => s.evaluation[k]).map(([l, k]) => <p key={k}><b>{l}:</b> {s.evaluation[k]}</p>)}</div>
            ) : <p className="text-sm text-amber-600">Supervisor evaluation not written yet.</p>}
          </section>
        ))}
        <section className="card p-6 print:shadow-none">
          <h2 className="text-xl font-bold mb-4">Top 10 assistants (resolved chats)</h2>
          <ol className="space-y-2">{top.map(({ a, s }, i) => <li key={a.id} className="flex justify-between border-b border-dotted border-slate-300 pb-1"><span><b>{i + 1}.</b> {a.full_name}</span><b>{s.responded}</b></li>)}</ol>
          {others.length > 0 && <>
            <h3 className="mt-6 mb-2 font-semibold">Supervisors who answered chats</h3>
            <ul className="space-y-2">{others.map((x) => <li key={x.agent_name} className="flex justify-between border-b border-dotted border-slate-300 pb-1"><span>{people[x.assistant_id ?? '']?.full_name ?? x.agent_name}</span><b>{x.chats}</b></li>)}</ul></>}
        </section>
      </div>
    </>
  )
}
