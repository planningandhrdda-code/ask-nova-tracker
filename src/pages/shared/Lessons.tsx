import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarClock, ChevronDown, ChevronRight, ExternalLink, MessagesSquare, Pencil, Plus, Video } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, Modal, Rating, Success } from '../../lib/ui'
import { DateTile, Face, Hero, IconTile, heroBtn } from '../../lib/visual'
import { fmtDate, fmtDateTime, nextSunday, todayCairo } from '../../lib/time'

type Tab = 'yes' | 'no' | 'talks'
const OTHER = 'other' // discussions that belong to no lesson on the list
const byName = (a: any, b: any) => a.full_name.localeCompare(b.full_name)

/** Only the lesson names. Opening one shows who watched it, who didn't, and its discussions. */
export default function Lessons() {
  const { profile } = useAuth()
  const me = profile!
  const isManager = me.role === 'manager'
  const team = useTeam()
  const people = byId(team.data)
  // The open lesson is in the address (?lesson=…), so the phone's Back button returns to the list.
  const [params, setParams] = useSearchParams()
  const openId = params.get('lesson')
  const [tab, setTab] = useState<Tab>('yes')
  const [adding, setAdding] = useState(false)
  const [editLesson, setEditLesson] = useState<any>(null)
  const [logFor, setLogFor] = useState<any>(null)
  const [editing, setEditing] = useState<any>(null)
  const [planFor, setPlanFor] = useState<any>(null) // { lesson, session? } schedule / move a discussion
  const [msg, setMsg] = useState<string | null>(null)
  const { data, reload } = useLoad(async () => {
    const [l, s] = await Promise.all([
      supabase.from('lessons').select('*, lesson_views(user_id, watched_at)').order('released_on', { ascending: false }).limit(60),
      supabase.from('discussion_sessions').select('*, discussion_attendance(*)').order('held_at', { ascending: false }).limit(300),
    ])
    return { lessons: l.data ?? [], sessions: s.data ?? [] }
  })
  if (!team.data || !data) return <Loading />
  const assistants = team.data.filter((p) => p.role === 'assistant' && p.active)
  const myGroup = isManager ? assistants : assistants.filter((a) => a.discussion_supervisor_id === me.id)
  const supervisors = team.data.filter((p) => p.role === 'supervisor')
  const mine = data.sessions.filter((s: any) => isManager || s.supervisor_id === me.id)
  const sessionsOf = (id: string) => mine.filter((s: any) => id === OTHER ? !data.lessons.some((l: any) => l.id === s.lesson_id) : s.lesson_id === id)
  const others = sessionsOf(OTHER)
  const lesson = openId === OTHER && others.length ? { id: OTHER, title: 'Other discussions' } : data.lessons.find((l: any) => l.id === openId)
  const show = (id: string) => { setTab('yes'); setMsg(null); setParams({ lesson: id }); window.scrollTo(0, 0) }
  const cancel = async (s: any) => {
    if (!window.confirm('Cancel this scheduled discussion?')) return
    const { error } = await supabase.from('discussion_sessions').delete().eq('id', s.id)
    setMsg(error ? null : 'Discussion cancelled.'); if (error) window.alert(error.message); reload()
  }

  return (
    <>
      {!lesson ? <>
        <Hero title={isManager ? 'Lessons & Discussions' : 'Lesson Discussions'}
          eyebrow={<><span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20"><MessagesSquare size={17} /></span> Open a lesson to see its details</>}
          side={isManager ? <button className={heroBtn} onClick={() => setAdding(true)}><Plus size={16} /> Add lesson</button>
            : <button className={heroBtn} onClick={() => setPlanFor({ lesson: data.lessons[0] ?? null })}><CalendarClock size={16} /> Schedule discussion</button>} />
        {msg && <Success>{msg}</Success>}
        {!data.lessons.length && <Card><Empty>No lessons yet.{isManager && ' Add this week\'s lesson to track who watched it.'}</Empty></Card>}
        <ul className="grid gap-3 lg:grid-cols-2">
          {data.lessons.map((l: any, i: number) => <li key={l.id} className="min-w-0"><LessonRow title={l.title} onClick={() => show(l.id)}
            tile={<DateTile ts={l.released_on} tone={i ? 'bg-violet-400' : 'bg-gradient-to-br from-fuchsia-500 to-brand-700'} />}
            due={!isManager && sessionsOf(l.id).some(overdue)} /></li>)}
          {others.length > 0 && <li className="min-w-0"><LessonRow title="Other discussions" onClick={() => show(OTHER)} due={!isManager && others.some(overdue)}
            tile={<IconTile icon={MessagesSquare} hue="sky" size={22} className="h-14 w-14 rounded-2xl" />} /></li>}
        </ul>
      </> : <>
        <button className="btn-secondary mb-3 !py-1.5" onClick={() => { setMsg(null); setParams({}) }}><ArrowLeft size={16} /> All lessons</button>
        <LessonPage key={lesson.id} lesson={lesson} tab={lesson.id === OTHER ? 'talks' : tab} setTab={setTab} pool={myGroup} sessions={sessionsOf(lesson.id)}
          supervisors={isManager ? supervisors : supervisors.filter((x) => x.id === me.id)} assistants={assistants} people={people} msg={msg} isManager={isManager}
          onEditLesson={() => setEditLesson(lesson)} onAdd={() => setLogFor(lesson.id === OTHER ? {} : lesson)} onLog={setEditing}
          onPlan={(session?: any) => setPlanFor({ lesson: lesson.id === OTHER ? null : lesson, session })} onCancel={cancel} />
      </>}
      <AddLesson open={adding} onClose={() => setAdding(false)} onDone={() => { setAdding(false); setMsg('Lesson added.'); reload() }} />
      {editLesson && <AddLesson key={editLesson.id} open lesson={editLesson} onClose={() => setEditLesson(null)} onDone={() => { setEditLesson(null); setMsg('Lesson updated.'); reload() }} />}
      <LogSession lesson={logFor} group={myGroup} lessons={data.lessons} onClose={() => setLogFor(null)} onDone={() => { setLogFor(null); setMsg('Session saved.'); reload() }} />
      {editing && <LogSession lesson={editing} session={editing}
        group={editing.status === 'scheduled' ? (isManager ? assistants.filter((a) => a.discussion_supervisor_id === editing.supervisor_id) : myGroup) : team.data.filter((a) => editing.discussion_attendance.some((x: any) => x.assistant_id === a.id))}
        lessons={data.lessons} onClose={() => setEditing(null)} onDone={() => { setEditing(null); setMsg('Session updated.'); reload() }} />}
      {planFor && <PlanModal key={planFor.session?.id ?? planFor.lesson?.id ?? 'new'} lesson={planFor.lesson} session={planFor.session} lessons={data.lessons}
        onClose={() => setPlanFor(null)} onDone={(m: string) => { setPlanFor(null); setMsg(m); reload() }} />}
    </>
  )
}

function LessonRow({ title, tile, due, onClick }: any) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-4 rounded-3xl bg-white p-3 pr-4 text-left shadow-sm ring-1 ring-slate-200 transition hover:shadow-md hover:ring-violet-300">
      {tile}
      <span className="min-w-0 flex-1"><span className="line-clamp-2 font-bold text-slate-900" dir="auto">{title}</span>
        {due && <span className="mt-1 block"><Badge tone="red">Discussion details not logged</Badge></span>}</span>
      <ChevronRight size={20} className="shrink-0 text-slate-400" />
    </button>
  )
}

