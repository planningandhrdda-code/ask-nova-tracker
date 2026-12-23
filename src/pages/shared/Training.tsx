import { useMemo, useState } from 'react'
import { CalendarDays, Check, Clock, ExternalLink, Flag, GraduationCap, Hammer, MessageCircle, Pencil, Plus, PlayCircle, Sparkles, Star, Trash2, Users, Video } from 'lucide-react'
import { supabase, type Profile } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad, byId, useTeam } from '../../lib/hooks'
import { ErrorBox, Field, Loading, Modal, PageHeader } from '../../lib/ui'
import { addDays, fmtDate, todayCairo, TZ } from '../../lib/time'

type Plan = { id: string; title: string; description: string | null; start_date: string; end_date: string | null; archived: boolean; created_at: string }
type Item = { id: string; plan_id: string; kind: 'session' | 'workshop'; title: string; description: string | null; link: string | null; due_date: string | null; discussion_at: string | null; discussion_by: string | null; discussion_link: string | null; position: number }
type Prog = { item_id: string; trainee_id: string; watched_at: string | null; attended: boolean | null; note: string | null; rating: number | null }

const local = (ts?: string | null) => (ts ? new Date(ts).toLocaleString('sv-SE').replace(' ', 'T').slice(0, 16) : '')
const cairoDate = (ts: string) => new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ })
const fmtWhen = (ts: string) => new Date(ts).toLocaleString('en-GB', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
const initials = (n?: string) => (n ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
const daysBetween = (a: string, b: string) => Math.round((new Date(b + 'T12:00:00Z').getTime() - new Date(a + 'T12:00:00Z').getTime()) / 86400000)
/** The day an item happens on: the discussion / workshop day, else the watch-by day. */
const itemDay = (i: Item) => (i.discussion_at ? cairoDate(i.discussion_at) : i.due_date)
/** A trainee is done with a session when they watched it and (if there is a discussion) attended it; with a workshop when they attended. */
const doneFor = (i: Item, p?: Prog) => !!p && (i.kind === 'workshop' ? !!p.attended : !!p.watched_at && (!i.discussion_at || !!p.attended))
const sortItems = (a: Item, b: Item) => (itemDay(a) ?? '9999').localeCompare(itemDay(b) ?? '9999') || (a.discussion_at ?? '').localeCompare(b.discussion_at ?? '') || a.position - b.position

export default function Training() {
  const { profile } = useAuth()
  const team = useTeam()
  const people = byId(team.data)
  const me = profile!
  const isTrainee = me.role === 'trainee'
  const canEdit = me.role === 'manager' || !!me.training_lead
  const data = useLoad(async () => {
    const [p, m, i, g] = await Promise.all([
      supabase.from('training_plans').select('*').order('start_date', { ascending: false }),
      supabase.from('training_plan_trainees').select('*'),
      supabase.from('training_items').select('*'),
      supabase.from('training_progress').select('*'),
    ])
    const err = p.error || m.error || i.error || g.error
    if (err) throw err
    return { plans: p.data as Plan[], members: m.data as { plan_id: string; trainee_id: string }[], items: i.data as Item[], progress: g.data as Prog[] }
  })
  const [sel, setSel] = useState<string | null>(null)
  const [editPlan, setEditPlan] = useState<Partial<Plan> | null>(null)
  const [editItem, setEditItem] = useState<Partial<Item> | null>(null)
  const [showOld, setShowOld] = useState(false)

  const d = data.data
  const plans = useMemo(() => (d?.plans ?? []).filter((p) => !isTrainee || d!.members.some((m) => m.plan_id === p.id && m.trainee_id === me.id)), [d, isTrainee, me.id])
  // Keep the page (and the scroll position) while refreshing after a save.
  if (!d || !team.data) return data.error ? <ErrorBox error={data.error} /> : <Loading />
  const active = plans.filter((p) => !p.archived)
  const shown = showOld ? plans : active
  const plan = plans.find((p) => p.id === sel) ?? active[0] ?? plans[0]
  const traineesOf = (pid: string) => d.members.filter((m) => m.plan_id === pid).map((m) => m.trainee_id).filter((id) => !isTrainee || id === me.id)
  const itemsOf = (pid: string) => d.items.filter((i) => i.plan_id === pid).sort(sortItems)
  const prog = (iid: string, tid: string) => d.progress.find((p) => p.item_id === iid && p.trainee_id === tid)
  const pct = (pid: string, tids = traineesOf(pid)) => {
    const its = itemsOf(pid); const total = its.length * tids.length
    return total ? Math.round((its.reduce((s, i) => s + tids.filter((t) => doneFor(i, prog(i.id, t))).length, 0) / total) * 100) : 0
  }
  // Things this supervisor runs (discussions / workshops) that haven't happened yet.
  const myTasks = !isTrainee ? d.items.filter((i) => i.discussion_by === me.id && (itemDay(i) ?? '') >= todayCairo()).sort(sortItems) : []

  return (
    <>
      <PageHeader title={<span className="flex items-center gap-2"><GraduationCap className="text-brand-600" /> Training</span>}
        subtitle={isTrainee ? `Welcome ${me.full_name.split(' ')[0]}! This is your training journey: watch each session, join its discussion and the workshops.`
          : canEdit ? 'Build the training plan: sessions to watch, their discussions and workshops. Everyone involved is notified.'
          : 'Training plans for the new team. You can see the discussions and workshops you run.'}
        actions={<>
          {plans.some((p) => p.archived) && <button className="btn-secondary" onClick={() => setShowOld(!showOld)}>{showOld ? 'Hide finished plans' : 'Show finished plans'}</button>}
          {canEdit && <button className="btn-primary" onClick={() => setEditPlan({ start_date: todayCairo() })}><Plus size={16} /> New plan</button>}
        </>} />

      {myTasks.length > 0 && (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 p-4">
          <div className="mb-2 flex items-center gap-2 font-semibold text-amber-900"><Sparkles size={18} /> You run {myTasks.length} training {myTasks.length > 1 ? 'activities' : 'activity'}</div>
          <div className="flex flex-wrap gap-2">{myTasks.map((i) => (
            <button key={i.id} onClick={() => setSel(i.plan_id)} className="rounded-xl bg-white/80 px-3 py-2 text-left text-sm shadow-sm ring-1 ring-amber-200 hover:bg-white">
              <div className="font-medium text-slate-800">{i.kind === 'workshop' ? '🛠 Workshop' : '💬 Discussion'} · {i.title}</div>
              <div className="text-xs text-slate-500">{i.discussion_at ? fmtWhen(i.discussion_at) : fmtDate(i.due_date)} · {d.plans.find((p) => p.id === i.plan_id)?.title}</div>
            </button>))}</div>
        </div>
      )}

      {plans.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/40 p-10 text-center">
          <GraduationCap size={44} className="mx-auto text-brand-400" />
          <div className="mt-3 font-semibold text-slate-700">{isTrainee ? 'Your training plan is being prepared.' : 'No training plans yet.'}</div>
          <div className="text-sm text-slate-500">{isTrainee ? 'You will get a notification as soon as your first session is added.' : canEdit ? 'Press “New plan”, add the trainees, then add sessions and workshops.' : 'The training lead adds the plans.'}</div>
        </div>
      ) : (<>
        {/* Plan cards */}
        {shown.length > 1 && <div className="mb-6 flex gap-3 overflow-x-auto pb-2">
          {shown.map((p) => { const on = p.id === plan?.id; const v = pct(p.id)
            return (
              <button key={p.id} onClick={() => setSel(p.id)} className={`flex min-w-[230px] items-center gap-3 rounded-2xl p-3 text-left transition ${on ? 'bg-brand-600 text-white shadow-lg' : 'bg-white ring-1 ring-slate-200 hover:ring-brand-300'}`}>
                <Ring value={v} size={48} light={on} />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{p.title}</div>
                  <div className={`text-xs ${on ? 'text-white/75' : 'text-slate-500'}`}>{fmtDate(p.start_date)}{p.end_date && ` → ${fmtDate(p.end_date)}`}{p.archived && ' · finished'}</div>
                  <div className={`text-xs ${on ? 'text-white/75' : 'text-slate-500'}`}>{traineesOf(p.id).length} trainee{traineesOf(p.id).length === 1 ? '' : 's'} · {itemsOf(p.id).length} steps</div>
                </div>
              </button>) })}
        </div>}
        {plan && <PlanView key={plan.id} plan={plan} items={itemsOf(plan.id)} trainees={traineesOf(plan.id)} people={people} prog={prog} pct={pct}
          me={me} canEdit={canEdit} isTrainee={isTrainee} onEditPlan={() => setEditPlan(plan)} onEditItem={setEditItem} reload={data.reload} />}
      </>)}

      <PlanModal value={editPlan} team={team.data ?? []} members={editPlan?.id ? d.members.filter((m) => m.plan_id === editPlan.id).map((m) => m.trainee_id) : []}
        onClose={() => setEditPlan(null)} onDone={(id) => { setEditPlan(null); if (id) setSel(id); data.reload() }} />
      <ItemModal value={editItem} team={team.data ?? []} onClose={() => setEditItem(null)} onDone={() => { setEditItem(null); data.reload() }} />
    </>
  )
}

function Ring({ value, size = 56, light, label }: { value: number; size?: number; light?: boolean; label?: string }) {
  const r = (size - 8) / 2; const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={6} className={light ? 'stroke-white/25' : 'stroke-slate-100'} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={6} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)}
          className={`transition-all duration-700 ${light ? 'stroke-white' : value >= 100 ? 'stroke-emerald-500' : 'stroke-brand-500'}`} />
      </svg>
      <div className={`absolute inset-0 flex items-center justify-center font-bold ${size < 52 ? 'text-[11px]' : 'text-sm'} ${light ? 'text-white' : 'text-slate-700'}`}>{label ?? `${value}%`}</div>
    </div>
  )
}

