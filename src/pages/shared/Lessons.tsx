import { useState } from 'react'
import { BookOpen, CalendarClock, ChevronDown, Clock, MessageSquareText, MessagesSquare, Pencil, Plus, Video } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, Modal, Rating, Success, pct } from '../../lib/ui'
import { DateTile, Face, Hero, IconTile, Panel, Ring, heroBtn, heroBtnGhost } from '../../lib/visual'
import { fmtDate, fmtDateTime, nextSunday, todayCairo } from '../../lib/time'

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
  const [planFor, setPlanFor] = useState<any>(null) // { lesson, session? } schedule / move a discussion
  const [msg, setMsg] = useState<string | null>(null)
  const { data, loading, reload } = useLoad(async () => {
    const [l, s] = await Promise.all([
      supabase.from('lessons').select('*, lesson_views(user_id, watched_at)').order('released_on', { ascending: false }).limit(20),
      supabase.from('discussion_sessions').select('*, discussion_attendance(*)').order('held_at', { ascending: false }).limit(200),
    ])
    return { lessons: l.data ?? [], sessions: s.data ?? [] }
  }, [], { cache: 'lessons' })
  if (loading || team.loading || !data) return <Loading />
  const assistants = (team.data ?? []).filter((p) => p.role === 'assistant' && p.active)
  const myGroup = isManager ? assistants : assistants.filter((a) => a.discussion_supervisor_id === me.id)
  const supervisors = (team.data ?? []).filter((p) => p.role === 'supervisor' && p.active)

  return (
    <>
      <Hero title={isManager ? 'Lessons & Discussions' : 'Lesson Discussions'}
        eyebrow={<><span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20"><MessagesSquare size={17} /></span> Watch, discuss, grow</>}
        subtitle={isManager ? 'Weekly lesson (released Friday) and each supervisor\'s discussion session.' : myGroup.length ? 'Your group' : 'Your group: no assistants assigned yet'}
        side={<>
          {isManager && <button className={heroBtn} onClick={() => setAdding(true)}><Plus size={16} /> Add lesson</button>}
          {!isManager && <button className={heroBtn} onClick={() => setPlanFor({ lesson: data.lessons[0] ?? null })}><CalendarClock size={16} /> Schedule discussion</button>}
          <button className={heroBtnGhost} onClick={() => setLogFor({})}><Plus size={16} /> Add discussion session</button>
        </>}>
        {!isManager && myGroup.length > 0 && <ul className="flex flex-wrap gap-2">{myGroup.map((a) => (
          <li key={a.id} className="flex items-center gap-2 rounded-full bg-white/15 py-1 pl-1 pr-3 text-sm ring-1 ring-white/25"><Face name={a.full_name} size="h-7 w-7 text-[11px]" /> {a.full_name}</li>))}</ul>}
      </Hero>
      {msg && <Success>{msg}</Success>}
      <SessionsList sessions={data.sessions.filter((x: any) => isManager || x.supervisor_id === me.id)} lessons={data.lessons} people={people} onEdit={setEditing} />
      {!data.lessons.length && <Card className="mt-6"><Empty>No lessons yet.{isManager && ' Add this week\'s lesson to track who watched it.'}</Empty></Card>}
      <div className="space-y-6 mt-6">
        {data.lessons.map((l: any) => {
          const watchedIds = new Set(l.lesson_views.map((v: any) => v.user_id))
          const pool = isManager ? assistants : myGroup
          const sessions = data.sessions.filter((s: any) => s.lesson_id === l.id && (isManager || s.supervisor_id === me.id))
          return (
            <section key={l.id} className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200">
              <header className="flex flex-wrap items-center gap-3 bg-gradient-to-r from-violet-100 via-fuchsia-50 to-amber-50 px-4 py-4 sm:px-6">
                <IconTile icon={BookOpen} hue="violet" size={22} className="h-12 w-12 rounded-2xl" />
                <div className="min-w-0 flex-1 basis-52">
                  <h2 className="text-lg font-bold text-slate-900" dir="auto">{l.title}</h2>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-slate-600">{fmtDate(l.released_on)}{l.watch_deadline && <Badge tone="amber">Watch by {fmtDate(l.watch_deadline)}</Badge>}</div>
                </div>
                {isManager ? <button className="btn-secondary !py-1.5" onClick={() => setEditLesson(l)}><Pencil size={14} /> Edit</button>
                  : !sessions.length && <button className="btn-primary !py-1.5" onClick={() => setPlanFor({ lesson: l })}><CalendarClock size={14} /> Schedule discussion</button>}
              </header>
              <div className="p-4 sm:p-6">
              {l.description && <p dir="auto" className="text-sm text-slate-600 whitespace-pre-wrap mb-5">{l.description}</p>}
              <div className="grid lg:grid-cols-2 gap-6 text-sm">
                <div className="min-w-0">
                  <div className="label">Who watched the lesson</div>
                  <WatchedBox pool={pool} views={l.lesson_views} />
                  {l.link && <a href={l.link} target="_blank" className="btn-secondary !py-1.5 mt-3 inline-flex">Open lesson</a>}
                </div>
                <div className="min-w-0">
                  <div className="label">Discussion sessions</div>
                  {isManager ? <PlanTable sessions={sessions} supervisors={supervisors} assistants={assistants} views={l.lesson_views} />
                    : !sessions.length ? <p className="text-slate-400">Not scheduled yet. Press "Schedule discussion" to tell your group when it will be.</p>
                    : sessions.map((s: any) => <SessionBox key={s.id} s={s} people={people}
                        onLog={() => setEditing({ ...s, _group: myGroup })} onMove={() => setPlanFor({ lesson: l, session: s })}
                        onCancel={async () => { if (!window.confirm('Cancel this scheduled discussion?')) return; await supabase.from('discussion_sessions').delete().eq('id', s.id); setMsg('Discussion cancelled.'); reload() }} />)}
                </div>
              </div>
              </div>
            </section>
          )
        })}
      </div>
      <AddLesson open={adding} onClose={() => setAdding(false)} onDone={() => { setAdding(false); setMsg('Lesson added.'); reload() }} />
      {editLesson && <AddLesson key={editLesson.id} open lesson={editLesson} onClose={() => setEditLesson(null)} onDone={() => { setEditLesson(null); setMsg('Lesson updated.'); reload() }} />}
      <LogSession lesson={logFor} group={myGroup} lessons={data.lessons} onClose={() => setLogFor(null)} onDone={() => { setLogFor(null); setMsg('Session saved.'); reload() }} />
      {editing && <LogSession lesson={editing} session={editing}
        group={editing.status === 'scheduled' ? (isManager ? assistants.filter((a) => a.discussion_supervisor_id === editing.supervisor_id) : myGroup) : (team.data ?? []).filter((a) => editing.discussion_attendance.some((x: any) => x.assistant_id === a.id))}
        lessons={data.lessons} onClose={() => setEditing(null)} onDone={() => { setEditing(null); setMsg('Session updated.'); reload() }} />}
      {planFor && <PlanModal key={planFor.session?.id ?? planFor.lesson?.id ?? 'new'} lesson={planFor.lesson} session={planFor.session} lessons={data.lessons}
        onClose={() => setPlanFor(null)} onDone={(m: string) => { setPlanFor(null); setMsg(m); reload() }} />}
    </>
  )
}

