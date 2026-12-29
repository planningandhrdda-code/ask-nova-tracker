import { useState } from 'react'
import { ArrowRight, CalendarMinus, Check, ChevronDown, FilePenLine, History, Inbox, LifeBuoy, Repeat, Search, X } from 'lucide-react'
import { pendingChanged } from '../../lib/pending'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Loading, Success, shiftBadge } from '../../lib/ui'
import { Face, Hero, IconTile, type Hue } from '../../lib/visual'
import { addDays, fmtDate, fmtDateTime } from '../../lib/time'

type Kind = 'move' | 'low' | 'corr' | 'help'
type Req = { kind: Kind; id: string; who: string; at: string; status: string; r: any }
const KINDS: Record<Kind, { title: string; icon: any; hue: Hue }> = {
  move: { title: 'Schedule change', icon: Repeat, hue: 'sky' },
  low: { title: 'Fewer than 3 shifts', icon: CalendarMinus, hue: 'amber' },
  corr: { title: 'Report correction', icon: FilePenLine, hue: 'violet' },
  help: { title: 'Help request', icon: LifeBuoy, hue: 'fuchsia' },
}
const ORDER: Kind[] = ['move', 'low', 'corr', 'help']
const waiting = (x: Req) => x.kind === 'help' ? x.status !== 'done' : x.status === 'pending'
const TONE: Record<string, string> = { approved: 'green', done: 'green', rejected: 'red', open: 'red', in_progress: 'amber', pending: 'amber' }
const StatusBadge = ({ s }: { s: string }) => <Badge tone={TONE[s]}><span className="capitalize">{s.replace('_', ' ')}</span></Badge>
const until = (r: any) => r.to_shift === 'night' && r.to_end_time ? ` until ${r.to_end_time.slice(0, 2) === '01' ? '1 AM' : '3 AM'}` : ''

