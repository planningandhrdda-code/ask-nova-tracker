import { useState } from 'react'
import { FinalTable } from './FinalSchedule'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Loading, PageHeader, Success, categoryLabel } from '../../lib/ui'
import { WEEK_DAYS, addDays, fmtDate, todayCairo, weekDates, weekStart, nightEndLabel, nightRule, capFor, isFriday } from '../../lib/time'
import { loadPart } from '../../lib/lazy'

const cellStyle: Record<string, string> = { morning: 'bg-amber-100 text-amber-800', night: 'bg-sky-100 text-sky-800', off: 'bg-slate-100 text-slate-500' }

export default function TeamSchedule() {
  const { profile } = useAuth()
  const isManager = profile?.role === 'manager'
  const team = useTeam()
  const people = byId(team.data)
  const [start, setStart] = useState(weekStart(todayCairo()))
  const [view, setView] = useState<'team' | 'final'>('team')
  const dates = weekDates(start)
  const [f, setF] = useState({ day: '', shift: '', sup: '', who: '', cat: '' })
  const [msg, setMsg] = useState<string | null>(null)

  const { data, loading, reload } = useLoad(async () => {
    const [e, s, lw] = await Promise.all([
      supabase.from('schedule_entries').select('*').gte('work_date', dates[0]).lte('work_date', dates[6]),
      supabase.from('app_settings').select('min_per_shift, morning_capacity, night1_capacity, night3_capacity, fri_morning_capacity, fri_night1_capacity, fri_night3_capacity').single(),
      supabase.from('low_shift_requests').select('user_id, status, shifts, reason').eq('week_start', dates[0]),
    ])
    return { low: (lw.data ?? []) as any[], entries: e.data ?? [], min: s.data?.min_per_shift ?? 3, capOf: (d: string) => capFor(s.data, d) as Record<string, number> }
  }, [start], { cache: 'team-schedule' })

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
  // Final schedule = the approved week; it can only be opened once the week was approved.
  const approvedWeek = data.entries.some((x: any) => x.approved)
  const showFinal = view === 'final' && approvedWeek
  const missing = [...(team.data ?? []).filter((p) => p.role === 'supervisor' && p.active), ...assistants].filter((p) => !data.entries.some((x: any) => x.user_id === p.id))

  // 3 AM places full on that night (assistants only), so finishing at 1 AM is allowed.
  const threeFull = (d: string) => data.capOf(d).night3 > 0 && data.entries.filter((x: any) => x.work_date === d && x.shift === 'night' && !x.end_time?.startsWith('01') && people[x.user_id]?.role === 'assistant' && people[x.user_id]?.category !== 'on_ground').length >= data.capOf(d).night3
  async function setCell(uid: string, d: string, raw: string) {
    await supabase.from('schedule_entries').delete().eq('user_id', uid).eq('work_date', d)
    if (raw === 'office' || raw === 'home') {
      await supabase.from('schedule_entries').insert({ user_id: uid, work_date: d, shift: 'morning', work_place: raw, approved: true, approved_by: profile!.id, start_time: raw === 'office' ? '10:00' : '09:00', end_time: '18:00' })
      return reload()
    }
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
    exportSchedulePdf(dates, data!.entries, (team.data ?? []).filter((p) => p.active), `Week of ${fmtDate(dates[0])} – ${fmtDate(dates[6])}`)
  }

  const renderRow = (p: any) => (

            <tr key={p.id}>
              <td className="whitespace-nowrap"><div className="font-medium">{p.full_name}</div><div className="text-xs text-slate-400">{p.role === 'supervisor' ? 'Supervisor' : `${categoryLabel(p.category)} · ${people[p.discussion_supervisor_id ?? '']?.full_name ?? 'no group'}`}</div>
                {(() => { const ns = dates.flatMap((d) => cell(p.id, d).filter((x: any) => x.shift === 'night').map((x: any) => ({ d, end: x.end_time })))
                  return nightRule(ns.map((x) => x.end), ns.map((x) => threeFull(x.d)), dates.reduce((t, d) => t + cell(p.id, d).filter((x: any) => x.shift !== 'off').length, 0)) && <Badge tone="red">Too many 1 AM nights</Badge> })()}</td>
              {shownDates.map((d) => {
                const xs = cell(p.id, d)
                const nightEnd = xs.find((x: any) => x.shift === 'night')?.end_time?.startsWith('01') ? '1' : ''
                const isOffice = p.role === 'assistant' && p.category === 'on_ground'
                const v = isOffice && xs.length === 1 && xs[0].shift === 'morning' ? (xs[0].work_place ?? 'office') : (xs.length === 2 ? 'both' : xs[0]?.shift ?? '') + (xs.some((x: any) => x.shift === 'night') ? nightEnd : '')
                return <td key={d} className="text-center">
                  {isManager ? (
                    <select className={`rounded-md text-xs px-1 py-1 border-0 ${xs[0] ? cellStyle[xs[0].shift] : 'bg-white text-slate-300'} ${xs.some((x: any) => !x.approved) ? 'ring-2 ring-amber-400' : ''}`} value={v} onChange={(e) => setCell(p.id, d, e.target.value)}>
                      <option value="">—</option>{isOffice ? <><option value="office">On ground</option><option value="home">From home</option></> : <option value="morning">Morning</option>}<option value="night">Night → 3</option>{p.role !== 'supervisor' && <option value="night1">Night → 1</option>}<option value="both">M + N → 3</option>{p.role !== 'supervisor' && <option value="both1">M + N → 1</option>}<option value="off">Off</option>
                    </select>
                  ) : xs.length ? xs.map((x: any) => <div key={x.id}><span className={`rounded px-1.5 py-0.5 text-xs ${cellStyle[x.shift]}`}>{x.shift}{x.start_time && x.shift !== 'off' ? ` ${x.start_time.slice(0, 5)}` : ''}{x.shift === 'night' ? `→${nightEndLabel(x.end_time)}` : ''}{x.work_place ? (x.work_place === 'home' ? ' · home' : ' · office') : ''}</span></div>) : <span className="text-slate-300">—</span>}
                </td>
              })}
            </tr>
  )

  return (
    <>
      <PageHeader title={<span className="flex flex-wrap items-center gap-3">{showFinal ? 'Final Schedule' : 'Team Schedule'}
        <span className="inline-flex rounded-full bg-slate-100 p-1 text-sm font-semibold">
          <button className={`rounded-full px-3 py-1 transition ${!showFinal ? 'bg-white shadow text-brand-700' : 'text-slate-500 hover:text-slate-700'}`} onClick={() => setView('team')}>Team schedule</button>
          <button disabled={!approvedWeek} title={approvedWeek ? 'Show the approved schedule' : 'Approve the week first'}
            className={`rounded-full px-3 py-1 transition ${showFinal ? 'bg-white shadow text-brand-700' : approvedWeek ? 'text-slate-500 hover:text-slate-700' : 'text-slate-300 cursor-not-allowed'}`} onClick={() => setView('final')}>Final schedule</button>
        </span></span>} subtitle={`Week of ${fmtDate(dates[0])} – ${fmtDate(dates[6])}${!approvedWeek ? ' · Final schedule opens after you approve the week' : ''}`} actions={<>
        <button className="btn-secondary" onClick={() => setStart(addDays(start, -7))}>← Prev</button>
        <button className="btn-secondary" onClick={() => setStart(weekStart(todayCairo()))}>This week</button>
        <button className="btn-secondary" onClick={() => setStart(addDays(start, 7))}>Next →</button>
        <button className="btn-secondary" onClick={exportWeek}>Export PDF</button>
        {isManager && pending.length > 0 && <button className="btn-primary" onClick={approveAll}>Approve week ({pending.length})</button>}
        {isManager && data.entries.some((x: any) => x.approved) && <button className="btn-secondary" onClick={undoApproval}>Undo approval</button>}
      </>} />
      {msg && <Success>{msg}</Success>}
      {showFinal ? <FinalTable key={dates[0]} dates={dates} /> : <>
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
      <ShiftPlaces dates={dates} capOf={data.capOf} entries={data.entries.filter((x: any) => isAsst(x.user_id)).map((x: any) => ({ ...x, office: people[x.user_id]?.category === 'on_ground' }))}
        officeTotal={(team.data ?? []).filter((p) => p.role === 'assistant' && p.active && p.category === 'on_ground').length} />
      {(() => {
        const MIN_SHIFTS = 3
        const all = (team.data ?? []).filter((p) => p.role === 'assistant' && p.active)
        const n = (id: string) => data.entries.filter((x: any) => x.user_id === id && x.shift !== 'off').length
        const low = all.map((p) => ({ p, k: n(p.id) })).filter((x) => x.k < MIN_SHIFTS).sort((a, b) => a.k - b.k)
        return low.length ? (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4">
            <div className="font-semibold text-rose-700 text-sm mb-2">⚠ {low.length} assistant{low.length > 1 ? 's' : ''} chose fewer than {MIN_SHIFTS} shifts this week</div>
            <div className="flex flex-wrap gap-2">{low.map(({ p, k }) => (
              <span key={p.id} title={data.low.find((x) => x.user_id === p.id)?.reason ?? ''} className="rounded-full bg-white border border-rose-200 px-3 py-1 text-xs"><b>{p.full_name}</b> <span className={k === 0 ? 'text-rose-600' : 'text-amber-700'}>{k === 0 ? 'no shifts' : `${k} shift${k > 1 ? 's' : ''}`}</span>
                {(() => { const r = data.low.find((x) => x.user_id === p.id && x.shifts === k); return r ? <span className={`ml-1 font-semibold ${r.status === 'approved' ? 'text-emerald-600' : r.status === 'rejected' ? 'text-rose-600' : 'text-amber-600'}`}>· {r.status === 'pending' ? 'request waiting' : r.status}</span> : null })()}</span>
            ))}</div>
          </div>
        ) : <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">✓ Every assistant chose at least {MIN_SHIFTS} shifts this week.</div>
      })()}
      <div className="flex gap-2 mt-3 text-xs"><Badge tone="amber">Morning</Badge><Badge tone="blue">Night</Badge><Badge>Off</Badge><span className="text-slate-400">Red count = fewer than {data.min} people on that shift</span></div>
      </>}
    </>
  )
}

