import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Loading, PageHeader, Success, categoryLabel } from '../../lib/ui'
import { WEEK_DAYS, addDays, fmtDate, todayCairo, weekDates, weekStart, nightEndLabel, nightRule } from '../../lib/time'
import { exportExcel } from '../../lib/export'

const cellStyle: Record<string, string> = { morning: 'bg-amber-100 text-amber-800', night: 'bg-sky-100 text-sky-800', off: 'bg-slate-100 text-slate-500' }

export default function TeamSchedule() {
  const { profile } = useAuth()
  const isManager = profile?.role === 'manager'
  const team = useTeam()
  const people = byId(team.data)
  const [start, setStart] = useState(weekStart(todayCairo()))
  const dates = weekDates(start)
  const [f, setF] = useState({ day: '', shift: '', sup: '', who: '', cat: '' })
  const [msg, setMsg] = useState<string | null>(null)

  const { data, loading, reload } = useLoad(async () => {
    const [e, s] = await Promise.all([
      supabase.from('schedule_entries').select('*').gte('work_date', dates[0]).lte('work_date', dates[6]),
      supabase.from('app_settings').select('min_per_shift').single(),
    ])
    return { entries: e.data ?? [], min: s.data?.min_per_shift ?? 3 }
  }, [start])

  if (loading || team.loading || !data) return <Loading />
  const assistants = (team.data ?? []).filter((p) => p.role === 'assistant' && p.active)
    .filter((p) => !f.sup || p.discussion_supervisor_id === f.sup)
    .filter((p) => !f.who || p.id === f.who)
    .filter((p) => !f.cat || p.category === f.cat)
  const cell = (uid: string, d: string) => data.entries.filter((x: any) => x.user_id === uid && x.work_date === d)
  const shownDates = f.day ? dates.filter((_, i) => String(i) === f.day) : dates
  const visible = assistants.filter((p) => !f.shift || shownDates.some((d) => cell(p.id, d).some((x: any) => x.shift === f.shift)))
  const isAsst = (uid: string) => people[uid]?.role === 'assistant'
  const count = (d: string, sh: string) => data.entries.filter((x: any) => x.work_date === d && x.shift === sh && isAsst(x.user_id)).length
  const supervisors = (team.data ?? []).filter((p) => p.role === 'supervisor' && p.active).filter((p) => !f.who)
    .filter((p) => !f.shift || shownDates.some((d) => cell(p.id, d).some((x: any) => x.shift === f.shift)))
  const supCount = (d: string, sh: string) => data.entries.filter((x: any) => x.work_date === d && x.shift === sh && people[x.user_id]?.role === 'supervisor').length
  const pending = data.entries.filter((x: any) => !x.approved)
  const missing = [...(team.data ?? []).filter((p) => p.role === 'supervisor' && p.active), ...assistants].filter((p) => !data.entries.some((x: any) => x.user_id === p.id))

  async function setCell(uid: string, d: string, raw: string) {
    await supabase.from('schedule_entries').delete().eq('user_id', uid).eq('work_date', d)
    const nightEnd = raw.endsWith('1') ? '01:00' : '03:00'
    const value = raw.replace(/1$/, '')
    const sh = value === 'both' ? ['morning', 'night'] : value ? [value] : []
    const cat = people[uid]?.category
    if (sh.length) await supabase.from('schedule_entries').insert(sh.map((s) => ({ user_id: uid, work_date: d, shift: s, approved: true, approved_by: profile!.id,
      start_time: s === 'night' ? '20:00' : s === 'morning' ? (cat === 'on_ground' ? '10:00' : '09:00') : null, end_time: s === 'night' ? nightEnd : s === 'morning' ? '18:00' : null })))
    reload()
  }
  async function approveAll() {
    await supabase.from('schedule_entries').update({ approved: true, approved_by: profile!.id }).gte('work_date', dates[0]).lte('work_date', dates[6]).eq('approved', false)
    setMsg('Week approved. Assistants and supervisors can now only change shifts through requests.'); reload()
  }
  async function undoApproval() {
    if (!window.confirm('Undo the approval of this week? Assistants and supervisors will be able to change their days again, then you approve the week again.')) return
    const { error } = await supabase.from('schedule_entries').update({ approved: false, approved_by: null }).gte('work_date', dates[0]).lte('work_date', dates[6]).eq('approved', true)
    setMsg(error ? error.message : 'Approval undone. Everyone can change their days for this week again.'); reload()
  }
  function exportWeek() {
    exportExcel(`schedule-${dates[0]}`, [{ name: 'Schedule', rows: [...supervisors, ...assistants].map((p) => ({ Name: p.full_name, Role: p.role, Category: categoryLabel(p.category), Group: people[p.discussion_supervisor_id ?? '']?.full_name ?? '',
      ...Object.fromEntries(dates.map((d, i) => [WEEK_DAYS[i], cell(p.id, d).map((x: any) => x.shift).join(' + ') || '-'])) })) }])
  }

  const renderRow = (p: any) => (

            <tr key={p.id}>
              <td className="whitespace-nowrap"><div className="font-medium">{p.full_name}</div><div className="text-xs text-slate-400">{p.role === 'supervisor' ? 'Supervisor' : `${categoryLabel(p.category)} · ${people[p.discussion_supervisor_id ?? '']?.full_name ?? 'no group'}`}</div>
                {nightRule(dates.flatMap((d) => cell(p.id, d).filter((x: any) => x.shift === 'night').map((x: any) => x.end_time))) && <Badge tone="red">Too many 1 AM nights</Badge>}</td>
              {shownDates.map((d) => {
                const xs = cell(p.id, d)
                const nightEnd = xs.find((x: any) => x.shift === 'night')?.end_time?.startsWith('01') ? '1' : ''
                const v = (xs.length === 2 ? 'both' : xs[0]?.shift ?? '') + (xs.some((x: any) => x.shift === 'night') ? nightEnd : '')
                return <td key={d} className="text-center">
                  {isManager ? (
                    <select className={`rounded-md text-xs px-1 py-1 border-0 ${xs[0] ? cellStyle[xs[0].shift] : 'bg-white text-slate-300'} ${xs.some((x: any) => !x.approved) ? 'ring-2 ring-amber-400' : ''}`} value={v} onChange={(e) => setCell(p.id, d, e.target.value)}>
                      <option value="">—</option><option value="morning">Morning</option><option value="night">Night → 3</option><option value="night1">Night → 1</option><option value="both">M + N → 3</option><option value="both1">M + N → 1</option><option value="off">Off</option>
                    </select>
                  ) : xs.length ? xs.map((x: any) => <div key={x.id}><span className={`rounded px-1.5 py-0.5 text-xs ${cellStyle[x.shift]}`}>{x.shift}{x.start_time && x.shift !== 'off' ? ` ${x.start_time.slice(0, 5)}` : ''}{x.shift === 'night' ? `→${nightEndLabel(x.end_time)}` : ''}</span></div>) : <span className="text-slate-300">—</span>}
                </td>
              })}
            </tr>
  )

  return (
    <>
      <PageHeader title="Team Schedule" subtitle={`Week of ${fmtDate(dates[0])} – ${fmtDate(dates[6])}`} actions={<>
        <button className="btn-secondary" onClick={() => setStart(addDays(start, -7))}>← Prev</button>
        <button className="btn-secondary" onClick={() => setStart(weekStart(todayCairo()))}>This week</button>
        <button className="btn-secondary" onClick={() => setStart(addDays(start, 7))}>Next →</button>
        <button className="btn-secondary" onClick={exportWeek}>Export Excel</button>
        {isManager && pending.length > 0 && <button className="btn-primary" onClick={approveAll}>Approve week ({pending.length})</button>}
        {isManager && data.entries.some((x: any) => x.approved) && <button className="btn-secondary" onClick={undoApproval}>Undo approval</button>}
      </>} />
      {msg && <Success>{msg}</Success>}
      {missing.length > 0 && <div className="rounded-lg bg-amber-50 text-amber-800 text-sm px-3 py-2 mb-4">No schedule submitted yet: {missing.map((p) => p.full_name).join(', ')}</div>}
      <div className="flex flex-wrap gap-2 mb-4">
        <select className="input !w-auto" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })}><option value="">All days</option>{WEEK_DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
        <select className="input !w-auto" value={f.shift} onChange={(e) => setF({ ...f, shift: e.target.value })}><option value="">All shifts</option><option value="morning">Morning</option><option value="night">Night</option><option value="off">Off</option></select>
        <select className="input !w-auto" value={f.sup} onChange={(e) => setF({ ...f, sup: e.target.value })}><option value="">All supervisors</option>{team.data?.filter((p) => p.role === 'supervisor').map((p) => <option key={p.id} value={p.id}>{p.full_name}'s group</option>)}</select>
        <select className="input !w-auto" value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })}><option value="">All assistants</option>{team.data?.filter((p) => p.role === 'assistant').map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
        <select className="input !w-auto" value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}><option value="">All categories</option><option value="online">Online</option><option value="on_ground">On-ground</option></select>
      </div>
      <Card>
        <div className="overflow-x-auto -m-5"><table className="tbl">
          <thead>
            <tr><th>Name</th>{shownDates.map((d) => <th key={d} className="text-center">{WEEK_DAYS[dates.indexOf(d)]}<div className="font-normal normal-case">{fmtDate(d).split(' ').slice(1).join(' ')}</div></th>)}</tr>
            <tr className="bg-slate-50"><td className="text-xs text-slate-500">Assistants on shift (morning / night)</td>{shownDates.map((d) => {
              const m = count(d, 'morning'), n = count(d, 'night')
              return <td key={d} className="text-center text-xs"><span className={m < data.min ? 'text-rose-600 font-bold' : 'text-amber-700'}>{m}</span> / <span className={n < data.min ? 'text-rose-600 font-bold' : 'text-sky-700'}>{n}</span></td>
            })}</tr>
          </thead>
          <tbody>
            {supervisors.length > 0 && <>
              <tr className="bg-violet-50"><td className="text-xs font-semibold text-violet-700">Supervisors (morning / night)</td>{shownDates.map((d) => <td key={d} className="text-center text-xs text-violet-700">{supCount(d, 'morning')} / {supCount(d, 'night')}</td>)}</tr>
              {supervisors.map(renderRow)}
              <tr className="bg-slate-50"><td colSpan={shownDates.length + 1} className="text-xs font-semibold text-slate-600">Assistants</td></tr>
            </>}
            {visible.map(renderRow)}
          </tbody>
        </table></div>
        {isManager && <p className="text-xs text-slate-400 mt-6">Cells with an amber ring are not approved yet. Changing a cell saves and approves it.</p>}
      </Card>
      <div className="flex gap-2 mt-3 text-xs"><Badge tone="amber">Morning</Badge><Badge tone="blue">Night</Badge><Badge>Off</Badge><span className="text-slate-400">Red count = fewer than {data.min} people on that shift</span></div>
    </>
  )
}
