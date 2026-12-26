import { Fragment, useRef, useState } from 'react'
import { cleanShift } from '../../lib/coverage'
import { AlertTriangle, ArrowDown, ArrowUp, BellRing, CalendarDays, ChevronDown, Clock, Crosshair, Download, FileText, LogIn, LogOut, Minus, Moon, RefreshCw, ShieldCheck, Shuffle, Sun, Trash2, Trophy } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, ChatTypeChips, Empty, ErrorBox, Field, Loading, Modal, Success, avg, pct, shiftBadge } from '../../lib/ui'
import { addDays, coverLabel, coverWindow, currentShift, fmtDate, fmtDateTime, fmtTime, minutesSince, monthLabel, shiftMonth, todayCairo, workDayOf, workMonthKey, workMonthRange } from '../../lib/time'
import { DateTile, Face, Hero, Panel, Ring, heroBtn, heroBtnGhost } from '../../lib/visual'
import { exportExcel } from '../../lib/export'
import { chatTypeCounts, chatTypeLabel, chatTypeOf, coverageLabel, coverageTone, coveragePct, reviewLabel, reviewTone } from '../../lib/coverage'


// Everything needed to work out supervision numbers between two days (null if any part failed).
async function loadRange(a: string, b: string) {
  const range = (t: string, cols: string) => supabase.from(t).select(cols).gte('work_date', a).lte('work_date', b) as any
  const [ss, sched, att, reps, asg, lc, sr] = await Promise.all([
    range('supervisor_shifts', '*, supervisor_updates(id), supervision_records(*, chat_reviews(id, resolved))').order('check_in_at', { ascending: false }),
    range('schedule_entries', 'user_id, work_date, shift').neq('shift', 'off'),
    range('attendance', 'user_id, work_date, shift'),
    range('assistant_daily_reports', 'assistant_id, work_date, shift, chats_resolved'),
    range('shift_assignments', 'work_date, shift, assistant_id, supervisor_id'),
    range('live_counts', 'assistant_id, work_date, shift, chats_resolved'),
    supabase.rpc('split_resolved', { p_from: a, p_to: b }),
  ])
  if ([ss, sched, att, reps, asg, lc].some((x) => x.error)) return null
  const split: Record<string, number> = Object.fromEntries((sr.data ?? []).map((x: any) => [`${x.supervisor_shift_id}|${x.assistant_id}`, x.resolved]))
  return { ss: ss.data.map(cleanShift), sched: sched.data, att: att.data, reps: reps.data, asg: asg.data, lc: lc.data, split, hasSplit: !sr.error }
}