function LessonPage({ lesson: l, tab, setTab, pool, sessions, supervisors, assistants, people, msg, isManager, onEditLesson, onAdd, onLog, onPlan, onCancel }: any) {
  const [about, setAbout] = useState(false)
  const at = new Map<string, string>((l.lesson_views ?? []).map((v: any) => [v.user_id, v.watched_at]))
  const yes = pool.filter((a: any) => at.has(a.id)).sort(byName), no = pool.filter((a: any) => !at.has(a.id)).sort(byName)
  const other = l.id === OTHER
  const tabs: [Tab, number, string, string][] = [
    ['yes', yes.length, 'Watched', 'bg-emerald-600'], ['no', no.length, 'Not watched', 'bg-amber-600'], ['talks', sessions.length, 'Discussions', 'bg-brand-600']]
  const list = tab === 'yes' ? yes : no
  return (
    <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200">
      <header className="bg-gradient-to-r from-violet-100 via-fuchsia-50 to-amber-50 p-4 sm:px-6">
        <h1 className="text-xl font-bold text-slate-900" dir="auto">{l.title}</h1>
        {!other && <>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">{fmtDate(l.released_on)}{l.watch_deadline && <Badge tone="amber">Watch by {fmtDate(l.watch_deadline)}</Badge>}</div>
          <div className="mt-3 flex flex-wrap gap-2">
            {l.link && <a href={l.link} target="_blank" className="btn-secondary !py-1.5"><ExternalLink size={14} /> Open lesson</a>}
            {l.description && <button className="btn-secondary !py-1.5" aria-expanded={about} onClick={() => setAbout(!about)}>About <ChevronDown size={14} className={about ? 'rotate-180' : ''} /></button>}
            {isManager && <button className="btn-secondary !py-1.5" onClick={onEditLesson}><Pencil size={14} /> Edit</button>}
          </div>
          {about && <p dir="auto" className="mt-3 whitespace-pre-wrap rounded-xl bg-white/80 p-3 text-sm text-slate-700">{l.description}</p>}
        </>}
      </header>
      <div className="p-4 sm:p-6">
        {msg && <Success>{msg}</Success>}
        {!other && <div className="mb-4 grid grid-cols-3 gap-2" role="tablist">{tabs.map(([k, n, label, on]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`min-w-0 rounded-2xl px-1 py-2.5 text-center transition ${tab === k ? `${on} text-white shadow-md` : 'bg-slate-50 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'}`}>
            <span className="block text-2xl font-bold leading-none">{n}</span><span className="mt-1 block text-xs font-semibold">{label}</span>
          </button>))}</div>}
        {tab !== 'talks' ? (!list.length ? <Empty>{!pool.length ? 'No assistants are assigned to your discussion group yet.' : tab === 'yes' ? 'Nobody watched it yet.' : 'Everyone watched it.'}</Empty>
          : <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">{list.map((a: any) => (
            <li key={a.id} className={`flex min-w-0 items-center gap-2 rounded-2xl p-2 ${tab === 'yes' ? 'bg-emerald-50' : 'bg-amber-50'}`}>
              <Face name={a.full_name} size="h-8 w-8 text-[11px]" />
              <span className="min-w-0 flex-1"><span className="line-clamp-2 text-sm font-semibold leading-tight text-slate-800">{a.full_name}</span>
                {tab === 'yes' && <span className="block truncate text-[11px] text-slate-500">{fmtDateTime(at.get(a.id)!)}</span>}</span>
            </li>))}</ul>)
        : <>
          <Discussions sessions={sessions} supervisors={supervisors} assistants={assistants} people={people} watched={other ? null : at} isManager={isManager} onLog={onLog} onPlan={onPlan} onCancel={onCancel} />
          <div className="mt-4 flex flex-wrap gap-2">
            {!isManager && !other && !sessions.length && <button className="btn-primary" onClick={() => onPlan()}><CalendarClock size={16} /> Schedule discussion</button>}
            <button className="btn-secondary" onClick={onAdd}><Plus size={16} /> Add discussion session</button>
          </div>
        </>}
      </div>
    </section>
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

