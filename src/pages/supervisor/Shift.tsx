import { Fragment, useEffect, useState } from 'react'
import { realRecs } from '../../lib/coverage'
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Clock, LogIn, Plus, RefreshCw, Trash2, Users } from 'lucide-react'
import MyWeek from '../../components/MyWeek'
import { supabase } from '../../lib/supabase'
import { CHAT_TYPE_LABEL, type ChatType, chatTypeCounts, chatTypeLabel, coverageLabel, coverageTone, coveragePct, isCovered, reviewLabel, reviewTone } from '../../lib/coverage'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, ChatTypeChips, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Rating, Stat, Success, shiftBadge } from '../../lib/ui'
import { COVER_HOURS, addDays, checkinShift, coverLabel, currentShift, fmtDate, fmtTime, minutesSince } from '../../lib/time'

export default function SupervisorShift() {
  const { profile } = useAuth()
  const me = profile!
  const cur = currentShift()
  const [workDate, setWorkDate] = useState(cur.work_date)
  const [shift, setShift] = useState<'morning' | 'night'>(cur.shift)
  const team = useTeam()
  const people = byId(team.data)
  const [err, setErr] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [reviewFor, setReviewFor] = useState<string | null>(null)
  const [panel, setPanel] = useState<'hours' | 'split' | null>(null)
  const [showLog, setShowLog] = useState(false)
  const [openA, setOpenA] = useState<string | null>(null)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30000); return () => clearInterval(t) }, [])

  const { data, loading, reload } = useLoad(async (quiet) => {
    const check = (...rs: { error: any }[]) => { if (quiet && rs.some((x) => x.error)) throw new Error('refresh failed') }
    const mineQ = await supabase.from('supervisor_shifts').select('*').eq('supervisor_id', me.id).eq('work_date', workDate).eq('shift', shift).maybeSingle()
    check(mineQ); const ss = mineQ.data
    const [sched, att, reps, settings, asg, sups, lc] = await Promise.all([
      supabase.from('schedule_entries').select('user_id').eq('work_date', workDate).eq('shift', shift),
      supabase.from('attendance').select('*').eq('work_date', workDate).eq('shift', shift),
      supabase.from('assistant_daily_reports').select('*').eq('work_date', workDate).eq('shift', shift),
      supabase.from('app_settings').select('*').single(),
      supabase.from('shift_assignments').select('assistant_id, supervisor_id').eq('work_date', workDate).eq('shift', shift),
      supabase.from('supervisor_shifts').select('id, supervisor_id, final_submitted_at, cover_from, cover_to').eq('work_date', workDate).eq('shift', shift),
      supabase.from('live_counts').select('assistant_id, chats_resolved').eq('work_date', workDate).eq('shift', shift),
    ])
    check(sched, att, reps, settings, asg, sups, lc)
    let updates: any[] = [], records: any[] = [], spots: any[] = [], teamRecs: any[] = [], split: any[] | null = null
    const shiftIds = (sups.data ?? []).map((x: any) => x.id)
    if (shiftIds.length) { const tr = await supabase.from('supervision_records').select('assistant_id, supervisor_shift_id, chat_reviews(id)').in('supervisor_shift_id', shiftIds); check(tr); teamRecs = tr.data ?? [] }
    teamRecs = realRecs(teamRecs)
    if (ss?.cover_from && ss?.cover_to) { const sr = await supabase.rpc('split_resolved', { p_from: workDate, p_to: workDate }); check(sr); if (!sr.error) split = (sr.data ?? []).filter((x: any) => x.supervisor_shift_id === ss.id) }
    if (ss) {
      const [u, r, s] = await Promise.all([
        supabase.from('supervisor_updates').select('*').eq('supervisor_shift_id', ss.id).order('created_at', { ascending: false }),
        supabase.from('supervision_records').select('*, chat_reviews(*)').eq('supervisor_shift_id', ss.id).order('created_at', { ascending: false }),
        supabase.from('spot_checks').select('*').eq('supervisor_id', me.id).is('responded_at', null),
      ])
      check(u, r, s)
      updates = u.data ?? []; records = realRecs(r.data); spots = s.data ?? []
    }
    const onShift = Array.from(new Set([...(sched.data ?? []).map((x: any) => x.user_id), ...(att.data ?? []).map((x: any) => x.user_id)]))
    // A supervisor who already submitted the final report (time split: their hours ended) hands their assistants over.
    const finished = new Set((sups.data ?? []).filter((x: any) => x.final_submitted_at && x.supervisor_id !== me.id).map((x: any) => x.supervisor_id))
    const assigned: Record<string, string> = Object.fromEntries((asg.data ?? []).filter((x: any) => !finished.has(x.supervisor_id)).map((x: any) => [x.assistant_id, x.supervisor_id]))
    const otherSups = (sups.data ?? []).map((x: any) => x.supervisor_id).filter((id: string) => id !== me.id && !finished.has(id))
    const others = (sups.data ?? []).filter((x: any) => x.supervisor_id !== me.id)
    // Who took each assistant before any hand-over (to tell inherited assistants apart).
    const takenFirst: Record<string, string> = Object.fromEntries((asg.data ?? []).map((x: any) => [x.assistant_id, x.supervisor_id]))
    return { ss, onShift, assigned, takenFirst, finished: [...finished], otherSups, others, teamRecs, split, att: att.data ?? [], reps: reps.data ?? [], live: lc.data ?? [], updates, records, spots, settings: settings.data }
  }, [workDate, shift], true)

  async function run(fn: () => PromiseLike<{ error: any }>, msg: string) {
    setErr(null); setOk(null)
    const { error } = await fn()
    if (error?.code === '23505' || error?.code === '42501') { setErr('Another supervisor already took this assistant. The list is now up to date.'); reload() }
    else if (error) setErr(error.message); else { setOk(msg); reload() }
  }

  const header = (<>
    <PageHeader title="My Shift" subtitle="Check in, send updates during the shift, record every review, then submit the final report."
      actions={<>
        <button className="btn-secondary" title="Refresh" onClick={() => reload()}><RefreshCw size={16} /> Refresh</button>
        <select className="input !w-auto" value={workDate} onChange={(e) => setWorkDate(e.target.value)}>
          {[cur.work_date, addDays(cur.work_date, -1)].map((d) => <option key={d} value={d}>{fmtDate(d)}</option>)}
        </select>
        <select className="input !w-auto" value={shift} onChange={(e) => setShift(e.target.value as any)}><option value="morning">Morning</option><option value="night">Night</option></select>
      </>} />
    <MyWeek />
  </>)
  if (loading || !data || team.loading) return <>{header}<Loading /></>

  if (!data.ss) {
    // Check-in always counts for the current shift (same hours as the assistants), even if the page shows a shift that ended:
    // an ended shift opened by mistake would count as a second shift with all its chats and updates missed.
    const open = checkinShift()
    const name = (x: typeof open) => `${x.shift === 'night' ? 'Night' : 'Morning'} · ${fmtDate(x.work_date)}`
    const isOpen = open.work_date === workDate && open.shift === shift
    const checkIn = async () => {
      setErr(null); setOk(null)
      const now = checkinShift()   // the page may have stayed open since before the shift ended
      const { error } = await supabase.from('supervisor_shifts').insert({ supervisor_id: me.id, work_date: now.work_date, shift: now.shift })
      if (error && error.code !== '23505') { setErr(error.message); return }   // 23505: already checked in, just show that shift
      setOk(error ? `You are already checked in to ${name(now)}.` : `Checked in to ${name(now)}.`)
      if (now.work_date === workDate && now.shift === shift) reload()
      else { setWorkDate(now.work_date); setShift(now.shift) }
    }
    return (
      <>{header}<ErrorBox error={err} />
        <Card><div className="text-center py-8 space-y-4">
          <p className="text-slate-500">You haven't checked in for the {shift} shift on {fmtDate(workDate)}.</p>
          {!isOpen && <p className="text-sm text-slate-600">Check-in for this shift is closed. Your check-in will count for <b>{name(open)}</b>.</p>}
          <button className="btn-primary px-8 py-3" onClick={checkIn}><LogIn size={18} /> {isOpen ? 'Check in to start supervising' : `Check in to ${name(open)}`}</button>
        </div></Card></>
    )
  }

  const ss = data.ss
  const done = !!ss.final_submitted_at
  const interval = data.settings?.update_interval_minutes ?? 60
  const lastUpdate = data.updates[0]?.created_at ?? ss.check_in_at
  const sinceLast = minutesSince(lastUpdate)
  const overdue = !done && sinceLast > interval + (data.settings?.update_grace_minutes ?? 15)
  // Supervised = at least 75% of the assistant's resolved chats reviewed.
  // It counts the reviews of every supervisor on this shift (so a time split shares the work).
  const reviewedOf = (id: string) => data.teamRecs.filter((r: any) => r.assistant_id === id).reduce((t: number, r: any) => t + r.chat_reviews.length, 0)
  const resolvedOf = (id: string) => (data.reps.find((x: any) => x.assistant_id === id) ?? data.live.find((x: any) => x.assistant_id === id))?.chats_resolved
  // Only assistants (supervisors also have schedule entries now).
  const onShift: string[] = data.onShift.filter((id: string) => people[id]?.role === 'assistant')
  const supervised = new Set(onShift.filter((id: string) => isCovered(reviewedOf(id), resolvedOf(id))))
  const chatsReviewed = data.records.reduce((s: number, r: any) => s + r.chat_reviews.length, 0)
  // My assistants = the ones I took, plus anyone no supervisor has taken yet
  const mine = onShift.filter((id) => !data.assigned[id] || data.assigned[id] === me.id)
  // Assistants handed over to me because their supervisor already left (final report sent).
  const inheritedFrom = (id: string) => data.finished.includes(data.takenFirst[id]) ? data.takenFirst[id] : null
  // On a normal (not time-split) shift, my numbers count only my own assistants, not the ones handed over at the end.
  const own = data.split ? mine : mine.filter((id) => !inheritedFrom(id))
  const resolvedTotal: number = data.split
    ? mine.reduce((t: number, id: string) => t + (data.split!.find((x: any) => x.assistant_id === id)?.resolved ?? 0), 0)
    : own.reduce((t: number, id: string) => t + (resolvedOf(id) ?? 0), 0)
  const coverage = coveragePct(chatsReviewed, resolvedTotal)
  const notSupervised = mine.filter((id) => !supervised.has(id))

  return (
    <>
      {header}
      <ErrorBox error={err} />{ok && <Success>{ok}</Success>}
      {data.spots.map((s: any) => <SpotCheck key={s.id} spot={s} onDone={() => { setOk('Spot check answered.'); reload() }} />)}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        <Stat label="Checked in" value={fmtTime(ss.check_in_at)} hint={shiftBadge(shift)} />
        <Stat label="Updates sent" value={data.updates.length} hint={`Last ${sinceLast} min ago`} tone={overdue ? 'bad' : 'default'} />
        <Stat label="Coverage" hint="Chats reviewed ÷ resolved. Green from 85%, yellow from 75%" value={coverageLabel(coverage)} tone={coverageTone(coverage)} />
        {data.split
          ? <Stat label="Chats reviewed / resolved" value={`${chatsReviewed}/${resolvedTotal}`} hint={`reviewed by you / resolved in your hours (${coverLabel(ss)})`} />
          : <Stat label="Chats reviewed / resolved" value={`${chatsReviewed}/${resolvedTotal}`} hint={<>reviewed by you / resolved by your assistants{own.length < mine.length ? ' (handed-over assistants not counted)' : ''}<br />{chatTypeCounts(data.records.flatMap((r: any) => r.chat_reviews)).text}</>} />}
        <Stat label="Final report" value={done ? 'Submitted' : 'Pending'} tone={done ? 'good' : 'warn'} />
      </div>
      {overdue && <div className="rounded-lg bg-rose-50 text-rose-700 px-4 py-3 mb-6 flex items-center gap-2"><AlertTriangle size={18} /> Your periodic update is overdue. Send one now.</div>}

      <div className="flex flex-wrap gap-2 mb-6">
        <button className={`btn-secondary ${panel === 'hours' ? '!border-brand-500 !bg-brand-50 !text-brand-700' : ''}`} onClick={() => setPanel(panel === 'hours' ? null : 'hours')}>
          <Clock size={16} /> My hours <span className="text-xs font-normal text-slate-500">{coverLabel(ss)}</span></button>
        {onShift.length > 0 && <button className={`btn-secondary ${panel === 'split' ? '!border-brand-500 !bg-brand-50 !text-brand-700' : ''}`} onClick={() => setPanel(panel === 'split' ? null : 'split')}>
          <Users size={16} /> Split assistants <span className="text-xs font-normal text-slate-500">{onShift.filter((id) => data.assigned[id] === me.id).length} mine</span></button>}
      </div>
      {panel === 'hours' && <CoverHours ss={ss} shift={shift} others={data.others} people={people} done={done} onSaved={() => { setOk('Your hours were saved.'); reload() }} onError={setErr} />}
      {panel === 'split' && <SplitAssistants onShift={onShift} assigned={data.assigned} otherSups={data.otherSups} people={people} me={me.id} done={done}
        workDate={workDate} shift={shift} run={run} />}

      <div className="grid lg:grid-cols-2 gap-6">
        {!done && <UpdateForm onShift={mine} att={data.att} people={people} shiftId={ss.id} onDone={() => { setOk('Update sent.'); reload() }} interval={interval} sinceLast={sinceLast} />}

        <Card title="Coverage (my assistants)" actions={!done && <button className="btn-primary !py-1" onClick={() => setReviewFor('')}><Plus size={14} /> Add review</button>}>
          <p className="text-xs text-slate-500 -mt-1 mb-4">Review at least <b>75%</b> of each assistant's resolved chats. <b>Green</b> = 85–100%, <b>yellow</b> = 75–85%, <b>red</b> = under 75%. Reviews by the other supervisor on this shift count too. <b>Got it</b> = how many of your feedback reviews the assistant confirmed reading. Tap a name to see your feedback.</p>
          {!mine.length ? <Empty>{onShift.length ? 'All assistants on this shift were taken by other supervisors.' : 'No assistants scheduled or checked in for this shift yet.'}</Empty> : (
            <div className="overflow-x-auto -mx-5 -my-5"><table className="tbl"><thead><tr><th>Assistant</th><th>Reviewed / resolved</th><th title="Your feedback the assistant confirmed with Got it">Got it</th><th>Check-in</th><th>Report</th><th /></tr></thead>
              <tbody>{mine.map((id) => {
                const recs = data.records.filter((r: any) => r.assistant_id === id)
                const a = data.att.find((x: any) => x.user_id === id)
                const rep = data.reps.find((x: any) => x.assistant_id === id)
                const got = recs.filter((r: any) => r.acknowledged_at).length
                const isOpen = openA === id
                return <Fragment key={id}><tr className="cursor-pointer" onClick={() => setOpenA(isOpen ? null : id)}>
                  <td className="font-medium"><span className="inline-flex items-center gap-1">{isOpen ? <ChevronDown size={14} className="text-slate-400" /> : <ChevronRight size={14} className="text-slate-400" />}{people[id]?.full_name}</span>{inheritedFrom(id) ? <span className="ml-1 text-[10px] text-slate-400">(from {people[inheritedFrom(id)!]?.full_name?.split(' ')[0]})</span> : !data.assigned[id] && <span className="ml-1 text-[10px] text-slate-400">(not taken)</span>}</td>
                  <td>{(() => { const n = reviewedOf(id); void recs
                    return <Badge tone={reviewTone(n, resolvedOf(id))}>{reviewLabel(n, resolvedOf(id))}</Badge> })()}</td>
                  <td>{recs.length ? <Badge tone={got === recs.length ? 'green' : got ? 'amber' : 'red'}>{got}/{recs.length}</Badge> : <span className="text-slate-400">—</span>}</td>
                  <td>{a ? fmtTime(a.check_in_at) : <Badge tone="red">No</Badge>}</td>
                  <td>{rep ? `${rep.chats_resolved} resolved` : resolvedOf(id) != null ? `${resolvedOf(id)} so far` : '—'}</td>
                  <td>{!done && <button className="text-xs text-brand-700 underline" onClick={(e) => { e.stopPropagation(); setReviewFor(id) }}>Review</button>}</td>
                </tr>
                {isOpen && <tr><td colSpan={6} className="!bg-slate-50">
                  {!recs.length ? <p className="text-xs text-slate-400">You haven't sent feedback to this assistant on this shift yet.</p> : (
                    <ul className="space-y-2 text-sm">{recs.map((r: any) => (
                      <li key={r.id} className="rounded-lg border border-slate-200 bg-white p-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span>{fmtTime(r.created_at)}</span><span>· Student ID {r.chat_reviews.map((c: any) => c.chat_ref).join(', ') || '—'}</span>
                          {r.acknowledged_at ? <Badge tone="green">Got it ✓ {fmtTime(r.acknowledged_at)}</Badge> : <Badge tone="amber">Not seen yet</Badge>}
                        </div>
                        {r.notes ? <p className="mt-1 whitespace-pre-wrap">{r.notes}</p> : <p className="mt-1 text-xs text-slate-400">No written feedback (ratings only).</p>}
                        {r.issues && <p className="mt-1 text-rose-600 text-xs">Issue: {r.issues}</p>}
                        {r.chat_reviews.map((c: any) => <div key={c.id} className="text-xs text-slate-500 mt-1">{chatTypeLabel(c)}{c.accuracy != null || c.clarity != null || c.tone != null ? ` · accuracy ${c.accuracy ?? '—'}/5, clarity ${c.clarity ?? '—'}/5, tone ${c.tone ?? '—'}/5` : ''}{c.comment && ` · ${c.comment}`}</div>)}
                      </li>))}</ul>)}
                </td></tr>}
                </Fragment>
              })}</tbody></table></div>
          )}
        </Card>

        <Card title="Supervision log" className="lg:col-span-2" actions={<button className="btn-secondary !py-1" onClick={() => setShowLog(!showLog)}>
          {showLog ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {showLog ? 'Hide' : 'Show'} ({data.records.length + data.updates.length})</button>}>
          <div className="mb-3"><ChatTypeChips reviews={data.records.flatMap((r: any) => r.chat_reviews ?? [])} /></div>
          {!showLog ? <p className="text-xs text-slate-400">Your reviews and updates on this shift. Tap Show to see them.</p> : !data.records.length && !data.updates.length ? <Empty>Nothing recorded yet.</Empty> : (
            <ul className="space-y-2 text-sm">
              {[...data.records.map((r: any) => ({ ...r, kind: 'review' })), ...data.updates.map((u: any) => ({ ...u, kind: 'update' }))]
                .sort((a, b) => b.created_at.localeCompare(a.created_at)).map((x: any) => (
                  <li key={x.id} className="flex gap-3">
                    <span className="text-xs text-slate-400 w-12 shrink-0 pt-0.5">{fmtTime(x.created_at)}</span>
                    {x.kind === 'update' ? <span><Badge tone="blue">Update</Badge> {x.online_assistant_ids.length} online, {x.absent_assistant_ids.length} absent{x.open_chats != null && `, ${x.open_chats} open chats`}{x.problems && ` · ${x.problems}`}{x.needs_intervention && <> <Badge tone="red">Needs manager</Badge></>}</span>
                      : <span><Badge tone="purple">Review</Badge> <b>{people[x.assistant_id]?.full_name}</b> · Student ID {x.chat_reviews.map((c: any) => c.chat_ref).join(', ')}{x.notes && ` · ${x.notes}`}{x.acknowledged_at && <> <CheckCircle2 size={13} className="inline text-emerald-600" /></>}</span>}
                  </li>))}
            </ul>
          )}
        </Card>

        <FinalReport ss={ss} done={done} supervisedCount={supervised.size} chatsReviewed={chatsReviewed} notSupervised={notSupervised.map((id) => people[id]?.full_name)}
          onDone={() => { setOk('Final report submitted. Shift complete.'); reload() }} />
      </div>
      <ReviewModal open={reviewFor !== null} initial={reviewFor ?? ''} shiftId={ss.id} assistants={mine.length ? mine : (team.data ?? []).filter((p) => p.role === 'assistant' && p.active).map((p) => p.id)} people={people}
        onClose={() => setReviewFor(null)} onDone={() => { setReviewFor(null); setOk('Review saved and sent to the assistant.'); reload() }} />
    </>
  )
}

