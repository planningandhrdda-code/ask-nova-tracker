import { fetchAll } from '../../lib/fetchAll'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Card, Loading, PageHeader, Stat, avg, categoryLabel } from '../../lib/ui'
import { addDays, fmtDate, monthStart, todayCairo, weekStart } from '../../lib/time'
import { exportExcel, exportPdf } from '../../lib/export'

export default function Analytics() {
  const team = useTeam()
  const people = byId(team.data)
  const [from, setFrom] = useState(monthStart(todayCairo()))
  const [to, setTo] = useState(todayCairo())
  const [sort, setSort] = useState<'resolved' | 'avg' | 'name'>('resolved')

  const { data, loading } = useLoad(async () => {
    const [r, a, rev, lc] = await Promise.all([
      fetchAll((a, b) => supabase.from('assistant_daily_reports').select('*').gte('work_date', from).lte('work_date', to).order('id').range(a, b)),
      fetchAll((a, b) => supabase.from('attendance').select('*').gte('work_date', from).lte('work_date', to).order('id').range(a, b)),
      fetchAll((a, b) => supabase.from('chat_reviews').select('accuracy, clarity, tone, created_at, supervision_records!inner(assistant_id, supervisor_shifts!inner(work_date))').gte('supervision_records.supervisor_shifts.work_date', from).lte('supervision_records.supervisor_shifts.work_date', to).order('id').range(a, b)),
      fetchAll((a, b) => supabase.from('live_counts').select('assistant_id, work_date, shift, chats_resolved').gte('work_date', from).lte('work_date', to).order('assistant_id').order('work_date').order('shift').range(a, b)),
    ])
    const reps = r.data ?? []
    const key = (x: any) => `${x.assistant_id}|${x.work_date}|${x.shift}`
    const done = new Set(reps.map(key))
    // Shifts with no report yet (still running, or not submitted): use the live counter
    const live = (lc.data ?? []).filter((x: any) => !done.has(key(x)) && x.chats_resolved > 0).map((x: any) => ({ ...x, live: true, notes: 'No report yet (live count)' }))
    return { reports: [...reps, ...live], submitted: reps.length, liveN: live.length, att: a.data ?? [], reviews: rev.data ?? [] }
  }, [from, to])

  if (loading || team.loading || !data) return <Loading />
  const assistants = (team.data ?? []).filter((p) => p.role === 'assistant')
  const rows = assistants.map((p) => {
    const rs = data.reports.filter((r: any) => r.assistant_id === p.id)
    const rv = data.reviews.filter((r: any) => r.supervision_records?.assistant_id === p.id)
    const quality = avg(rv.flatMap((r: any) => [r.accuracy, r.clarity, r.tone].filter(Boolean)))
    const resolved = rs.reduce((s: number, r: any) => s + r.chats_resolved, 0)
    return {
      p, shifts: rs.length, resolved, live: rs.some((r: any) => r.live),
      avg: rs.length ? Math.round(resolved / rs.length) : 0, quality, reviewed: rv.length,
      checkins: data.att.filter((a: any) => a.user_id === p.id).length,
    }
  }).filter((r) => r.shifts || r.p.active)
  rows.sort((a, b) => sort === 'name' ? a.p.full_name.localeCompare(b.p.full_name) : (b as any)[sort] - (a as any)[sort])

  const days = Array.from(new Set(data.reports.map((r: any) => r.work_date))).sort()
  const trend = days.map((d) => {
    const rs = data.reports.filter((r: any) => r.work_date === d)
    return { day: fmtDate(d as string), Morning: rs.filter((r: any) => r.shift === 'morning').reduce((s: number, r: any) => s + r.chats_resolved, 0), Night: rs.filter((r: any) => r.shift === 'night').reduce((s: number, r: any) => s + r.chats_resolved, 0) }
  })
  const sumBy = (fn: (r: any) => boolean) => { const rs = data.reports.filter(fn); const t = rs.reduce((s: number, r: any) => s + r.chats_resolved, 0); return { total: t, perShift: rs.length ? Math.round(t / rs.length) : 0 } }
  const cmp = [
    { name: 'Morning', ...sumBy((r) => r.shift === 'morning') }, { name: 'Night', ...sumBy((r) => r.shift === 'night') },
    { name: 'Online', ...sumBy((r) => people[r.assistant_id]?.category === 'online') }, { name: 'On-ground', ...sumBy((r) => people[r.assistant_id]?.category === 'on_ground') },
  ]
  const groups = (team.data ?? []).filter((p) => p.role === 'supervisor').map((s) => {
    const ids = new Set(assistants.filter((a) => a.discussion_supervisor_id === s.id).map((a) => a.id))
    return { name: s.full_name.split(' ')[0] + "'s group", ...sumBy((r) => ids.has(r.assistant_id)) }
  })
  const totalRes = data.reports.reduce((s: number, r: any) => s + r.chats_resolved, 0)
  const tableRows = rows.map((r) => ({ Assistant: r.p.full_name, Category: categoryLabel(r.p.category), Group: people[r.p.discussion_supervisor_id ?? '']?.full_name ?? '', Shifts: r.shifts, 'Resolved chats': r.resolved, 'Avg resolved/shift': r.avg, 'Quality (1-5)': r.quality || '', 'Chats reviewed': r.reviewed }))

  return (
    <>
      <PageHeader title="Productivity" subtitle={`${fmtDate(from)} – ${fmtDate(to)}`} actions={<>
        <button className="btn-secondary" onClick={() => { setFrom(todayCairo()); setTo(todayCairo()) }}>Today</button>
        <button className="btn-secondary" onClick={() => { setFrom(weekStart(todayCairo())); setTo(todayCairo()) }}>This week</button>
        <button className="btn-secondary" onClick={() => { setFrom(monthStart(todayCairo())); setTo(todayCairo()) }}>This month</button>
        <input type="date" className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
      </>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Stat label="Resolved chats" value={totalRes.toLocaleString()} tone="good" />
        <Stat label="Active assistants" value={new Set(data.reports.map((r: any) => r.assistant_id)).size} />
        <Stat label="Shift reports" value={data.submitted} hint={data.liveN ? `+ ${data.liveN} live (no report yet)` : undefined} />
        <Stat label="Avg resolved / working day" value={days.length ? Math.round(totalRes / days.length) : 0} />
      </div>
      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        <Card title="Resolved chats per day">
          <ResponsiveContainer width="100%" height={260}><LineChart data={trend}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="day" fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Legend />
            <Line type="monotone" dataKey="Morning" stroke="#d97706" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="Night" stroke="#0284c7" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer>
        </Card>
        <Card title="Average resolved per shift">
          <ResponsiveContainer width="100%" height={260}><BarChart data={[...cmp, ...groups]}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="name" fontSize={11} /><YAxis fontSize={11} /><Tooltip />
            <Bar dataKey="perShift" name="Avg resolved / shift" fill="#7c3aed" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
        </Card>
      </div>
      <Card title="Assistants" actions={<div className="flex flex-wrap gap-2">
        <select className="input !py-1 !w-auto" value={sort} onChange={(e) => setSort(e.target.value as any)}><option value="resolved">Sort: resolved</option><option value="avg">Sort: avg/shift</option><option value="name">Sort: name</option></select>
        <button className="btn-secondary !py-1" onClick={() => exportExcel(`productivity-${from}-to-${to}`, [{ name: 'Assistants', rows: tableRows }, { name: 'Daily reports', rows: data.reports.map((r: any) => ({ Date: r.work_date, Shift: r.shift, Assistant: people[r.assistant_id]?.full_name, 'Resolved chats': r.chats_resolved, Notes: r.notes ?? '' })) }])}>Excel</button>
        <button className="btn-secondary !py-1" onClick={() => exportPdf(`productivity-${from}-to-${to}`, 'Assistant productivity', tableRows, `${from} to ${to}`)}>PDF</button>
      </div>}>
        <div className="overflow-x-auto -m-5"><table className="tbl">
          <thead><tr><th>#</th><th>Assistant</th><th>Category</th><th>Shifts</th><th>Resolved</th><th>Avg / shift</th><th>Target</th><th>Quality</th><th>Reviewed</th></tr></thead>
          <tbody>{rows.map((r, i) => {
            const t = r.p.daily_resolved_target
            return <tr key={r.p.id}><td className="text-slate-400">{i + 1}</td><td className="font-medium">{r.p.full_name}</td><td>{categoryLabel(r.p.category)}</td><td>{r.shifts}</td>
              <td className="font-semibold">{r.resolved}{r.live && <span className="ml-1 text-[11px] font-normal text-amber-600" title="Includes a shift with no report yet (live counter)">· live</span>}</td><td>{r.avg}</td>
              <td>{t ? <div className="w-24 h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${r.avg >= t ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${Math.min(100, (r.avg / t) * 100)}%` }} /></div> : '—'}</td>
              <td>{r.quality || '—'}</td><td>{r.reviewed}</td></tr>
          })}</tbody></table></div>
      </Card>
    </>
  )
}