export function WatchedBox({ pool, views }: { pool: any[]; views: any[] }) {
  const [show, setShow] = useState<'yes' | 'no' | null>(null)
  const at = new Map(views.map((v: any) => [v.user_id, v.watched_at]))
  const yes = pool.filter((a) => at.has(a.id)).sort((a, b) => a.full_name.localeCompare(b.full_name))
  const no = pool.filter((a) => !at.has(a.id)).sort((a, b) => a.full_name.localeCompare(b.full_name))
  const p = pct(yes.length, pool.length)
  const tile = (k: 'yes' | 'no', n: number, label: string, on: string, off: string) => (
    <button type="button" onClick={() => setShow(show === k ? null : k)}
      className={`flex-1 min-w-0 rounded-2xl border-2 px-3 py-3 text-left transition ${show === k ? on : off}`}>
      <div className="text-2xl font-bold leading-none">{n}</div>
      <div className="text-xs font-semibold mt-1 flex items-center gap-1">{label}<span className="ml-auto opacity-60">{show === k ? '\u25B2' : '\u25BC'}</span></div>
    </button>
  )
  const list = show === 'yes' ? yes : show === 'no' ? no : []
  return (
    <div>
      <div className="flex items-center gap-4">
        <div className="shrink-0 text-center"><Ring value={p} size={76} /><div className="mt-1 text-xs text-slate-500">of {pool.length}</div></div>
        <div className="flex min-w-0 flex-1 gap-2">
          {tile('yes', yes.length, 'Watched', 'border-emerald-500 bg-emerald-50 text-emerald-800', 'border-emerald-200 bg-white text-emerald-700')}
          {tile('no', no.length, 'Not watched', 'border-amber-500 bg-amber-50 text-amber-800', 'border-amber-200 bg-white text-amber-700')}
        </div>
      </div>
      {show && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          {!list.length ? <p className="text-slate-400 text-sm">{show === 'yes' ? 'Nobody yet.' : 'Everyone watched it.'}</p>
            : <ul className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5">{list.map((a, i) => (
                <li key={a.id} className="flex items-center gap-2 min-w-0">
                  <span className="text-xs text-slate-500 w-5 shrink-0 text-right">{i + 1}.</span><Face name={a.full_name} size="h-6 w-6 text-[10px]" faded={show === 'no'} />
                  <span className="truncate">{a.full_name}</span>
                  {show === 'yes' && <span className="ml-auto text-xs text-slate-400 shrink-0">{fmtDateTime(at.get(a.id))}</span>}
                </li>))}</ul>}
        </div>
      )}
    </div>
  )
}