function Avatar({ name, tone = 'slate', title, size = 'h-8 w-8 text-xs' }: { name?: string; tone?: string; title?: string; size?: string }) {
  const tones: Record<string, string> = { slate: 'bg-slate-100 text-slate-500 ring-slate-200', green: 'bg-emerald-500 text-white ring-emerald-300', half: 'bg-sky-100 text-sky-700 ring-sky-300', brand: 'bg-brand-100 text-brand-700 ring-brand-200', red: 'bg-rose-100 text-rose-600 ring-rose-200' }
  return <span title={title ?? name} className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold ring-2 ${size} ${tones[tone] ?? tones.slate}`}>{initials(name)}</span>
}

type ViewProps = { plan: Plan; items: Item[]; trainees: string[]; people: Record<string, Profile>; prog: (i: string, t: string) => Prog | undefined; pct: (pid: string, tids?: string[]) => number
  me: Profile; canEdit: boolean; isTrainee: boolean; onEditPlan: () => void; onEditItem: (i: Partial<Item>) => void; reload: () => void }

function PlanView({ plan, items, trainees, people, prog, pct, me, canEdit, isTrainee, onEditPlan, onEditItem, reload }: ViewProps) {
  const today = todayCairo()
  const lastDay = plan.end_date ?? items.map(itemDay).filter(Boolean).sort().pop() ?? plan.start_date
  const totalDays = Math.max(1, daysBetween(plan.start_date, lastDay!) + 1)
  const dayNo = Math.min(totalDays, Math.max(0, daysBetween(plan.start_date, today) + 1))
  const overall = pct(plan.id, trainees)
  const next = items.find((i) => (itemDay(i) ?? '9999') >= today && trainees.some((t) => !doneFor(i, prog(i.id, t))))
  // Group the journey by week of the plan.
  const weeks: { no: number; from: string; items: Item[] }[] = []
  for (const i of items) {
    const day = itemDay(i)
    const no = day ? Math.max(1, Math.floor(daysBetween(plan.start_date, day) / 7) + 1) : 0
    let w = weeks.find((x) => x.no === no)
    if (!w) { w = { no, from: addDays(plan.start_date, (no - 1) * 7), items: [] }; weeks.push(w) }
    w.items.push(i)
  }
  weeks.sort((a, b) => (a.no || 999) - (b.no || 999))

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-600 p-6 text-white shadow-xl">
        <div className="pointer-events-none absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-16 right-24 h-40 w-40 rounded-full bg-white/10" />
        <div className="relative flex flex-wrap items-center gap-6">
          <Ring value={overall} size={92} light label={`${overall}%`} />
          <div className="min-w-[230px] flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-white/70">{isTrainee ? 'Your training plan' : 'Training plan'}{plan.archived && ' · finished'}</div>
            <h2 className="text-2xl font-bold">{plan.title}</h2>
            {plan.description && <p className="mt-1 max-w-2xl whitespace-pre-line text-sm text-white/85" dir="auto">{plan.description}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-white/85">
              <span className="flex items-center gap-1.5"><CalendarDays size={15} /> {fmtDate(plan.start_date)} → {fmtDate(lastDay)}</span>
              <span className="flex items-center gap-1.5"><PlayCircle size={15} /> {items.filter((i) => i.kind === 'session').length} sessions</span>
              <span className="flex items-center gap-1.5"><Hammer size={15} /> {items.filter((i) => i.kind === 'workshop').length} workshops</span>
            </div>
            <div className="mt-3 max-w-md">
              <div className="mb-1 flex justify-between text-xs text-white/75"><span>{dayNo === 0 ? `Starts in ${daysBetween(today, plan.start_date)} day(s)` : dayNo >= totalDays && today > lastDay! ? 'Plan time is over' : `Day ${dayNo} of ${totalDays}`}</span><span>{totalDays} days</span></div>
              <div className="h-2 rounded-full bg-white/20"><div className="h-2 rounded-full bg-white transition-all" style={{ width: `${(dayNo / totalDays) * 100}%` }} /></div>
            </div>
          </div>
          {canEdit && <div className="flex flex-col gap-2">
            <button className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-brand-700 shadow hover:bg-brand-50" onClick={() => onEditItem({ plan_id: plan.id, kind: 'session', position: items.length })}><PlayCircle size={15} className="mr-1 inline" /> Add session</button>
            <button className="rounded-xl bg-white/15 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/40 hover:bg-white/25" onClick={() => onEditItem({ plan_id: plan.id, kind: 'workshop', position: items.length })}><Hammer size={15} className="mr-1 inline" /> Add workshop</button>
            <button className="text-xs text-white/80 underline" onClick={onEditPlan}>Edit plan & trainees</button>
          </div>}
        </div>
        {!isTrainee && trainees.length > 0 && (
          <div className="relative mt-5 flex flex-wrap gap-2">
            {trainees.map((t) => { const v = pct(plan.id, [t])
              return <div key={t} className="flex items-center gap-2 rounded-full bg-white/15 py-1 pl-1 pr-3 text-sm ring-1 ring-white/25">
                <Avatar name={people[t]?.full_name} tone="brand" size="h-7 w-7 text-[11px]" /> {people[t]?.full_name ?? '—'} <span className="font-bold">{v}%</span>
              </div> })}
          </div>
        )}
        {!isTrainee && trainees.length === 0 && <div className="relative mt-4 text-sm text-white/80">No trainees in this plan yet{canEdit && ' — press “Edit plan & trainees”'}.</div>}
      </div>

      {overall === 100 && items.length > 0 && (
        <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800 ring-1 ring-emerald-200"><Flag /> <b>{isTrainee ? 'You finished your training plan. Well done! 🎉' : 'Everyone finished this plan. 🎉'}</b></div>
      )}

      {/* Up next */}
      {next && <NextUp item={next} people={people} me={me} />}

      {/* Journey */}
      {items.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">No sessions or workshops yet.{canEdit && ' Use “Add session” / “Add workshop”.'}</div>
      ) : (
        <div className="rounded-3xl bg-white p-4 ring-1 ring-slate-200 sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold text-slate-800">The journey</h3>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Session</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Workshop</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Done</span>
            </div>
          </div>
          {weeks.map((w) => (
            <div key={w.no} className="mb-2">
              <div className="mb-3 ml-1 inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{w.no ? `Week ${w.no} · from ${fmtDate(w.from)}` : 'No date yet'}</div>
              <ol className="relative ml-5 border-l-2 border-dashed border-slate-200 pb-2">
                {w.items.map((i) => <Step key={i.id} item={i} trainees={trainees} people={people} prog={prog} me={me} canEdit={canEdit} isTrainee={isTrainee} onEdit={() => onEditItem(i)} reload={reload} />)}
              </ol>
            </div>
          ))}
          <div className="ml-1 flex items-center gap-2 text-sm font-semibold text-slate-400"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100"><Flag size={16} /></span> Finish line{plan.end_date && ` · ${fmtDate(plan.end_date)}`}</div>
        </div>
      )}
    </div>
  )
}

function NextUp({ item, people, me }: { item: Item; people: Record<string, Profile>; me: Profile }) {
  const day = itemDay(item)!
  const n = daysBetween(todayCairo(), day)
  const when = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`
  const ws = item.kind === 'workshop'
  return (
    <div className={`flex flex-wrap items-center gap-4 rounded-2xl p-4 ring-1 ${ws ? 'bg-amber-50 ring-amber-200' : 'bg-sky-50 ring-sky-200'}`}>
      <div className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl text-white shadow ${ws ? 'bg-amber-500' : 'bg-sky-500'}`}>
        <span className="text-[10px] font-semibold uppercase">{new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'short' })}</span>
        <span className="text-xl font-bold leading-none">{Number(day.slice(8))}</span>
      </div>
      <div className="min-w-[180px] flex-1">
        <div className={`text-xs font-bold uppercase tracking-wide ${ws ? 'text-amber-700' : 'text-sky-700'}`}>Up next · {when}</div>
        <div className="font-semibold text-slate-800">{ws ? '🛠 ' : '🎬 '}{item.title}</div>
        <div className="text-sm text-slate-600">
          {item.discussion_at ? `${ws ? 'Workshop' : 'Discussion'} ${fmtWhen(item.discussion_at)}` : `Watch by ${fmtDate(item.due_date)}`}
          {item.discussion_by && ` · with ${item.discussion_by === me.id ? 'you' : people[item.discussion_by]?.full_name ?? '—'}`}
        </div>
      </div>
      {item.discussion_link && <a href={item.discussion_link} target="_blank" rel="noreferrer" className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"><Video size={14} className="mr-1 inline" /> Join</a>}
      {item.link && <a href={item.link} target="_blank" rel="noreferrer" className={`rounded-xl px-4 py-2 text-sm font-semibold text-white ${ws ? 'bg-amber-500 hover:bg-amber-600' : 'bg-sky-500 hover:bg-sky-600'}`}>Open <ExternalLink size={14} className="inline" /></a>}
    </div>
  )
}

function Step({ item, trainees, people, prog, me, canEdit, isTrainee, onEdit, reload }: { item: Item; trainees: string[]; people: Record<string, Profile>; prog: (i: string, t: string) => Prog | undefined
  me: Profile; canEdit: boolean; isTrainee: boolean; onEdit: () => void; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const today = todayCairo()
  const ws = item.kind === 'workshop'
  const day = itemDay(item)
  const allDone = trainees.length > 0 && trainees.every((t) => doneFor(item, prog(item.id, t)))
  const isToday = day === today
  const late = !!day && day < today && !allDone
  const canMark = canEdit || item.discussion_by === me.id || me.role === 'manager'
  const discPassed = !!item.discussion_at && new Date(item.discussion_at) <= new Date()
  const mine = prog(item.id, me.id)

  async function save(tid: string, patch: Partial<Prog>) {
    setBusy(true); setErr(null)
    const { error } = await supabase.from('training_progress').upsert({ item_id: item.id, trainee_id: tid, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'item_id,trainee_id' })
    setBusy(false)
    if (error) setErr(error.message); else reload()
  }
  // Staff tap a trainee: not yet -> attended -> absent -> not yet.
  const cycle = (tid: string) => { const p = prog(item.id, tid); const attended = p?.attended == null ? true : p.attended ? false : null; save(tid, attended ? { attended } : { attended, rating: null }) }
  const hasDisc = !ws && !!item.discussion_at
  const rated = hasDisc ? trainees.filter((t) => { const p = prog(item.id, t); return p?.attended && (canMark || p.rating) }) : []

  const node = allDone ? 'bg-emerald-500 text-white ring-emerald-100' : isToday ? 'bg-brand-600 text-white ring-brand-200 animate-pulse' : late ? 'bg-rose-500 text-white ring-rose-100'
    : ws ? 'bg-amber-500 text-white ring-amber-100' : 'bg-sky-500 text-white ring-sky-100'
  return (
    <li className="mb-5 ml-7">
      <span className={`absolute -left-[19px] flex h-9 w-9 items-center justify-center rounded-full ring-4 ${node}`}>
        {allDone ? <Check size={18} /> : ws ? <Hammer size={16} /> : <PlayCircle size={18} />}
      </span>
      <div className={`rounded-2xl border p-4 transition hover:shadow-md ${isToday ? 'border-brand-300 bg-brand-50/50' : ws ? 'border-amber-200 bg-amber-50/30' : 'border-slate-200 bg-white'}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${ws ? 'bg-amber-100 text-amber-700' : 'bg-sky-100 text-sky-700'}`}>{ws ? 'Workshop' : 'Session'}</span>
              {isToday && <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-bold text-white">TODAY</span>}
              {late && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">Late</span>}
              {item.discussion_by === me.id && !isTrainee && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-slate-900">{ws ? 'You present it' : 'You lead the discussion'}</span>}
            </div>
            <div className="mt-1 text-base font-semibold text-slate-800" dir="auto">{item.title}</div>
            {item.description && <p className="mt-1 whitespace-pre-line text-sm text-slate-600" dir="auto">{item.description}</p>}
          </div>
          {canEdit && <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Edit" onClick={onEdit}><Pencil size={15} /></button>}
        </div>

        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {!ws && item.due_date && <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2"><PlayCircle size={16} className="text-sky-500" /> <span>Watch by <b>{fmtDate(item.due_date)}</b></span></div>}
          {item.discussion_at && <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">{ws ? <Clock size={16} className="text-amber-500" /> : <MessageCircle size={16} className="text-brand-500" />} <span>{ws ? 'Workshop' : 'Discussion'} <b>{fmtWhen(item.discussion_at)}</b></span></div>}
          {ws && !item.discussion_at && item.due_date && <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2"><Clock size={16} className="text-amber-500" /> <span>On <b>{fmtDate(item.due_date)}</b></span></div>}
          {item.discussion_by && <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2"><Avatar name={people[item.discussion_by]?.full_name} tone="brand" size="h-6 w-6 text-[10px]" /> <span>{ws ? 'Presented by' : 'Discussion with'} <b>{item.discussion_by === me.id ? 'you' : people[item.discussion_by]?.full_name ?? '—'}</b></span></div>}
          {item.link && <a href={item.link} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-brand-700 hover:bg-brand-50"><ExternalLink size={16} /> <span className="truncate">{ws ? 'Workshop link' : 'Open the session'}</span></a>}
          {hasDisc && <DiscussionLink item={item} canEdit={canMark && !isTrainee} reload={reload} />}
        </div>

        {/* Trainee: own progress */}
        {isTrainee && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!ws && (mine?.watched_at
              ? <button className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 ring-1 ring-emerald-200" disabled={busy} onClick={() => confirm('Mark it as not watched?') && save(me.id, { watched_at: null })}><Check size={15} className="inline" /> Watched · {new Date(mine.watched_at).toLocaleDateString('en-GB', { timeZone: TZ, day: '2-digit', month: 'short' })}</button>
              : <button className="btn-primary" disabled={busy} onClick={() => save(me.id, { watched_at: new Date().toISOString() })}><PlayCircle size={15} /> I watched it</button>)}
            {(ws || item.discussion_at) && <span className={`rounded-xl px-3 py-2 text-sm ${mine?.attended ? 'bg-emerald-50 text-emerald-700' : mine?.attended === false ? 'bg-rose-50 text-rose-700' : 'bg-slate-50 text-slate-500'}`}>
              {mine?.attended ? `✓ Attended the ${ws ? 'workshop' : 'discussion'}` : mine?.attended === false ? `Marked absent from the ${ws ? 'workshop' : 'discussion'}` : `${ws ? 'Workshop' : 'Discussion'}: ${discPassed ? 'waiting for attendance' : 'coming up'}`}</span>}
            {hasDisc && mine?.attended && mine.rating && <span className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">Your rating <Stars value={mine.rating} /></span>}
          </div>
        )}

        {/* Staff: every trainee's state */}
        {!isTrainee && trainees.length > 0 && (
          <div className="mt-3 border-t border-slate-100 pt-3">
            <div className="mb-2 text-xs text-slate-500">{canMark && (ws || item.discussion_at) ? 'Tap a name to mark attendance (attended → absent → not set).' : 'Trainees'}</div>
            <div className="flex flex-wrap gap-2">
              {trainees.map((t) => { const p = prog(item.id, t); const done = doneFor(item, p)
                const tone = done ? 'green' : p?.attended === false ? 'red' : p?.watched_at || p?.attended ? 'half' : 'slate'
                const bits = [!ws && (p?.watched_at ? 'watched' : 'not watched'), (ws || item.discussion_at) && (p?.attended ? 'attended' : p?.attended === false ? 'absent' : 'attendance not set')].filter(Boolean).join(' · ')
                const Tag = canMark && (ws || item.discussion_at) ? 'button' : 'div'
                return <Tag key={t} disabled={busy} onClick={Tag === 'button' ? () => cycle(t) : undefined}
                  className={`flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-xs ring-1 ${done ? 'bg-emerald-50 ring-emerald-200' : p?.attended === false ? 'bg-rose-50 ring-rose-200' : 'bg-white ring-slate-200'} ${Tag === 'button' ? 'hover:ring-brand-300' : ''}`}>
                  <Avatar name={people[t]?.full_name} tone={tone} size="h-6 w-6 text-[10px]" />
                  <span><span className="font-medium text-slate-700">{people[t]?.full_name?.split(' ')[0] ?? '—'}</span> <span className="text-slate-400">· {bits}</span></span>
                </Tag> })}
            </div>
            {rated.length > 0 && (
              <div className="mt-3 rounded-xl bg-amber-50/70 p-3">
                <div className="mb-2 text-xs font-semibold text-amber-800">{canMark ? 'Rate each trainee in the discussion (they see their own rating)' : 'Discussion rating'}</div>
                <div className="space-y-1.5">{rated.map((t) => { const p = prog(item.id, t)
                  return <div key={t} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="w-32 truncate font-medium text-slate-700">{people[t]?.full_name ?? '—'}</span>
                    <Stars value={p?.rating ?? 0} busy={busy} onPick={canMark ? (n) => save(t, { attended: true, rating: p?.rating === n ? null : n }) : undefined} />
                    <span className="text-xs text-slate-500">{p?.rating ? `${p.rating}/5` : 'not rated'}</span>
                  </div> })}</div>
              </div>
            )}
          </div>
        )}
        <ErrorBox error={err} />
      </div>
    </li>
  )
}

function Stars({ value, onPick, busy }: { value: number; onPick?: (n: number) => void; busy?: boolean }) {
  return <span className="inline-flex" role={onPick ? undefined : 'img'} aria-label={onPick ? undefined : `${value} out of 5`}>{[1, 2, 3, 4, 5].map((n) => {
    const star = <Star size={onPick ? 20 : 16} className={n <= value ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} />
    return onPick ? <button key={n} type="button" disabled={busy} aria-label={`${n} star${n > 1 ? 's' : ''}`} className="p-1 transition hover:scale-110" onClick={() => onPick(n)}>{star}</button> : <span key={n}>{star}</span> })}</span>
}

/** The discussion's meeting link: whoever runs it (or the training lead) adds it, trainees join from it. */
function DiscussionLink({ item, canEdit, reload }: { item: Item; canEdit: boolean; reload: () => void }) {
  const [edit, setEdit] = useState(false)
  const [link, setLink] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    const { error } = await supabase.rpc('set_training_discussion_link', { p_item: item.id, p_link: link })
    setBusy(false)
    if (error) return setErr(error.message)
    setEdit(false); reload()
  }
  const open = () => { setLink(item.discussion_link ?? ''); setErr(null); setEdit(true) }
  if (edit) return (
    <form onSubmit={save} className="rounded-xl bg-brand-50 p-3 sm:col-span-2">
      <div className="mb-1.5 text-xs font-semibold text-brand-700">Discussion meeting link</div>
      <div className="flex flex-wrap gap-2">
        <input className="input min-w-0 flex-1 basis-48" type="url" pattern="https?://.+" title="A link that starts with https://" autoFocus placeholder="Google Meet / Zoom link" value={link} onChange={(e) => setLink(e.target.value)} />
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save link'}</button>
        <button type="button" className="btn-secondary" onClick={() => setEdit(false)}>Cancel</button>
      </div>
      <ErrorBox error={err} />
    </form>)
  if (item.discussion_link) return (
    <div className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2">
      <a href={item.discussion_link} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-2 font-semibold text-brand-700 hover:underline"><Video size={16} className="shrink-0" /> <span className="truncate">Join the discussion</span></a>
      {canEdit && <button type="button" title="Change the meeting link" className="p-1 text-slate-400 hover:text-slate-700" onClick={open}><Pencil size={14} /></button>}
    </div>)
  return canEdit ? <button type="button" onClick={open} className="flex items-center gap-2 rounded-xl border border-dashed border-brand-200 px-3 py-2 font-semibold text-brand-700 hover:bg-brand-50"><Video size={16} /> Add meeting link</button> : null
}

function PlanModal({ value, team, members, onClose, onDone }: { value: Partial<Plan> | null; team: Profile[]; members: string[]; onClose: () => void; onDone: (id?: string) => void }) {
  const [v, setV] = useState<any>({})
  const [sel, setSel] = useState<string[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadedFor, setLoadedFor] = useState<any>(null)
  if (value && loadedFor !== value) { setLoadedFor(value); setV({ ...value }); setSel(members); setErr(null) }
  const trainees = team.filter((p) => p.active && p.role === 'trainee')
  const others = team.filter((p) => p.active && p.role === 'assistant' && (p.is_newcomer || sel.includes(p.id)))
  const toggle = (id: string) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id])
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      const row = { title: v.title, description: v.description || null, start_date: v.start_date, end_date: v.end_date || null, archived: !!v.archived }
      let id = v.id as string | undefined
      if (id) { const { error } = await supabase.from('training_plans').update(row).eq('id', id); if (error) throw error }
      else { const { data, error } = await supabase.from('training_plans').insert(row).select('id').single(); if (error) throw error; id = data.id }
      const add = sel.filter((x) => !members.includes(x)).map((t) => ({ plan_id: id, trainee_id: t }))
      const del = members.filter((x) => !sel.includes(x))
      if (add.length) { const { error } = await supabase.from('training_plan_trainees').insert(add); if (error) throw error }
      if (del.length) { const { error } = await supabase.from('training_plan_trainees').delete().eq('plan_id', id!).in('trainee_id', del); if (error) throw error }
      onDone(id)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  async function remove() {
    if (!confirm(`Delete the plan “${v.title}” with all its sessions, workshops and progress?`)) return
    setBusy(true)
    const { error } = await supabase.from('training_plans').delete().eq('id', v.id)
    setBusy(false)
    if (error) setErr(error.message); else onDone()
  }
  const Chip = ({ p }: { p: Profile }) => (
    <button type="button" onClick={() => toggle(p.id)} className={`flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm ring-1 ${sel.includes(p.id) ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:ring-brand-300'}`}>
      <Avatar name={p.full_name} tone={sel.includes(p.id) ? 'brand' : 'slate'} size="h-6 w-6 text-[10px]" /> {p.full_name} {sel.includes(p.id) && <Check size={14} />}
    </button>)
  return (
    <Modal open={!!value} onClose={onClose} title={v.id ? 'Edit training plan' : 'New training plan'}>
      <form className="space-y-3" onSubmit={save}>
        <Field label="Plan name"><input className="input" required dir="auto" placeholder="e.g. New assistants – January" value={v.title ?? ''} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="About this plan (optional)"><textarea className="input min-h-20" dir="auto" value={v.description ?? ''} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Starts"><input className="input" type="date" required value={v.start_date ?? ''} onChange={(e) => setV({ ...v, start_date: e.target.value })} /></Field>
          <Field label="Ends (optional)"><input className="input" type="date" value={v.end_date ?? ''} min={v.start_date} onChange={(e) => setV({ ...v, end_date: e.target.value })} /></Field>
        </div>
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-sm font-medium text-slate-700"><Users size={15} /> Trainees ({sel.length})</div>
          {trainees.length === 0 && others.length === 0 && <p className="text-sm text-slate-500">Nobody is in training yet. In Team, edit the person and set Status = Training.</p>}
          <div className="flex flex-wrap gap-2">{trainees.map((p) => <Chip key={p.id} p={p} />)}</div>
          {others.length > 0 && <><div className="mb-1 mt-3 text-xs text-slate-500">Assistants marked as newcomers</div><div className="flex flex-wrap gap-2">{others.map((p) => <Chip key={p.id} p={p} />)}</div></>}
        </div>
        {v.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!v.archived} onChange={(e) => setV({ ...v, archived: e.target.checked })} /> Training finished (move to finished plans)</label>}
        <ErrorBox error={err} />
        <div className="flex gap-2">
          <button className="btn-primary flex-1" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          {v.id && <button type="button" className="btn-secondary text-rose-600" disabled={busy} onClick={remove}><Trash2 size={15} /> Delete</button>}
        </div>
      </form>
    </Modal>
  )
}