/** Every request in one place: the new ones to decide on, and the previous ones grouped by person. */
export default function Requests() {
  const { profile } = useAuth()
  const team = useTeam()
  const people = byId(team.data)
  const [tab, setTab] = useState<'new' | 'previous'>('new')
  const [find, setFind] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const { data, error, reload } = useLoad(async () => {
    const get = async (q: PromiseLike<{ data: any[] | null; error: any }>) => { const { data, error } = await q; if (error) throw error; return data ?? [] }
    const all = (table: string, columns = '*') => get(supabase.from(table).select(columns).order('created_at', { ascending: false }).limit(1000) as any)
    const [move, low, corr, help] = await Promise.all([all('schedule_change_requests'), all('low_shift_requests'), all('report_corrections', '*, assistant_daily_reports(*)'), all('help_requests')])
    const reqs: Req[] = [
      ...move.map((r) => ({ kind: 'move' as Kind, id: r.id, who: r.user_id, at: r.created_at, status: r.status, r })),
      ...low.map((r) => ({ kind: 'low' as Kind, id: r.id, who: r.user_id, at: r.created_at, status: r.status, r })),
      ...corr.map((r) => ({ kind: 'corr' as Kind, id: r.id, who: r.requested_by, at: r.created_at, status: r.status, r })),
      ...help.map((r) => ({ kind: 'help' as Kind, id: r.id, who: r.requester_id, at: r.created_at, status: r.status, r })),
    ].sort((a, b) => b.at.localeCompare(a.at))
    // The shifts each of them chose that week, to show next to a request that is still waiting.
    const lowNew = low.filter((x) => x.status === 'pending'), weeks = lowNew.map((x) => x.week_start).sort()
    const entries = weeks.length ? await get(supabase.from('schedule_entries').select('user_id, work_date, shift, end_time').in('user_id', [...new Set(lowNew.map((x) => x.user_id))])
      .gte('work_date', weeks[0]).lte('work_date', addDays(weeks[weeks.length - 1], 6))) : []
    return { reqs, entries }
  })
  if (error && !data) return <ErrorBox error={error} />
  if (!team.data || !data) return <Loading />
  const nameOf = (id: string) => people[id]?.full_name ?? 'Former member'

  async function decide({ kind, r }: Req, ok: boolean) {
    const verdict = { status: ok ? 'approved' : 'rejected', reviewed_by: profile!.id, reviewed_at: new Date().toISOString() }
    const run = async (q: PromiseLike<{ error: any }>) => { const { error } = await q; if (error) throw error }
    setErr(null); setMsg(null)
    try {
      if (kind === 'low') await run(supabase.from('low_shift_requests').update(verdict).eq('id', r.id))
      else if (kind === 'corr') await run(supabase.from('report_corrections').update({ status: verdict.status }).eq('id', r.id))
      else if (ok && r.swap_date) await run(supabase.rpc('apply_schedule_swap', { p_id: r.id }))
      else {
        if (ok) {
          await run(supabase.from('schedule_entries').delete().eq('user_id', r.user_id).eq('work_date', r.work_date).eq('shift', r.from_shift))
          await run(supabase.from('schedule_entries').insert({ user_id: r.user_id, work_date: r.work_date, shift: r.to_shift, approved: true, approved_by: profile!.id,
            start_time: r.to_shift === 'night' ? '20:00' : r.to_shift === 'morning' ? (people[r.user_id]?.category === 'on_ground' ? '10:00' : '09:00') : null, end_time: r.to_shift === 'night' ? '03:00' : r.to_shift === 'morning' ? '18:00' : null }))
        }
        await run(supabase.from('schedule_change_requests').update(verdict).eq('id', r.id))
      }
      setMsg(`${ok ? 'Approved' : 'Rejected'}: ${nameOf(r.user_id ?? r.requested_by)}. It is now under Previous requests.`)
    } catch (e: any) { setErr(e.message) }
    pendingChanged(); await reload()
  }
  const saved = async () => { setErr(null); setMsg('Reply saved.'); pendingChanged(); await reload() }

  const fresh = data.reqs.filter(waiting), old = data.reqs.filter((x) => !waiting(x))
  const groups = [...new Set(old.map((x) => x.who))].map((id) => ({ id, name: nameOf(id), list: old.filter((x) => x.who === id) }))
    .filter((g) => g.name.toLowerCase().includes(find.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name))
  const tabs = [['new', 'New requests', fresh.length, Inbox], ['previous', 'Previous requests', old.length, History]] as const

  return (
    <>
      <Hero title="Requests" eyebrow={<><span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20"><Inbox size={17} /></span> {fresh.length ? `${fresh.length} waiting for you` : 'Nothing is waiting for you'}</>}>
        <div className="grid grid-cols-2 gap-2 sm:max-w-md" role="tablist">{tabs.map(([k, label, n, Icon]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setMsg(null) }}
            className={`min-w-0 rounded-2xl px-3 py-2.5 text-left transition ${tab === k ? 'bg-white text-brand-700 shadow-lg' : 'bg-white/15 text-white ring-1 ring-white/30 hover:bg-white/25'}`}>
            <span className="flex items-center justify-between text-2xl font-bold leading-none">{n}<Icon size={18} className="opacity-70" /></span><span className="mt-1.5 block text-xs font-semibold">{label}</span>
          </button>))}</div>
      </Hero>
      {msg && <Success>{msg}</Success>}
      <ErrorBox error={err} />
      {tab === 'new' ? (!fresh.length ? <Card><Empty>No new requests. You're all caught up.</Empty></Card> : <div className="space-y-6">
        {ORDER.map((k) => { const list = fresh.filter((x) => x.kind === k); const K = KINDS[k]; return !list.length ? null : (
          <section key={k}>
            <h2 className="mb-3 flex items-center gap-2.5 font-semibold text-slate-800"><IconTile icon={K.icon} hue={K.hue} size={16} className="h-8 w-8 rounded-xl" /> {K.title} <Badge tone="purple">{list.length}</Badge></h2>
            <ul className="grid items-start gap-3 lg:grid-cols-2">{list.map((x) => <NewCard key={x.id} x={x} name={nameOf(x.who)} person={people[x.who]} entries={data.entries} onDecide={decide} onSaved={saved} onError={setErr} />)}</ul>
          </section>) })}
      </div>) : <>
        {(groups.length > 5 || find) && <label className="mb-3 flex items-center gap-2 rounded-2xl bg-white px-4 ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-violet-400 lg:max-w-md">
          <Search size={16} className="shrink-0 text-slate-400" /><input className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none" placeholder="Find a name" aria-label="Find a name" value={find} onChange={(e) => setFind(e.target.value)} /></label>}
        {!groups.length ? <Card><Empty>{find ? 'Nobody with this name has previous requests.' : 'No previous requests yet.'}</Empty></Card>
          : <ul className="grid items-start gap-3 lg:grid-cols-2">{groups.map((g) => <PersonCard key={g.id} g={g} person={people[g.id]} open={open === g.id} onToggle={() => setOpen(open === g.id ? null : g.id)} onSaved={saved} onError={setErr} />)}</ul>}
      </>}
    </>
  )
}

function Slot({ date, shift, extra, after }: { date: string; shift: string; extra?: string; after?: boolean }) {
  return <div className={`min-w-0 flex-1 rounded-2xl p-3 text-center ring-1 ${after ? 'bg-emerald-50 ring-emerald-200' : 'bg-slate-50 ring-slate-200'}`}>
    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{after ? 'To' : 'From'}</div>
    <div className="mt-0.5 text-sm font-bold text-slate-900">{fmtDate(date)}</div>
    <div className="mt-1">{shiftBadge(shift)}</div>{extra && <div className="mt-1 text-xs text-slate-600">{extra}</div>}
  </div>
}

