import { useEffect, useRef, useState } from 'react'
import { realRecs } from '../../lib/coverage'
import { Link } from 'react-router-dom'
import { CheckCircle2, LogIn, LogOut, Minus, Plus } from 'lucide-react'
import MyWeek from '../../components/MyWeek'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { Badge, Card, ErrorBox, Field, Loading, PageHeader, Stat, Success, shiftBadge } from '../../lib/ui'
import { addDays, checkinShift, currentShift, fmtDate, fmtDateTime, fmtTime, monthStart, todayCairo, weekStart } from '../../lib/time'

export default function AssistantToday() {
  const { profile } = useAuth()
  const me = profile!
  const cur = currentShift()
  const [workDate, setWorkDate] = useState(checkinShift().work_date)
  const [shift, setShift] = useState<'morning' | 'night'>(checkinShift().shift)
  const [err, setErr] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  const { data, loading, reload } = useLoad(async () => {
    const today = todayCairo()
    const [att, rep, sched, recs, lesson, month] = await Promise.all([
      supabase.from('attendance').select('*').eq('user_id', me.id).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('assistant_daily_reports').select('*').eq('assistant_id', me.id).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('schedule_entries').select('*').eq('user_id', me.id).gte('work_date', addDays(today, -1)).lte('work_date', addDays(today, 1)),
      supabase.from('supervision_records').select('*, chat_reviews(*), supervisor_shifts(supervisor_id, profiles:supervisor_id(full_name))').eq('assistant_id', me.id).is('acknowledged_at', null).order('created_at', { ascending: false }),
      supabase.from('lessons').select('*, lesson_views(user_id)').order('released_on', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('assistant_daily_reports').select('work_date, chats_resolved').eq('assistant_id', me.id).gte('work_date', monthStart(today)),
    ])
    // My discussion for this lesson (planned by my discussion supervisor).
    const disc = lesson.data && me.discussion_supervisor_id ? (await supabase.from('discussion_sessions').select('*, discussion_attendance(assistant_id, attended), profiles:supervisor_id(full_name)')
      .eq('lesson_id', lesson.data.id).eq('supervisor_id', me.discussion_supervisor_id).order('held_at')).data ?? [] : []
    return { att: att.data, rep: rep.data, sched: sched.data ?? [], recs: realRecs(recs.data), lesson: lesson.data, month: month.data ?? [], disc }
  }, [workDate, shift])


  // Re-render every minute so the check-in box follows the clock (e.g. Morning closes at 6 PM).
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 60000); return () => clearInterval(t) }, [])

  async function run(fn: () => PromiseLike<{ error: any }>, msg: string) {
    setErr(null); setOk(null)
    const { error } = await fn()
    if (error) setErr(error.message.includes('duplicate') ? 'Already recorded for this shift.' : error.message)
    else { setOk(msg); reload() }
  }

  if (loading || !data) return <Loading />
  const ws = weekStart(todayCairo())
  const weekRes = data.month.filter((r: any) => r.work_date >= ws).reduce((s: number, r: any) => s + r.chats_resolved, 0)
  const monthRes = data.month.reduce((s: number, r: any) => s + r.chats_resolved, 0)
  const todays = data.sched.find((s: any) => s.work_date === todayCairo() && s.shift !== 'off')
  const watched = data.lesson?.lesson_views?.some((v: any) => v.user_id === me.id)

  return (
    <>
      <PageHeader title={`Hi ${me.full_name.split(' ')[0]} 👋`} subtitle={<>Today's schedule: {todays ? shiftBadge(todays.shift) : <Link to="/my-schedule" className="text-brand-700 underline">not set, choose your schedule</Link>}</>} />
      <MyWeek />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Stat label="Resolved this week" value={weekRes} />
        <Stat label="Resolved this month" value={monthRes} />
        <Stat label="Days reported this month" value={new Set(data.month.map((r: any) => r.work_date)).size} />
        <Stat label="Daily target" value={me.daily_resolved_target ?? '—'} hint="resolved chats / day" />
      </div>
      <ErrorBox error={err} />{ok && <Success>{ok}</Success>}

      <div className="grid lg:grid-cols-2 gap-6">
        <Card title="Shift" actions={
          <div className="flex gap-2">
            <select className="input !py-1 !w-auto" value={workDate} onChange={(e) => setWorkDate(e.target.value)}>
              {[cur.work_date, addDays(cur.work_date, -1)].map((d) => <option key={d} value={d}>{fmtDate(d)}</option>)}
            </select>
            <select className="input !py-1 !w-auto" value={shift} onChange={(e) => setShift(e.target.value as any)}>
              <option value="morning">Morning</option><option value="night">Night</option>
            </select>
          </div>}>
          {!data.att ? (
            (() => {
              // Check-in always counts for the shift that is on now / starting next, even if the page shows one that ended.
              const open = checkinShift()
              const name = (x: typeof open) => `${x.shift === 'night' ? 'Night' : 'Morning'} · ${fmtDate(x.work_date)}`
              const isOpen = open.work_date === workDate && open.shift === shift
              const checkIn = async () => {
                setErr(null); setOk(null)
                const now = checkinShift()
                const { error } = await supabase.from('attendance').insert({ user_id: me.id, work_date: now.work_date, shift: now.shift })
                if (error && error.code !== '23505') { setErr(error.message); return }   // 23505: already checked in, just show that shift
                setOk(error ? `You are already checked in to ${name(now)}.` : `Checked in to ${name(now)}. Have a great shift!`)
                if (now.work_date === workDate && now.shift === shift) reload()
                else { setWorkDate(now.work_date); setShift(now.shift) }
              }
              return (<>
                {!isOpen && <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 mb-3 text-sm text-slate-600">Check-in for this shift is closed. Your check-in will count for <b>{name(open)}</b>.</div>}
                <button className="btn-primary w-full py-3" onClick={checkIn}><LogIn size={18} /> {isOpen ? 'Check in now' : `Check in to ${name(open)}`}</button>
              </>)
            })()
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-emerald-700"><CheckCircle2 size={18} /> Checked in at <b>{fmtTime(data.att.check_in_at)}</b></span>
                {!data.rep && <button className="text-xs text-rose-600 underline" onClick={() => run(() => supabase.from('attendance').delete().eq('id', data.att.id), 'Check-in removed.')}>Undo check-in</button>}</div>
              {data.att.check_out_at ? <div className="text-slate-500 text-sm">Checked out at {fmtTime(data.att.check_out_at)}</div> : (
                <button className="btn-secondary w-full" disabled={!data.rep}
                  onClick={() => run(() => supabase.from('attendance').update({ check_out_at: new Date().toISOString() }).eq('id', data.att.id), 'Checked out.')}>
                  <LogOut size={18} /> Check out {!data.rep && '(submit your daily report first)'}
                </button>
              )}
            </div>
          )}
        </Card>

        <Card title="Resolved chats" actions={data.rep && <Badge tone="green">Submitted {fmtTime(data.rep.submitted_at)}</Badge>}>
          {!data.att && !data.rep ? (
            <p className="text-sm text-slate-500 text-center py-8">Check in first. Then you can start counting your resolved chats here.</p>
          ) : (
          <ResolvedReport key={`${workDate}-${shift}`} userId={me.id} workDate={workDate} shift={shift} rep={data.rep} target={me.daily_resolved_target}
            onSubmitted={() => { setOk('Report submitted. You can still use + and − if you resolve more chats.'); reload() }}
            onDeleted={() => { setOk('Report deleted. You can count again and submit a new one.'); reload() }} onError={setErr} />
          )}
        </Card>

        <Card title="Feedback from your supervisor" actions={data.recs.length > 0 && <Badge tone="red">{data.recs.length} new</Badge>}>
          {!data.recs.length ? <p className="text-sm text-slate-400">No new feedback.</p> : (
            <ul className="space-y-3">
              {data.recs.map((r: any) => (
                <li key={r.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                  <div className="text-xs text-slate-400 mb-1">{r.supervisor_shifts?.profiles?.full_name} · {fmtTime(r.created_at)} · {r.chat_reviews.length} chat(s) reviewed</div>
                  {r.notes && <p>{r.notes}</p>}
                  {r.issues && <p className="text-rose-600 mt-1">Issue: {r.issues}</p>}
                  {r.chat_reviews.map((c: any) => <div key={c.id} className="text-xs text-slate-500 mt-1">Student ID {c.chat_ref}: accuracy {c.accuracy ?? '—'}/5, clarity {c.clarity ?? '—'}/5, tone {c.tone ?? '—'}/5 {c.comment && `· ${c.comment}`}</div>)}
                  <button className="btn-secondary mt-2 !py-1" onClick={() => run(() => supabase.from('supervision_records').update({ acknowledged_at: new Date().toISOString() }).eq('id', r.id), 'Feedback acknowledged.')}>Got it ✓</button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="This week's lesson">
          {!data.lesson ? <p className="text-sm text-slate-400">No lesson posted yet.</p> : (
            <div className="space-y-3 text-sm">
              <div className="font-semibold">{data.lesson.title}</div>
              <div className="text-slate-500">Released {fmtDate(data.lesson.released_on)}</div>
              {data.lesson.watch_deadline && <div className={`rounded-lg px-3 py-2 font-semibold ${watched ? 'bg-emerald-50 text-emerald-700' : data.lesson.watch_deadline < todayCairo() ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800'}`}>Deadline: watch it by {fmtDate(data.lesson.watch_deadline)}</div>}
              {data.lesson.description && <p dir="auto" className="whitespace-pre-wrap text-slate-700 rounded-lg bg-slate-50 border border-slate-100 p-3">{data.lesson.description}</p>}
              {data.lesson.link && <a className="text-brand-700 underline" href={data.lesson.link} target="_blank">Open lesson</a>}
              {watched ? <div className="text-emerald-700 flex items-center gap-2"><CheckCircle2 size={16} /> You marked it as watched</div> :
                <button className="btn-primary" onClick={() => run(() => supabase.from('lesson_views').insert({ lesson_id: data.lesson.id, user_id: me.id }), 'Marked as watched.')}>I watched it</button>}
              <div className="border-t border-slate-100 pt-3">
                <div className="label">Discussion</div>
                {!data.disc.length ? <p className="text-slate-400">Your supervisor hasn't set the discussion time yet.</p> : data.disc.map((d: any) => {
                  const mine = d.discussion_attendance.find((a: any) => a.assistant_id === me.id)
                  return <div key={d.id} className={`rounded-lg border p-3 mb-2 ${d.status === 'done' ? 'border-emerald-200 bg-emerald-50/50' : 'border-blue-200 bg-blue-50'}`}>
                    <div className="font-semibold">{fmtDateTime(d.held_at)} <span className="font-normal text-slate-600">with {d.profiles?.full_name}</span></div>
                    {d.status === 'done' ? <div className="text-xs mt-1">{mine ? (mine.attended ? <Badge tone="green">You attended</Badge> : <Badge tone="red">You were absent</Badge>) : <Badge>Done</Badge>}</div>
                      : <>{d.notes && <div className="text-xs text-slate-600 mt-1">{d.notes}</div>}{d.meeting_link && <a href={d.meeting_link} target="_blank" className="text-brand-700 underline text-xs">Join the discussion</a>}</>}
                  </div>
                })}
              </div>
            </div>
          )}
        </Card>
      </div>
    </>
  )
}

export function Counter({ value, onChange, big = false }: { value: number; onChange: (v: number) => void; big?: boolean }) {
  const sz = big ? 'h-16 w-16' : 'h-10 w-10'
  return (
    <div className="flex items-center justify-center gap-4 select-none">
      <button type="button" aria-label="Minus one" className={`${sz} rounded-full border-2 border-slate-300 text-slate-600 flex items-center justify-center hover:bg-slate-50 disabled:opacity-40`}
        disabled={value <= 0} onClick={() => onChange(Math.max(0, value - 1))}><Minus size={big ? 28 : 18} /></button>
      <div className={`${big ? 'text-6xl w-28' : 'text-3xl w-16'} font-bold text-center tabular-nums text-emerald-600`}>{value}</div>
      <button type="button" aria-label="Plus one" className={`${sz} rounded-full bg-emerald-600 text-white flex items-center justify-center hover:bg-emerald-700 shadow`}
        onClick={() => onChange(value + 1)}><Plus size={big ? 28 : 18} /></button>
    </div>
  )
}

function ResolvedReport({ userId, workDate, shift, rep, target, onSubmitted, onDeleted, onError }: {
  userId: string; workDate: string; shift: string; rep: any; target: number | null; onSubmitted: () => void; onDeleted: () => void; onError: (e: string | null) => void
}) {
  const key = `nova-resolved-${userId}-${workDate}-${shift}`
  const [count, setCount] = useState<number>(() => rep ? rep.chats_resolved : Number(localStorage.getItem(key) ?? 0))
  const [notes, setNotes] = useState<string>(rep?.notes ?? '')
  const [savedNotes, setSavedNotes] = useState<string>(rep?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  // Before submitting, keep the running count on this device so it survives a refresh.
  useEffect(() => { if (!rep) localStorage.setItem(key, String(count)) }, [count, rep, key])
  // Also share the running count (before submitting) so the manager and supervisors can see it live.
  const liveTimer = useRef<number | undefined>(undefined)
  const firstRun = useRef(true)
  useEffect(() => {
    if (rep) return
    if (firstRun.current) { firstRun.current = false; if (count === 0) return }
    window.clearTimeout(liveTimer.current)
    liveTimer.current = window.setTimeout(() => {
      supabase.from('live_counts').upsert({ assistant_id: userId, work_date: workDate, shift, chats_resolved: count, updated_at: new Date().toISOString() }).then(() => {})
    }, 800)
    return () => window.clearTimeout(liveTimer.current)
  }, [count, rep, userId, workDate, shift])

  // After submitting, + / − are saved as steps (+1 / −1) on the server, not as a whole number,
  // so a phone or tab left open with an old number can't overwrite the real count.
  const pending = useRef(0)
  async function flush() {
    const d = pending.current
    if (!rep || !d) return
    if (d <= -5 && !window.confirm(`You are removing ${-d} chats from your report. Are you sure?`)) { pending.current = 0; return resync() }
    pending.current = 0
    setSaving(true)
    const { data: n, error } = await supabase.rpc('bump_report', { p_id: rep.id, p_delta: d })
    setSaving(false); onError(error ? error.message : null)
    if (!error && typeof n === 'number' && pending.current === 0) setCount(n)
  }
  async function resync() {
    if (!rep) return
    const { data: r } = await supabase.from('assistant_daily_reports').select('chats_resolved').eq('id', rep.id).maybeSingle()
    if (r && pending.current === 0) setCount(r.chats_resolved)
  }
  // Coming back to the page (other tab, phone unlocked): show the saved number, not an old one.
  useEffect(() => {
    if (!rep) return
    const onVis = () => { if (document.visibilityState === 'visible') resync() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rep?.id])

  function change(v: number) {
    const d = v - count
    setCount(v)
    if (!rep) return
    pending.current += d
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 600)
  }

  async function submit() {
    onError(null)
    const { error } = await supabase.from('assistant_daily_reports').insert({ assistant_id: userId, work_date: workDate, shift, chats_resolved: count, notes: notes || null })
    if (error) return onError(error.message.includes('duplicate') ? 'Already submitted for this shift.' : error.message)
    localStorage.removeItem(key); onSubmitted()
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500 text-center">Press <b>+</b> every time you resolve a chat.{target ? ` Daily target: ${target}.` : ''}</p>
      <Counter big value={count} onChange={change} />
      <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs px-3 py-2 text-center">
        <b>Note:</b> only count chats you actually <b>replied to</b>. If you resolved an <b>empty chat</b> or a chat you <b>didn't reply to</b>, don't add it.
      </div>
      {rep ? (
        <>
          <p className="text-xs text-center text-slate-400">{saving ? 'Saving…' : 'Saved automatically'}{rep.edited_at && ` · last change ${fmtTime(rep.edited_at)}`}</p>
          <div className="flex gap-2">
            <input className="input" placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
            {notes !== savedNotes && <button className="btn-secondary" onClick={async () => {
              const { error } = await supabase.from('assistant_daily_reports').update({ notes: notes || null }).eq('id', rep.id)
              onError(error ? error.message : null); if (!error) setSavedNotes(notes)
            }}>Save note</button>}
          </div>
          <button className="text-xs text-rose-600 hover:underline w-full text-center" onClick={async () => {
            if (!window.confirm('Delete this report? The number of resolved chats will be removed.')) return
            window.clearTimeout(timer.current); pending.current = 0
            const { error } = await supabase.from('assistant_daily_reports').delete().eq('id', rep.id)
            if (error) return onError(error.message)
            setCount(0); setNotes(''); setSavedNotes(''); localStorage.removeItem(key); onDeleted()
          }}>Delete report</button>
        </>
      ) : (
        <>
          <input className="input" placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <button className="btn-primary w-full py-3" onClick={submit}>Submit report</button>
          <p className="text-xs text-center text-slate-400">After you submit, you can still press + or − to fix the number.</p>
        </>
      )}
    </div>
  )
}