const slotOf = (x: any) => x.shift === 'morning' ? 'morning' : x.shift === 'night' ? (x.end_time?.startsWith('01') ? 'night1' : 'night3') : null

// Night: everyone works 8 PM–1 AM (the 1 AM group + the 3 AM group); only the 3 AM group works 1–3 AM.
export function ShiftPlaces({ dates, capOf, entries: all, officeTotal = 0 }: { dates: string[]; capOf: (d: string) => Record<string, number>; entries: any[]; officeTotal?: number }) {
  // Places (capacity) are for online assistants; the office team is shown on its own line.
  const entries = all.filter((x) => !x.office)
  const officeOn = (d: string) => all.filter((x) => x.office && x.work_date === d && x.shift === 'morning')
  const anyCap = dates.some((d) => { const c = capOf(d); return c.morning > 0 || c.night1 > 0 || c.night3 > 0 })
  if (!anyCap) return <Card className="mt-6" title="Shift places"><p className="text-sm text-slate-500">Set the number of assistants per shift in Settings to see which days still need people.</p></Card>
  const n = (d: string, k: string) => entries.filter((x) => x.work_date === d && slotOf(x) === k).length
  const short = (d: string, k: string) => capOf(d)[k] > 0 ? Math.max(0, capOf(d)[k] - n(d, k)) : 0
  const day = (d: string) => {
    const cap = capOf(d), hasNight = cap.night1 > 0 || cap.night3 > 0
    const rows: { label: string; sub?: string; have: number; c: number; need: number; bar: string; info?: boolean }[] = []
    if (officeTotal > 0 && !(dates.indexOf(d) === 6 && !officeOn(d).length)) {
      const o = officeOn(d), home = o.filter((x) => x.work_place === 'home').length
      rows.push({ label: 'Office team', sub: `${o.length - home} on ground · ${home} home`, have: o.length, c: officeTotal, need: Math.max(0, officeTotal - o.length), bar: 'bg-slate-400', info: true })
    }
    if (cap.morning > 0) rows.push({ label: 'Online morning', have: n(d, 'morning'), c: cap.morning, need: short(d, 'morning'), bar: 'bg-amber-400' })
    if (hasNight) {
      const n1 = n(d, 'night1'), n3 = n(d, 'night3')
      rows.push({ label: 'Night 8 PM–1 AM', sub: `${n1} till 1 · ${n3} till 3`, have: n1 + n3, c: cap.night1 + cap.night3, need: short(d, 'night1') + short(d, 'night3'), bar: 'bg-sky-400' })
      if (cap.night3 > 0) rows.push({ label: 'Night 1–3 AM', have: n3, c: cap.night3, need: short(d, 'night3'), bar: 'bg-indigo-400' })
    }
    // Places still needed that day: morning + night (the 1–3 AM people are already part of the night total).
    const need = short(d, 'morning') + short(d, 'night1') + short(d, 'night3')
    return { rows, need, shifts: [cap.morning > 0 ? short(d, 'morning') : null, hasNight ? short(d, 'night1') + short(d, 'night3') : null].filter((x) => x !== null) as number[] }
  }
  const days = dates.map(day)
  // Day colour (manager's rule, Dec 23): green = office team 4 + online morning 3 + night 7; yellow = 4 + 2 + 5; red = less.
  // Friday (office team off): green = 7 online morning + 7 night; yellow = 6 + 5.
  const status = (d: string, i: number): 'green' | 'yellow' | 'red' => {
    const off = officeOn(d).length, m = n(d, 'morning'), ni = n(d, 'night1') + n(d, 'night3')
    if (isFriday(d)) return m >= 7 && ni >= 7 ? 'green' : m >= 6 && ni >= 5 ? 'yellow' : 'red'
    const officeOk = (min: number) => i === 6 || officeTotal === 0 || off >= min
    if (officeOk(4) && m >= 3 && ni >= 7) return 'green'
    if (officeOk(4) && m >= 2 && ni >= 5) return 'yellow'
    return 'red'
  }
  const boxStyle = { green: 'border-emerald-300 bg-emerald-50', yellow: 'border-amber-300 bg-amber-50', red: 'border-rose-300 bg-rose-50' }
  const tagStyle = { green: 'text-emerald-700', yellow: 'text-amber-700', red: 'text-rose-700' }
  const needTotal = days.reduce((t, x) => t + x.need, 0)
  const shifts = days.flatMap((x) => x.shifts)
  const open = shifts.filter((x) => x > 0).length
  return (
    <Card className="mt-6" title="Shift places (assistants)" actions={<div className="flex gap-2 text-xs">
      <Badge tone={needTotal ? 'amber' : 'green'}>{needTotal ? `${needTotal} places still needed in ${open} shifts` : 'All shifts are full'}</Badge>
      <Badge tone="green">{shifts.length - open} shifts full</Badge></div>}>
      <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
        {dates.map((d, i) => {
          const { rows, need: dayNeed } = days[i]
          const st = status(d, i)
          return <div key={d} className={`rounded-xl border-2 p-2.5 min-w-0 ${boxStyle[st]}`}>
            <div className="mb-2">
              <div className="flex items-baseline justify-between gap-1"><span className="font-semibold text-sm truncate">{WEEK_DAYS[i]}</span><span className="text-[11px] text-slate-500 shrink-0">{fmtDate(d).split(' ').slice(1).join(' ')}</span></div>
              <div className={`text-[11px] font-semibold ${tagStyle[st]}`}>{dayNeed ? `Needs ${dayNeed}` : 'Full ✓'}</div>
            </div>
            <div className="space-y-2">{rows.map((x) => (
              <div key={x.label}>
                <div className="flex justify-between text-[11px] gap-1 min-w-0"><span className="text-slate-600 truncate" title={x.label}>{x.label}</span>
                  <span className={'shrink-0 ' + (x.need ? (x.have === 0 ? 'text-rose-600 font-semibold' : 'text-amber-700 font-semibold') : 'text-emerald-700 font-semibold')}>{x.have}/{x.c}</span></div>
                <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className={`h-full ${x.need ? x.bar : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, (x.have / x.c) * 100)}%` }} /></div>
                <div className="flex justify-between gap-1 text-[10px] mt-0.5 leading-tight"><span className={x.need ? 'text-amber-700' : 'text-emerald-700'}>{x.info ? (x.need ? `${x.need} off` : 'All in') : x.need ? `+${x.need} needed` : 'Full'}</span>
                  {x.sub && <span className="text-slate-400 truncate">{x.sub}</span>}</div>
              </div>
            ))}</div>
          </div>
        })}
      </div>
      <div className="flex flex-wrap gap-3 mt-3 text-xs text-slate-600">
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-emerald-200 border border-emerald-400" /> 4 office team + 3 morning online + 7 night</span>
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-amber-200 border border-amber-400" /> 4 office team + 2 morning online + 5 night</span>
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-rose-200 border border-rose-400" /> less than that</span>
        <span className="text-slate-400">(Friday, office team off: green = 7 morning online + 7 night · yellow = 6 + 5)</span>
      </div>
      {(() => { const cap = capOf(dates[0]), fri = dates.find(isFriday), fc = fri ? capOf(fri) : null; return <p className="text-xs text-slate-400 mt-2">{fc && <>Friday: {fc.morning} morning online · {fc.night1 + fc.night3} night ({fc.night1} until 1 AM + {fc.night3} until 3 AM). </>}Other days: Morning: the office team ({officeTotal}) works every morning except Friday and is not part of the {cap.morning} online places. Night: everyone works 8 PM – 1 AM ({cap.night1} who leave at 1 AM + {cap.night3} who stay); only the {cap.night3} who stay work 1 AM – 3 AM. Counts every assistant who picked the shift this week (approved or not). Numbers come from Settings → Assistants per shift.</p> })()}
    </Card>
  )
}

