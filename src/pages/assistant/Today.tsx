import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, LogIn, LogOut } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { Badge, Card, ErrorBox, Field, Loading, PageHeader, Stat, Success, shiftBadge } from '../../lib/ui'
import { addDays, currentShift, fmtDate, fmtTime, monthStart, todayCairo, weekStart } from '../../lib/time'

export default function AssistantToday() {
  const { profile } = useAuth()
  const me = profile!
  const cur = currentShift()
  const [workDate, setWorkDate] = useState(cur.work_date)
  const [shift, setShift] = useState<'morning' | 'night'>(cur.shift)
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
      supabase.from('assistant_daily_reports').select('work_date, chats_handled, chats_resolved').eq('assistant_id', me.id).gte('work_date', monthStart(today)),
    ])
    return { att: att.data, rep: rep.data, sched: sched.data ?? [], recs: recs.data ?? [], lesson: lesson.data, month: month.data ?? [] }
  }, [workDate, shift])

  const [handled, setHandled] = useState('')
  const [resolved, setResolved] = useState('')
  const [notes, setNotes] = useState('')
  const [editing, setEditing] = useState(false)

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
            <button className="btn-primary w-full py-3" onClick={() => run(() => supabase.from('attendance').insert({ user_id: me.id, work_date: workDate, shift }), 'Checked in. Have a great shift!')}>
              <LogIn size={18} /> Check in now
            </button>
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

        <Card title="End-of-shift report">
          {data.rep && !editing ? (
            <div className="space-y-2 text-sm">
              <div className="flex gap-6"><div><div className="label">Handled</div><div className="text-2xl font-bold">{data.rep.chats_handled}</div></div>
                <div><div className="label">Resolved</div><div className="text-2xl font-bold text-emerald-600">{data.rep.chats_resolved}</div></div></div>
              {data.rep.notes && <p className="text-slate-600">{data.rep.notes}</p>}
              <p className="text-xs text-slate-400">Submitted {fmtTime(data.rep.submitted_at)}{data.rep.edited_at && ` · edited ${fmtTime(data.rep.edited_at)}`}.</p>
              <button className="btn-secondary !py-1" onClick={() => { setHandled(String(data.rep.chats_handled)); setResolved(String(data.rep.chats_resolved)); setNotes(data.rep.notes ?? ''); setEditing(true) }}>Edit report</button>
            </div>
          ) : (
            <form className="space-y-3" onSubmit={(e) => {
              e.preventDefault()
              if (Number(resolved) > Number(handled)) { setErr('Resolved cannot be more than handled.'); return }
              if (data.rep) run(() => supabase.from('assistant_daily_reports').update({ chats_handled: Number(handled), chats_resolved: Number(resolved), notes: notes || null }).eq('id', data.rep.id), 'Report updated.').then(() => setEditing(false))
              else run(() => supabase.from('assistant_daily_reports').insert({ assistant_id: me.id, work_date: workDate, shift, chats_handled: Number(handled), chats_resolved: Number(resolved), notes: notes || null }), 'Report submitted. Thank you!')
            }}>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Chats handled"><input className="input" type="number" min={0} required value={handled} onChange={(e) => setHandled(e.target.value)} /></Field>
                <Field label="Chats resolved *"><input className="input" type="number" min={0} required value={resolved} onChange={(e) => setResolved(e.target.value)} /></Field>
              </div>
              <Field label="Notes (optional)"><textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
              <p className="text-xs text-slate-400">Take the numbers from the Support Chat Dashboard. You can edit later if you made a mistake.</p>
              <div className="flex gap-2">{editing && <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>Cancel</button>}
              <button className="btn-primary flex-1">{editing ? 'Save changes' : 'Submit report'}</button></div>
            </form>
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
                  {r.chat_reviews.map((c: any) => <div key={c.id} className="text-xs text-slate-500 mt-1">Chat {c.chat_ref}: accuracy {c.accuracy ?? '—'}/5, clarity {c.clarity ?? '—'}/5, tone {c.tone ?? '—'}/5 {c.comment && `· ${c.comment}`}</div>)}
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
              {data.lesson.link && <a className="text-brand-700 underline" href={data.lesson.link} target="_blank">Open lesson</a>}
              {watched ? <div className="text-emerald-700 flex items-center gap-2"><CheckCircle2 size={16} /> You marked it as watched</div> :
                <button className="btn-primary" onClick={() => run(() => supabase.from('lesson_views').insert({ lesson_id: data.lesson.id, user_id: me.id }), 'Marked as watched.')}>I watched it</button>}
            </div>
          )}
        </Card>
      </div>
    </>
  )
}
