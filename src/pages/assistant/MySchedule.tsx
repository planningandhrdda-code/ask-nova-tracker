import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { Badge, Card, ErrorBox, Field, Loading, Modal, PageHeader, Success, shiftBadge } from '../../lib/ui'
import { WEEK_DAYS, addDays, cairoParts, fmtDate, fillWindow, nightEndLabel, nightRule, todayCairo, weekDates, weekStart, capFor } from '../../lib/time'

type Slot = 'morning' | 'night1' | 'night3'
const SLOTS: { k: Slot; label: string }[] = [
  { k: 'morning', label: 'Morning' }, { k: 'night1', label: 'Night 1AM' }, { k: 'night3', label: 'Night 3AM' },
]

const MIN_SHIFTS = 3
const OPTIONS = [
  { v: 'off', label: 'Off' },
  { v: 'morning', label: 'Morning' },
  { v: 'night', label: 'Night' },
  { v: 'both', label: 'Morning + Night' },
]
// Office team (on-ground assistants): morning only, at the office or from home.
const OFFICE_OPTIONS = [
  { v: 'off', label: 'Off' },
  { v: 'office', label: 'Morning – on ground' },
  { v: 'home', label: 'Morning – from home' },
]

export default function MySchedule() {
  const { profile } = useAuth()
  const me = profile!
  const office = me.role === 'assistant' && me.category === 'on_ground'
  const isSup = me.role === 'supervisor' // supervisors' nights always end at 3 AM
  const [start, setStart] = useState(addDays(weekStart(todayCairo()), 7))
  const dates = weekDates(start)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [ends, setEnds] = useState<Record<string, string>>({})
  const [req, setReq] = useState<{ date: string; from: string } | null>(null)
  const [lowReason, setLowReason] = useState('')

  const { data, loading, reload } = useLoad(async () => {
    const [e, r, s, c, lw] = await Promise.all([
      supabase.from('schedule_entries').select('*').eq('user_id', me.id).gte('work_date', dates[0]).lte('work_date', dates[6]),
      supabase.from('schedule_change_requests').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(10),
      supabase.from('app_settings').select('*').single(),
      supabase.rpc('shift_counts', { p_from: dates[0], p_to: dates[6] }),
      supabase.from('low_shift_requests').select('*').eq('user_id', me.id).eq('week_start', dates[0]).maybeSingle(),
    ])
    const taken: Record<string, number> = {}
    for (const x of (c.data ?? []) as any[]) taken[`${x.work_date}|${x.slot}`] = x.taken
    const map: Record<string, string> = {}
    const endMap: Record<string, string> = {}
    for (const d of dates) {
      const rows = (e.data ?? []).filter((x: any) => x.work_date === d)
      const shifts = rows.map((x: any) => x.shift)
      map[d] = shifts.includes('morning') && shifts.includes('night') ? 'both' : shifts[0] ?? ''
      if (office && map[d] === 'morning') map[d] = rows.find((x: any) => x.shift === 'morning')?.work_place === 'home' ? 'home' : 'office'
      endMap[d] = isSup ? '03:00' : rows.find((x: any) => x.shift === 'night')?.end_time?.slice(0, 5) ?? '03:00'
    }
    // Office team works every morning except Friday: start them with that when nothing is saved yet.
    if (office && !(e.data ?? []).length) dates.forEach((d, i) => { map[d] = i === 6 ? 'off' : 'office' })
    setDraft(map); setEnds(endMap); setLowReason(lw.data?.reason ?? '')
    return { entries: e.data ?? [], requests: r.data ?? [], settings: s.data, taken, low: lw.data as any }
  }, [start])

  if (loading || !data) return <Loading />
  const locked = data.entries.some((x: any) => x.approved)
  const isCurrentOrPast = start <= weekStart(todayCairo())
  // Assistants fill a week only from the Tuesday before it until the deadline (Thursday 11 PM by default).
  const win = fillWindow(start, data.settings)
  const nowKey = (() => { const c = cairoParts(); return `${c.date} ${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}` })()
  const isAsst = me.role === 'assistant'
  const notOpenYet = isAsst && !locked && !isCurrentOrPast && nowKey < win.open
  const closed = isAsst && !locked && !isCurrentOrPast && nowKey >= win.close
  const editable = !locked && !isCurrentOrPast && !notOpenYet && !closed
  const capOf = (d: string): Record<Slot, number> => capFor(data.settings, d)
  const others = (d: string, sl: Slot) => data.taken[`${d}|${sl}`] ?? 0
  const isFull = (d: string, sl: Slot) => capOf(d)[sl] > 0 && others(d, sl) >= capOf(d)[sl]
  const mine = (d: string, sl: Slot) => {
    const v = draft[d]
    if (sl === 'morning') return v === 'morning' || v === 'both'
    if (v !== 'night' && v !== 'both') return false
    return sl === 'night1' ? ends[d] === '01:00' : ends[d] !== '01:00'
  }
  function pick(d: string, v: string) {
    setDraft({ ...draft, [d]: v })
    if ((v === 'night' || v === 'both') && isFull(d, ends[d] === '01:00' ? 'night1' : 'night3'))
      setEnds({ ...ends, [d]: ends[d] === '01:00' ? '03:00' : '01:00' })
  }
  const hasCaps = me.role === 'assistant' && !office && dates.some((d) => SLOTS.some((x) => capOf(d)[x.k] > 0))
  const startTime = (sh: string, place?: string) => sh === 'night' ? '20:00' : place === 'office' || (!place && me.category === 'on_ground') ? '10:00' : '09:00'

  const shiftCount = () => editable ? dates.reduce((t, d) => t + (draft[d] === 'both' ? 2 : draft[d] && draft[d] !== 'off' ? 1 : 0), 0) : data!.entries.filter((x: any) => x.shift !== 'off').length
  async function save() {
    setErr(null); setMsg(null)
    const nights = dates.filter((d) => draft[d] === 'night' || draft[d] === 'both')
    const ruleErr = isSup ? null : nightRule(nights.map((d) => ends[d]), nights.map((d) => isFull(d, 'night3')), shiftCount())
    if (ruleErr) return setErr(ruleErr)
    // Fewer than 3 shifts: allowed only as a request to the manager, with a reason.
    const k = shiftCount()
    const low = me.role === 'assistant' && k < MIN_SHIFTS
    if (low && !lowReason.trim()) return setErr(`You chose ${k} shift${k === 1 ? '' : 's'}. Write why under the schedule, then save again. It goes to the manager to approve.`)
    const del = await supabase.from('schedule_entries').delete().eq('user_id', me.id).eq('approved', false).gte('work_date', dates[0]).lte('work_date', dates[6])
    if (del.error) return setErr(del.error.message)
    const rows: any[] = []
    for (const d of dates) {
      const v = draft[d]
      if (!v) continue
      if (v === 'office' || v === 'home') { rows.push({ user_id: me.id, work_date: d, shift: 'morning', work_place: v, start_time: startTime('morning', v), end_time: '18:00' }); continue }
      const shifts = v === 'both' ? ['morning', 'night'] : [v]
      for (const sh of shifts) rows.push({ user_id: me.id, work_date: d, shift: sh, start_time: sh === 'off' ? null : startTime(sh), end_time: sh === 'night' ? (isSup ? '03:00' : ends[d] ?? '03:00') : sh === 'morning' ? '18:00' : null })
    }
    const { error } = rows.length ? await supabase.from('schedule_entries').insert(rows) : { error: null }
    if (error) return setErr(error.message)
    const prev = data?.low
    if (low && !(prev?.status === 'approved' && prev.shifts === k && prev.reason === lowReason.trim())) {
      const r = await supabase.from('low_shift_requests').upsert({ user_id: me.id, week_start: dates[0], shifts: k, reason: lowReason.trim(), status: 'pending', reviewed_by: null, reviewed_at: null }, { onConflict: 'user_id,week_start' })
      if (r.error) return setErr(r.error.message)
    }
    if (!low && prev?.status === 'pending') await supabase.from('low_shift_requests').delete().eq('id', prev.id)
    setMsg(low ? `Schedule saved. You chose fewer than ${MIN_SHIFTS} shifts, so it was sent to the manager as a request to approve or reject.` : 'Schedule saved. The manager will review it.'); reload()
  }

  const deadlineDay = WEEK_DAYS[(Number(data.settings?.schedule_deadline_dow ?? 4) + 1) % 7]
  const t12 = (hm: string) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}` }
  const closeLabel = `${fmtDate(win.close.slice(0, 10))}, ${t12(win.close.slice(11))}`

  return (
    <>
      <PageHeader title="My Weekly Schedule" subtitle={`Choose your shifts for next week before ${deadlineDay} ${String(data.settings?.schedule_deadline_time ?? '').slice(0, 5)}.`}
        actions={<>
          <button className="btn-secondary" onClick={() => setStart(addDays(start, -7))}>← Prev</button>
          <button className="btn-secondary" onClick={() => setStart(addDays(weekStart(todayCairo()), 7))}>Next week</button>
          <button className="btn-secondary" onClick={() => setStart(addDays(start, 7))}>Next →</button>
        </>} />
      <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
      <Card title={`Week of ${fmtDate(dates[0])}`} actions={locked ? <Badge tone="green">Approved</Badge> : notOpenYet ? <Badge tone="blue">Not open yet</Badge> : data.entries.length ? <Badge tone="amber">Waiting for approval</Badge> : <Badge>Not submitted</Badge>}>
        {isAsst && !locked && !isCurrentOrPast && <div className={`mb-4 rounded-lg px-3 py-2 text-sm ${notOpenYet ? 'bg-sky-50 text-sky-800 ring-1 ring-sky-100' : closed ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-100' : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-100'}`}>
          {notOpenYet ? <>🔒 This week opens for filling on <b>{fmtDate(win.open.slice(0, 10))}</b> and closes on <b>{closeLabel}</b>.</>
            : closed ? <>⏰ The deadline for this week ({closeLabel}) has passed. {data.entries.length ? 'Your schedule is waiting for the manager\u2019s approval. ' : ''}To change anything, use <b>Request change</b> or <b>Manager help</b>.</>
            : <>✏️ Open now. Save your schedule before <b>{closeLabel}</b>.</>}
        </div>}
        {!notOpenYet && <div className="grid sm:grid-cols-7 gap-3">
          {dates.map((d, i) => {
            const entries = data.entries.filter((x: any) => x.work_date === d)
            return (
              <div key={d} className="rounded-lg border border-slate-200 p-3">
                <div className="font-semibold text-sm">{WEEK_DAYS[i]}</div>
                <div className="text-xs text-slate-400 mb-2">{fmtDate(d)}</div>
                {hasCaps && <div className="mb-2 space-y-0.5">{SLOTS.filter((x) => capOf(d)[x.k] > 0).map((x) => { const cap = capOf(d)
                  const left = Math.max(0, cap[x.k] - others(d, x.k) - (mine(d, x.k) ? 1 : 0))
                  return <div key={x.k} title={left === 0 ? 'Full' : `${left} of ${cap[x.k]} places left`} className={`flex justify-between gap-1 whitespace-nowrap text-[11px] rounded px-1.5 py-0.5 ${left === 0 ? 'bg-rose-100 text-rose-700 font-semibold' : 'bg-slate-50 text-slate-600'}`}>
                    <span>{x.label}</span><span className="font-semibold">{left}/{cap[x.k]}</span></div>
                })}</div>}
                {editable ? (<>
                  {/* Assistants pick the night end in the same list: "Night (until 1 AM)", "Morning + Night (until 1 AM)", … */}
                  <select className="input !px-2" value={!office && !isSup && (draft[d] === 'night' || draft[d] === 'both') ? `${draft[d]}@${ends[d] ?? '03:00'}` : draft[d] ?? ''}
                    onChange={(e) => { const [v, end] = e.target.value.split('@'); if (end) { setDraft({ ...draft, [d]: v }); setEnds({ ...ends, [d]: end }) } else pick(d, v) }}>
                    <option value="">—</option>
                    {office ? OFFICE_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)
                      : (isSup ? OPTIONS.map((o) => ({ ...o, end: '' })) : OPTIONS.flatMap((o) => o.v === 'night' || o.v === 'both'
                        ? [{ ...o, end: '03:00', label: `${o.label} (until 3 AM)` }, { ...o, end: '01:00', label: `${o.label} (until 1 AM)` }] : [{ ...o, end: '' }])).map((o) => {
                      const val = o.end ? `${o.v}@${o.end}` : o.v
                      const cur = !isSup && (draft[d] === 'night' || draft[d] === 'both') ? `${draft[d]}@${ends[d] ?? '03:00'}` : draft[d]
                      const full = !isSup && ((o.v === 'morning' || o.v === 'both') && isFull(d, 'morning') || (o.v === 'night' || o.v === 'both') && isFull(d, o.end === '01:00' ? 'night1' : 'night3'))
                      return <option key={val} value={val} disabled={full && cur !== val}>{o.label}{full ? ' (full)' : ''}</option>
                    })}
                  </select>
                  {!isSup && !office && (draft[d] === 'night' || draft[d] === 'both') && <div className="mt-1 text-[11px] font-medium text-slate-600">{draft[d] === 'both' ? 'Morning + ' : ''}Night until {ends[d] === '01:00' ? '1 AM' : '3 AM'}</div>}
                </>) : (
                  <div className="space-y-1">
                    {entries.length ? entries.map((x: any) => <div key={x.id} className="flex items-center gap-1 flex-wrap">{shiftBadge(x.shift)} {x.work_place && <Badge tone={x.work_place === 'home' ? 'blue' : 'gray'}>{x.work_place === 'home' ? 'From home' : 'On ground'}</Badge>} {x.start_time && <span className="text-xs text-slate-400">{x.start_time.slice(0, 5)}{x.shift === 'night' && ` → ${nightEndLabel(x.end_time)}`}</span>}
                      {d >= todayCairo() && !closed && <button title="Delete this shift (entered by mistake)" className="text-xs text-rose-600 hover:underline" onClick={async () => {
                        if (!window.confirm(`Delete your ${x.shift} shift on ${fmtDate(d)}?`)) return
                        setErr(null); setMsg(null)
                        const { error } = await supabase.from('schedule_entries').delete().eq('id', x.id)
                        if (error) setErr(error.message); else { setMsg('Shift deleted.'); reload() }
                      }}>Delete</button>}</div>) : <span className="text-slate-300">—</span>}
                    {d >= todayCairo() && <button className="text-xs text-brand-700 underline" onClick={() => setReq({ date: d, from: entries[0]?.shift ?? 'off' })}>Request change</button>}
                  </div>
                )}
              </div>
            )
          })}
        </div>}
        {editable && <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">{office ? <>Office team: you work every morning except Friday. For each day choose <b>on ground</b> (at the office, 10 AM) or <b>from home</b> (9 AM), or Off if you have a day off.</> : <>{hasCaps && <>Numbers under each day = places left / total places. Red = full, it can't be chosen. </>}{isSup ? 'Supervisors: night shifts are 8 PM – 3 AM.' : 'Night shifts: choose to finish at 1 AM or 3 AM. At least one night in every three must end at 3 AM, unless the 3 AM places are full. With 4 shifts or more, all nights can end at 1 AM.'}</>}</p>
          <button className="btn-primary" onClick={save}>Save schedule</button></div>}
        {me.role === 'assistant' && !notOpenYet && (() => {
          const k = shiftCount(); const low = data.low
          if (k >= MIN_SHIFTS) return null
          const same = low && low.shifts === k
          return <div className="mt-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm px-3 py-2 space-y-2">
            <div>⚠ You chose {k} shift{k === 1 ? '' : 's'} this week. The minimum is {MIN_SHIFTS}. Fewer shifts go to the manager as a request to approve or reject.</div>
            {same && <div>{low.status === 'pending' ? <Badge tone="amber">Request sent · waiting for the manager</Badge> : low.status === 'approved' ? <Badge tone="green">The manager approved {k} shift{k === 1 ? '' : 's'}</Badge> : <Badge tone="red">The manager rejected it · please choose at least {MIN_SHIFTS} shifts</Badge>}</div>}
            {editable && <label className="block"><span className="text-xs font-semibold">Why fewer than {MIN_SHIFTS} shifts? (the manager sees this)</span>
              <textarea className="input mt-1 min-h-16 text-slate-800" dir="auto" value={lowReason} onChange={(e) => setLowReason(e.target.value)} placeholder="e.g. exams this week" /></label>}
          </div>
        })()}
      </Card>

      <Card title="My change requests" className="mt-6">
        {!data.requests.length ? <p className="text-sm text-slate-400">None.</p> : (
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Date</th><th>From</th><th>To</th><th>Reason</th><th>Status</th></tr></thead>
            <tbody>{data.requests.map((r: any) => <tr key={r.id}><td>{fmtDate(r.work_date)}{r.swap_date && r.swap_date !== r.work_date && <div className="text-xs text-brand-700">⇄ to {fmtDate(r.swap_date)}</div>}</td><td>{shiftBadge(r.from_shift)}</td><td>{shiftBadge(r.to_shift)}</td><td>{r.reason}</td>
              <td><Badge tone={r.status === 'approved' ? 'green' : r.status === 'rejected' ? 'red' : 'amber'}>{r.status}</Badge></td></tr>)}</tbody></table></div>
        )}
      </Card>
      <ChangeRequest req={req} onClose={() => setReq(null)} onDone={() => { setReq(null); reload(); setMsg('Request sent to the manager.') }} userId={me.id} nightChoice={!isSup && !office} />
    </>
  )
}

function ChangeRequest({ req, onClose, onDone, userId, nightChoice }: { req: { date: string; from: string } | null; onClose: () => void; onDone: () => void; userId: string; nightChoice: boolean }) {
  const [day, setDay] = useState('')
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [cur, setCur] = useState<Record<string, string[]>>({})
  // Days to choose from: today to the end of next week (the request's own day included)
  const days = req ? Array.from({ length: 21 }, (_, i) => addDays(todayCairo(), i)).filter((d) => d <= addDays(weekStart(todayCairo()), 13)) : []
  useEffect(() => {
    if (!req) return
    setDay(req.date); setTo(''); setReason(''); setErr(null)
    supabase.from('schedule_entries').select('work_date, shift').eq('user_id', userId).gte('work_date', todayCairo()).lte('work_date', addDays(weekStart(todayCairo()), 13)).then(({ data }) => {
      const m: Record<string, string[]> = {}
      for (const x of data ?? []) (m[x.work_date] ??= []).push(x.shift)
      setCur(m)
    })
  }, [req, userId])
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1)
  const shiftsOf = (d: string) => (cur[d] ?? []).filter((x) => x !== 'off')
  const dayLabel = (d: string) => `${fmtDate(d)} · ${shiftsOf(d).map((x) => x[0].toUpperCase() + x.slice(1)).join(' + ') || 'Off'}`
  const fromLabel = req ? (req.from === 'off' ? 'Off' : req.from[0].toUpperCase() + req.from.slice(1)) : ''
  // Shift choices on the chosen day
  const opts: { v: string; label: string }[] = [
    { v: 'morning', label: 'Morning' },
    ...(nightChoice ? [{ v: 'night|03:00', label: 'Night (until 3 AM)' }, { v: 'night|01:00', label: 'Night (until 1 AM)' }] : [{ v: 'night|03:00', label: 'Night' }]),
    ...(day === req?.date && req?.from !== 'off' ? [{ v: 'off', label: 'Off (day off)' }] : []),
  ]
  const toShift = to.split('|')[0]
  const taken = (v: string) => { const sh = v.split('|')[0]; return sh !== 'off' && shiftsOf(day).includes(sh) }
  return (
    <Modal open={!!req} onClose={onClose} title={`Change request · ${req ? fmtDate(req.date) : ''}`}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setErr(null)
        if (!day || !to) return setErr('Choose the day and the shift.')
        setBusy(true)
        const { error } = await supabase.from('schedule_change_requests').insert({ user_id: userId, work_date: req!.date, from_shift: req!.from, to_shift: toShift, swap_date: day, to_end_time: toShift === 'night' ? to.split('|')[1] : null, reason })
        setBusy(false)
        if (error) setErr(error.message); else onDone()
      }}>
        <p className="text-sm text-slate-600">Your shift now: <b>{req ? fmtDate(req.date) : ''}</b> {req ? shiftBadge(req.from) : null}</p>
        <Field label="Swap with (day)"><select className="input" value={day} onChange={(e) => { setDay(e.target.value); setTo('') }}>
          {days.map((d) => <option key={d} value={d}>{dayLabel(d)}{d === req?.date ? ' (same day)' : ''}</option>)}</select></Field>
        <Field label="Shift"><select className="input" required value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Choose a shift…</option>
          {opts.map((o) => <option key={o.v} value={o.v} disabled={taken(o.v)}>{o.label}{taken(o.v) ? ' (already yours)' : ''}</option>)}</select></Field>
        {day && to && req && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm space-y-1">
            {day === req.date
              ? <div>{fmtDate(day)}: <b>{fromLabel}</b> → <b>{opts.find((o) => o.v === to)?.label}</b></div>
              : <>{req.from !== 'off' && <div>{fmtDate(req.date)}: <b>{fromLabel}</b> → <b>Off</b></div>}
                <div>{fmtDate(day)}: <b>{shiftsOf(day).length ? shiftsOf(day).map(cap).join(' + ') : 'Off'}</b> → <b>{[...shiftsOf(day).map(cap), opts.find((o) => o.v === to)?.label].join(' + ')}</b></div></>}
            <p className="text-xs text-slate-500">All your other days stay the same. It changes after the manager approves.</p>
          </div>
        )}
        <Field label="Reason"><textarea className="input" required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <button className="btn-primary" disabled={busy}>Send request</button>
      </form>
    </Modal>
  )
}