// Weekly schedule as a tidy one-page PDF: one column per day, names grouped by shift.
export async function exportSchedulePdf(dates: string[], entries: any[], team: any[], subtitle: string) {
  const libs = await loadPart(() => Promise.all([import('jspdf'), import('jspdf-autotable')]))
  if (!libs) return
  const [{ default: jsPDF }, { default: autoTable }] = libs
  const byId: Record<string, any> = Object.fromEntries(team.map((p) => [p.id, p]))
  const at = (d: string) => entries.filter((x) => x.work_date === d && byId[x.user_id])
  const names = (xs: any[]) => xs.map((x) => byId[x.user_id].full_name + (x.approved ? '' : ' *')).sort()
  const isFull = (x: any) => byId[x.user_id].role === 'assistant' && byId[x.user_id].category === 'on_ground'
  const isPart = (x: any) => byId[x.user_id].role === 'assistant' && byId[x.user_id].category !== 'on_ground'
  const isSup = (x: any) => byId[x.user_id].role === 'supervisor'
  const night1 = (x: any) => x.shift === 'night' && x.end_time?.startsWith('01')
  const night3 = (x: any) => x.shift === 'night' && !x.end_time?.startsWith('01')
  type C = [number, number, number]
  type G = { label: string; sub: string; color: C; pick: (x: any) => boolean; place?: boolean }
  // Morning = yellow/orange, night = blue/purple. Supervisors get a darker, bold row at the top of each block.
  const blocks = [
    { title: 'MORNING SHIFT  ·  9 AM – 6 PM', band: [253, 186, 116] as C, bandText: [124, 45, 18] as C, total: [255, 237, 213] as C, light: [255, 251, 235] as C,
      sup: { label: 'Morning supervisors', sub: '9 AM–6 PM', color: [234, 88, 12] as C, cell: [255, 237, 213] as C, text: [154, 52, 18] as C, pick: (x: any) => isSup(x) && x.shift === 'morning' },
      groups: [
        { label: 'Full time', sub: 'Office team', color: [217, 119, 6], pick: (x: any) => isFull(x) && x.shift === 'morning', place: true },
        { label: 'Part time', sub: 'Morning online · 9 AM–6 PM', color: [245, 158, 11], pick: (x: any) => isPart(x) && x.shift === 'morning' },
      ] as G[], shift: 'morning' },
    { title: 'NIGHT SHIFT  ·  8 PM – 3 AM', band: [196, 181, 253] as C, bandText: [46, 16, 101] as C, total: [237, 233, 254] as C, light: [239, 246, 255] as C,
      sup: { label: 'Night supervisors', sub: '8 PM–3 AM', color: [109, 40, 217] as C, cell: [237, 233, 254] as C, text: [76, 29, 149] as C, pick: (x: any) => isSup(x) && x.shift === 'night' },
      groups: [
        { label: 'Part time', sub: 'Night until 3 AM · 8 PM–3 AM', color: [79, 70, 229], pick: (x: any) => isPart(x) && night3(x) },
        { label: 'Part time', sub: 'Night until 1 AM · 8 PM–1 AM', color: [37, 99, 235], pick: (x: any) => isPart(x) && night1(x) },
      ] as G[], shift: 'night' },
  ]
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(30, 41, 59); doc.text('Ask Nova · Weekly Schedule', 10, 13)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(100, 116, 139); doc.text(subtitle, 10, 19)
  const groupRow = (g: G, fill: C, text: C = [30, 41, 59], bold = false) => [
    { content: `${g.label}\n${g.sub}`, styles: { fillColor: g.color, textColor: 255, fontStyle: 'bold' as const } },
    ...dates.map((d) => {
      const xs = at(d).filter(g.pick)
      const n = names(xs)
      if (g.place && xs.length) { // office team: say where they work that day; from-home days get a darker cell
        const home = xs.filter((x) => x.work_place === 'home'), ground = xs.filter((x) => x.work_place !== 'home')
        const parts = [ground.length && `ON GROUND · 10 AM\n${names(ground).join('\n')}`, home.length && `FROM HOME · 9 AM\n${names(home).join('\n')}`].filter(Boolean)
        return { content: parts.join('\n\n'), styles: { fillColor: home.length ? [253, 224, 71] : fill, textColor: home.length ? [113, 63, 18] : text, fontStyle: home.length ? 'bold' : 'normal' } as any }
      }
      return { content: n.length ? n.join('\n') : '—', styles: { fillColor: fill, textColor: n.length ? text : [180, 180, 180], fontStyle: bold ? 'bold' : 'normal' } as any }
    }),
  ]
  const section = (text: string, fill: C, color: C) =>
    [{ content: text, colSpan: dates.length + 1, styles: { fillColor: fill, textColor: color, fontStyle: 'bold' as const, fontSize: 9, halign: 'left' as const, cellPadding: { top: 2, bottom: 2, left: 2.5, right: 2 } } }]
  const body: any[] = []
  const supRowIdx: number[] = []
  for (const bl of blocks) {
    body.push(section(bl.title, bl.band, bl.bandText))
    supRowIdx.push(body.length)
    body.push(groupRow(bl.sup, bl.sup.cell, bl.sup.text, true))
    for (const g of bl.groups) body.push(groupRow(g, bl.light))
    body.push([
      { content: `Total ${bl.shift} assistants`, styles: { fontStyle: 'bold' as const, fillColor: bl.total, textColor: bl.bandText } as any },
      ...dates.map((d) => ({ content: String(at(d).filter((x) => byId[x.user_id].role === 'assistant' && x.shift === bl.shift).length), styles: { fontStyle: 'bold' as const, fillColor: bl.total, textColor: bl.bandText, halign: 'center' as const } as any })),
    ])
  }
  autoTable(doc, {
    startY: 24, margin: { left: 10, right: 10 },
    head: [['', ...dates.map((d, i) => `${WEEK_DAYS[i]}\n${fmtDate(d).split(' ').slice(1).join(' ')}`)]],
    body,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 1.6, valign: 'top', lineColor: [226, 232, 240], lineWidth: 0.2, overflow: 'linebreak' },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, halign: 'center', fontSize: 9, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 42 } },
    didDrawCell: (h) => { // strong frame around each supervisors row
      if (h.section === 'body' && supRowIdx.includes(h.row.index)) {
        h.doc.setDrawColor(30, 41, 59); h.doc.setLineWidth(0.5)
        h.doc.line(h.cell.x, h.cell.y, h.cell.x + h.cell.width, h.cell.y)
        h.doc.line(h.cell.x, h.cell.y + h.cell.height, h.cell.x + h.cell.width, h.cell.y + h.cell.height)
      }
    },
  })
  doc.setFontSize(8); doc.setTextColor(100, 116, 139)
  doc.text('* = not approved yet.  Full time = office team; Part time = online assistants.', 10, (doc as any).lastAutoTable.finalY + 5)
  doc.save(`schedule-${dates[0]}.pdf`)
}