function CoverHours({ ss, shift, others, people, done, onSaved, onError }: any) {
  const base: string[] = COVER_HOURS[shift as 'morning' | 'night']
  const extra = [ss.cover_from, ss.cover_to].filter(Boolean).map((t: string) => t.slice(0, 5)).filter((t: string) => !base.includes(t))
  const ord = (t: string) => (shift === 'night' && Number(t.slice(0, 2)) < 12 ? 24 * 60 : 0) + Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  const hours: string[] = [...base, ...extra].sort((a, b) => ord(a) - ord(b))
  const [from, setFrom] = useState<string>((ss.cover_from ?? hours[0]).slice(0, 5))
  const [to, setTo] = useState<string>((ss.cover_to ?? hours[hours.length - 1]).slice(0, 5))
  const [busy, setBusy] = useState(false)
  async function save(f: string | null, t: string | null) {
    setBusy(true)
    const { error } = await supabase.from('supervisor_shifts').update({ cover_from: f, cover_to: t }).eq('id', ss.id)
    setBusy(false); if (error) onError(error.message); else onSaved()
  }
  const whole = f0(from) === hours[0] && f0(to) === hours[hours.length - 1]
  return (
    <Card className="mb-6" title={<span className="flex items-center gap-2"><Clock size={16} /> My hours <span className="text-xs font-normal text-slate-500">· {coverLabel(ss)}</span></span>}>
      <p className="text-xs text-slate-500 -mt-1 mb-3">Splitting the shift by time with another supervisor? Choose the hours you cover. Hourly updates are only expected in your hours, and when you submit your final report your assistants pass to the supervisor who is still on shift.</p>
      {others.length > 0 && <div className="text-xs text-slate-600 mb-3">Also on this shift: {others.map((o: any) => <span key={o.id} className="mr-3"><b>{people[o.supervisor_id]?.full_name}</b> ({coverLabel(o)}{o.final_submitted_at ? ', finished' : ''})</span>)}</div>}
      {done ? null : <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-slate-500">From<select className="input !py-1 mt-1" value={from} onChange={(e) => setFrom(e.target.value)}>{hours.slice(0, -1).map((h) => <option key={h}>{h}</option>)}</select></label>
        <label className="text-xs text-slate-500">To<select className="input !py-1 mt-1" value={to} onChange={(e) => setTo(e.target.value)}>{hours.slice(1).map((h) => <option key={h}>{h}</option>)}</select></label>
        <button className="btn-primary !py-1.5" disabled={busy || hours.indexOf(to) <= hours.indexOf(from)} onClick={() => whole ? save(null, null) : save(from, to)}>Save my hours</button>
        {(ss.cover_from || ss.cover_to) && <button className="btn-secondary !py-1.5" disabled={busy} onClick={() => { setFrom(hours[0]); setTo(hours[hours.length - 1]); save(null, null) }}>Whole shift</button>}
      </div>}
    </Card>
  )
}
const f0 = (t: string) => t.slice(0, 5)

