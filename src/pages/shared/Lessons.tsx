import { useState } from 'react'
import { Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Rating, Success, pct } from '../../lib/ui'
import { fmtDate, fmtDateTime, todayCairo } from '../../lib/time'

export default function Lessons() {
  const { profile } = useAuth()
  const me = profile!
  const isManager = me.role === 'manager'
  const team = useTeam()
  const people = byId(team.data)
  const [adding, setAdding] = useState(false)
  const [logFor, setLogFor] = useState<any>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const { data, loading, reload } = useLoad(async () => {
    const [l, s] = await Promise.all([
      supabase.from('lessons').select('*, lesson_views(user_id, watched_at)').order('released_on', { ascending: false }).limit(20),
      supabase.from('discussion_sessions').select('*, discussion_attendance(*)').order('held_at', { ascending: false }).limit(200),
    ])
    return { lessons: l.data ?? [], sessions: s.data ?? [] }
  })
  if (loading || team.loading || !data) return <Loading />
  const assistants = (team.data ?? []).filter((p) => p.role === 'assistant' && p.active)
  const myGroup = isManager ? assistants : assistants.filter((a) => a.discussion_supervisor_id === me.id)
  const supervisors = (team.data ?? []).filter((p) => p.role === 'supervisor' && p.active)

  return (
    <>
      <PageHeader title={isManager ? 'Lessons & Discussions' : 'Lesson Discussions'} subtitle={isManager ? 'Weekly lesson (released Friday) and each supervisor\'s discussion session.' : `Your group: ${myGroup.map((a) => a.full_name).join(', ') || 'no assistants assigned yet'}`}
        actions={isManager && <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> Add lesson</button>} />
      {msg && <Success>{msg}</Success>}
      {!data.lessons.length && <Card><Empty>No lessons yet.{isManager && ' Add this week\'s lesson to start tracking.'}</Empty></Card>}
      <div className="space-y-6">
        {data.lessons.map((l: any) => {
          const watchedIds = new Set(l.lesson_views.map((v: any) => v.user_id))
          const pool = isManager ? assistants : myGroup
          const notWatched = pool.filter((a) => !watchedIds.has(a.id))
          const sessions = data.sessions.filter((s: any) => s.lesson_id === l.id && (isManager || s.supervisor_id === me.id))
          return (
            <Card key={l.id} title={<span>{l.title} <span className="text-slate-400 font-normal text-sm">· {fmtDate(l.released_on)}</span></span>}
              actions={!isManager && <button className="btn-primary !py-1" onClick={() => setLogFor(l)}>Log discussion session</button>}>
              <div className="grid lg:grid-cols-2 gap-6 text-sm">
                <div>
                  <div className="label">Watched</div>
                  <div className="flex items-center gap-3 mb-2"><div className="flex-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-emerald-500" style={{ width: `${pct(pool.length - notWatched.length, pool.length)}%` }} /></div><span className="font-semibold">{pool.length - notWatched.length}/{pool.length}</span></div>
                  {notWatched.length > 0 && <p className="text-slate-500">Not marked yet: {notWatched.map((a) => a.full_name).join(', ')}</p>}
                  {l.link && <a href={l.link} target="_blank" className="text-brand-700 underline text-sm">Open lesson</a>}
                </div>
                <div>
                  <div className="label">Discussion sessions</div>
                  {isManager && <div className="flex flex-wrap gap-2 mb-2">{supervisors.map((s) => { const has = sessions.some((x: any) => x.supervisor_id === s.id); return <Badge key={s.id} tone={has ? 'green' : 'amber'}>{s.full_name.split(' ')[0]}: {has ? 'done' : 'not yet'}</Badge> })}</div>}
                  {!sessions.length ? <p className="text-slate-400">No sessions logged.</p> : sessions.map((s: any) => {
                    const att = s.discussion_attendance
                    return <div key={s.id} className="rounded-lg border border-slate-200 p-2 mb-2">
                      <div className="text-xs text-slate-500">{people[s.supervisor_id]?.full_name} · {fmtDateTime(s.held_at)} · attended {att.filter((a: any) => a.attended).length}/{att.length}</div>
                      <div className="text-xs mt-1">{att.filter((a: any) => !a.attended).length > 0 && <span className="text-rose-600">Absent: {att.filter((a: any) => !a.attended).map((a: any) => people[a.assistant_id]?.full_name).join(', ')}</span>}</div>
                      {s.notes && <div className="text-xs text-slate-600 mt-1">{s.notes}</div>}
                    </div>
                  })}
                </div>
              </div>
            </Card>
          )
        })}
      </div>
      <AddLesson open={adding} onClose={() => setAdding(false)} onDone={() => { setAdding(false); setMsg('Lesson added.'); reload() }} />
      <LogSession lesson={logFor} group={myGroup} onClose={() => setLogFor(null)} onDone={() => { setLogFor(null); setMsg('Session saved.'); reload() }} />
    </>
  )
}

