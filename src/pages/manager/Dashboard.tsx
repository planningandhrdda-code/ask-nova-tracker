import { chatTypeLabel } from '../../lib/coverage'
import { cleanShift } from '../../lib/coverage'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, BellRing, Building2, CheckCircle2, ChevronRight,  FileWarning, MessagesSquare, Moon, RefreshCw, ShieldCheck, Sun, SunMoon, UserX, Wifi, Users, Zap } from 'lucide-react'
import { usePending } from '../../lib/pending'
import { supabase } from '../../lib/supabase'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Empty, Loading, Modal, avg, categoryLabel, shiftBadge } from '../../lib/ui'
import { Face, Hero, Panel, StatTile, heroBtn } from '../../lib/visual'
import { coverWindow, currentShift, fmtDate, fmtTime, minutesSince, monthStart, nightEndLabel, shiftLive } from '../../lib/time'

export default function ManagerDashboard() {
  const team = useTeam()
  const people = byId(team.data)
  const cur = currentShift()
  const live = shiftLive()
  const [details, setDetails] = useState<string | null>(null)
  const { data, loading, reload } = useLoad(async () => {
    const [sched, att, reps, sups, inc, settings, liveCounts, asg, chat, chatReads] = await Promise.all([
      supabase.from('schedule_entries').select('*').eq('work_date', cur.work_date).neq('shift', 'off'),
      supabase.from('attendance').select('*').eq('work_date', cur.work_date),
      supabase.from('assistant_daily_reports').select('*').eq('work_date', cur.work_date),
      supabase.from('supervisor_shifts').select('*, supervisor_updates(created_at), supervision_records(assistant_id, created_at, chat_reviews(id))').eq('work_date', cur.work_date),
      supabase.from('incidents').select('id, status, severity, type, title, created_at').order('created_at', { ascending: false }).limit(300),
      supabase.from('app_settings').select('*').single(),
      supabase.from('live_counts').select('*').eq('work_date', cur.work_date),
      supabase.from('shift_assignments').select('assistant_id, supervisor_id').eq('work_date', cur.work_date).eq('shift', cur.shift),
      supabase.from('shift_chat_messages').select('supervisor_id, sender_id, kind, body, is_announcement, seen_at, created_at').eq('work_date', cur.work_date).eq('shift', cur.shift).order('created_at').limit(3000),
      supabase.from('shift_chat_reads').select('supervisor_id, user_id, read_at').eq('work_date', cur.work_date).eq('shift', cur.shift),
    ])
    return { sched: sched.data ?? [], att: att.data ?? [], reps: reps.data ?? [], sups: (sups.data ?? []).map(cleanShift), inc: inc.data ?? [], settings: settings.data, live: liveCounts.data ?? [], asg: asg.data ?? [], chat: chat.data ?? [], chatReads: chatReads.data ?? [] }
  })
  if (team.loading || !data) return <Loading />

  const assistants = (team.data ?? []).filter((p) => p.role === 'assistant' && p.active)
  const supervisors = (team.data ?? []).filter((p) => p.role === 'supervisor' && p.active)
  const onShiftIds = Array.from(new Set([...data.sched.filter((s: any) => s.shift === cur.shift).map((s: any) => s.user_id), ...data.att.filter((a: any) => a.shift === cur.shift).map((a: any) => a.user_id)]))
    .filter((id) => people[id]?.role === 'assistant')
  const workingNow = data.att.filter((a: any) => a.shift === cur.shift && !a.check_out_at && people[a.user_id]?.role === 'assistant')
  // After 1 AM on a night shift, people who leave at 1 AM are no longer expected (unless still checked in).
  const cairoHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
  const afterOne = cur.shift === 'night' && cairoHour >= 1 && cairoHour < 12
  // The shift shown hasn't started yet (7–8 PM before the night, 6–9 AM before the morning)
  const notStarted = !live && ((cur.shift === 'night' && cairoHour >= 19) || (cur.shift === 'morning' && cairoHour < 9))
  const startsAt = cur.shift === 'night' ? '8 PM' : '9 AM'
  const expectedNow = onShiftIds.filter((id) => !afterOne || workingNow.some((a: any) => a.user_id === id)
    || !data.sched.some((s: any) => s.user_id === id && s.shift === 'night' && s.end_time?.startsWith('01')))
  const interval = data.settings?.update_interval_minutes ?? 60
  const grace = data.settings?.update_grace_minutes ?? 15
  const supNow = data.sups.filter((s: any) => s.shift === cur.shift)
  // Supervisors working right now: checked in, final report not submitted, and (if hours are split) inside their own hours.
  const activeSups = supNow.filter((s: any) => !s.final_submitted_at)
  const inHours = activeSups.filter((s: any) => { const w = coverWindow(s); return !w.split || (Date.now() >= w.start.getTime() && Date.now() < w.end.getTime()) })
  const supOf = (id: string) => {
    const taker = data.asg.find((x: any) => x.assistant_id === id)?.supervisor_id
    if (taker && activeSups.some((s: any) => s.supervisor_id === taker)) return [taker]
    return (inHours.length ? inHours : activeSups).map((s: any) => s.supervisor_id)
  }
  // For the details window. An assistant nobody took belongs to whoever is on shift, so taking is only needed when supervisors split the team.
  const supText = (id: string) => {
    const names = (ids: string[]) => ids.map((x) => people[x]?.full_name ?? '—').join(' + ')
    const now = supOf(id)
    if (now.length) return now.length > 1 ? `${names(now)} (shared)` : names(now)
    // Everyone finished: who took them, else everyone who supervised this shift.
    const taker = data.asg.find((x: any) => x.assistant_id === id)?.supervisor_id
    const were = taker ? [taker] : supNow.map((s: any) => s.supervisor_id)
    return were.length ? names(were) : 'No supervisor checked in yet'
  }
  const unresolved = data.inc.filter((i: any) => !['resolved', 'rejected'].includes(i.status))
  // Assistants only (supervisors are counted separately): on the schedule or checked in for that shift.
  const shiftPeople = (sh: string, role: string) => new Set([...data.sched.filter((s: any) => s.shift === sh).map((s: any) => s.user_id), ...data.att.filter((a: any) => a.shift === sh).map((a: any) => a.user_id)].filter((id) => people[id]?.role === role))
  const morningIds = shiftPeople('morning', 'assistant'), nightIds = shiftPeople('night', 'assistant')
  const supMorning = shiftPeople('morning', 'supervisor').size, supNight = shiftPeople('night', 'supervisor').size
  // Resolved on this work day (night after midnight still belongs to the day it started): submitted report, else the live count so far.
  const dayCounts: Record<string, number> = {}
  for (const l of data.live) dayCounts[`${l.assistant_id}|${l.shift}`] = l.chats_resolved ?? 0
  for (const r of data.reps) dayCounts[`${r.assistant_id}|${r.shift}`] = r.chats_resolved ?? 0
  const dayTotal = (sh?: string) => Object.entries(dayCounts).filter(([k]) => !sh || k.endsWith('|' + sh)).reduce((t, [, n]) => t + n, 0)
  const noReport = (live ? [] : onShiftIds).filter((id) => !data.reps.some((r: any) => r.assistant_id === id && r.shift === cur.shift))

  // Resolved chats of one assistant on this shift: the submitted report, else the live count.
  const resolvedOf = (id: string): number | null => {
    const rep = data.reps.find((x: any) => x.assistant_id === id && x.shift === cur.shift)
    return rep?.chats_resolved ?? data.live.find((x: any) => x.assistant_id === id && x.shift === cur.shift)?.chats_resolved ?? null
  }
  const shiftTotal = onShiftIds.reduce((t, id) => t + (resolvedOf(id) ?? 0), 0)
  const best = Math.max(1, ...onShiftIds.map((id) => resolvedOf(id) ?? 0))
  const noCheckIn = live ? onShiftIds.filter((id) => !data.att.some((a: any) => a.user_id === id && a.shift === cur.shift)) : []
  // Morning only: the office (on-ground) team and the online team are shown apart. The night shift is all online.
  const onGround = onShiftIds.filter((id) => people[id]?.category === 'on_ground')
  const groups: { title: string | null; icon: any; ids: string[] }[] = cur.shift === 'morning'
    ? [{ title: 'On-ground assistants', icon: Building2, ids: onGround }, { title: 'Online assistants', icon: Wifi, ids: onShiftIds.filter((id) => !onGround.includes(id)) }]
    : [{ title: null, icon: null, ids: onShiftIds }]
  const fromHome = (id: string) => people[id]?.category === 'on_ground' && data.sched.some((s: any) => s.user_id === id && s.shift === cur.shift && s.work_place === 'home')
  const serious = unresolved.filter((i: any) => ['high', 'critical'].includes(i.severity))

  return (
    <>
      <Hero tone={cur.shift === 'night' ? 'night' : 'morning'} title="Dashboard"
        eyebrow={<><span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20">{cur.shift === 'night' ? <Moon size={17} /> : <Sun size={17} />}</span> Current shift: <b className="text-white">{cur.shift === 'night' ? 'Night' : 'Morning'}</b></>}
        subtitle={<span className="flex flex-wrap items-center gap-2">{fmtDate(cur.work_date)}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold text-white">{live && <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-300 motion-reduce:animate-none" />}{live ? 'Live' : notStarted ? `Starts ${startsAt}` : 'Between shifts'}</span></span>}
        side={<button className={heroBtn} disabled={loading} onClick={() => reload()}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> {loading ? 'Refreshing…' : 'Refresh'}</button>} />
      <PendingBanner />
      <ResolvedToday morning={dayTotal('morning')} night={dayTotal('night')} total={dayTotal()} reports={data.reps.length} live={live} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={Users} hue="violet" label="Assistants" value={assistants.length} hint={`${assistants.filter((a) => a.category === 'online').length} online · ${assistants.filter((a) => a.category === 'on_ground').length} on-ground`} />
        <StatTile icon={Zap} hue={workingNow.length < expectedNow.length && live ? 'amber' : 'emerald'} label="Working now" value={workingNow.length} meter={[workingNow.length, expectedNow.length]} hint={notStarted ? `${expectedNow.length} expected · starts ${startsAt}` : `of ${expectedNow.length} expected${afterOne ? ' (1–3 AM)' : ''}`} />
        <StatTile icon={SunMoon} hue="indigo" label="Assistants morning / night" value={`${morningIds.size} / ${nightIds.size}`} hint={`+ supervisors ${supMorning} / ${supNight}`} />
        <StatTile icon={ShieldCheck} hue="sky" label="Supervisors active" value={activeSups.length} hint={`of ${supervisors.length}`} />
      </div>

      {details && <ShiftDetails supervisor={supText(details)} assistantId={details} name={people[details]?.full_name ?? ''} workDate={cur.work_date} shift={cur.shift} people={people} onClose={() => setDetails(null)} />}
      <div className="grid xl:grid-cols-3 gap-6">
        <Panel icon={Users} hue="violet" title={notStarted ? `Next shift: assistants (starts ${startsAt})` : 'Live shift: assistants'} className="xl:col-span-2"
          actions={onShiftIds.length > 0 && <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm text-emerald-800 ring-1 ring-emerald-200">Resolved <b>{shiftTotal}</b> total</span>}>
          {!onShiftIds.length ? <Empty>No assistants scheduled for this shift.</Empty> : (
            <div className="space-y-6">{groups.map((g) => <section key={g.title ?? 'all'}>
              {g.title && <h3 className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-slate-800"><g.icon size={17} className="text-violet-600" /> {g.title}
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-800">{g.ids.length}</span>
                {g.ids.length > 0 && <span className="ml-auto text-xs font-medium text-slate-500">Resolved <b className="text-slate-800">{g.ids.reduce((t, id) => t + (resolvedOf(id) ?? 0), 0)}</b></span>}</h3>}
              {!g.ids.length && <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-500">Nobody from this team on this shift.</p>}
              <ul className="grid grid-cols-2 gap-2 sm:gap-3">{g.ids.map((id) => {
              const a = data.att.find((x: any) => x.user_id === id && x.shift === cur.shift)
              const rep = data.reps.find((r: any) => r.assistant_id === id && r.shift === cur.shift)
              const supd = supNow.some((s: any) => s.supervision_records.some((r: any) => r.assistant_id === id))
              const p = people[id]
              const n = resolvedOf(id)
              // While the assistant is still working the number keeps changing (even after they pressed Submit), so it's "so far".
              // It becomes final once they check out or the shift ends.
              const working = live && a && !a.check_out_at
              const row = (k: string, v: any) => <div className="flex flex-wrap items-center justify-between gap-x-2"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium text-slate-700">{v}</dd></div>
              return <li key={id} className="min-w-0">
                <button type="button" onClick={() => setDetails(id)} className={`group flex h-full w-full flex-col rounded-2xl p-3 text-left sm:p-4 ring-1 transition hover:shadow-md ${a && !a.check_out_at ? 'bg-emerald-50/40 ring-emerald-200' : !a && !notStarted ? 'bg-rose-50/40 ring-rose-200' : 'bg-white ring-slate-200'}`}>
                  <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-1.5 sm:flex-nowrap sm:gap-3">
                    <Face name={p?.full_name} size="h-8 w-8 text-xs sm:h-11 sm:w-11 sm:text-sm" />
                    <div className="min-w-0 flex-1 max-sm:basis-[calc(100%-2.5rem)]"><div className="line-clamp-2 text-sm font-semibold leading-tight text-slate-800 sm:truncate sm:text-base">{p?.full_name}</div>
                      <div className={`text-xs text-slate-500 ${fromHome(id) ? '' : 'max-sm:hidden'}`}>{fromHome(id) ? 'From home today' : categoryLabel(p?.category)}</div></div>
                    {a && !a.check_out_at ? <Badge tone="green">Working</Badge> : a ? <Badge>Checked out</Badge> : null}
                  </div>
                  <div className="mt-2 w-full sm:mt-3">
                    <div className="flex flex-wrap items-end justify-between gap-x-2">
                      {n == null && !a ? <span className="text-sm text-slate-500">Resolved {notStarted ? '—' : <Badge tone={live ? 'gray' : 'red'}>Missing</Badge>}</span>
                        : <span><span className="text-xl font-bold text-slate-900 sm:text-2xl">{n ?? 0}</span> <span className="text-xs text-slate-500">resolved {working ? 'so far' : rep ? '· final' : ''}</span></span>}
                      {rep ? <span className="text-xs font-medium text-emerald-700">✓ report sent</span> : a && !working && <Badge tone="red">No report</Badge>}
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200/80"><div className="h-full rounded-full bg-fuchsia-500" style={{ width: `${((n ?? 0) / best) * 100}%` }} /></div>
                  </div>
                  <dl className="mt-2 w-full space-y-1 text-xs sm:mt-3 sm:space-y-1.5">
                    {row('Supervisor', supOf(id).map((x: string) => people[x]?.full_name?.split(' ')[0]).join(' / ') || '—')}
                    {row('Check-in', a ? fmtTime(a.check_in_at) : notStarted ? <Badge tone="blue">Starts {data.sched.find((x: any) => x.user_id === id && x.shift === cur.shift)?.start_time?.slice(0, 5) ?? startsAt}</Badge> : <Badge tone="red">Not checked in</Badge>)}
                    {row('Supervised', supd ? <Badge tone="green">Yes</Badge> : notStarted && !a ? '—' : <Badge tone="amber">Not yet</Badge>)}
                  </dl>
                  <span className="mt-auto hidden items-center gap-1 pt-3 sm:flex text-xs font-semibold text-brand-700">See details <ChevronRight size={14} className="transition group-hover:translate-x-0.5" /></span>
                </button>
              </li>
              })}</ul>
            </section>)}</div>
          )}
        </Panel>

        <div className="min-w-0 space-y-6">
        <Panel icon={ShieldCheck} hue="sky" title="Supervisors now">
          {!activeSups.length ? <Empty>{notStarted ? `The shift starts at ${startsAt}. Supervisors show here once they check in.` : "No supervisor is on shift right now."}</Empty> : (
            <ul className="space-y-3">{supervisors.filter((s) => activeSups.some((x: any) => x.supervisor_id === s.id)).map((s) => {
              const ss = activeSups.find((x: any) => x.supervisor_id === s.id)
              const last = [...ss.supervisor_updates.map((u: any) => u.created_at), ...ss.supervision_records.map((r: any) => r.created_at), ss.check_in_at].sort().pop()
              const lastUpd = [...ss.supervisor_updates.map((u: any) => u.created_at)].sort().pop() ?? ss.check_in_at
              const late = !ss.final_submitted_at && minutesSince(lastUpd) > interval + grace
              const cover = new Set(ss.supervision_records.map((r: any) => r.assistant_id)).size
              const chats = ss.supervision_records.reduce((n: number, r: any) => n + r.chat_reviews.length, 0)
              return <li key={s.id} className={`rounded-2xl p-3 text-sm ring-1 ${late ? 'bg-rose-50/50 ring-rose-200' : 'bg-sky-50/50 ring-sky-200'}`}>
                <div className="flex items-center gap-3"><Face name={s.full_name} />
                  <div className="min-w-0 flex-1"><div className="truncate font-semibold text-slate-800">{s.full_name}</div><div className="text-xs text-slate-500">In {fmtTime(ss.check_in_at)} · last activity {fmtTime(last)}</div></div>
                  {late ? <Badge tone="red">Update overdue</Badge> : <Badge tone="blue">On shift</Badge>}</div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">{([[ss.supervisor_updates.length, 'updates'], [cover, 'assistants'], [chats, 'chats']] as const).map(([v, l]) => (
                  <div key={l} className="rounded-xl bg-white py-1.5"><div className="text-lg font-bold leading-tight text-slate-900">{v}</div><div className="text-xs text-slate-500">{l}</div></div>))}</div>
              </li>
            })}</ul>
          )}
          <Link to="/supervisors" className="text-sm text-brand-700 underline mt-4 inline-block">Supervision details & spot checks →</Link>
        </Panel>

        <Panel icon={MessagesSquare} hue="fuchsia" title="Shift chats" actions={<Link to="/shift-chat" className="text-sm text-brand-700 underline">Open</Link>}>
          {(() => {
            const bySup: Record<string, any[]> = {}
            for (const m of data.chat) (bySup[m.supervisor_id] ??= []).push(m)
            const ids = [...new Set([...activeSups.map((s: any) => s.supervisor_id), ...Object.keys(bySup)])]
            if (!ids.length) return <Empty>No shift chats on this shift yet.</Empty>
            return <ul className="space-y-3">{ids.map((id) => {
              const ms = bySup[id] ?? []
              const last = ms[ms.length - 1]
              const fromAsst = ms.filter((m: any) => m.sender_id !== id)
              const supRead = data.chatReads.find((r: any) => r.supervisor_id === id && r.user_id === id)?.read_at
              const unseen = fromAsst.filter((m: any) => !supRead || new Date(m.created_at) > new Date(supRead)).length
              return <li key={id}><Link to="/shift-chat" className="flex items-center gap-3 rounded-2xl bg-fuchsia-50/40 p-3 text-sm ring-1 ring-fuchsia-200 hover:bg-fuchsia-50"><Face name={people[id]?.full_name} /><div className="min-w-0 flex-1">
                <div className="flex flex-wrap justify-between gap-x-2"><span className="font-semibold text-slate-800">{people[id]?.full_name}</span><span className="text-xs text-slate-500">{ms.length} messages{unseen ? <> · <span className="font-semibold text-amber-700">{unseen} not seen by supervisor</span></> : ''}</span></div>
                <div className="mt-1 truncate text-xs text-slate-500">{last ? <>{last.is_announcement ? '📢 ' : ''}<b>{people[last.sender_id]?.full_name?.split(' ')[0]}:</b> {last.kind === 'photo' ? '📷 Photo' : last.kind === 'voice' ? '🎤 Voice note' : last.body} · {fmtTime(last.created_at)}</> : 'No messages yet'}</div>
              </div></Link></li>
            })}</ul>
          })()}
        </Panel>
        </div>

        <Panel icon={BellRing} hue="rose" title="Needs attention" className="xl:col-span-3">
          {!noCheckIn.length && !noReport.length && !serious.length ? (
            <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200"><CheckCircle2 size={20} /> All good.</div>
          ) : (
            <div className="grid gap-3 md:grid-cols-3">
              {noCheckIn.length > 0 && <Attention icon={UserX} tone="rose" title="No check-in" names={noCheckIn.map((id) => people[id]?.full_name)} />}
              {noReport.length > 0 && <Attention icon={FileWarning} tone="amber" title="No daily report" names={noReport.map((id) => people[id]?.full_name)} />}
              {serious.length > 0 && <div className="rounded-2xl bg-rose-50 p-4 ring-1 ring-rose-200">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-rose-800"><AlertTriangle size={17} /> Incidents ({serious.length})</div>
                <ul className="space-y-2 text-sm">{serious.map((i: any) => <li key={i.id}><Badge tone="red">{i.severity}</Badge> <Link className="underline" to="/incidents">{i.title}</Link></li>)}</ul>
              </div>}
            </div>
          )}
        </Panel>
      </div>

      <Link to="/incidents" className="mt-6 block rounded-2xl transition hover:shadow-md">
        <StatTile icon={AlertTriangle} hue={unresolved.some((i: any) => i.severity === 'critical') ? 'rose' : 'amber'} label="Open incidents" value={unresolved.length} hint={`${data.inc.length} total · tap to open`} />
      </Link>
    </>
  )
}