const overdue = (s: any) => s.status === 'scheduled' && new Date(s.held_at) < new Date()

/** One line per supervisor (manager) or per session; opening it shows who came, participation and feedback. */
function Discussions({ sessions, supervisors, assistants, people, watched, isManager, onLog, onPlan, onCancel }: any) {
  const groupOf = (id: string) => assistants.filter((a: any) => a.discussion_supervisor_id === id).sort(byName)
  // Supervisors who still have to plan theirs are listed too, but only under a lesson.
  const missing = watched && isManager ? supervisors.filter((x: any) => x.active && groupOf(x.id).length && !sessions.some((s: any) => s.supervisor_id === x.id)) : []
  const [open, setOpen] = useState<string | null>(!isManager && sessions.length === 1 ? sessions[0].id : null)
  if (!sessions.length && !missing.length) return <Empty>Not scheduled yet. Press "Schedule discussion" to tell your group when it will be.</Empty>
  return (
    <ul className="space-y-2">
      {sessions.map((s: any) => {
        const done = s.status === 'done', late = overdue(s), isOpen = open === s.id
        const att = [...s.discussion_attendance].sort((a: any, b: any) => Number(b.attended) - Number(a.attended) || (people[a.assistant_id]?.full_name ?? '').localeCompare(people[b.assistant_id]?.full_name ?? ''))
        const came = att.filter((a: any) => a.attended).length
        const rows = done ? att : groupOf(s.supervisor_id).map((a: any) => ({ assistant_id: a.id }))
        return (
          <li key={s.id} className={`min-w-0 overflow-hidden rounded-2xl ring-1 ${late ? 'ring-rose-300' : 'ring-slate-200'}`}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)} className={`flex w-full min-w-0 items-center gap-3 p-3 text-left ${isOpen ? 'bg-slate-50' : ''}`}>
              <Face name={people[s.supervisor_id]?.full_name} />
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-slate-800">{people[s.supervisor_id]?.full_name ?? '—'}</span>
                <span className="block text-xs text-slate-500">{fmtDateTime(s.held_at)}</span></span>
              {done ? <Badge tone="green">{came}/{att.length} attended</Badge> : late ? <Badge tone="red">Not logged</Badge> : <Badge tone="blue">Scheduled</Badge>}
              <ChevronDown size={16} className={`shrink-0 text-slate-400 ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {isOpen && <div className="space-y-3 bg-slate-50 px-3 pb-3 text-sm">
              {s.title && <div className="font-semibold" dir="auto">{s.title}</div>}
              {s.meeting_link && <a href={s.meeting_link} target="_blank" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 underline"><Video size={14} /> Meeting link</a>}
              {s.notes && <p className="whitespace-pre-wrap rounded-xl bg-amber-50 p-3" dir="auto"><b>Notes:</b> {s.notes}</p>}
              <ul className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200">{rows.map((r: any) => (
                <li key={r.assistant_id} className="px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Face name={people[r.assistant_id]?.full_name} size="h-7 w-7 text-[10px]" faded={done && !r.attended} />
                    <span className="min-w-0 flex-1 truncate font-medium">{people[r.assistant_id]?.full_name ?? '—'}</span>
                    {done ? r.attended ? <Badge tone="green">Attended{r.participation ? ` · ${r.participation}/5` : ''}</Badge> : <Badge tone="red">Absent</Badge>
                      : watched && <span className={`text-xs font-semibold ${watched.has(r.assistant_id) ? 'text-emerald-700' : 'text-amber-700'}`}>{watched.has(r.assistant_id) ? 'Watched' : 'Not watched'}</span>}
                  </div>
                  {r.note && <p className="mt-1 whitespace-pre-wrap pl-9 text-xs text-slate-600" dir="auto">{r.note}</p>}
                </li>))}</ul>
              <div className="flex flex-wrap items-center gap-2">
                <button className={`${done ? 'btn-secondary' : 'btn-primary'} !px-3 !py-1.5 text-xs`} onClick={() => onLog(s)}><Pencil size={13} /> {done ? 'Edit details' : 'Log details'}</button>
                {!done && !isManager && <><button className="btn-secondary !px-3 !py-1.5 text-xs" onClick={() => onPlan(s)}><CalendarClock size={13} /> Change time</button>
                  <button className="px-2 py-1.5 text-xs text-rose-600 underline" onClick={() => onCancel(s)}>Cancel</button></>}
              </div>
            </div>}
          </li>)
      })}
      {missing.map((x: any) => <li key={x.id} className="flex min-w-0 items-center gap-3 rounded-2xl p-3 ring-1 ring-slate-200">
        <Face name={x.full_name} faded /><span className="min-w-0 flex-1 truncate font-semibold text-slate-600">{x.full_name}</span><Badge tone="amber">Not scheduled</Badge></li>)}
    </ul>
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
