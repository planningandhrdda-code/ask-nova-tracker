import { useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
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
  const [editLesson, setEditLesson] = useState<any>(null)
  const [logFor, setLogFor] = useState<any>(null)
  const [editing, setEditing] = useState<any>(null)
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
        actions={<>
          {isManager && <button className="btn-secondary" onClick={() => setAdding(true)}><Plus size={16} /> Add lesson</button>}
          <button className="btn-primary" onClick={() => setLogFor({})}><Plus size={16} /> Add discussion session</button>
        </>} />
      {msg && <Success>{msg}</Success>}
      <SessionsList sessions={data.sessions.filter((x: any) => isManager || x.supervisor_id === me.id)} lessons={data.lessons} people={people} onEdit={setEditing} />
      {!data.lessons.length && <Card className="mt-6"><Empty>No lessons yet.{isManager && ' Add this week\'s lesson to track who watched it.'}</Empty></Card>}
      <div className="space-y-6 mt-6">
        {data.lessons.map((l: any) => {
          const watchedIds = new Set(l.lesson_views.map((v: any) => v.user_id))
          const pool = isManager ? assistants : myGroup
          const notWatched = pool.filter((a) => !watchedIds.has(a.id))
          const sessions = data.sessions.filter((s: any) => s.lesson_id === l.id && (isManager || s.supervisor_id === me.id))
          return (
            <Card key={l.id} title={<span>{l.title} <span className="text-slate-400 font-normal text-sm">· {fmtDate(l.released_on)}</span></span>}
              actions={isManager ? <button className="btn-secondary !py-1" onClick={() => setEditLesson(l)}><Pencil size={14} /> Edit</button> : <button className="btn-primary !py-1" onClick={() => setLogFor(l)}>Log discussion session</button>}>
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
                      <div className="text-xs text-slate-500">{s.title && <b className="text-slate-700">{s.title} · </b>}{people[s.supervisor_id]?.full_name} · {fmtDateTime(s.held_at)} · attended {att.filter((a: any) => a.attended).length}/{att.length}</div>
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
      {editLesson && <AddLesson key={editLesson.id} open lesson={editLesson} onClose={() => setEditLesson(null)} onDone={() => { setEditLesson(null); setMsg('Lesson updated.'); reload() }} />}
      <LogSession lesson={logFor} group={myGroup} lessons={data.lessons} onClose={() => setLogFor(null)} onDone={() => { setLogFor(null); setMsg('Session saved.'); reload() }} />
      {editing && <LogSession lesson={editing} session={editing}
        group={(team.data ?? []).filter((a) => editing.discussion_attendance.some((x: any) => x.assistant_id === a.id))}
        lessons={data.lessons} onClose={() => setEditing(null)} onDone={() => { setEditing(null); setMsg('Session updated.'); reload() }} />}
    </>
  )
}

function AddLesson({ open, lesson, onClose, onDone }: any) {
  const [v, setV] = useState(lesson ? { title: lesson.title ?? '', link: lesson.link ?? '', released_on: lesson.released_on } : { title: '', link: '', released_on: todayCairo() })
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal open={open} onClose={onClose} title={lesson ? 'Edit lesson' : 'Add weekly lesson'}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        const { error } = lesson ? await supabase.from('lessons').update(v).eq('id', lesson.id) : await supabase.from('lessons').insert(v)
        if (error) setErr(error.message); else onDone() }}>
        <Field label="Title"><input className="input" required value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Link"><input className="input" value={v.link} onChange={(e) => setV({ ...v, link: e.target.value })} /></Field>
        <Field label="Released on"><input className="input" type="date" value={v.released_on} onChange={(e) => setV({ ...v, released_on: e.target.value })} /></Field>
        <ErrorBox error={err} /><button className="btn-primary">{lesson ? 'Save changes' : 'Add'}</button>
      </form>
    </Modal>
  )
}