function Attention({ icon: Icon, tone, title, names }: { icon: any; tone: 'rose' | 'amber'; title: string; names: (string | undefined)[] }) {
  return (
    <div className={`rounded-2xl p-4 ring-1 ${tone === 'rose' ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Icon size={17} /> {title} ({names.length})</div>
      <ul className="flex flex-wrap gap-2">{names.map((n, i) => <li key={i} className="flex items-center gap-2 rounded-full bg-white py-1 pl-1 pr-3 text-sm text-slate-700"><Face name={n} size="h-6 w-6 text-[10px]" /> {n}</li>)}</ul>
    </div>
  )
}

function ShiftDetails({ supervisor, assistantId, name, workDate, shift, people, onClose }: { supervisor: string; assistantId: string; name: string; workDate: string; shift: string; people: Record<string, any>; onClose: () => void }) {
  const { data, loading } = useLoad(async () => {
    const dayStart = new Date(`${workDate}T00:00:00+02:00`).toISOString()
    const [sched, att, rep, lc, recs, help, inc, month] = await Promise.all([
      supabase.from('schedule_entries').select('*').eq('user_id', assistantId).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('attendance').select('*').eq('user_id', assistantId).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('assistant_daily_reports').select('*').eq('assistant_id', assistantId).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('live_counts').select('*').eq('assistant_id', assistantId).eq('work_date', workDate).eq('shift', shift).maybeSingle(),
      supabase.from('supervision_records').select('*, supervisor_shifts!inner(supervisor_id, work_date, shift), chat_reviews(*)').eq('assistant_id', assistantId)
        .eq('supervisor_shifts.work_date', workDate).eq('supervisor_shifts.shift', shift).order('created_at'),
      supabase.from('help_requests').select('*').eq('requester_id', assistantId).gte('created_at', dayStart).order('created_at'),
      supabase.from('incidents').select('id, title, severity, status, created_at').eq('reported_by', assistantId).gte('created_at', dayStart).order('created_at'),
      supabase.from('assistant_daily_reports').select('chats_resolved').eq('assistant_id', assistantId).gte('work_date', monthStart(workDate)).lte('work_date', workDate),
    ])
    return { sched: sched.data, att: att.data, rep: rep.data, lc: lc.data, recs: recs.data ?? [], help: help.data ?? [], inc: inc.data ?? [], month: month.data ?? [] }
  }, [assistantId, workDate, shift])
  const p = people[assistantId]
  const reviews = (data?.recs ?? []).flatMap((r: any) => r.chat_reviews.map((c: any) => ({ ...c, sup: r.supervisor_shifts.supervisor_id, ack: r.acknowledged_at, notes: r.notes })))
  const worked = data?.att ? Math.round(((data.att.check_out_at ? new Date(data.att.check_out_at).getTime() : Date.now()) - new Date(data.att.check_in_at).getTime()) / 60000) : 0
  const row = (k: string, v: any) => <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100 text-sm"><span className="text-slate-500">{k}</span><span className="text-right">{v}</span></div>
  return (
    <Modal open onClose={onClose} title={`${name}: ${shift} shift, ${fmtDate(workDate)}`}>
      {loading || !data ? <Loading /> : <div className="space-y-5">
        <div className="text-center rounded-lg bg-emerald-50 py-4">
          <div className="text-5xl font-bold text-emerald-600 tabular-nums">{data.rep ? data.rep.chats_resolved : data.lc?.chats_resolved ?? 0}</div>
          <div className="text-sm text-emerald-800 mt-1">resolved chats {data.rep ? <>(report submitted {fmtTime(data.rep.submitted_at)}{data.rep.edited_at ? `, edited ${fmtTime(data.rep.edited_at)}` : ''})</> : data.lc ? <>so far (last + at {fmtTime(data.lc.updated_at)}, report not submitted yet)</> : '(nothing counted yet)'}</div>
          {p?.daily_resolved_target ? <div className="text-xs text-slate-500 mt-1">Daily target: {p.daily_resolved_target}</div> : null}
        </div>
        <div>
          <h3 className="font-semibold text-sm mb-1">Shift</h3>
          {row('Schedule', data.sched ? <>{shiftBadge(data.sched.shift)} {data.sched.start_time?.slice(0, 5)}–{data.sched.shift === 'night' ? nightEndLabel(data.sched.end_time) : data.sched.end_time?.slice(0, 5)} {data.sched.approved ? '' : <Badge tone="amber">not approved</Badge>}</> : 'Not scheduled')}
          {row('Check-in', data.att ? fmtTime(data.att.check_in_at) : <Badge tone="red">Not checked in</Badge>)}
          {row('Check-out', data.att?.check_out_at ? fmtTime(data.att.check_out_at) : data.att ? <Badge tone="green">Still working</Badge> : '—')}
          {data.att && row('Time worked', `${Math.floor(worked / 60)}h ${worked % 60}m`)}
          {row('Supervisor', supervisor)}
          {row('Report note', data.rep?.notes || '—')}
          {row('Resolved this month', data.month.reduce((n: number, r: any) => n + r.chats_resolved, 0))}
        </div>
        <div>
          <h3 className="font-semibold text-sm mb-2">Supervisor reviews ({reviews.length} chats{reviews.length ? `, avg accuracy ${avg(reviews.filter((c: any) => c.accuracy).map((c: any) => c.accuracy))}` : ''})</h3>
          {!reviews.length ? <p className="text-sm text-slate-400">No chats reviewed yet in this shift.</p> : (
            <div className="overflow-x-auto"><table className="tbl text-xs">
              <thead><tr><th>Time</th><th>Student ID</th><th>Type</th><th>Resolved</th><th>Acc.</th><th>Clar.</th><th>Tone</th><th>By</th></tr></thead>
              <tbody>{reviews.map((c: any) => <tr key={c.id}>
                <td>{fmtTime(c.created_at)}</td><td>{c.chat_ref}</td><td className="whitespace-nowrap">{chatTypeLabel(c)}</td><td>{c.resolved == null ? '—' : c.resolved ? 'Yes' : 'No'}</td>
                <td>{c.accuracy ?? '—'}</td><td>{c.clarity ?? '—'}</td><td>{c.tone ?? '—'}</td><td>{people[c.sup]?.full_name?.split(' ')[0]}</td>
              </tr>)}</tbody></table></div>)}
          {reviews.filter((c: any) => c.comment).map((c: any) => <p key={'c' + c.id} className="text-xs text-slate-600 mt-1"><b>{c.chat_ref}:</b> {c.comment}</p>)}
          {data.recs.filter((r: any) => r.notes || r.issues).map((r: any) => <p key={'n' + r.id} className="text-xs text-slate-600 mt-1"><b>Supervisor note:</b> {[r.notes, r.issues].filter(Boolean).join(' · ')}</p>)}
          {data.recs.length > 0 && <p className="text-xs text-slate-400 mt-1">{data.recs.every((r: any) => r.acknowledged_at) ? 'Assistant confirmed reading the feedback ✓' : 'Assistant has not confirmed reading all feedback yet.'}</p>}
        </div>
        {(data.help.length > 0 || data.inc.length > 0) && <div>
          <h3 className="font-semibold text-sm mb-1">Requests & reports today</h3>
          {data.help.map((h: any) => row(`Help: ${h.category}`, <>{fmtTime(h.created_at)} <Badge tone={h.status === 'done' ? 'green' : 'amber'}>{h.status.replace('_', ' ')}</Badge></>))}
          {data.inc.map((i: any) => row(`Report: ${i.title}`, <>{fmtTime(i.created_at)} <Badge>{i.status.replace('_', ' ')}</Badge></>))}
        </div>}
      </div>}
    </Modal>
  )
}

const STARS = [[12, 14, 2], [30, 9, 1.5], [44, 20, 1.5], [58, 8, 2], [22, 88, 1.5], [38, 92, 1.5], [54, 88, 2], [8, 78, 1]]

/** Resolved today as one sky: the morning's sun on the left, the night's moon on the right, the day's total in the middle. */
function ResolvedToday({ morning, night, total, reports, live }: { morning: number; night: number; total: number; reports: number; live: 'morning' | 'night' | null }) {
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0)
  const m = share(morning), nt = total ? 100 - m : 0
  const liveChip = <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 align-middle text-xs font-bold text-emerald-700"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500 motion-reduce:animate-none" />Live</span>
  return (
    <section aria-label="Resolved today" className="mb-3 overflow-hidden rounded-3xl bg-white shadow-lg ring-1 ring-slate-200">
      <div className="relative grid grid-cols-2">
        <div className="relative min-h-44 overflow-hidden bg-gradient-to-br from-amber-200 via-orange-300 to-rose-300 p-4 text-orange-950 sm:p-6">
          <div className="pointer-events-none absolute -left-12 -top-12 h-44 w-44 rounded-full bg-yellow-100/50" />
          <div className="pointer-events-none absolute -left-6 -top-6 h-32 w-32 rounded-full bg-yellow-100/70" />
          <div className="relative">
            <Sun size={30} className="text-orange-700" />
            <div className="mt-2 text-sm font-semibold">Morning{live === 'morning' && liveChip}</div>
            <div className="text-4xl font-extrabold leading-tight sm:text-5xl">{morning}</div>
            <div className="text-sm font-medium">{m}%</div>
          </div>
        </div>
        <div className="relative min-h-44 overflow-hidden bg-gradient-to-bl from-slate-950 via-indigo-900 to-violet-700 p-4 text-right text-white sm:p-6">
          {STARS.map(([x, y, d]) => <span key={x} className="pointer-events-none absolute rounded-full bg-white/70" style={{ left: `${x}%`, top: `${y}%`, width: d * 2, height: d * 2 }} />)}
          <div className="relative">
            <Moon size={30} className="ml-auto fill-amber-100 text-amber-100" />
            <div className="mt-2 text-sm font-semibold">Night{live === 'night' && liveChip}</div>
            <div className="text-4xl font-extrabold leading-tight sm:text-5xl">{night}</div>
            <div className="text-sm font-medium text-white/85">{nt}%</div>
          </div>
        </div>
        <div className="absolute left-1/2 top-1/2 flex h-28 w-28 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full bg-white text-center shadow-xl ring-8 ring-white/35 sm:h-36 sm:w-36">
          <div className="text-[11px] font-semibold text-slate-600 sm:text-xs">Resolved today</div>
          <div className="text-4xl font-extrabold leading-none text-slate-900 sm:text-5xl">{total}</div>
          <div className="mt-1 text-xs text-slate-500">{reports} report{reports === 1 ? '' : 's'}</div>
        </div>
      </div>
      <div className="flex h-2.5 gap-0.5 bg-slate-100" role="img" aria-label={`Morning ${m}%, night ${nt}%`}>
        <div className="bg-orange-400 transition-all duration-700" style={{ width: `${m}%` }} /><div className="bg-indigo-600 transition-all duration-700" style={{ width: `${nt}%` }} />
      </div>
    </section>
  )
}

function PendingBanner() {
  const p = usePending(true)
  if (!p.total) return null
  const items = [
    { n: p.schedule, label: 'schedule change request', to: '/requests' },
    { n: p.corrections, label: 'report correction request', to: '/requests' },
    { n: p.help, label: 'Manager help request', to: '/requests' },
    { n: p.incidents, label: 'open incident', to: '/incidents' },
  ].filter((x) => x.n > 0)
  return (
    <div className="mb-6 rounded-2xl border border-rose-200 bg-gradient-to-r from-rose-50 to-orange-50 px-4 py-3 shadow-sm flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="flex items-center gap-2 font-semibold text-rose-700"><BellRing size={18} /> {p.total} new request{p.total > 1 ? 's' : ''} waiting for you</span>
      {items.map((x) => <Link key={x.label} to={x.to} className="rounded-full bg-white border border-rose-200 px-3 py-1 text-sm text-rose-700 hover:bg-rose-100"><b>{x.n}</b> {x.label}{x.n > 1 ? 's' : ''} →</Link>)}
    </div>
  )
}