function AddLesson({ open, lesson, onClose, onDone }: any) {
  const [v, setV] = useState(lesson
    ? { title: lesson.title ?? '', description: lesson.description ?? '', link: lesson.link ?? '', released_on: lesson.released_on, watch_deadline: lesson.watch_deadline ?? nextSunday(lesson.released_on) }
    : { title: '', description: '', link: '', released_on: todayCairo(), watch_deadline: nextSunday(todayCairo()) })
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal open={open} onClose={onClose} title={lesson ? 'Edit lesson' : 'Add weekly lesson'}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        const row = { ...v, description: v.description.trim() || null }
        const { error } = lesson ? await supabase.from('lessons').update(row).eq('id', lesson.id) : await supabase.from('lessons').insert(row)
        if (error) setErr(error.message); else onDone() }}>
        <Field label="Title"><input className="input" required value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Description (shown to the assistants)"><textarea className="input min-h-28" dir="auto" placeholder="What the lesson covers, what to focus on, questions to think about…" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <Field label="Link"><input className="input" value={v.link} onChange={(e) => setV({ ...v, link: e.target.value })} /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Released on"><input className="input" type="date" required value={v.released_on} onChange={(e) => setV({ ...v, released_on: e.target.value, watch_deadline: v.watch_deadline === nextSunday(v.released_on) ? nextSunday(e.target.value) : v.watch_deadline })} /></Field>
          <Field label="Watch by (deadline)" hint="Default: the Sunday after release."><input className="input" type="date" required min={v.released_on} value={v.watch_deadline} onChange={(e) => setV({ ...v, watch_deadline: e.target.value })} /></Field>
        </div>
        {!lesson && <p className="text-xs text-slate-500">When you add it, Ask Nova Bot posts the lesson details and the deadline in the Slack channel.</p>}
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
      setRows(Object.fromEntries(group.map((a: any) => [a.id, saved[a.id] ?? { attended: session.status === 'scheduled', participation: null, note: '' }])))
      setHeldAt(new Date(session.held_at).toLocaleString('sv-SE').replace(' ', 'T').slice(0, 16)) // same local time the form saves with
      setNotes(session.notes ?? ''); setTitle(session.title ?? ''); setLessonId(session.lesson_id ?? '')
    } else {
      setRows(Object.fromEntries(group.map((a: any) => [a.id, { attended: true, participation: null, note: '' }])))
      setHeldAt(''); setNotes(''); setTitle(lesson.title ?? ''); setLessonId(lesson.id ?? '')
    }
  }
  const attended = Object.values(rows).filter((r) => r.attended).length
  return (
    <Modal open={!!lesson} onClose={onClose} title={session?.status === 'scheduled' ? 'Log what happened in the discussion' : session ? 'Edit discussion session' : 'Add discussion session'}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setErr(null)
        const fields = { title, lesson_id: lessonId || null, held_at: new Date(heldAt).toISOString(), notes: notes || null, status: 'done' }
        const { data: s, error } = session
          ? await supabase.from('discussion_sessions').update(fields).eq('id', session.id).select().single()
          : await supabase.from('discussion_sessions').insert(fields).select().single()
        if (error) return setErr(error.message)
        const { error: e2 } = await supabase.from('discussion_attendance').upsert(Object.entries(rows).map(([id, r]) => ({ session_id: s.id, assistant_id: id, attended: r.attended, participation: r.attended ? r.participation : null, note: r.note || null })), { onConflict: 'session_id,assistant_id' })
        if (e2) setErr(e2.message); else onDone()
      }}>
        <Field label="Session name"><input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Week 12 discussion: Genetics" /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="When was it held?"><input className="input" type="datetime-local" required value={heldAt} onChange={(e) => setHeldAt(e.target.value)} /></Field>
          <Field label="Related lesson (optional)"><select className="input" value={lessonId} onChange={(e) => setLessonId(e.target.value)}><option value="">—</option>{lessons.map((l: any) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></Field>
        </div>
        <div className="flex justify-between items-end"><span className="label !mb-0">Attendance & feedback</span><span className="flex gap-1.5"><Badge tone="green">{attended} attended</Badge><Badge tone="red">{group.length - attended} absent</Badge></span></div>
        {!group.length && <p className="text-sm text-amber-600">No assistants are assigned to your discussion group yet. Ask the manager to set them in Team.</p>}
        <div className="space-y-2">{group.map((a: any) => { const r = rows[a.id]; if (!r) return null; return (
          <div key={a.id} className={`rounded-2xl border p-3 space-y-2 text-sm ${r.attended ? 'border-emerald-200 bg-emerald-50/30' : 'border-rose-200 bg-rose-50/40'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-semibold"><Face name={a.full_name} size="h-8 w-8 text-xs" faded={!r.attended} /> {a.full_name}</span>
              <div className="flex rounded-full border border-slate-300 overflow-hidden text-xs">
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

/** The discussion log: one card per session (date, supervisor, who came), open it for the feedback. */
function SessionsList({ sessions, lessons, people, onEdit }: any) {
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  // The newest ones first; a session still waiting to be logged is always shown.
  const shown = all ? sessions : sessions.filter((s: any, i: number) => i < 6 || s.status === 'scheduled')
  return (
    <Panel icon={MessageSquareText} hue="fuchsia" title="Discussion sessions" actions={sessions.length > 0 && <Badge tone="purple">{sessions.length} in the log</Badge>}>
      {!sessions.length ? <Empty>No sessions yet. Use "Add discussion session" after each discussion.</Empty> : <>
        <ul className="grid items-start gap-3 lg:grid-cols-2">{shown.map((s: any) => {
          const att = [...s.discussion_attendance].sort((a: any, b: any) => Number(b.attended) - Number(a.attended) || (people[a.assistant_id]?.full_name ?? '').localeCompare(people[b.assistant_id]?.full_name ?? ''))
          const absent = att.filter((a: any) => !a.attended)
          const came = att.length - absent.length
          const planned = s.status === 'scheduled', late = overdue(s), isOpen = open === s.id
          return (
            <li key={s.id} className={`min-w-0 rounded-2xl p-4 ring-1 transition hover:shadow-md ${late ? 'bg-rose-50/50 ring-rose-200' : planned ? 'bg-sky-50/50 ring-sky-200' : 'bg-white ring-slate-200'}`}>
              <div className="flex items-start gap-3">
                <DateTile ts={s.held_at} tone={late ? 'bg-rose-600' : planned ? 'bg-sky-600' : 'bg-violet-600'} />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-800" dir="auto">{s.title ?? lessons.find((l: any) => l.id === s.lesson_id)?.title ?? 'Discussion'}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="flex items-center gap-1"><Clock size={13} /> {fmtDateTime(s.held_at)}</span>
                    <span className="flex items-center gap-1.5"><Face name={people[s.supervisor_id]?.full_name} size="h-5 w-5 text-[9px]" /> {people[s.supervisor_id]?.full_name}</span>
                  </div>
                </div>
                {!planned && <Ring value={pct(came, att.length)} size={54} label={`${came}/${att.length}`} />}
              </div>
              {planned ? <div className="mt-3"><Badge tone={late ? 'red' : 'blue'}>{late ? 'Time passed · details not logged' : 'Scheduled'}</Badge></div> : (
                <div className="mt-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-1">{att.map((a: any) => <Face key={a.assistant_id} name={people[a.assistant_id]?.full_name} faded={!a.attended} title={`${people[a.assistant_id]?.full_name}: ${a.attended ? 'attended' : 'absent'}`} size="h-7 w-7 text-[10px]" />)}</div>
                  <div className="flex flex-wrap items-center gap-2 text-xs"><Badge tone="green">{came} attended</Badge><Badge tone={absent.length ? 'red' : 'gray'}>{absent.length} absent</Badge>
                    {absent.length > 0 && <span className="text-rose-700">{absent.map((a: any) => people[a.assistant_id]?.full_name).join(', ')}</span>}</div>
                </div>)}
              <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                {!planned && <button className="btn rounded-full bg-violet-50 !py-1 text-xs text-brand-700 hover:bg-violet-100" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)}>{isOpen ? 'Hide' : 'Feedback'} <ChevronDown size={14} className={isOpen ? 'rotate-180' : ''} /></button>}
                <button className={`btn rounded-full !py-1 text-xs ${planned ? 'bg-brand-600 text-white hover:bg-brand-700' : 'text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`} onClick={() => onEdit(s)}><Pencil size={13} /> {planned ? 'Log details' : 'Edit'}</button>
              </div>
              {isOpen && <div className="mt-3 space-y-2">
                {s.notes && <p className="rounded-xl bg-amber-50 p-3 text-sm whitespace-pre-wrap" dir="auto"><b>Notes:</b> {s.notes}</p>}
                <ul className="space-y-2">{att.map((a: any) => <li key={a.assistant_id} className="flex gap-3 rounded-xl bg-slate-50 p-3 text-sm">
                  <Face name={people[a.assistant_id]?.full_name} size="h-8 w-8 text-xs" faded={!a.attended} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><b>{people[a.assistant_id]?.full_name}</b> {a.attended ? <Badge tone="green">Attended</Badge> : <Badge tone="red">Absent</Badge>}</div>
                    {a.participation ? <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-600"><span className="flex gap-0.5" aria-hidden>{[1, 2, 3, 4, 5].map((n) => <span key={n} className={`h-1.5 w-5 rounded-full ${n <= a.participation ? 'bg-fuchsia-500' : 'bg-slate-200'}`} />)}</span> participation {a.participation}/5</div> : null}
                    {a.note && <p className="mt-1 whitespace-pre-wrap text-slate-700" dir="auto">{a.note}</p>}
                  </div></li>)}</ul>
              </div>}
            </li>)
        })}</ul>
        {(shown.length < sessions.length || all) && <button className="btn-secondary mt-4 w-full" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${sessions.length} sessions`}</button>}
      </>}
    </Panel>
  )
}

const supName = (people: any, id: string) => people[id]?.full_name ?? '—'
const overdue = (s: any) => s.status === 'scheduled' && new Date(s.held_at) < new Date()

// Manager: for one lesson, when each supervisor will hold (or held) the discussion.
export function PlanTable({ sessions, supervisors, assistants, views = [] }: any) {
  const [open, setOpen] = useState<string | null>(null)
  const watched = new Set(views.map((v: any) => v.user_id))
  const withGroup = supervisors.filter((s: any) => assistants.some((a: any) => a.discussion_supervisor_id === s.id))
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
      {withGroup.map((sup: any) => {
        const ss = sessions.filter((x: any) => x.supervisor_id === sup.id)
        const group = assistants.filter((a: any) => a.discussion_supervisor_id === sup.id).sort((a: any, b: any) => a.full_name.localeCompare(b.full_name))
        const s = ss[0]
        const att = s?.discussion_attendance ?? []
        const done = s?.status === 'done'
        const badge = !s ? <Badge tone="amber">Not scheduled</Badge> : done ? <Badge tone="green">Done</Badge> : overdue(s) ? <Badge tone="red">Not logged</Badge> : <Badge tone="blue">Scheduled</Badge>
        const line = !s ? `Group of ${group.length}` : `${fmtDateTime(s.held_at)} \u00b7 ${done ? `attended ${att.filter((a: any) => a.attended).length}/${att.length}` : `group of ${group.length}`}`
        const isOpen = open === sup.id
        const gw = group.filter((a: any) => watched.has(a.id)).length
        return (
          <li key={sup.id} className="min-w-0">
            <button type="button" onClick={() => setOpen(isOpen ? null : sup.id)} className={`w-full flex items-center gap-3 px-3 py-2.5 text-left min-w-0 ${isOpen ? 'bg-slate-50' : ''}`}>
              <Face name={sup.full_name} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold truncate">{sup.full_name}</div>
                <div className="text-xs text-slate-500 truncate">{line}</div>
              </div>
              <div className="shrink-0">{badge}</div>
              <span className="shrink-0 text-xs text-slate-400">{isOpen ? '\u25B2' : '\u25BC'}</span>
            </button>
            {isOpen && (
              <div className="px-3 pb-3 bg-slate-50 space-y-3">
                {ss.map((x: any) => (
                  <div key={x.id} className="rounded-lg bg-white border border-slate-200 p-3 text-xs space-y-1">
                    {x.title && <div className="font-semibold text-sm">{x.title}</div>}
                    <div><span className="text-slate-500">Time:</span> {fmtDateTime(x.held_at)}</div>
                    {x.meeting_link && <div className="truncate"><span className="text-slate-500">Meeting:</span> <a href={x.meeting_link} target="_blank" className="text-brand-700 underline">{x.meeting_link}</a></div>}
                    {x.notes && <div dir="auto" className="whitespace-pre-wrap"><span className="text-slate-500">Note:</span> {x.notes}</div>}
                  </div>
                ))}
                {!s && <p className="text-xs text-slate-500 pt-1">{sup.full_name.split(' ')[0]} hasn't scheduled the discussion for this lesson yet.</p>}
                <div>
                  <div className="text-xs font-semibold text-slate-500 mb-1">Group ({group.length}) · watched the lesson {gw}/{group.length}</div>
                  <ul className="rounded-lg bg-white border border-slate-200 divide-y divide-slate-100">
                    {group.map((a: any) => {
                      const r = att.find((z: any) => z.assistant_id === a.id)
                      return (
                        <li key={a.id} className="px-3 py-2 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                            <Face name={a.full_name} size="h-6 w-6 text-[10px]" /><span className="flex-1 min-w-[8rem] font-medium">{a.full_name}</span>
                            <span className={`shrink-0 text-[11px] font-semibold ${watched.has(a.id) ? 'text-emerald-600' : 'text-amber-600'}`}>{watched.has(a.id) ? 'Watched' : 'Not watched'}</span>
                            {done && (r ? (r.attended ? <Badge tone="green">Attended{r.participation ? ` \u00b7 ${r.participation}/5` : ''}</Badge> : <Badge tone="red">Absent</Badge>) : <Badge tone="gray">Not recorded</Badge>)}
                          </div>
                          {r?.note && <div dir="auto" className="text-xs text-slate-500 mt-0.5 whitespace-pre-wrap">{r.note}</div>}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// Supervisor: their discussion for a lesson, with the next step.
function SessionBox({ s, people, onLog, onMove, onCancel }: any) {
  const att = s.discussion_attendance
  return (
    <div className={`rounded-2xl border p-4 mb-2 ${s.status === 'done' ? 'border-emerald-200 bg-emerald-50/50' : overdue(s) ? 'border-rose-200 bg-rose-50/50' : 'border-blue-200 bg-blue-50/50'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DateTile ts={s.held_at} tone={s.status === 'done' ? 'bg-emerald-600' : overdue(s) ? 'bg-rose-600' : 'bg-sky-600'} />
        <div className="min-w-0 flex-1 basis-40"><div className="font-semibold">{s.title ?? 'Discussion'}</div>
          <div className="text-xs text-slate-600">{fmtDateTime(s.held_at)} · {supName(people, s.supervisor_id)}{s.status === 'done' && ` · attended ${att.filter((a: any) => a.attended).length}/${att.length}`}</div></div>
        {s.status === 'done' ? <Badge tone="green">Done · logged</Badge> : overdue(s) ? <Badge tone="red">Log the details</Badge> : <Badge tone="blue">Scheduled</Badge>}
      </div>
      {s.meeting_link && <a href={s.meeting_link} target="_blank" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 underline"><Video size={14} /> Meeting link</a>}
      {s.status === 'scheduled' && <div className="flex flex-wrap gap-2 mt-2">
        <button className="btn-primary !py-1 !px-3 text-xs" onClick={onLog}>Log details (after the discussion)</button>
        <button className="btn-secondary !py-1 !px-3 text-xs" onClick={onMove}>Change time</button>
        <button className="text-xs text-rose-600 underline" onClick={onCancel}>Cancel</button></div>}
      {s.status === 'done' && <button className="text-xs text-brand-700 underline mt-1" onClick={onLog}>Edit details</button>}
    </div>
  )
}

// Supervisor plans the discussion before it happens; the group sees it under the lesson.
function PlanModal({ lesson, session, lessons, onClose, onDone }: any) {
  const local = (iso: string) => new Date(iso).toLocaleString('sv-SE').replace(' ', 'T').slice(0, 16)
  const [v, setV] = useState({
    lesson_id: session?.lesson_id ?? lesson?.id ?? '', title: session?.title ?? (lesson ? `Discussion: ${lesson.title}` : ''),
    held_at: session ? local(session.held_at) : '', meeting_link: session?.meeting_link ?? '', notes: session?.notes ?? '',
  })
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal open onClose={onClose} title={session ? 'Change discussion time' : 'Schedule a discussion'}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setErr(null)
        const fields = { lesson_id: v.lesson_id || null, title: v.title, held_at: new Date(v.held_at).toISOString(), meeting_link: v.meeting_link || null, notes: v.notes || null, status: 'scheduled' }
        const { error } = session ? await supabase.from('discussion_sessions').update(fields).eq('id', session.id) : await supabase.from('discussion_sessions').insert(fields)
        if (error) setErr(error.message); else onDone(session ? 'Discussion time changed. Your group was told.' : 'Discussion scheduled. Your group will see it under the lesson.')
      }}>
        <Field label="Lesson"><select className="input" required value={v.lesson_id} onChange={(e) => { const l = lessons.find((x: any) => x.id === e.target.value); setV({ ...v, lesson_id: e.target.value, title: l ? `Discussion: ${l.title}` : v.title }) }}>
          <option value="">—</option>{lessons.map((l: any) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></Field>
        <Field label="Session name"><input className="input" required value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Day and time"><input className="input" type="datetime-local" required value={v.held_at} onChange={(e) => setV({ ...v, held_at: e.target.value })} /></Field>
        <Field label="Meeting link (optional)"><input className="input" value={v.meeting_link} onChange={(e) => setV({ ...v, meeting_link: e.target.value })} placeholder="Google Meet / Zoom link" /></Field>
        <Field label="Note for the assistants (optional)"><textarea className="input" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} placeholder="e.g. Watch the lesson before and bring 2 questions" /></Field>
        <ErrorBox error={err} /><button className="btn-primary w-full">{session ? 'Save new time' : 'Schedule'}</button>
      </form>
    </Modal>
  )
}