function ItemModal({ value, team, onClose, onDone }: { value: Partial<Item> | null; team: Profile[]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState<any>({})
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadedFor, setLoadedFor] = useState<any>(null)
  if (value && loadedFor !== value) { setLoadedFor(value); setV({ ...value, discussion_at: local(value.discussion_at) }); setErr(null) }
  const ws = v.kind === 'workshop'
  const leaders = team.filter((p) => p.active && (p.role === 'supervisor' || p.role === 'manager'))
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      const row = { plan_id: v.plan_id, kind: v.kind, title: v.title, description: v.description || null, link: v.link || null, due_date: v.due_date || null,
        discussion_at: v.discussion_at ? new Date(v.discussion_at).toISOString() : null, discussion_by: v.discussion_by || null, discussion_link: v.kind === 'session' ? v.discussion_link || null : null, position: v.position ?? 0 }
      if (!row.due_date && !row.discussion_at) throw new Error(ws ? 'Pick the workshop day and time.' : 'Pick the day to watch it by or the discussion time.')
      const { error } = v.id ? await supabase.from('training_items').update(row).eq('id', v.id) : await supabase.from('training_items').insert(row)
      if (error) throw error
      onDone()
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  async function remove() {
    if (!confirm(`Delete “${v.title}”?`)) return
    setBusy(true)
    const { error } = await supabase.from('training_items').delete().eq('id', v.id)
    setBusy(false)
    if (error) setErr(error.message); else onDone()
  }
  return (
    <Modal open={!!value} onClose={onClose} title={v.id ? `Edit ${ws ? 'workshop' : 'session'}` : `Add ${ws ? 'a workshop' : 'a session'}`}>
      <form className="space-y-3" onSubmit={save}>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          {(['session', 'workshop'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setV({ ...v, kind: k })} className={`rounded-lg py-2 text-sm font-semibold ${v.kind === k ? (k === 'workshop' ? 'bg-amber-500 text-white shadow' : 'bg-sky-500 text-white shadow') : 'text-slate-500'}`}>
              {k === 'workshop' ? '🛠 Workshop' : '🎬 Session'}</button>))}
        </div>
        <Field label={ws ? 'Workshop title' : 'Session title'}><input className="input" required dir="auto" value={v.title ?? ''} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label={ws ? 'What is it about?' : 'What will they learn? (optional)'}><textarea className="input min-h-20" dir="auto" value={v.description ?? ''} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <Field label={ws ? 'Meeting link (optional)' : 'Session link (optional)'}><input className="input" type="url" placeholder="https://…" value={v.link ?? ''} onChange={(e) => setV({ ...v, link: e.target.value })} /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {!ws && <Field label="Watch it by"><input className="input" type="date" value={v.due_date ?? ''} onChange={(e) => setV({ ...v, due_date: e.target.value })} /></Field>}
          <Field label={ws ? 'Day and time' : 'Discussion day and time'}><input className="input" type="datetime-local" required={ws} value={v.discussion_at ?? ''} onChange={(e) => setV({ ...v, discussion_at: e.target.value })} /></Field>
          <Field label={ws ? 'Who presents it?' : 'Who runs the discussion?'}><select className="input" value={v.discussion_by ?? ''} onChange={(e) => setV({ ...v, discussion_by: e.target.value })}>
            <option value="">—</option>{leaders.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
        </div>
        {!ws && <Field label="Discussion meeting link (optional, the person running it can add it later)"><input className="input" type="url" pattern="https?://.+" title="A link that starts with https://" placeholder="Google Meet / Zoom link" value={v.discussion_link ?? ''} onChange={(e) => setV({ ...v, discussion_link: e.target.value })} /></Field>}
        <p className="text-xs text-slate-400">The trainees and the person running it get a notification. They are notified again if the time changes.</p>
        <ErrorBox error={err} />
        <div className="flex gap-2">
          <button className="btn-primary flex-1" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          {v.id && <button type="button" className="btn-secondary text-rose-600" disabled={busy} onClick={remove}><Trash2 size={15} /> Delete</button>}
        </div>
      </form>
    </Modal>
  )
}