export default function Supervisors() {
  const team = useTeam()
  const people = byId(team.data)
  // Default: the day of the current shift (a night shift after midnight still belongs to the day before).
  const [from, setFrom] = useState(currentShift().work_date)
  const [to, setTo] = useState(currentShift().work_date)
  const period = monthPeriod(todayCairo())
  const [spotFor, setSpotFor] = useState<string | null>(null)
  const [detail, setDetail] = useState<{ s: any; split: Record<string, number> | null } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const thisMonth = workMonthKey(currentShift().work_date)
  const [month, setMonth] = useState(thisMonth)
  const [openSup, setOpenSup] = useState<string | null>(null)

  const { data, loading, reload } = useLoad(async (quiet) => {
    const cur = currentShift()
    const [ss, sched, att, reps, spots, settings, live, asg, lc, sr] = await Promise.all([
      supabase.from('supervisor_shifts').select('*, supervisor_updates(*), supervision_records(*, chat_reviews(*))').gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }),
      supabase.from('schedule_entries').select('user_id, work_date, shift').gte('work_date', from).lte('work_date', to).neq('shift', 'off'),
      supabase.from('attendance').select('user_id, work_date, shift').gte('work_date', from).lte('work_date', to),
      supabase.from('assistant_daily_reports').select('assistant_id, work_date, shift, chats_resolved').gte('work_date', from).lte('work_date', to),
      supabase.from('spot_checks').select('*').gte('sent_at', from).lte('sent_at', `${addDays(to, 1)}T06:00:00+02:00`).order('sent_at', { ascending: false }),
      supabase.from('app_settings').select('*').single(),
      supabase.from('supervisor_shifts').select('*, supervisor_updates(*), supervision_records(*, chat_reviews(*))').eq('work_date', cur.work_date).eq('shift', cur.shift).is('final_submitted_at', null),
      supabase.from('shift_assignments').select('work_date, shift, assistant_id, supervisor_id').gte('work_date', from).lte('work_date', to),
      supabase.from('live_counts').select('assistant_id, work_date, shift, chats_resolved').gte('work_date', from).lte('work_date', to),
      // Resolved chats inside each time-split supervisor's hours (empty if not available).
      supabase.rpc('split_resolved', { p_from: from < cur.work_date ? from : cur.work_date, p_to: to > cur.work_date ? to : cur.work_date }),
    ])
    if (quiet && [ss, sched, att, reps, spots, settings, live, asg, lc, sr].some((x) => x.error)) throw new Error('refresh failed')
    const split: Record<string, number> = Object.fromEntries((sr.data ?? []).map((x: any) => [`${x.supervisor_shift_id}|${x.assistant_id}`, x.resolved]))
    return { ss: (ss.data ?? []).map(cleanShift), sched: sched.data ?? [], att: att.data ?? [], reps: reps.data ?? [], spots: (spots.data ?? []).filter((x: any) => { const d = workDayOf(x.sent_at); return d >= from && d <= to }), settings: settings.data, live: (live.data ?? []).map(cleanShift), asg: asg.data ?? [], lc: lc.data ?? [], split, hasSplit: !sr.error }
  }, [from, to], from === to)   // one day: numbers follow the shift by themselves

  // What came before, for the coverage arrow: for one day, each supervisor's last shift in the 7 days before; for a range, the same number of days before it.
  const { data: prev } = useLoad(async () => {
    const len = from === to ? 7 : Math.round((new Date(to).getTime() - new Date(from).getTime()) / 864e5) + 1
    const a = addDays(from, -len), b = addDays(from, -1)
    const d = await loadRange(a, b)
    return d && { ...d, from, to, a, b }   // no arrow rather than a wrong one
  }, [from, to])

  // Shift history: always a whole work month, whatever day is chosen above.
  const hist = useLoad(async () => {
    const { from: a, to: b } = workMonthRange(month)
    const d = await loadRange(a, b)
    if (!d) throw new Error('Could not load the shift history. Press Refresh to try again.')
    return { ...d, month }
  }, [month])
  const refresh = () => { reload(); hist.reload() }

  if (loading || team.loading || !data) return <Loading />
  const interval = data.settings?.update_interval_minutes ?? 60
  const supervisors = (team.data ?? []).filter((p) => p.role === 'supervisor')

  const shiftStats = (s: any, d: any = data) => {
    const same = (x: any) => x.work_date === s.work_date && x.shift === s.shift
    // Every supervisor shift of the same day + shift (more than one = split by assistants or by time).
    const teamSS = d.ss.filter(same); const pool = teamSS.some((t: any) => t.id === s.id) ? teamSS : [...teamSS, s]
    const timeSplit = (x: any) => !!(x?.cover_from || x?.cover_to)
    // The supervisor's assistants: the ones they took in "Split assistants", plus anyone nobody took.
    // With a time split, an assistant taken by the other supervisor is shared too.
    const takenBy = (id: string) => d.asg.find((x: any) => same(x) && x.assistant_id === id)?.supervisor_id
    const sharedWith = (sup: string) => timeSplit(s) && timeSplit(pool.find((t: any) => t.supervisor_id === sup))
    const onShift = new Set([...d.sched, ...d.att].filter((x: any) => same(x) && people[x.user_id]?.role === 'assistant').map((x: any) => x.user_id)
      .filter((id: string) => !takenBy(id) || takenBy(id) === s.supervisor_id || sharedWith(takenBy(id)!)))
    // Time split (cover hours): each supervisor gets their own reviews and only the chats resolved in their hours.
    const byTime = timeSplit(s) && d.hasSplit
    const fullResolved = (id: string) => d.reps.find((x: any) => same(x) && x.assistant_id === id)?.chats_resolved ?? d.lc.find((x: any) => same(x) && x.assistant_id === id)?.chats_resolved
    const resolvedOf = (id: string) => byTime ? (d.split[`${s.id}|${id}`] ?? 0) : fullResolved(id)
    const resolvedTotal = [...onShift].reduce((t: number, id) => t + (resolvedOf(id) ?? 0), 0)
    const reviewedAny = new Set(s.supervision_records.map((r: any) => r.assistant_id))
    // Only the supervisor's own hours count (whole shift, or their part of a time split).
    const win = coverWindow(s)
    const end = win.end.getTime()
    const fullMin = (win.end.getTime() - win.start.getTime()) / 60000
    // While the shift is still running, only the hours that have passed are expected so far.
    const passedMin = s.final_submitted_at ? fullMin : Math.max(0, Math.min(fullMin, (Date.now() - win.start.getTime()) / 60000))
    const expected = Math.floor(passedMin / interval)
    const lateEntries = s.supervision_records.filter((r: any) => end - new Date(r.created_at).getTime() < 30 * 60000).length
    const chats = s.supervision_records.reduce((n: number, r: any) => n + r.chat_reviews.length, 0)
    // Assistants for whom the supervisor reviewed more resolved chats than the assistant reported (counted once per assistant).
    const mismatchIds = [...reviewedAny].filter((aid: any) => {
      const rep = d.reps.find((x: any) => x.assistant_id === aid && x.work_date === s.work_date && x.shift === s.shift)
      const reviewed = s.supervision_records.filter((y: any) => y.assistant_id === aid).reduce((n: number, y: any) => n + y.chat_reviews.filter((c: any) => c.resolved === true).length, 0)
      return rep && reviewed > rep.chats_resolved
    }) as string[]
    const inconsistent = mismatchIds.length
    return {
      expected, updates: s.supervisor_updates.length,
      missed: Math.max(0, expected - s.supervisor_updates.length), chats, lateMin: Math.round((new Date(s.check_in_at).getTime() - win.start.getTime()) / 60000),
      batch: s.supervision_records.length >= 3 && lateEntries / s.supervision_records.length > 0.7,
      ack: pct(s.supervision_records.filter((r: any) => r.acknowledged_at).length, s.supervision_records.length), inconsistent, mismatchIds, resolvedTotal,
    }
  }

  const covOf = (st: { chats: number; resolvedTotal: number }[]) => coveragePct(st.reduce((n, x) => n + x.chats, 0), st.reduce((n, x) => n + x.resolvedTotal, 0))
  const before = (supId: string) => {
    if (!prev || prev.from !== from || prev.to !== to) return null
    const all = prev.ss.filter((s: any) => s.supervisor_id === supId)
    const last = all.map((s: any) => s.work_date).sort().pop()
    const xs = from === to ? all.filter((s: any) => s.work_date === last) : all
    const c = covOf(xs.map((s: any) => shiftStats(s, prev)))
    return c == null ? null : { coverage: c, label: from === to ? dayLabel(last) : `${dm(prev.a)} – ${dm(prev.b)}` }
  }

  const summary = supervisors.map((sup) => {
    const shifts = data.ss.filter((s: any) => s.supervisor_id === sup.id)
    const st = shifts.map((s: any) => shiftStats(s))
    const spots = data.spots.filter((s: any) => s.supervisor_id === sup.id)
    const onTime = spots.filter(spotOk).length
    return {
      sup, shifts: shifts.length, final: shifts.filter((s: any) => s.final_submitted_at).length,
      updates: st.reduce((n, x) => n + x.updates, 0), missed: st.reduce((n, x) => n + x.missed, 0),
      coverage: covOf(st), before: before(sup.id),
      running: shifts.filter((s: any) => !s.final_submitted_at && data.live.some((l: any) => l.id === s.id)).length,
      chats: st.reduce((n, x) => n + x.chats, 0), resolvedTotal: st.reduce((n, x) => n + x.resolvedTotal, 0), avgLate: avg(st.map((x) => Math.max(0, x.lateMin))),
      ack: avg(st.map((x) => x.ack)), batch: st.filter((x) => x.batch).length, inconsistent: st.reduce((n, x) => n + x.inconsistent, 0),
      mismatchNames: shifts.flatMap((sh: any, i: number) => st[i].mismatchIds.map((id) => `${people[id]?.full_name ?? '?'} (${fmtDate(sh.work_date)})`)),
      spots: spots.length, spotsOnTime: onTime,
    }
  })

  // Ranking score out of 100 (only things the supervisor controls).
  // Reviews are compared by the total number each supervisor did in the chosen period.
  const maxReviews = Math.max(1, ...summary.map((x) => x.chats))
  const ranked = summary.filter((x) => x.shifts > 0).map((x) => {
    const parts = {
      coverage: (x.coverage ?? 100) / 100 * 20,
      updates: (x.updates + x.missed ? x.updates / (x.updates + x.missed) : 1) * 20,
      reviews: x.chats / maxReviews * 15,
      spots: (x.spots ? x.spotsOnTime / x.spots : 1) * 15,
      final: (x.shifts - x.running ? x.final / (x.shifts - x.running) : 1) * 10,   // a shift still running isn't counted
      punctual: Math.max(0, 1 - x.avgLate / 60) * 10,
      live: (1 - x.batch / x.shifts) * 10,
    }
    return { ...x, parts, score: Math.round(Object.values(parts).reduce((a, b) => a + b, 0)) }
  }).sort((a, b) => b.score - a.score)

  const liveBySup: Record<string, any> = Object.fromEntries(data.live.map((s: any) => [s.supervisor_id, s]))
  const liveSups = summary.filter((x) => liveBySup[x.sup.id])
  const otherSups = summary.filter((x) => !liveBySup[x.sup.id] && x.shifts > 0)   // only who took a shift in the chosen period

  // The chosen month, one entry per supervisor (most shifts first), newest shift on top.
  const history = !hist.data || hist.data.month !== month ? [] : [...new Set<string>(hist.data.ss.map((s: any) => s.supervisor_id))].map((id) => {
    const shifts = hist.data!.ss.filter((s: any) => s.supervisor_id === id).map((s: any) => ({ s, x: shiftStats(s, hist.data) }))
    return { id, shifts, chats: shifts.reduce((n: number, y: any) => n + y.x.chats, 0), coverage: covOf(shifts.map((y: any) => y.x)) }
  }).sort((a, b) => b.shifts.length - a.shifts.length || (people[a.id]?.full_name ?? '').localeCompare(people[b.id]?.full_name ?? ''))
  const months: string[] = []
  for (let k = thisMonth; k >= FIRST_MONTH; k = shiftMonth(k, -1)) months.push(k)

  async function countSpot(s: any) {
    const { error } = await supabase.rpc('set_spot_counted', { p_id: s.id, p_counted: !s.counted_at })
    if (error) return setMsg(error.message)
    reload()
  }

  async function deleteShift(s: any) {
    if (!window.confirm(`Delete ${people[s.supervisor_id]?.full_name}'s ${s.shift} shift on ${fmtDate(s.work_date)}?\n\nIts updates, chat reviews and assistant split will be deleted too, and it will no longer count in the supervisor's numbers. This can't be undone.`)) return
    const { error } = await supabase.rpc('delete_supervisor_shift', { p_id: s.id })
    if (error) return setMsg(error.message)
    setDetail(null); setMsg('Supervisor shift deleted.'); refresh()
  }

  const openShift = (s: any, d: any = data) => setDetail({ s, split: d.hasSplit ? d.split : null })
  // The shifts behind one supervisor's card, earliest first.
  const dayShifts = (supId: string) => data.ss.filter((x: any) => x.supervisor_id === supId).sort((a: any, b: any) => a.check_in_at.localeCompare(b.check_in_at))
  const finalTile = (s: any) => {
    const mine = dayShifts(s.sup.id)
    const done = mine.filter((x: any) => x.final_submitted_at)
    const last = done[done.length - 1]
    if (from !== to) return <Metric label="Final reports sent" value={`${done.length} of ${mine.length}`} bad={done.length + s.running < mine.length} />
    if (!last) return <Metric label="Final report" value={s.running ? 'After the shift' : mine.length ? 'Missing' : '—'} bad={!s.running && mine.length > 0} />
    return <button type="button" onClick={() => openShift(last)} className="min-w-0 rounded-xl bg-emerald-50 px-3 py-2 text-left ring-1 ring-emerald-300 transition hover:bg-emerald-100">
      <div className="flex items-center gap-1 text-xs text-emerald-800"><FileText size={13} /> Final report</div>
      <div className="mt-0.5 text-base font-bold text-emerald-900">✓ {fmtTime(last.final_submitted_at)}</div>
      <div className="text-xs font-semibold text-emerald-800 underline">Read it</div></button>
  }

  const metrics = (s: any) => <>
    <div className="col-span-full flex flex-wrap items-center gap-4 rounded-2xl bg-slate-50 p-3">
      <div className="flex cursor-help items-center gap-3" title="Chats the supervisor reviewed ÷ chats their assistants resolved. Example: 125 of 176 = 71%. Green 85–100%, yellow 75–85%, red under 75%.">
        <Ring value={s.coverage ?? 0} label={coverageLabel(s.coverage)} size={72} tone={coverageTone(s.coverage)} /><div className="text-xs font-semibold text-slate-600">Coverage <span className="font-normal text-slate-400">ⓘ</span>
          {s.coverage != null && s.before && <Trend now={s.coverage} before={s.before} />}</div></div>
      <div className="min-w-[9rem] flex-1 cursor-help" title="Chats (Student IDs) the supervisor reviewed / all the chats their assistants resolved. Example: 125/176 = 125 reviewed out of 176 resolved.">
        <div className="text-xs font-semibold text-slate-600">Chats reviewed / resolved <span className="font-normal text-slate-400">ⓘ</span></div>
        <div className="text-2xl font-bold text-slate-900">{s.chats}<span className="text-base font-semibold text-slate-500">/{s.resolvedTotal}</span></div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-fuchsia-500" style={{ width: `${Math.min(100, pct(s.chats, s.resolvedTotal))}%` }} /></div>
      </div>
    </div>
    <Metric label="Shifts / final reports" value={`${s.shifts} / ${s.final}`} bad={s.final < s.shifts} hint="Shifts the supervisor checked in to / shifts closed with the final report. A running shift has no final report yet." />
    <Metric label="Updates (missed)" value={`${s.updates} (${s.missed})`} bad={s.missed > 0} hint="Hourly updates sent (and how many are missing so far). Only hours that already passed are counted." />
    <Metric label="Avg late check-in" value={`${s.avgLate} min`} bad={s.avgLate > 15} hint="On average, how many minutes after the shift start the supervisor checked in." />
    <Metric label="Feedback acknowledged" value={`${s.ack}%`} bad={s.ack < 60} hint="Share of the supervisor's reviews where the assistant pressed Got it to confirm reading the feedback." />
    <Metric label="Spot checks on time" value={`${s.spotsOnTime}/${s.spots}`} bad={s.spotsOnTime < s.spots} hint="Surprise checks you sent with Send spot check that were answered before the deadline (or that you counted) / checks sent." />
    <Metric label="Batch-entry shifts" value={s.batch} bad={s.batch > 0} hint="Shifts where most reviews were entered in the last 30 minutes, which suggests they were filled in at the end and not live." />
    <Metric label="Count mismatch (assistants)" value={<>{s.inconsistent}{s.mismatchNames.length > 0 && <div className="text-[11px] font-normal text-rose-600 leading-tight mt-0.5">{s.mismatchNames.join(', ')}</div>}</>} bad={s.inconsistent > 0} hint="Assistants for whom the supervisor marked more chats as resolved than the assistant reported. Worth checking who is right." />
    {finalTile(s)}
  </>

  return (
    <>
      <Hero title="Supervision" subtitle="Evidence of real supervision: updates, coverage, Student IDs, spot checks, and consistency with assistants' reports."
        eyebrow={<><span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20"><ShieldCheck size={17} /></span> {liveSups.length ? <><b className="text-white">{liveSups.length}</b> on shift now</> : 'Nobody on shift now'}</>}
        side={<>
          <button className={heroBtn} title="Refresh" onClick={refresh}><RefreshCw size={16} /> Refresh</button>
          <button className={heroBtnGhost} onClick={() => exportExcel(`supervision-${from}-to-${to}`, [{ name: 'Supervisors', rows: summary.map((s) => ({ Supervisor: s.sup.full_name, Shifts: s.shifts, 'Final reports': s.final, Updates: s.updates, 'Missed updates': s.missed, 'Coverage %': s.coverage ?? '', 'Chats reviewed': s.chats, 'Chats resolved': s.resolvedTotal, 'Avg late check-in (min)': s.avgLate, 'Feedback acknowledged %': s.ack, 'Batch-entry shifts': s.batch, 'Count mismatch (assistants)': s.inconsistent, 'Spot checks': s.spots, 'Answered on time': s.spotsOnTime })) }])}><Download size={16} /> Export Excel</button>
        </>}>
        <div className="flex flex-wrap items-center gap-2"><CalendarDays size={18} className="text-white/80" />
          <select className="input !w-auto text-slate-800 font-medium" value={from === to && period.days.includes(from) ? from : from === period.days[0] && to === period.days[period.days.length - 1] ? 'all' : ''}
            onChange={(e) => { const v = e.target.value; if (v === 'all') { setFrom(period.days[0]); setTo(period.days[period.days.length - 1]) } else if (v) { setFrom(v); setTo(v) } }}>
            <option value="" disabled>Custom range</option>
            <option value="all">Whole period ({dm(period.days[0])} – {dm(period.days[period.days.length - 1])})</option>
            {period.days.map((d) => <option key={d} value={d}>{dayLabel(d)}{d === currentShift().work_date ? ' · current shift' : ''}</option>)}
          </select>
          <input type="date" className="input !w-auto text-slate-800" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" className="input !w-auto text-slate-800" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </Hero>
      {msg && <Success>{msg}</Success>}

      {liveSups.length ? liveSups.map((s) => {
        const ls = liveBySup[s.sup.id]
        return (
          <section key={s.sup.id} className="mb-4 overflow-hidden rounded-3xl bg-white shadow-lg ring-2 ring-emerald-300">
            <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden bg-gradient-to-br from-emerald-700 via-teal-700 to-cyan-800 p-5 text-white">
              <div className="pointer-events-none absolute -right-8 -top-14 h-44 w-44 rounded-full bg-white/10" />
              <div className="relative flex min-w-0 flex-1 basis-72 items-center gap-4">
                <span className="relative shrink-0"><Face name={s.sup.full_name} size="h-16 w-16 text-xl ring-4 ring-white/40" /><span className="absolute bottom-0 right-0 h-4 w-4 animate-pulse rounded-full bg-emerald-300 ring-2 ring-white motion-reduce:animate-none" /></span>
                <div className="min-w-0">
                  <h2 className="text-xl font-bold">{s.sup.full_name}</h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold"><span className="rounded-full bg-white px-2.5 py-0.5 text-emerald-800">On shift now</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5">{ls.shift === 'night' ? <Moon size={12} /> : <Sun size={12} />} {ls.shift === 'night' ? 'Night' : 'Morning'}</span>
                    {coverWindow(ls).split && <span className="rounded-full bg-white/20 px-2.5 py-0.5">Hours {coverLabel(ls)}</span>}</div>
                </div>
              </div>
              <div className="relative flex flex-wrap gap-2">
                <button className="btn rounded-xl bg-white font-semibold text-emerald-800 hover:bg-emerald-50" onClick={() => openShift(ls)}>See details for live shift</button>
                <button className={heroBtnGhost} onClick={() => setSpotFor(s.sup.id)}><Crosshair size={16} /> Send spot check</button>
              </div>
              <dl className="relative grid w-full grid-cols-2 gap-2 sm:grid-cols-4">{([['Checked in', fmtTime(ls.check_in_at)], ['Updates', ls.supervisor_updates.length],
                ['Reviewed / resolved', `${ls.supervision_records.reduce((n: number, r: any) => n + r.chat_reviews.length, 0)}/${shiftStats(ls).resolvedTotal}`],
                ['Last update', ls.supervisor_updates.length ? `${minutesSince([...ls.supervisor_updates].map((u: any) => u.created_at).sort().pop())} min ago` : 'none yet']] as const).map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-white/15 px-3 py-2 ring-1 ring-white/20"><dt className="text-xs text-white/85">{k}</dt><dd className="text-lg font-bold">{v}</dd></div>))}</dl>
            </div>
            <div className="p-5">
              <div className="text-xs text-slate-500 mb-2">Totals for {from === to ? fmtDate(from) : <>{fmtDate(from)} – {fmtDate(to)}</>}</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-sm">{metrics(s)}</div>
            </div>
          </section>
        )
      }) : <div className="mb-4 flex items-center gap-3 rounded-3xl border-2 border-dashed border-violet-200 bg-violet-50/40 p-5 text-sm text-slate-600"><Moon size={20} className="text-violet-500" /> No supervisor is on shift right now.</div>}

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
        {otherSups.map((s) => (
          <div key={s.sup.id} className="min-w-0 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200 transition hover:shadow-md">
            <div className="flex items-center gap-3 bg-gradient-to-r from-violet-100 via-fuchsia-50 to-amber-50 p-4">
              <Face name={s.sup.full_name} size="h-11 w-11 text-sm" />
              <div className="min-w-0 flex-1"><div className="truncate font-semibold text-slate-800">{s.sup.full_name}</div><div className="mt-0.5"><Badge>Not on shift now</Badge></div></div>
              <div className="flex shrink-0 flex-col items-stretch gap-1.5">
                {from === to && dayShifts(s.sup.id).map((x: any, _: number, all: any[]) => <button key={x.id} className="btn rounded-full bg-violet-600 !px-3 !py-1.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-violet-700" onClick={() => openShift(x)}><FileText size={13} /> Details{all.length > 1 ? ` · ${x.shift}` : ''}</button>)}
                <button className="btn-secondary !py-1 !px-2.5 rounded-full text-xs whitespace-nowrap" onClick={() => setSpotFor(s.sup.id)}><Crosshair size={13} /> Spot check</button>
              </div>
            </div>
            {from === to && <div className="space-y-2 px-4 pt-4">{dayShifts(s.sup.id).map((x: any) => <InOut key={x.id} s={x} running={false} />)}</div>}
            <div className="grid grid-cols-2 gap-2 p-4 text-sm">{metrics(s)}</div>
          </div>
        ))}
      </div>

      <Panel icon={Clock} hue="indigo" title="Shift history" actions={
        <select className="input !w-auto font-medium" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((k) => <option key={k} value={k}>{monthLabel(k)} ({dm(workMonthRange(k).from)} – {dm(workMonthRange(k).to)})</option>)}
        </select>}>
        {hist.error ? <ErrorBox error={hist.error} /> : hist.data?.month !== month ? <Loading /> : !history.length ? <Empty>No supervisor shifts in this month.</Empty> : <>
          <p className="mb-3 text-sm text-slate-500">Tap a name to see all their shifts this month.</p>
          <ul className="space-y-3">{history.map((h) => {
            const open = openSup === h.id
            const name = people[h.id]?.full_name
            const night = h.shifts.filter((x: any) => x.s.shift === 'night').length
            return <li key={h.id} className={`min-w-0 overflow-hidden rounded-3xl ring-1 transition ${open ? 'shadow-md ring-violet-300' : 'ring-slate-200 hover:shadow-md'}`}>
              <button type="button" aria-expanded={open} onClick={() => setOpenSup(open ? null : h.id)} className="flex w-full items-center gap-3 bg-gradient-to-r from-violet-100 via-fuchsia-50 to-amber-50 p-3 text-left sm:p-4">
                <Face name={name} size="h-12 w-12 text-sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-slate-800">{name}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600"><b className="text-slate-900">{h.shifts.length} shift{h.shifts.length > 1 ? 's' : ''}</b>
                    <span className="inline-flex items-center gap-1" title="Morning shifts"><Sun size={13} className="text-orange-600" /> {h.shifts.length - night}</span>
                    <span className="inline-flex items-center gap-1" title="Night shifts"><Moon size={13} className="text-indigo-700" /> {night}</span>
                    <span>{h.chats} reviewed</span></div>
                </div>
                <Ring value={h.coverage ?? 0} label={coverageLabel(h.coverage)} size={54} tone={coverageTone(h.coverage)} />
                <ChevronDown size={20} className={`shrink-0 text-slate-500 transition ${open ? 'rotate-180' : ''}`} />
              </button>
              {open && <ul className="grid gap-3 bg-slate-50/60 p-3 sm:p-4 md:grid-cols-2 xl:grid-cols-3">{h.shifts.map(({ s, x }: any) => {
                const running = liveBySup[s.supervisor_id]?.id === s.id
                const cov = coveragePct(x.chats, x.resolvedTotal)
                const cell = (k: string, v: any, tone: keyof typeof CELL_TONE = 'default') => <div className={`rounded-xl px-1 py-1.5 text-center ${CELL_TONE[tone]}`}><div className="text-sm font-bold">{v}</div><div className="text-[11px] text-slate-500">{k}</div></div>
                return <li key={s.id} className={`flex min-w-0 flex-col rounded-2xl bg-white p-3 ring-1 ${running ? 'ring-emerald-300' : 'ring-slate-200'}`}>
                  <div className="mb-3 flex items-center gap-3">
                    <DateTile ts={`${s.work_date}T12:00:00Z`} tone={s.shift === 'night' ? 'bg-indigo-700' : 'bg-orange-600'} />
                    <div className="min-w-0 flex-1"><div className="font-semibold text-slate-800">{new Date(`${s.work_date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">{shiftBadge(s.shift)} {coverWindow(s).split && coverLabel(s)}</div></div>
                    {running && <Badge tone="blue">Live</Badge>}
                  </div>
                  <InOut s={s} late={x.lateMin} running={running} />
                  <div className="mt-2 grid grid-cols-4 gap-2">{cell('Updates', `${x.updates}/${x.expected}`)}{cell('Coverage', coverageLabel(cov), coverageTone(cov))}{cell('Reviewed', `${x.chats}/${x.resolvedTotal}`)}{cell('Ack.', `${x.ack}%`)}</div>
                  {(x.batch || x.inconsistent > 0 || x.missed > 0) && <div className="mt-3 flex flex-wrap items-center gap-1.5"><AlertTriangle size={14} className="text-amber-600" />{x.batch && <Badge tone="red">Batch entry</Badge>}{x.inconsistent > 0 && <Badge tone="red">Mismatch: {x.mismatchIds.map((id: string) => people[id]?.full_name?.split(' ')[0]).join(', ')}</Badge>}{x.missed > 0 && <Badge tone="amber">{x.missed} missed</Badge>}</div>}
                  <div className="mt-auto flex items-center justify-between pt-3">
                    <button className="btn rounded-full bg-violet-50 !py-1 text-xs text-brand-700 hover:bg-violet-100" onClick={() => openShift(s, hist.data)}><FileText size={13} /> Details{s.final_submitted_at ? ' & final report' : ''}</button>
                    <button className="btn rounded-full !py-1 text-xs text-rose-600 hover:bg-rose-50" onClick={() => deleteShift(s)}><Trash2 size={13} /> Delete</button>
                  </div>
                </li>
              })}</ul>}
            </li>
          })}</ul>
        </>}
      </Panel>

      <RandomCheck key={`${from}|${to}`} shifts={data.ss} people={people} day={from === to ? dayLabel(from) : `${dm(from)} – ${dm(to)}`} />

      <Panel icon={BellRing} hue="amber" title="Spot checks" className="mt-6">
        {!data.spots.length ? <Empty>No spot checks sent.</Empty> : (
          <ul className="grid gap-3 lg:grid-cols-2">{data.spots.map((s: any) => <li key={s.id} className="min-w-0 rounded-2xl p-4 text-sm ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center gap-2"><Face name={people[s.supervisor_id]?.full_name} size="h-8 w-8 text-xs" />
              <div className="min-w-0 flex-1"><div className="font-semibold text-slate-800">{people[s.supervisor_id]?.full_name}</div><div className="text-xs text-slate-500">Sent {fmtDateTime(s.sent_at)}</div></div>
              {s.responded_at ? <Badge tone={spotOk(s) ? 'green' : 'amber'}>Answered {fmtTime(s.responded_at)}{s.responded_at > s.due_at ? (s.counted_at ? ' (late, counted)' : ' (late)') : ''}</Badge> : new Date(s.due_at) < new Date() ? <Badge tone="red">No answer</Badge> : <Badge>Waiting</Badge>}</div>
            <p className="mt-3 mr-6 rounded-2xl rounded-tl-sm bg-amber-50 px-3 py-2 text-slate-700" dir="auto">{s.question}</p>
            {s.response && <p className="ml-6 mt-2 rounded-2xl rounded-tr-sm bg-violet-600 px-3 py-2 text-white" dir="auto">{s.response}</p>}
            {s.responded_at > s.due_at && <div className="mt-2 text-right"><button className="btn-secondary !py-1 !px-2.5 rounded-full text-xs" onClick={() => countSpot(s)}>{s.counted_at ? 'Undo: don\'t count it' : 'Count it as on time'}</button></div>}
          </li>)}</ul>
        )}
      </Panel>
      <SpotModal supervisorId={spotFor} minutes={data.settings?.spot_check_response_minutes ?? 10} people={people} onClose={() => setSpotFor(null)} onDone={() => { setSpotFor(null); setMsg('Spot check sent.'); reload() }} />
      {detail && <ShiftDetails s={detail.s} people={people} interval={interval} splitMap={detail.split} onClose={() => setDetail(null)} onDelete={() => deleteShift(detail.s)} />}

      <Panel icon={Trophy} hue="amber" title="Supervisor ranking" className="mt-6">
        {!ranked.length ? <Empty>No supervisor shifts in this period.</Empty> : (<>
          <ol className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{ranked.map((x, i) => (
            <li key={x.sup.id} className={`min-w-0 rounded-3xl p-4 ring-1 ${['bg-gradient-to-b from-amber-100 to-white ring-amber-300', 'bg-gradient-to-b from-slate-200 to-white ring-slate-300', 'bg-gradient-to-b from-orange-100 to-white ring-orange-200'][i] ?? 'bg-white ring-slate-200'}`}>
              <div className="flex items-center gap-3">
                <span className="w-9 shrink-0 text-center text-3xl font-bold text-slate-500">{['🥇', '🥈', '🥉'][i] ?? i + 1}</span>
                <Face name={x.sup.full_name} size="h-11 w-11 text-sm" />
                <div className="min-w-0 flex-1 font-semibold text-slate-800">{x.sup.full_name}</div>
                <div className="shrink-0 text-right"><span className="text-3xl font-extrabold text-slate-900">{x.score}</span><span className="text-xs text-slate-500">/100</span></div>
              </div>
              <ul className="mt-4 space-y-2 text-xs">{([['coverage', 'Coverage', 20], ['updates', 'Updates', 20], ['reviews', 'Reviews', 15], ['spots', 'Spot checks', 15], ['final', 'Final reports', 10], ['punctual', 'On time', 10], ['live', 'Live reviewing', 10]] as const).map(([k, l, max]) => (
                <li key={k} className="grid grid-cols-[6.5rem_1fr_3.25rem] items-center gap-2">
                  <span className="text-slate-600">{l}{k === 'reviews' && <span className="block text-[11px] text-slate-500">{x.chats} total</span>}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-slate-200"><span className="block h-full rounded-full bg-violet-500" style={{ width: `${(x.parts[k] / max) * 100}%` }} /></span>
                  <span className="text-right text-slate-500"><b className="text-slate-800">{Math.round(x.parts[k] * 10) / 10}</b>/{max}</span>
                </li>))}</ul>
            </li>))}</ol>
          <p className="text-xs text-slate-500 mt-5">Score for {fmtDate(from)} – {fmtDate(to)}: coverage (chats reviewed ÷ resolved) 20 + hourly updates sent 20 + total chats reviewed compared with the supervisor who reviewed the most 15 + spot checks answered on time or counted by you 15 (full marks if none were sent) + final reports 10 + checking in on time 10 (loses points up to 1 hour late) + reviewing live, not in one batch at the end 10. Feedback acknowledged and count mismatches are left out because they depend on the assistants.</p>
        </>)}
      </Panel>
    </>
  )
}

// Answered before the deadline, or late but counted by the manager.
const spotOk = (x: any) => !!x.responded_at && (x.responded_at <= x.due_at || !!x.counted_at)

const FIRST_MONTH = '2026-12-01'   // the tracker started in December 2026

/** Check-in and check-out side by side. Supervisors check out by sending the final report. */
function InOut({ s, late = 0, running = !s.final_submitted_at }: { s: any; late?: number; running?: boolean }) {
  const out = s.final_submitted_at
  return <div className="grid grid-cols-2 gap-2">
    <div className="min-w-0 flex flex-wrap items-center justify-between gap-x-2 rounded-xl bg-gradient-to-br from-emerald-100 to-emerald-50 px-2.5 py-1.5 ring-1 ring-emerald-200">
      <div className="flex items-center gap-1 text-xs font-semibold text-emerald-800"><LogIn size={13} /> Check-in</div>
      <div className="flex flex-wrap items-center gap-x-1.5 text-sm font-bold text-emerald-950">{fmtTime(s.check_in_at)}{late > 15 && <Badge tone="amber">+{late}m</Badge>}</div>
    </div>
    <div title="Supervisors check out by sending the final report" className={`flex min-w-0 flex-wrap items-center justify-between gap-x-2 rounded-xl px-2.5 py-1.5 ring-1 ${out ? 'bg-gradient-to-br from-indigo-100 to-indigo-50 ring-indigo-200' : running ? 'bg-slate-50 ring-slate-200' : 'bg-rose-50 ring-rose-200'}`}>
      <div className={`flex items-center gap-1 text-xs font-semibold ${out ? 'text-indigo-800' : running ? 'text-slate-600' : 'text-rose-800'}`}><LogOut size={13} /> Check-out</div>
      <div className={`font-bold ${out ? 'text-sm text-indigo-950' : `text-xs leading-5 ${running ? 'text-slate-600' : 'text-rose-700'}`}`}>{out ? fmtTime(out) : running ? 'Still on shift' : 'No final report'}</div>
    </div>
  </div>
}

const CELL_TONE = { default: 'bg-slate-50 text-slate-900', good: 'bg-emerald-100 text-emerald-800', warn: 'bg-amber-100 text-amber-800', bad: 'bg-rose-100 text-rose-800' }

const Metric = ({ label, value, bad, hint }: { label: string; value: any; bad?: boolean; hint?: string }) => (
  <div title={hint} className={`min-w-0 rounded-xl px-3 py-2 ring-1 ${bad ? 'bg-rose-50 ring-rose-200' : 'bg-white ring-slate-200'} ${hint ? 'cursor-help' : ''}`}>
    <div className="text-xs text-slate-500">{label}{hint && <span className="ml-1 text-slate-400">ⓘ</span>}</div><div className={`mt-0.5 text-base font-bold ${bad ? 'text-rose-700' : 'text-slate-900'}`}>{value}</div></div>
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

/** One random reviewed chat from every supervisor in the chosen day; each press brings other chats (no repeats until all were shown). Nothing is saved. */
function RandomCheck({ shifts, people, day }: { shifts: any[]; people: Record<string, any>; day: string }) {
  const [picks, setPicks] = useState<any[] | null>(null)
  const seen = useRef<Record<string, Set<string>>>({})
  const bySup: Record<string, any[]> = {}
  for (const s of shifts) for (const r of s.supervision_records) for (const c of r.chat_reviews) (bySup[s.supervisor_id] ??= []).push({ ...c, sup: s.supervisor_id, assistant: r.assistant_id })
  const sups = Object.keys(bySup).sort((a, b) => (people[a]?.full_name ?? '').localeCompare(people[b]?.full_name ?? ''))
  function draw() {
    setPicks(sups.map((id) => {
      const was = (seen.current[id] ??= new Set())
      let left = bySup[id].filter((c) => !was.has(c.id))
      if (!left.length) { was.clear(); left = bySup[id] }
      const c = left[Math.floor(Math.random() * left.length)]
      was.add(c.id)
      return c
    }))
  }
  return (
    <Panel icon={Shuffle} hue="emerald" title="Random check" className="mt-6">
      {!sups.length ? <Empty>No chats reviewed in this period.</Empty> : <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-60 text-sm text-slate-500">One random reviewed chat from each supervisor on {day}. Look up the Student ID in the Support Chat Dashboard to see it.</p>
          <button className="btn rounded-xl bg-emerald-700 font-semibold text-white hover:bg-emerald-800" onClick={draw}><Shuffle size={16} /> {picks ? 'Other chats' : 'Random check'}</button>
        </div>
        {picks && <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-live="polite">{picks.map((c) => (
          <li key={c.sup} className="min-w-0 rounded-2xl bg-emerald-50/50 p-4 text-sm ring-1 ring-emerald-200">
            <div className="flex items-center gap-2"><Face name={people[c.sup]?.full_name} size="h-8 w-8 text-xs" />
              <div className="min-w-0"><div className="font-semibold text-slate-800">{people[c.sup]?.full_name}</div><div className="text-xs text-slate-500">Reviewed {fmtDateTime(c.created_at)}</div></div></div>
            <div className="mt-3 text-xs text-slate-500">Student ID</div>
            <div className="select-all break-all text-2xl font-extrabold text-slate-900">{c.chat_ref}</div>
            <div className="mt-1 text-slate-600">Assistant: <b>{people[c.assistant]?.full_name ?? '—'}</b></div>
            <div className="mt-2 flex flex-wrap gap-1.5">{chatTypeOf(c) && <Badge tone="blue">{chatTypeLabel(c)}</Badge>}
              {([['Accuracy', c.accuracy], ['Clarity', c.clarity], ['Tone', c.tone]] as const).filter(([, v]) => v != null).map(([k, v]) => <Badge key={k}>{k} {v}/5</Badge>)}</div>
            {c.comment && <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-white px-3 py-2 text-slate-700" dir="auto">{c.comment}</p>}
          </li>))}</ul>}
      </>}
    </Panel>
  )
}

/** Coverage change against what came before. */
function Trend({ now, before }: { now: number; before: { coverage: number; label: string } }) {
  const d = now - before.coverage
  const Icon = d > 0 ? ArrowUp : d < 0 ? ArrowDown : Minus
  return <div className={`mt-1 flex items-center gap-1 font-bold ${d > 0 ? 'text-emerald-700' : d < 0 ? 'text-rose-700' : 'text-slate-500'}`} title={`Coverage was ${before.coverage}% on ${before.label}`}>
    <Icon size={14} aria-label={d > 0 ? 'Up' : d < 0 ? 'Down' : 'No change'} />{d ? 'from ' : 'same as '}{before.coverage}%<span className="font-normal text-slate-500">{before.label}</span></div>
}

// Everything a supervisor did in one shift (live or past): assistants, reviews, updates, spot checks.
function ShiftDetails({ s, people, interval, splitMap, onClose, onDelete }: { s: any; people: Record<string, any>; interval: number; splitMap: Record<string, number> | null; onClose: () => void; onDelete: () => void }) {
  const { data, error } = useLoad(async (quiet) => {
    const dayStart = new Date(`${s.work_date}T00:00:00+02:00`).toISOString()
    const dayEnd = new Date(`${addDays(s.work_date, 1)}T06:00:00+02:00`).toISOString()
    const [sched, att, reps, live, asg, spots, fresh, teamQ] = await Promise.all([
      supabase.from('schedule_entries').select('user_id').eq('work_date', s.work_date).eq('shift', s.shift),
      supabase.from('attendance').select('*').eq('work_date', s.work_date).eq('shift', s.shift),
      supabase.from('assistant_daily_reports').select('assistant_id, chats_resolved').eq('work_date', s.work_date).eq('shift', s.shift),
      supabase.from('live_counts').select('assistant_id, chats_resolved').eq('work_date', s.work_date).eq('shift', s.shift),
      supabase.from('shift_assignments').select('assistant_id, supervisor_id').eq('work_date', s.work_date).eq('shift', s.shift),
      supabase.from('spot_checks').select('*').eq('supervisor_id', s.supervisor_id).gte('sent_at', dayStart).lte('sent_at', dayEnd).order('sent_at'),
      supabase.from('supervisor_shifts').select('*, supervisor_updates(*), supervision_records(*, chat_reviews(*))').eq('id', s.id).maybeSingle(),
      supabase.from('supervisor_shifts').select('id, supervisor_id, cover_from, cover_to, final_submitted_at, supervision_records(assistant_id, created_at, notes, chat_reviews(*))').eq('work_date', s.work_date).eq('shift', s.shift),
    ])
    if (!fresh.data) throw new Error(fresh.error?.message ?? 'This shift was deleted.')
    if (quiet && [sched, att, reps, live, asg, spots, fresh, teamQ].some((x) => x.error)) throw new Error('refresh failed')
    return { sched: sched.data ?? [], att: att.data ?? [], reps: reps.data ?? [], live: live.data ?? [], asg: asg.data ?? [], spots: spots.data ?? [], s: cleanShift(fresh.data), team: (teamQ.data ?? []).map(cleanShift) }
  }, [s.id], !s.final_submitted_at)
  const [openA, setOpenA] = useState<string | null>(null)
  // The history list carries only part of a shift, so wait for the full one before working anything out.
  if (!data) return <Modal wide open onClose={onClose} title={`${people[s.supervisor_id]?.full_name} · ${fmtDate(s.work_date)} ${s.shift}`}>{error ? <ErrorBox error={error} /> : <Loading />}</Modal>
  const sh = data.s
  // Every chat reviewed for one assistant on this shift, by any supervisor on it (newest first).
  const reviewsOf = (id: string) => (data?.team ?? []).flatMap((t: any) => t.supervision_records.filter((r: any) => r.assistant_id === id)
    .flatMap((r: any) => r.chat_reviews.map((c: any) => ({ ...c, sup: t.supervisor_id, notes: r.notes })))).sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))
  const isAsst = (id: string) => people[id]?.role === 'assistant'
  const onShift = data ? [...new Set([...data.sched.map((x: any) => x.user_id), ...data.att.map((x: any) => x.user_id)])].filter(isAsst) : []
  const taken = (id: string) => data?.asg.find((x: any) => x.assistant_id === id)?.supervisor_id
  const split = (x: any) => !!(x?.cover_from || x?.cover_to)
  const shared = (sup?: string) => split(sh) && split(data?.team.find((t: any) => t.supervisor_id === sup))
  const mine = onShift.filter((id) => !taken(id) || taken(id) === sh.supervisor_id || shared(taken(id)))
  const recsFor = (id: string) => sh.supervision_records.filter((r: any) => r.assistant_id === id)
  // The per-assistant badge counts the reviews of every supervisor on this shift.
  const reviewedOf = (id: string) => (data?.team ?? [sh]).flatMap((t: any) => t.supervision_records).filter((r: any) => r.assistant_id === id).reduce((t: number, r: any) => t + r.chat_reviews.length, 0)
  const resolvedOf = (id: string) => (data?.reps.find((x: any) => x.assistant_id === id) ?? data?.live.find((x: any) => x.assistant_id === id))?.chats_resolved
  const reviews = sh.supervision_records.flatMap((r: any) => r.chat_reviews.map((c: any) => ({ ...c, assistant: r.assistant_id, ack: r.acknowledged_at })))
    .sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))
  const byTime = split(sh) && !!splitMap
  const resolvedTotal = mine.reduce((t: number, id) => t + ((byTime ? splitMap![`${sh.id}|${id}`] : resolvedOf(id)) ?? 0), 0)
  const coverage = coveragePct(reviews.length, resolvedTotal)
  const updates = [...sh.supervisor_updates].sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))
  const live = !sh.final_submitted_at
  const lastUpd = updates[0]?.created_at ?? sh.check_in_at
  return (
    <Modal wide open onClose={onClose} title={`${people[sh.supervisor_id]?.full_name} · ${fmtDate(sh.work_date)} ${sh.shift}${split(sh) ? ` · ${coverLabel(sh)}` : ''}${live ? ' (live)' : ''}`}>
      <div className="space-y-6 text-sm">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Stat2 label="Checked in" value={fmtTime(sh.check_in_at)} />
          <Stat2 label="Updates" value={updates.length} hint={live ? `last ${minutesSince(lastUpd)} min ago` : undefined} bad={live && minutesSince(lastUpd) > interval + 15} />
          <Stat2 label={byTime ? `Reviewed / resolved in ${coverLabel(sh)}` : 'Chats reviewed / resolved'} value={`${reviews.length}/${resolvedTotal}`} />
          <Stat2 label="Coverage" value={coverageLabel(coverage)} hint="reviewed ÷ resolved" tone={coverageTone(coverage)} />
          <Stat2 label="Final report" value={sh.final_submitted_at ? fmtTime(sh.final_submitted_at) : 'Not yet'} />
        </div>
        {reviews.length > 0 && <p className="text-xs text-slate-500 -mt-3">{chatTypeCounts(reviews).text}</p>}

        <div className={`rounded-xl border-2 p-4 ${sh.final_submitted_at ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="font-semibold flex items-center gap-2"><FileText className="w-4 h-4" /> Final shift report</h3>
            {sh.final_submitted_at ? <Badge tone="green">Submitted {fmtTime(sh.final_submitted_at)}</Badge> : <Badge tone={live ? 'blue' : 'red'}>{live ? 'Shift still running' : 'Not submitted'}</Badge>}
          </div>
          {!sh.final_submitted_at ? <p className="text-slate-500">The supervisor has not submitted the final report yet.</p> : <div className="grid md:grid-cols-3 gap-3">
            {([['Issues detected', sh.issues_detected], ['Actions taken', sh.actions_taken], ['General observations', sh.observations]] as const).map(([k, v]) => (
              <div key={k} className="rounded-lg bg-white border border-emerald-100 p-3"><div className="text-xs font-semibold text-slate-500 mb-1">{k}</div><div className="whitespace-pre-wrap">{v || <span className="text-slate-400">—</span>}</div></div>))}
          </div>}
        </div>

        <div>
          <h3 className="font-semibold mb-2">Assistants on this shift <span className="font-normal text-xs text-slate-400">· tap a name to see their reviewed chats</span></h3>
          <div className="overflow-x-auto"><table className="tbl text-xs">
            <thead><tr><th>Assistant</th><th>Supervised by</th><th>Check-in</th><th>Resolved</th><th>Reviewed / resolved{split(sh) && <span className="font-normal normal-case"> (both supervisors)</span>}</th><th>Last review</th><th>Feedback read</th></tr></thead>
            <tbody>{onShift.map((id) => {
              const a = data.att.find((x: any) => x.user_id === id)
              const rep = data.reps.find((x: any) => x.assistant_id === id) ?? data.live.find((x: any) => x.assistant_id === id)
              const rs = recsFor(id), n = reviewedOf(id)
              const last = rs.map((r: any) => r.created_at).sort().pop()
              const t = taken(id)
              const open = openA === id
              const rows = open ? reviewsOf(id) : []
              return <Fragment key={id}><tr className={`${mine.includes(id) ? '' : 'opacity-50'} cursor-pointer hover:bg-slate-50 ${open ? 'bg-brand-50' : ''}`} onClick={() => setOpenA(open ? null : id)}>
                <td className="font-medium whitespace-nowrap text-brand-700"><span className="inline-block w-3 text-slate-400">{open ? '▾' : '▸'}</span> <Face name={people[id]?.full_name} size="mr-1 h-6 w-6 text-[10px]" /> <span className="underline decoration-dotted">{people[id]?.full_name}</span></td>
                <td>{t ? (t === sh.supervisor_id ? <Badge tone="green">This supervisor</Badge> : people[t]?.full_name?.split(' ')[0]) : <span className="text-slate-400">not split</span>}</td>
                <td>{a ? fmtTime(a.check_in_at) : <Badge tone="red">No</Badge>}</td>
                <td>{(() => {
                  const rv = rs.reduce((t: number, r: any) => t + r.chat_reviews.filter((c: any) => c.resolved === true).length, 0)
                  const reported = data.reps.find((x: any) => x.assistant_id === id)?.chats_resolved
                  return <>{rep?.chats_resolved ?? '—'}{reported != null && rv > reported && <div><Badge tone="red">Mismatch: {rv} reviewed as resolved</Badge></div>}</>
                })()}</td>
                <td>{mine.includes(id) ? <Badge tone={reviewTone(n, resolvedOf(id))}>{reviewLabel(n, resolvedOf(id))}</Badge> : n}</td>
                <td>{last ? fmtTime(last) : '—'}</td>
                <td>{rs.length ? `${rs.filter((r: any) => r.acknowledged_at).length}/${rs.length}` : '—'}</td>
              </tr>
              {open && <tr className="bg-brand-50/40"><td colSpan={7} className="!p-3">
                {!rows.length ? <p className="text-slate-400">No chats reviewed for {people[id]?.full_name?.split(' ')[0]} on this shift.</p> : <>
                  <div className="font-semibold mb-2">{people[id]?.full_name}: {rows.length} chat{rows.length > 1 ? 's' : ''} reviewed{split(sh) ? ' (both supervisors)' : ''}</div>
                  <div className="overflow-x-auto"><table className="tbl text-xs bg-white rounded-lg">
                    <thead><tr><th>Time</th><th>Supervisor</th><th>Student ID</th><th>Type</th><th>Resolved</th><th>Accuracy</th><th>Clarity</th><th>Tone</th><th>Comment</th></tr></thead>
                    <tbody>{rows.map((c: any) => <tr key={c.id}>
                      <td>{fmtTime(c.created_at)}</td><td className="whitespace-nowrap">{people[c.sup]?.full_name?.split(' ')[0]}</td><td className="font-medium">{c.chat_ref}</td>
                      <td className="whitespace-nowrap">{chatTypeLabel(c)}</td><td>{c.resolved == null ? '—' : c.resolved ? 'Yes' : 'No'}</td>
                      <td>{c.accuracy ?? '—'}</td><td>{c.clarity ?? '—'}</td><td>{c.tone ?? '—'}</td><td className="max-w-xs">{c.comment ?? ''}</td></tr>)}</tbody></table></div>
                </>}
              </td></tr>}
              </Fragment>
            })}</tbody></table></div>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <h3 className="font-semibold mb-2">Hourly updates</h3>
            {!updates.length ? <p className="text-slate-400">No updates yet.</p> : <ul className="space-y-2">{updates.map((u: any) => (
              <li key={u.id} className="rounded-xl bg-sky-50/60 p-3 ring-1 ring-sky-100"><span className="text-slate-400 mr-2">{fmtTime(u.created_at)}</span>
                {u.online_assistant_ids.length} online, {u.absent_assistant_ids.length} absent{u.open_chats != null ? `, ${u.open_chats} open chats` : ''}
                {u.problems && <div className="text-xs text-slate-600 mt-1">{u.problems}</div>}{u.needs_intervention && <Badge tone="red">Needs manager</Badge>}</li>))}</ul>}
          </div>
          <div>
            <h3 className="font-semibold mb-2">Spot checks</h3>
            {!data.spots.length ? <p className="text-slate-400">No spot checks sent on this day.</p> : <ul className="space-y-2">{data.spots.map((x: any) => (
              <li key={x.id} className="rounded-xl bg-amber-50/60 p-3 ring-1 ring-amber-100">
                <div className="flex justify-between gap-2"><span className="text-slate-400">Sent {fmtTime(x.sent_at)}</span>
                  {x.responded_at ? <Badge tone={spotOk(x) ? 'green' : 'amber'}>Answered {fmtTime(x.responded_at)}{x.responded_at > x.due_at ? (x.counted_at ? ' (late, counted)' : ' (late)') : ''}</Badge> : new Date(x.due_at) < new Date() ? <Badge tone="red">No answer</Badge> : <Badge>Waiting until {fmtTime(x.due_at)}</Badge>}</div>
                <div className="mt-1">{x.question}</div>{x.response && <div className="mt-1 text-slate-600"><b>Answer:</b> {x.response}</div>}</li>))}</ul>}
          </div>
        </div>

        <div>
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5"><h3 className="font-semibold">Chat reviews (newest first)</h3><ChatTypeChips reviews={reviews} /></div>
          {!reviews.length ? <p className="text-slate-400">No chats reviewed yet.</p> : <div className="overflow-x-auto max-h-80 overflow-y-auto"><table className="tbl text-xs">
            <thead><tr><th>Time</th><th>Assistant</th><th>Student ID</th><th>Type</th><th>Resolved</th><th>Accuracy</th><th>Clarity</th><th>Tone</th><th>Comment</th></tr></thead>
            <tbody>{reviews.map((c: any) => <tr key={c.id}>
              <td>{fmtTime(c.created_at)}</td><td className="whitespace-nowrap">{people[c.assistant]?.full_name}</td><td>{c.chat_ref}</td>
              <td className="whitespace-nowrap">{chatTypeLabel(c)}</td><td>{c.resolved == null ? '—' : c.resolved ? 'Yes' : 'No'}</td>
              <td>{c.accuracy ?? '—'}</td><td>{c.clarity ?? '—'}</td><td>{c.tone ?? '—'}</td><td className="max-w-xs">{c.comment ?? ''}</td></tr>)}</tbody></table></div>}
        </div>

        <div className="flex justify-end border-t border-slate-100 pt-4"><button className="btn-danger" onClick={onDelete}>Delete this shift</button></div>
      </div>
    </Modal>
  )
}

const STAT2_TONE = {
  default: 'bg-gradient-to-br from-violet-50 to-white text-slate-900 ring-violet-200',
  good: 'bg-emerald-50 text-emerald-700 ring-emerald-300',
  warn: 'bg-amber-50 text-amber-700 ring-amber-300',
  bad: 'bg-gradient-to-br from-rose-50 to-white text-rose-700 ring-rose-200',
}
const Stat2 = ({ label, value, hint, bad, tone = bad ? 'bad' : 'default' }: { label: string; value: any; hint?: string; bad?: boolean; tone?: keyof typeof STAT2_TONE }) => (
  <div className={`rounded-2xl p-3 ring-1 ${STAT2_TONE[tone]}`}><div className="text-xs text-slate-600">{label}</div><div className="text-xl font-bold">{value}</div>{hint && <div className="text-xs text-slate-500">{hint}</div>}</div>
)

// Work month: from the 13th of a month to the 12th of the next one.
function monthPeriod(today: string) {
  const [y, m, d] = today.split('-').map(Number)
  const start = new Date(Date.UTC(y, m - 1 - (d < 13 ? 1 : 0), 13, 12))
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 12, 12))
  const days: string[] = []
  for (let t = start.getTime(); t <= end.getTime(); t += 864e5) days.push(new Date(t).toISOString().slice(0, 10))
  return { days }
}
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
const dayLabel = (d: string) => `${new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} ${dm(d)}`