function NewCard({ x, name, person, entries, onDecide, onSaved, onError }: any) {
  const [busy, setBusy] = useState(false)
  const { kind, r } = x as Req
  const go = async (ok: boolean) => { setBusy(true); await onDecide(x, ok); setBusy(false) }
  const chosen = kind === 'low' ? entries.filter((e: any) => e.user_id === r.user_id && e.work_date >= r.week_start && e.work_date <= addDays(r.week_start, 6) && e.shift !== 'off').sort((a: any, b: any) => a.work_date.localeCompare(b.work_date)) : []
  const rep = r.assistant_daily_reports
  return (
    <li className="min-w-0 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center gap-3">
        <Face name={name} size="h-11 w-11 text-sm" />
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 font-bold text-slate-900">{name}{person?.role === 'supervisor' && <Badge tone="purple">Supervisor</Badge>}</div>
          <div className="text-xs text-slate-500">Sent {fmtDateTime(x.at)}</div></div>
        {kind === 'help' && <div className="flex flex-wrap justify-end gap-1">{r.urgency === 'urgent' && <Badge tone="red">Urgent</Badge>}{r.status === 'in_progress' && <StatusBadge s={r.status} />}</div>}
      </div>
      <div className="mt-3 space-y-3 text-sm">
        {kind === 'move' && <div className="flex items-center gap-2"><Slot date={r.work_date} shift={r.from_shift} /><ArrowRight size={20} className="shrink-0 text-brand-500" /><Slot after date={r.swap_date ?? r.work_date} shift={r.to_shift} extra={until(r).trim()} /></div>}
        {kind === 'low' && <div className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200"><b>{r.shifts} {r.shifts === 1 ? 'shift' : 'shifts'}</b> in the week of {fmtDate(r.week_start)}
          {chosen.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{chosen.map((e: any, i: number) => <span key={i} className="flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-xs ring-1 ring-amber-200">{fmtDate(e.work_date)} {shiftBadge(e.shift)}{e.shift === 'night' && e.end_time && (e.end_time.slice(0, 2) === '01' ? '1 AM' : '3 AM')}</span>)}</div>}</div>}
        {kind === 'corr' && <div className="rounded-2xl bg-violet-50 p-3 ring-1 ring-violet-200">
          <div className="flex flex-wrap items-center gap-2">Report of {fmtDate(rep?.work_date)} {shiftBadge(rep?.shift)}</div>
          <div className="mt-1 flex items-center gap-2 text-lg font-bold">{rep?.chats_resolved ?? '—'} <ArrowRight size={16} className="text-brand-500" /> <span className="text-emerald-700">{r.new_chats_resolved ?? rep?.chats_resolved ?? '—'}</span> <span className="text-xs font-normal text-slate-500">chats resolved</span></div></div>}
        {kind === 'help' && <div className="text-xs font-semibold text-fuchsia-700">{r.category}</div>}
        {(kind === 'help' ? r.message : r.reason) && <p dir="auto" className="whitespace-pre-wrap break-words rounded-2xl bg-slate-50 p-3 text-slate-700">{kind === 'help' ? r.message : r.reason}</p>}
        {kind === 'help' ? <HelpReply r={r} onSaved={onSaved} onError={onError} /> : <>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn h-11 justify-center rounded-2xl bg-emerald-600 font-semibold text-white hover:bg-emerald-700" disabled={busy} onClick={() => go(true)}><Check size={17} /> Approve</button>
            <button className="btn h-11 justify-center rounded-2xl font-semibold text-rose-700 ring-1 ring-rose-300 hover:bg-rose-50" disabled={busy} onClick={() => go(false)}><X size={17} /> Reject</button>
          </div>
          {kind !== 'move' && <p className="text-xs text-slate-500">{kind === 'low' ? 'If you reject, they must add shifts.' : 'If you approve, the report is updated. The original number stays in the audit log.'}</p>}
        </>}
      </div>
    </li>
  )
}