function SplitAssistants({ onShift, assigned, otherSups, people, me, done, workDate, shift, run }: any) {
  if (!onShift.length) return null
  const free = onShift.filter((id: string) => !assigned[id])
  const myCount = onShift.filter((id: string) => assigned[id] === me).length
  const take = (ids: string[]) => run(() => supabase.from('shift_assignments').upsert(ids.map((assistant_id) => ({ work_date: workDate, shift, assistant_id, supervisor_id: me })), { onConflict: 'work_date,shift,assistant_id' }), ids.length > 1 ? `You took ${ids.length} assistants.` : 'Assistant added to your list.')
  const release = (id: string) => run(() => supabase.from('shift_assignments').delete().eq('work_date', workDate).eq('shift', shift).eq('assistant_id', id), 'Assistant released.')
  return (
    <Card className="mb-6" title={<span className="flex items-center gap-2"><Users size={16} /> Split assistants <span className="text-xs font-normal text-slate-500">· {myCount} mine · {free.length} not taken · {onShift.length - myCount - free.length} with other supervisors</span></span>}
      actions={<div className="flex gap-2">
        {!done && free.length > 0 && <button className="btn-secondary !py-1" onClick={() => take(free)}>Take all not taken ({free.length})</button>}</div>}>
      {<>
        <p className="text-xs text-slate-500 mb-3">
          {otherSups.length ? <>Also on this shift: <b>{otherSups.map((id: string) => people[id]?.full_name).join(', ')}</b>. </> : 'No other supervisor has checked in to this shift yet. '}
          Take the assistants you will supervise. Each assistant can belong to one supervisor; the ones nobody takes stay with everyone.
        </p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {onShift.map((id: string) => {
            const owner = assigned[id]
            return <div key={id} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${owner === me ? 'border-emerald-300 bg-emerald-50' : owner ? 'border-slate-200 bg-slate-50 text-slate-500' : 'border-slate-200'}`}>
              <span className="font-medium truncate">{people[id]?.full_name}</span>
              {owner === me ? <span className="flex items-center gap-2 shrink-0"><Badge tone="green">Mine</Badge>{!done && <button className="text-xs text-rose-600 hover:underline" onClick={() => release(id)}>Release</button>}</span>
                : owner ? <span className="text-xs shrink-0">with {people[owner]?.full_name?.split(' ')[0]}</span>
                : !done && <button className="btn-primary !py-0.5 !px-2 text-xs shrink-0" onClick={() => take([id])}>Take</button>}
            </div>
          })}
        </div>
      </>}
    </Card>
  )
}

function UpdateForm({ onShift, att, people, shiftId, onDone, interval, sinceLast }: any) {
  const [online, setOnline] = useState<Record<string, boolean>>({})
  const [openChats, setOpenChats] = useState('')
  const [problems, setProblems] = useState('')
  const [needs, setNeeds] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { setOnline(Object.fromEntries(onShift.map((id: string) => [id, att.some((a: any) => a.user_id === id && !a.check_out_at)]))) }, [onShift.join(','), att.length])
  return (
    <Card title={<span className="flex items-center gap-2"><Clock size={16} /> Periodic update</span>} actions={<span className={`text-xs ${sinceLast > interval ? 'text-rose-600 font-semibold' : 'text-slate-400'}`}>due every {interval} min</span>}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        const ids = Object.keys(online)
        const { error } = await supabase.from('supervisor_updates').insert({
          supervisor_shift_id: shiftId, online_assistant_ids: ids.filter((i) => online[i]), absent_assistant_ids: ids.filter((i) => !online[i]),
          open_chats: openChats ? Number(openChats) : null, problems: problems || null, needs_intervention: needs,
        })
        if (error) setErr(error.message); else { setProblems(''); setNeeds(false); setOpenChats(''); onDone() }
      }}>
        <div><span className="label">Who is active right now? (tap to toggle)</span>
          <div className="flex flex-wrap gap-2">{onShift.map((id: string) => (
            <button type="button" key={id} onClick={() => setOnline({ ...online, [id]: !online[id] })}
              className={`rounded-full px-3 py-1 text-xs font-medium border ${online[id] ? 'bg-emerald-50 border-emerald-300 text-emerald-700' : 'bg-rose-50 border-rose-200 text-rose-600 line-through'}`}>{people[id]?.full_name}</button>
          ))}{!onShift.length && <span className="text-sm text-slate-400">No one on shift yet.</span>}</div></div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Open chats now"><input className="input" type="number" min={0} value={openChats} onChange={(e) => setOpenChats(e.target.value)} /></Field>
          <label className="flex items-center gap-2 text-sm mt-6"><input type="checkbox" checked={needs} onChange={(e) => setNeeds(e.target.checked)} /> I need the manager</label>
        </div>
        <Field label="Problems (optional)"><input className="input" value={problems} onChange={(e) => setProblems(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <button className="btn-primary w-full">Send update</button>
      </form>
    </Card>
  )
}

type ChatRow = { chat_ref: string; chat_type: ChatType | null; exam_corrected: boolean | null; resolved: boolean | null; accuracy: number | null; clarity: number | null; tone: number | null; comment: string }
const blank = (): ChatRow => ({ chat_ref: '', chat_type: null, exam_corrected: null, resolved: null, accuracy: null, clarity: null, tone: null, comment: '' })

function ReviewModal({ open, initial, shiftId, assistants, people, onClose, onDone }: any) {
  const [assistant, setAssistant] = useState('')
  const [chats, setChats] = useState<ChatRow[]>([blank()])
  const [notes, setNotes] = useState('')
  const [issues, setIssues] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setBusy(false); setAssistant(initial); setChats([blank()]); setNotes(''); setIssues(''); setErr(null) } }, [open, initial])
  const upd = (i: number, k: keyof ChatRow, v: any) => setChats(chats.map((c, j) => (j === i ? { ...c, [k]: v } : c)))
  return (
    <Modal open={open} onClose={onClose} title="Record a supervision review">
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault(); setErr(null)
        if (chats.some((c) => !c.chat_ref.trim())) return setErr('Every reviewed chat needs the Student ID.')
        if (chats.some((c) => c.chat_type == null)) return setErr('Choose the type (Academic question / Exam correction / Other) for every chat.')
        const noExam = chats.findIndex((c) => c.chat_type === 'exam' && c.exam_corrected == null)
        if (noExam >= 0) return setErr(`Chat ${noExam + 1} is an exam correction: choose Corrected or Not corrected.`)
        const missing = chats.findIndex((c) => c.chat_type === 'academic' && (c.accuracy == null || c.clarity == null || c.tone == null))
        if (missing >= 0) return setErr(`Chat ${missing + 1} is an academic question: rate Scientific accuracy, Clarity and Tone.`)
        if (busy) return
        setBusy(true)
        try {
        // Already saved? (e.g. the app was slow and Save was pressed again)
        const refs = chats.map((c) => c.chat_ref.trim())
        const { data: prev } = await supabase.from('supervision_records').select('created_at, chat_reviews(chat_ref)').eq('supervisor_shift_id', shiftId).eq('assistant_id', assistant)
        const dup = (prev ?? []).flatMap((r: any) => r.chat_reviews.map((c: any) => ({ ref: String(c.chat_ref).trim(), at: r.created_at }))).find((x: any) => refs.includes(x.ref))
        if (dup && !window.confirm(`Student ID ${dup.ref} was already reviewed for ${people[assistant]?.full_name} at ${fmtTime(dup.at)} on this shift.\n\nIf the app was slow, it was probably saved already. Save it again anyway?`)) { onClose(); return }
        const { data: rec, error } = await supabase.from('supervision_records').insert({ supervisor_shift_id: shiftId, assistant_id: assistant, notes: notes || null, issues: issues || null }).select().single()
        if (error) return setErr(error.message)
        const { error: e2 } = await supabase.from('chat_reviews').insert(chats.map((c) => ({ ...c, is_academic: c.chat_type === 'academic', ...(c.chat_type === 'exam' ? { accuracy: null, clarity: null, tone: null } : { exam_corrected: null }), record_id: rec.id, comment: c.comment || null })))
        if (e2) { await supabase.from('supervision_records').delete().eq('id', rec.id); return setErr(e2.message) }
        onDone()
        } finally { setBusy(false) }
      }}>
        <Field label="Assistant"><select className="input" required value={assistant} onChange={(e) => setAssistant(e.target.value)}><option value="" />{assistants.map((id: string) => <option key={id} value={id}>{people[id]?.full_name}</option>)}</select></Field>
        {chats.map((c, i) => (
          <div key={i} className="rounded-lg border border-slate-200 p-3 space-y-3">
            <div className="flex gap-2 items-end">
              <Field label={`Chat ${i + 1} · Student ID *`}><input className="input" value={c.chat_ref} onChange={(e) => upd(i, 'chat_ref', e.target.value)} /></Field>
              <select className="input !w-32" value={c.resolved == null ? '' : String(c.resolved)} onChange={(e) => upd(i, 'resolved', e.target.value === '' ? null : e.target.value === 'true')}><option value="">Resolved?</option><option value="true">Resolved</option><option value="false">Not resolved</option></select>
              {chats.length > 1 && <button type="button" className="text-slate-400 hover:text-rose-600 pb-2" onClick={() => setChats(chats.filter((_, j) => j !== i))}><Trash2 size={16} /></button>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="label !mb-0 mr-1">Type *</span>
              {(['academic', 'exam', 'other'] as ChatType[]).map((v) => (
                <button key={v} type="button" onClick={() => upd(i, 'chat_type', v)}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${c.chat_type === v ? (v === 'academic' ? 'bg-emerald-600 border-emerald-600 text-white' : v === 'exam' ? 'bg-sky-600 border-sky-600 text-white' : 'bg-slate-700 border-slate-700 text-white') : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}>{CHAT_TYPE_LABEL[v]}</button>
              ))}
            </div>
            {c.chat_type && <div className={`text-xs ${c.chat_type === 'academic' ? 'text-emerald-700' : 'text-slate-500'}`}>{c.chat_type === 'academic' ? 'Academic question: ratings are required.' : c.chat_type === 'exam' ? 'Exam correction: no ratings needed.' : 'Other: ratings are optional.'}</div>}
            {c.chat_type === 'exam' && <div className="flex flex-wrap items-center gap-2">
              <span className="label !mb-0 mr-1">Exam *</span>
              {[true, false].map((v) => (
                <button key={String(v)} type="button" onClick={() => upd(i, 'exam_corrected', v)}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${c.exam_corrected === v ? (v ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-rose-600 border-rose-600 text-white') : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}>{v ? 'Corrected' : 'Not corrected'}</button>
              ))}
            </div>}
            {c.chat_type !== 'exam' && <div className="flex flex-wrap gap-4">
              <Rating label={`Scientific accuracy${c.chat_type === 'academic' ? ' *' : ''}`} value={c.accuracy} onChange={(v) => upd(i, 'accuracy', v)} />
              <Rating label={`Clarity${c.chat_type === 'academic' ? ' *' : ''}`} value={c.clarity} onChange={(v) => upd(i, 'clarity', v)} />
              <Rating label={`Tone${c.chat_type === 'academic' ? ' *' : ''}`} value={c.tone} onChange={(v) => upd(i, 'tone', v)} />
            </div>}
            <input className="input" placeholder="Comment on this chat (optional)" value={c.comment} onChange={(e) => upd(i, 'comment', e.target.value)} />
          </div>
        ))}
        <button type="button" className="btn-secondary" onClick={() => setChats([...chats, blank()])}><Plus size={14} /> Another chat</button>
        <Field label="Feedback to the assistant"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Field label="Issues detected (optional)"><input className="input" value={issues} onChange={(e) => setIssues(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Saving…" : "Save review"}</button>
      </form>
    </Modal>
  )
}

function SpotCheck({ spot, onDone }: { spot: any; onDone: () => void }) {
  const [answer, setAnswer] = useState('')
  const left = Math.round((new Date(spot.due_at).getTime() - Date.now()) / 60000)
  return (
    <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 mb-6">
      <div className="font-semibold text-amber-800 flex items-center gap-2"><AlertTriangle size={18} /> Spot check from the manager · {left > 0 ? `${left} min left` : 'overdue'}</div>
      <p className="text-sm my-2">{spot.question}</p>
      <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); await supabase.from('spot_checks').update({ response: answer, responded_at: new Date().toISOString() }).eq('id', spot.id); onDone() }}>
        <input className="input" required value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer" />
        <button className="btn-primary">Send</button>
      </form>
    </div>
  )
}

function FinalReport({ ss, done, supervisedCount, chatsReviewed, notSupervised, onDone }: any) {
  const [v, setV] = useState({ issues_detected: ss.issues_detected ?? '', actions_taken: ss.actions_taken ?? '', observations: ss.observations ?? '' })
  const [err, setErr] = useState<string | null>(null)
  return (
    <Card title="Final shift report" className="lg:col-span-2" actions={done && <Badge tone="green">Submitted {fmtTime(ss.final_submitted_at)}</Badge>}>
      <div className="text-sm text-slate-600 mb-3">Summary: <b>{supervisedCount}</b> assistants supervised · <b>{chatsReviewed}</b> chats reviewed.</div>
      {notSupervised.length > 0 && !done && <div className="rounded-lg bg-amber-50 text-amber-800 text-sm px-3 py-2 mb-3">Not supervised yet: {notSupervised.join(', ')}</div>}
      <form className="grid lg:grid-cols-3 gap-3" onSubmit={async (e) => {
        e.preventDefault()
        const { error } = await supabase.from('supervisor_shifts').update({ ...v, final_submitted_at: new Date().toISOString() }).eq('id', ss.id)
        if (error) setErr(error.message); else onDone()
      }}>
        <Field label="Issues detected"><textarea className="input" disabled={done} value={v.issues_detected} onChange={(e) => setV({ ...v, issues_detected: e.target.value })} /></Field>
        <Field label="Actions taken"><textarea className="input" disabled={done} value={v.actions_taken} onChange={(e) => setV({ ...v, actions_taken: e.target.value })} /></Field>
        <Field label="General observations"><textarea className="input" disabled={done} value={v.observations} onChange={(e) => setV({ ...v, observations: e.target.value })} /></Field>
        <ErrorBox error={err} />
        {!done && <div className="lg:col-span-3 flex justify-end"><button className="btn-primary">Submit final report & end shift</button></div>}
      </form>
    </Card>
  )
}