function AddLesson({ open, onClose, onDone }: any) {
  const [v, setV] = useState({ title: '', link: '', released_on: todayCairo() })
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal open={open} onClose={onClose} title="Add weekly lesson">
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const { error } = await supabase.from('lessons').insert(v); if (error) setErr(error.message); else onDone() }}>
        <Field label="Title"><input className="input" required value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Link"><input className="input" value={v.link} onChange={(e) => setV({ ...v, link: e.target.value })} /></Field>
        <Field label="Released on"><input className="input" type="date" value={v.released_on} onChange={(e) => setV({ ...v, released_on: e.target.value })} /></Field>
        <ErrorBox error={err} /><button className="btn-primary">Add</button>
      </form>
    </Modal>
  )
}

function LogSession({ lesson, group, onClose, onDone }: any) {
  const [heldAt, setHeldAt] = useState('')
  const [notes, setNotes] = useState('')
  const [rows, setRows] = useState<Record<string, { attended: boolean; participation: number | null; note: string }>>({})
  const [err, setErr] = useState<string | null>(null)
  const [loadedFor, setLoadedFor] = useState<any>(null)
  if (lesson && loadedFor !== lesson) { setLoadedFor(lesson); setRows(Object.fromEntries(group.map((a: any) => [a.id, { attended: true, participation: null, note: '' }]))); setHeldAt(''); setNotes('') }
  return (
    <Modal open={!!lesson} onClose={onClose} title={`Discussion · ${lesson?.title ?? ''}`}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        const { data: s, error } = await supabase.from('discussion_sessions').insert({ lesson_id: lesson.id, held_at: new Date(heldAt).toISOString(), notes: notes || null }).select().single()
        if (error) return setErr(error.message)
        const { error: e2 } = await supabase.from('discussion_attendance').insert(Object.entries(rows).map(([id, r]) => ({ session_id: s.id, assistant_id: id, attended: r.attended, participation: r.attended ? r.participation : null, note: r.note || null })))
        if (e2) setErr(e2.message); else onDone()
      }}>
        <Field label="When was it held?"><input className="input" type="datetime-local" required value={heldAt} onChange={(e) => setHeldAt(e.target.value)} /></Field>
        <div className="space-y-2">{group.map((a: any) => { const r = rows[a.id]; if (!r) return null; return (
          <div key={a.id} className="rounded-lg border border-slate-200 p-2 flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2 w-40 font-medium"><input type="checkbox" checked={r.attended} onChange={(e) => setRows({ ...rows, [a.id]: { ...r, attended: e.target.checked } })} /> {a.full_name}</label>
            {r.attended && <Rating value={r.participation} onChange={(v) => setRows({ ...rows, [a.id]: { ...r, participation: v } })} />}
            <input className="input !py-1 flex-1 min-w-32" placeholder="Note" value={r.note} onChange={(e) => setRows({ ...rows, [a.id]: { ...r, note: e.target.value } })} />
          </div>) })}</div>
        <Field label="Session notes"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <ErrorBox error={err} /><button className="btn-primary w-full">Save session</button>
      </form>
    </Modal>
  )
}