function LogSession({ lesson, session, group, lessons, onClose, onDone }: any) {
  const [title, setTitle] = useState('')
  const [lessonId, setLessonId] = useState('')
  const [heldAt, setHeldAt] = useState('')
  const [notes, setNotes] = useState('')
  const [rows, setRows] = useState<Record<string, { attended: boolean; participation: number | null; note: string }>>({})
  const [err, setErr] = useState<string | null>(null)
  const [loadedFor, setLoadedFor] = useState<any>(null)
  if (lesson && loadedFor !== lesson) {
    setLoadedFor(lesson); setErr(null)
    if (session) { // editing: start from what was saved
      const saved = Object.fromEntries(session.discussion_attendance.map((x: any) => [x.assistant_id, { attended: x.attended, participation: x.participation, note: x.note ?? '' }]))
      setRows(Object.fromEntries(group.map((a: any) => [a.id, saved[a.id] ?? { attended: false, participation: null, note: '' }])))
      setHeldAt(new Date(session.held_at).toLocaleString('sv-SE').replace(' ', 'T').slice(0, 16)) // same local time the form saves with
      setNotes(session.notes ?? ''); setTitle(session.title ?? ''); setLessonId(session.lesson_id ?? '')
    } else {
      setRows(Object.fromEntries(group.map((a: any) => [a.id, { attended: true, participation: null, note: '' }])))
      setHeldAt(''); setNotes(''); setTitle(lesson.title ?? ''); setLessonId(lesson.id ?? '')
    }
  }
  const attended = Object.values(rows).filter((r) => r.attended).length
  return (
    <Modal open={!!lesson} onClose={onClose} title={session ? 'Edit discussion session' : 'Add discussion session'}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setErr(null)
        const fields = { title, lesson_id: lessonId || null, held_at: new Date(heldAt).toISOString(), notes: notes || null }
        const { data: s, error } = session
          ? await supabase.from('discussion_sessions').update(fields).eq('id', session.id).select().single()
          : await supabase.from('discussion_sessions').insert(fields).select().single()
        if (error) return setErr(error.message)
        const { error: e2 } = await supabase.from('discussion_attendance').upsert(Object.entries(rows).map(([id, r]) => ({ session_id: s.id, assistant_id: id, attended: r.attended, participation: r.attended ? r.participation : null, note: r.note || null })), { onConflict: 'session_id,assistant_id' })
        if (e2) setErr(e2.message); else onDone()
      }}>
        <Field label="Session name"><input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Week 12 discussion: Genetics" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="When was it held?"><input className="input" type="datetime-local" required value={heldAt} onChange={(e) => setHeldAt(e.target.value)} /></Field>
          <Field label="Related lesson (optional)"><select className="input" value={lessonId} onChange={(e) => setLessonId(e.target.value)}><option value="">—</option>{lessons.map((l: any) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></Field>
        </div>
        <div className="flex justify-between items-end"><span className="label !mb-0">Attendance & feedback</span><span className="text-xs text-slate-500">{attended} attended · {group.length - attended} absent</span></div>
        {!group.length && <p className="text-sm text-amber-600">No assistants are assigned to your discussion group yet. Ask the manager to set them in Team.</p>}
        <div className="space-y-2">{group.map((a: any) => { const r = rows[a.id]; if (!r) return null; return (
          <div key={a.id} className={`rounded-lg border p-3 space-y-2 text-sm ${r.attended ? 'border-slate-200' : 'border-rose-200 bg-rose-50/40'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{a.full_name}</span>
              <div className="flex rounded-lg border border-slate-300 overflow-hidden text-xs">
                <button type="button" className={`px-3 py-1 ${r.attended ? 'bg-emerald-600 text-white' : 'bg-white'}`} onClick={() => setRows({ ...rows, [a.id]: { ...r, attended: true } })}>Attended</button>
                <button type="button" className={`px-3 py-1 ${!r.attended ? 'bg-rose-600 text-white' : 'bg-white'}`} onClick={() => setRows({ ...rows, [a.id]: { ...r, attended: false } })}>Absent</button>
              </div>
            </div>
            {r.attended && <Rating label="Participation" value={r.participation} onChange={(v) => setRows({ ...rows, [a.id]: { ...r, participation: v } })} />}
            <textarea className="input" rows={2} placeholder={r.attended ? 'Feedback for this assistant' : 'Reason / note (optional)'} value={r.note} onChange={(e) => setRows({ ...rows, [a.id]: { ...r, note: e.target.value } })} />
          </div>) })}</div>
        <Field label="General notes about the session"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <ErrorBox error={err} /><button className="btn-primary w-full">{session ? 'Save changes' : 'Save session'}</button>
      </form>
    </Modal>
  )
}

function SessionsList({ sessions, lessons, people, onEdit }: any) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <Card title="Discussion sessions">
      {!sessions.length ? <Empty>No sessions yet. Use "Add discussion session" after each discussion.</Empty> : (
        <div className="overflow-x-auto -m-5"><table className="tbl">
          <thead><tr><th>Session</th><th>Date</th><th>Supervisor</th><th>Attended</th><th>Absent</th><th /></tr></thead>
          <tbody>{sessions.map((s: any) => {
            const att = s.discussion_attendance
            const absent = att.filter((a: any) => !a.attended)
            return [
              <tr key={s.id}>
                <td className="font-medium">{s.title ?? lessons.find((l: any) => l.id === s.lesson_id)?.title ?? 'Discussion'}</td>
                <td className="whitespace-nowrap">{fmtDateTime(s.held_at)}</td><td>{people[s.supervisor_id]?.full_name}</td>
                <td><Badge tone="green">{att.length - absent.length}</Badge></td>
                <td>{absent.length ? <span className="text-rose-600 text-xs">{absent.map((a: any) => people[a.assistant_id]?.full_name).join(', ')}</span> : <Badge>0</Badge>}</td>
                <td className="whitespace-nowrap"><button className="text-xs text-brand-700 underline" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? 'Hide' : 'Feedback'}</button>
                  <button className="text-xs text-brand-700 underline ml-3" onClick={() => onEdit(s)}>Edit</button></td>
              </tr>,
              open === s.id && <tr key={s.id + 'x'}><td colSpan={6} className="bg-slate-50">
                {s.notes && <p className="text-sm mb-2"><b>Notes:</b> {s.notes}</p>}
                <ul className="text-sm space-y-1">{att.map((a: any) => <li key={a.assistant_id}>
                  {a.attended ? <Badge tone="green">Attended</Badge> : <Badge tone="red">Absent</Badge>} <b>{people[a.assistant_id]?.full_name}</b>
                  {a.participation ? <span className="text-slate-500"> · participation {a.participation}/5</span> : null}{a.note && <span> · {a.note}</span>}
                </li>)}</ul>
              </td></tr>,
            ]
          })}</tbody></table></div>
      )}
    </Card>
  )
}