function PersonCard({ g, person, open, onToggle, onSaved, onError }: any) {
  const [all, setAll] = useState(false)
  const list: Req[] = all ? g.list : g.list.slice(0, 6)
  const approved = g.list.filter((x: Req) => x.status === 'approved').length, rejected = g.list.filter((x: Req) => x.status === 'rejected').length
  return (
    <li className={`min-w-0 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ${open ? 'ring-violet-300' : 'ring-slate-200'}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className={`flex w-full min-w-0 items-center gap-3 p-3 pr-4 text-left ${open ? 'bg-gradient-to-r from-violet-100 via-fuchsia-50 to-amber-50' : 'hover:bg-slate-50'}`}>
        <Face name={g.name} size="h-11 w-11 text-sm" />
        <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 font-bold text-slate-900">{g.name}{person?.role === 'supervisor' && <Badge tone="purple">Supervisor</Badge>}</span>
          <span className="mt-0.5 flex flex-wrap gap-x-2.5 text-xs font-semibold">{approved > 0 && <span className="text-emerald-700">{approved} approved</span>}{rejected > 0 && <span className="text-rose-700">{rejected} rejected</span>}
            {g.list.length > approved + rejected && <span className="text-fuchsia-700">{g.list.length - approved - rejected} help</span>}</span></span>
        <span className="rounded-full bg-brand-600 px-2.5 py-0.5 text-sm font-bold text-white">{g.list.length}</span>
        <ChevronDown size={18} className={`shrink-0 text-slate-400 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="px-3 pb-3"><ul className="divide-y divide-slate-100">{list.map((x) => <OldRow key={x.id} x={x} onSaved={onSaved} onError={onError} />)}</ul>
        {g.list.length > 6 && <button className="btn-secondary mt-2 w-full" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${g.list.length}`}</button>}</div>}
    </li>
  )
}

function OldRow({ x, onSaved, onError }: { x: Req; onSaved: () => Promise<void>; onError: (m: string) => void }) {
  const [edit, setEdit] = useState(false)
  const { kind, r } = x, K = KINDS[kind], rep = r.assistant_daily_reports
  return (
    <li className="flex gap-3 py-3 text-sm">
      <IconTile icon={K.icon} hue={K.hue} size={16} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2"><span className="font-semibold text-slate-800">{kind === 'help' ? r.category : K.title}</span><StatusBadge s={x.status} /></div>
        {kind === 'move' && <div className="mt-1 flex flex-wrap items-center gap-1.5 text-slate-700">{fmtDate(r.work_date)} {shiftBadge(r.from_shift)} <ArrowRight size={14} className="text-brand-500" /> {r.swap_date && r.swap_date !== r.work_date && fmtDate(r.swap_date)} {shiftBadge(r.to_shift)}{until(r)}</div>}
        {kind === 'low' && <div className="mt-1 text-slate-700">{r.shifts} {r.shifts === 1 ? 'shift' : 'shifts'} in the week of {fmtDate(r.week_start)}</div>}
        {kind === 'corr' && <div className="mt-1 flex flex-wrap items-center gap-1.5 text-slate-700">{fmtDate(rep?.work_date)} {shiftBadge(rep?.shift)}{r.new_chats_resolved != null && <span>asked for <b>{r.new_chats_resolved}</b> chats</span>}</div>}
        {(kind === 'help' ? r.message : r.reason) && <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-slate-500">{kind === 'help' ? r.message : r.reason}</p>}
        {kind === 'help' && (edit ? <div className="mt-2"><HelpReply r={r} onSaved={async () => { setEdit(false); await onSaved() }} onError={onError} /></div> : <>
          {r.manager_reply && <p dir="auto" className="mt-1.5 whitespace-pre-wrap break-words rounded-xl bg-brand-50 p-2.5 text-slate-700"><b>Your reply:</b> {r.manager_reply}</p>}
          <button className="mt-1.5 text-xs font-semibold text-brand-700 underline" onClick={() => setEdit(true)}>{r.manager_reply ? 'Edit reply or reopen' : 'Reply or reopen'}</button></>)}
        <div className="mt-1 text-xs text-slate-400">Sent {fmtDateTime(x.at)}{(r.reviewed_at ?? r.replied_at) && ` · ${kind === 'help' ? 'replied' : 'decided'} ${fmtDateTime(r.reviewed_at ?? r.replied_at)}`}</div>
      </div>
    </li>
  )
}

function HelpReply({ r, onSaved, onError }: { r: any; onSaved: () => Promise<void>; onError: (m: string) => void }) {
  const [reply, setReply] = useState(r.manager_reply ?? '')
  const [status, setStatus] = useState(r.status)
  const [busy, setBusy] = useState(false)
  return (
    <div className="space-y-2">
      <textarea className="input" dir="auto" rows={2} placeholder="Reply (they get a notification)" aria-label="Reply" value={reply} onChange={(e) => setReply(e.target.value)} />
      <div className="flex gap-2">
        <select className="input !w-auto flex-1" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="done">Done</option></select>
        <button className="btn-primary" disabled={busy} onClick={async () => {
          setBusy(true)
          const { error } = await supabase.from('help_requests').update({ manager_reply: reply || null, status, replied_at: reply !== (r.manager_reply ?? '') ? new Date().toISOString() : r.replied_at }).eq('id', r.id)
          if (error) onError(error.message); else await onSaved()
          setBusy(false)
        }}>Save</button>
      </div>
    </div>
  )
}
