import { useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowDown, ArrowUp, CalendarDays, CalendarRange, ChartColumn, Clock, Crown, FileDown, FileSpreadsheet, Flame, Gauge, GraduationCap, Lightbulb, MessageCircleQuestion, MessagesSquare, Minus, ShieldCheck, Star, Target, Trophy, Users, Zap } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { useLoad, useTeam } from '../../lib/hooks'
import { coverageLabel, coverageTone } from '../../lib/coverage'
import { Badge, Empty, ErrorBox, Loading, categoryLabel } from '../../lib/ui'
import { addDays, fmtDate, fmtDateTime, monthStart, todayCairo, weekStart } from '../../lib/time'
import { exportExcel } from '../../lib/export'
import { Face, Hero, IconTile, Panel, Ring, StatTile, heroBtn, heroBtnGhost, type Hue } from '../../lib/visual'
import { CHAT_PARTS, SHIFT_COLOR, analyse, hourLabel, hourRange, loadProductivity, share, type Analysis, type Mix } from '../../lib/productivity'

const SECTIONS = [['story', 'Highlights'], ['types', 'Chat types'], ['time', 'Days & hours'], ['top', 'Top assistants'], ['team', 'All assistants'], ['compare', 'Comparison'], ['discussions', 'Discussions'], ['supervisors', 'Supervisors']] as const
type SortKey = 'resolved' | 'avg' | 'shifts' | 'notReviewed' | 'quality' | 'name'

export default function Analytics() {
  const team = useTeam()
  const manager = useAuth().profile?.role === 'manager'
  const today = todayCairo()
  const [from, setFrom] = useState(monthStart(today))
  const [to, setTo] = useState(today)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const { data, loading, error } = useLoad(() => loadProductivity(from, to, manager), [from, to, manager], { cache: 'productivity' })

  const presets: [string, string, string][] = [
    ['Today', today, today], ['This week', weekStart(today), today], ['This month', monthStart(today), today],
    ['Last month', monthStart(addDays(monthStart(today), -1)), addDays(monthStart(today), -1)],
  ]
  const a = data && team.data && !loading ? analyse(data, team.data) : null

  async function pdf() {
    if (!a) return
    setBusy(true); setErr(null)
    try { (await import('../../lib/productivityPdf')).exportProductivityPdf(a) }
    catch { setErr('The PDF could not be made. Refresh the page and try again.') }
    setBusy(false)
  }

  return (
    <>
      <Hero title="Productivity" subtitle={from === to ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(to)}`}
        eyebrow={<><span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20"><ChartColumn size={17} /></span> How the team is doing, when chats come in, and who carries the load</>}
        side={<>
          <button className={heroBtn} disabled={!a?.total || busy} onClick={pdf}><FileDown size={16} /> {busy ? 'Preparing…' : 'PDF analysis'}</button>
          <button className={heroBtnGhost} disabled={!a?.total} onClick={() => a && excel(a)}><FileSpreadsheet size={16} /> Excel</button>
        </>}>
        <div className="flex flex-wrap items-center gap-2">
          {presets.map(([l, f, t]) => <button key={l} aria-pressed={from === f && to === t} onClick={() => { setFrom(f); setTo(t) }}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 ring-white/40 transition ${from === f && to === t ? 'bg-white text-brand-700' : 'bg-white/10 text-white hover:bg-white/20'}`}>{l}</button>)}
          <div className="flex items-center gap-2 max-sm:w-full"><input type="date" aria-label="From" className="input !w-auto min-w-0 flex-1 text-slate-800" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /><span className="text-white/80">to</span>
            <input type="date" aria-label="To" className="input !w-auto min-w-0 flex-1 text-slate-800" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
        </div>
      </Hero>
      <ErrorBox error={err ?? error ?? team.error} />
      {!a ? !error && !team.error && <Loading /> : !a.total ? <Empty>No chats in this period. Choose other dates above.</Empty> : <Report a={a} />}
    </>
  )
}

function Report({ a }: { a: Analysis }) {
  const [picked, setPicked] = useState<{ d: number; h: number } | null>(null)
  const cell = picked && a.heat[picked.d].days ? picked : null
  return (
    <>
      <nav aria-label="Sections" className="mb-6 flex flex-wrap gap-2">{SECTIONS.filter(([id]) => id !== 'supervisors' || a.ranking?.length).map(([id, l]) =>
        <button key={id} className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:text-brand-700 hover:ring-brand-200" onClick={() => document.getElementById(`p-${id}`)?.scrollIntoView({ behavior: 'smooth' })}>{l}</button>)}</nav>

      <Section id="story" title="Highlights" text="The period in one look.">
        <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile icon={MessagesSquare} hue="violet" label="Resolved chats" value={a.total.toLocaleString('en-US')} hint={`${a.reports.length} shifts${a.live ? ` · ${a.live} with no report yet` : ''}`} />
          <StatTile icon={CalendarDays} hue="sky" label="Average per day" value={a.dayAvg} hint={a.change ? <Change c={a.change} /> : `over ${a.days.length} day${a.days.length > 1 ? 's' : ''}`} />
          <StatTile icon={Gauge} hue="emerald" label="Average per shift" value={a.perShift} hint={`${a.active} assistants worked`} />
          <StatTile icon={Star} hue="amber" label="Review quality" value={a.quality ? <>{a.quality}<span className="text-base font-semibold text-slate-500"> / 5</span></> : '—'} hint={`${a.reviewed.toLocaleString('en-US')} chats reviewed`} />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {a.topWeekday && a.days.length > 1 && <Highlight icon={CalendarRange} bg="from-orange-700 to-rose-600" label="Busiest day" value={a.topWeekday.name} text={`${a.topWeekday.avg} chats on average`} />}
          {a.days.length === 1 && a.topDate && <Highlight icon={CalendarRange} bg="from-orange-700 to-rose-600" label="Day" value={fmtDate(a.topDate.date)} text={`${a.topDate.total} chats`} />}
          {a.peakHour && <Highlight icon={Flame} bg="from-fuchsia-700 to-violet-700" label="Peak hour" value={hourRange(a.peakHour.hour)} text={`about ${a.peakHour.avg} chats a day`} />}
          {a.topResolved[0] && <Highlight icon={Crown} bg="from-indigo-700 to-violet-600" label="Most resolved" value={a.topResolved[0].p.full_name} text={`${a.topResolved[0].resolved} chats`} />}
          {a.topShifts[0] && <Highlight icon={Zap} bg="from-emerald-700 to-cyan-800" label="Most shifts (online)" value={a.topShifts[0].p.full_name} text={`${a.topShifts[0].shifts} shifts`} />}
        </div>
      </Section>

      <Section id="types" title="Chat types" text="Every resolved chat is in one of these four groups. The type comes from the supervisor's review.">
        <Panel icon={MessageCircleQuestion} hue="violet" title={<>{a.mixTotal.toLocaleString('en-US')} chats by type</>}>
          <MixBar mix={a.mix} className="h-6" />
          <ul className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{CHAT_PARTS.map((t) => (
            <li key={t.key} className="min-w-0 rounded-2xl bg-slate-50 p-3 sm:p-4" style={{ borderTop: `4px solid ${t.color}` }}>
              <div className="text-xs font-semibold text-slate-600">{t.label}</div>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2"><span className="text-2xl font-bold text-slate-900 sm:text-3xl">{a.mix[t.key].toLocaleString('en-US')}</span><span className="text-sm font-semibold text-slate-500">{share(a.mix[t.key], a.mixTotal)}%</span></div>
            </li>))}</ul>
          {a.pastNote && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{a.pastNote}</p>}
        </Panel>
      </Section>

      <Section id="time" title="Days & hours" text="Counted at the moment the assistant marks the chat resolved, Cairo time. A day includes the night shift until 3 AM.">
        <div className="grid gap-4 lg:grid-cols-5">
          {a.daily.length > 1 && <Panel icon={CalendarRange} hue="amber" title="Busiest days" className="lg:col-span-2">
            <ul className="space-y-2.5">{a.weekdays.map((w) => {
              const top = w === a.topWeekday
              return <li key={w.name} className="flex items-center gap-3 text-sm" title={`${w.name}: ${w.avg} chats on average, from ${w.days} day${w.days === 1 ? '' : 's'}`}>
                <span className={`w-24 shrink-0 ${top ? 'font-bold text-slate-900' : 'text-slate-600'}`}>{w.name}</span>
                <span className="h-5 min-w-0 flex-1 overflow-hidden rounded-md bg-slate-100"><span className={`block h-full rounded-md ${top ? 'bg-orange-600' : 'bg-orange-300'}`} style={{ width: `${share(w.avg, a.topWeekday?.avg ?? 1)}%` }} /></span>
                <b className="w-9 shrink-0 text-right text-slate-900">{w.days ? w.avg : '—'}</b></li>
            })}</ul>
            <p className="mt-4 text-xs text-slate-500">Average chats per day.{a.topDate && <> Highest single day: <b className="text-slate-700">{fmtDate(a.topDate.date)}, {a.topDate.total} chats</b>.</>}</p>
          </Panel>}
          <Panel icon={Clock} hue="fuchsia" title="Busiest hours" className={a.daily.length > 1 ? 'lg:col-span-3' : 'lg:col-span-5'}>
            {!a.hourTotal ? <Empty>No hourly data for these dates.</Empty> : <>
              <ResponsiveContainer width="100%" height={240}><BarChart data={a.hours} margin={{ top: 18, left: -24, right: 4 }}><CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="label" fontSize={11} tickLine={false} interval="preserveStartEnd" minTickGap={8} /><YAxis fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} labelFormatter={(_, p: any) => (p?.[0] ? hourRange(p[0].payload.hour) : '')} formatter={(v: any) => [`${v} a day`, 'Chats']} />
                <Bar dataKey="avg" radius={[4, 4, 0, 0]} isAnimationActive={false}>{a.hours.map((h) => <Cell key={h.hour} fill={h === a.peakHour ? '#a21caf' : '#e879f9'} />)}<LabelList dataKey="avg" content={(p: any) => a.hours[p.index] === a.peakHour ? <text x={p.x + p.width / 2} y={p.y - 6} textAnchor="middle" fontSize={12} fontWeight={700} fill="#0f172a">{p.value}</text> : null} /></Bar></BarChart></ResponsiveContainer>
              {a.peakWindow && <p className="mt-2 text-xs text-slate-500">Average chats per hour each day. The strongest three hours are <b className="text-slate-700">{hourRange(a.peakWindow.hour, 3)}</b> with {share(a.peakWindow.chats, a.hourTotal)}% of all chats.</p>}
            </>}
          </Panel>
          {a.hourTotal > 0 && a.days.length > 1 && <Panel icon={Flame} hue="rose" title="Heat map: which hour on which day" className="lg:col-span-5">
            <div className="overflow-x-auto"><div className="grid min-w-[640px] gap-1" style={{ gridTemplateColumns: `2.5rem repeat(${a.heatHours.length}, minmax(0, 1fr))` }}>
              <span />{a.heatHours.map((h) => <span key={h} className="text-center text-[10px] font-medium leading-tight text-slate-500">{hourLabel(h).replace(' ', '\u00a0')}</span>)}
              {a.heat.map((r, d) => [<span key={r.name} className="self-center text-xs font-semibold text-slate-600">{r.name.slice(0, 3)}</span>, ...r.cells.map((v, i) => (
                <button key={`${d}-${i}`} type="button" onClick={() => setPicked({ d, h: i })} aria-label={`${r.name} ${hourRange(a.heatHours[i])}: ${v} chats`} title={r.days ? `${r.name}, ${hourRange(a.heatHours[i])}: ${v} chats` : `${r.name}: no data`}
                  className={`h-8 rounded-md ${r.days ? '' : 'border border-dashed border-slate-200'} ${cell?.d === d && cell.h === i ? 'ring-2 ring-slate-900' : ''}`} style={r.days ? { background: heatColor(v / a.heatMax) } : undefined} />))])}
            </div></div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span aria-live="polite">{cell ? <><b className="text-slate-800">{a.heat[cell.d].name}, {hourRange(a.heatHours[cell.h])}:</b> {a.heat[cell.d].cells[cell.h]} chats on average</> : 'Tap a square to see its number.'}</span>
              <span className="flex items-center gap-1.5">Quiet {[0.05, 0.3, 0.55, 0.8, 1].map((x) => <span key={x} className="h-3 w-5 rounded" style={{ background: heatColor(x) }} />)} Busy</span></div>
          </Panel>}
          {a.daily.length > 1 && <Panel icon={ChartColumn} hue="indigo" title="Chats day by day" className="lg:col-span-5">
            <ResponsiveContainer width="100%" height={250}><BarChart data={a.daily} margin={{ left: -18, right: 4 }}><CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="label" fontSize={11} tickLine={false} minTickGap={12} /><YAxis fontSize={11} tickLine={false} axisLine={false} /><Tooltip cursor={{ fill: '#f1f5f9' }} /><Legend />
              <Bar dataKey="Morning" stackId="d" fill={SHIFT_COLOR.morning} stroke="#fff" isAnimationActive={false} /><Bar dataKey="Night" stackId="d" fill={SHIFT_COLOR.night} stroke="#fff" radius={[4, 4, 0, 0]} isAnimationActive={false} /></BarChart></ResponsiveContainer>
            {a.daily.some((d) => d.running) && a.daily.length > 1 && <p className="mt-2 text-xs text-slate-500">{fmtDate(a.daily[a.daily.length - 1].date)} is the latest work day and may still be growing, so it is not in the averages.</p>}
          </Panel>}
        </div>
      </Section>

      <Section id="top" title="Top assistants" text="Who resolved the most, and which online assistants worked the most shifts.">
        <div className="grid gap-4 lg:grid-cols-2">
          <Board icon={Trophy} hue="violet" title="Most resolved chats" bar="bg-violet-600" rows={a.topResolved.map((r) => ({ id: r.p.id, name: r.p.full_name, value: r.resolved, text: `${r.avg} per shift · ${r.share}% of the team's chats` }))} />
          <Board icon={CalendarDays} hue="emerald" title="Most shifts (online assistants)" bar="bg-emerald-600" rows={a.topShifts.map((r) => ({ id: r.p.id, name: r.p.full_name, value: r.shifts, text: `${r.morning} morning · ${r.night} night` }))} />
        </div>
      </Section>

      <Section id="team" title="All assistants"><Assistants a={a} /></Section>

      <Section id="compare" title="Comparison" text="Average resolved chats per shift, so a bigger team doesn't win by size.">
        <div className="grid gap-4 md:grid-cols-2">{a.compare.map((g) => {
          const max = Math.max(...g.rows.map((r) => r.perShift), 1)
          return <Panel key={g.title} icon={g.title === 'Shift' ? Clock : Users} hue={g.title === 'Shift' ? 'amber' : 'sky'} title={g.title}>
            <ul className="space-y-3">{g.rows.map((r) => <li key={r.name} className="text-sm">
              <div className="flex items-baseline justify-between gap-2"><span className="min-w-0 truncate font-medium text-slate-700">{r.name}</span><b className="text-lg text-slate-900">{r.perShift}</b></div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${(r.perShift / max) * 100}%`, background: r.color }} /></div>
              <div className="mt-1 text-xs text-slate-500">{r.total.toLocaleString('en-US')} chats in {r.shifts} shifts</div></li>)}</ul>
          </Panel>
        })}</div>
      </Section>

      <Section id="discussions" title="Lesson discussions" text="The discussions each supervisor held with their own group, and how the assistants took part."><Discussions a={a} /></Section>

      {a.ranking && a.ranking.length > 0 && <Section id="supervisors" title="Supervisors" text="Their work on shift: reviewing chats, sending updates and being on time. The same numbers and score as the Supervision page. Only you see this section."><SupervisorTable rows={a.ranking} /></Section>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel icon={ChartColumn} hue="violet" title="What the numbers say"><Points items={a.findings} /></Panel>
        <Panel icon={Lightbulb} hue="amber" title="What to look at next">{a.actions.length ? <Points items={a.actions} /> : <Empty>Nothing needs attention in this period.</Empty>}</Panel>
      </div>
    </>
  )
}

const Section = ({ id, title, text, children }: { id: string; title: string; text?: string; children: ReactNode }) => (
  <section id={`p-${id}`} className="mb-8 scroll-mt-20">
    <h2 className="text-lg font-bold text-slate-900">{title}</h2>
    {text && <p className="text-sm text-slate-500">{text}</p>}
    <div className="mt-3">{children}</div>
  </section>
)

const Points = ({ items }: { items: { title: string; text: string }[] }) => <ul className="space-y-3">{items.map((x) => <li key={x.title} className="text-sm leading-relaxed text-slate-600"><b className="text-slate-900">{x.title}.</b> {x.text}</li>)}</ul>

function Change({ c }: { c: NonNullable<Analysis['change']> }) {
  const Icon = c.pct > 0 ? ArrowUp : c.pct < 0 ? ArrowDown : Minus
  return <span className="inline-flex flex-wrap items-center gap-x-1"><b className={`inline-flex items-center gap-0.5 ${c.pct > 0 ? 'text-emerald-700' : c.pct < 0 ? 'text-rose-700' : 'text-slate-600'}`}><Icon size={13} aria-label={c.pct > 0 ? 'Up' : c.pct < 0 ? 'Down' : 'No change'} />{Math.abs(c.pct)}%</b> from {c.avg} before</span>
}

function Highlight({ icon: Icon, bg, label, value, text }: { icon: any; bg: string; label: string; value: string; text: string }) {
  return <div className={`relative min-w-0 overflow-hidden rounded-2xl bg-gradient-to-br p-4 text-white shadow-sm ${bg}`}>
    <Icon size={76} className="pointer-events-none absolute -bottom-4 -right-3 text-white/15" aria-hidden />
    <div className="relative text-xs font-semibold text-white/90">{label}</div>
    <div className="relative mt-1 text-base font-bold leading-tight sm:text-lg">{value}</div>
    <div className="relative mt-1 text-xs text-white/90">{text}</div>
  </div>
}

/** One bar split into the four chat types. */
function MixBar({ mix, className = 'h-2.5' }: { mix: Mix; className?: string }) {
  const n = CHAT_PARTS.reduce((t, x) => t + mix[x.key], 0)
  const label = CHAT_PARTS.map((t) => `${t.label} ${mix[t.key]}`).join(', ')
  return <div role="img" aria-label={label} title={label} className={`flex w-full gap-0.5 overflow-hidden rounded-full bg-slate-100 ${className}`}>
    {CHAT_PARTS.filter((t) => mix[t.key] > 0).map((t) => <span key={t.key} className="h-full" style={{ width: `${(mix[t.key] / n) * 100}%`, background: t.color }} />)}</div>
}

function heatColor(x: number) {
  const a = [253, 244, 255], b = [134, 25, 143]
  const k = Math.min(1, Math.max(0, x))
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(' ')})`
}

function Board({ icon, hue, title, rows, bar }: { icon: any; hue: Hue; title: string; bar: string; rows: { id: string; name: string; value: number; text: string }[] }) {
  if (!rows.length) return <Panel icon={icon} hue={hue} title={title}><Empty>No online assistants worked in this period.</Empty></Panel>
  return <Panel icon={icon} hue={hue} title={title}>
    <ol className="space-y-3">{rows.map((r, i) => <li key={r.id} className="flex items-center gap-3">
      <span className="w-7 shrink-0 text-center text-xl font-bold text-slate-400">{['🥇', '🥈', '🥉'][i] ?? i + 1}</span>
      <Face name={r.name} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2"><span className="truncate font-semibold text-slate-800">{r.name}</span><b className="text-lg text-slate-900">{r.value.toLocaleString('en-US')}</b></div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${bar}`} style={{ width: `${(r.value / rows[0].value) * 100}%` }} /></div>
        <div className="mt-1 text-xs text-slate-500">{r.text}</div>
      </div></li>)}</ol>
  </Panel>
}

function Discussions({ a }: { a: Analysis }) {
  const d = a.discussions
  if (!d.rows.length) return <Empty>No supervisor has a discussion group.</Empty>
  return <>
    <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatTile icon={GraduationCap} hue="violet" label="Discussions held" value={d.held} hint={d.lessons ? `${d.lessons} lesson${d.lessons > 1 ? 's' : ''} released` : 'no lesson released in this period'} />
      <StatTile icon={Users} hue="emerald" label="Attendance" value={d.attendance == null ? '—' : `${d.attendance}%`} hint={`${d.attended} of ${d.invited} attended`} />
      <StatTile icon={Star} hue="amber" label="Participation" value={d.participation ? <>{d.participation}<span className="text-base font-semibold text-slate-500"> / 5</span></> : '—'} hint="rated by the supervisor" />
      <StatTile icon={MessagesSquare} hue="sky" label="Feedback written" value={d.feedback} hint={`for ${d.attended} who attended`} />
    </div>
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{d.rows.map((r) => (
      <li key={r.p.id} className="min-w-0 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="flex items-center gap-3"><Face name={r.p.full_name} />
          <div className="min-w-0 flex-1"><div className="truncate font-semibold text-slate-800">{r.p.full_name}</div><div className="text-xs text-slate-500">{r.group} in the group</div></div>
          {r.notLogged ? <Badge tone="amber">Not logged yet</Badge> : r.held ? <Badge tone="green">{r.held} held</Badge> : r.next ? <Badge tone="blue">Planned</Badge> : <Badge tone="red">None yet</Badge>}</div>
        {r.held > 0 && <div className="mt-3 flex items-center gap-4">
          <Ring value={r.attendance ?? 0} size={68} label={r.attendance == null ? '—' : `${r.attendance}%`} tone={coverageTone(r.attendance)} />
          <dl className="min-w-0 flex-1 space-y-1 text-sm">{([['Attended', `${r.attended} of ${r.invited}`], ['Participation', r.participation ? `${r.participation} / 5` : '—'], ['Feedback written', `${r.feedback} of ${r.attended}`], ...(d.lessons ? [['Lessons covered', `${r.lessonsDone} of ${d.lessons}`]] : [])] as [string, string][]).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2"><dt className="text-slate-500">{k}</dt><dd className="font-semibold text-slate-900">{v}</dd></div>))}</dl></div>}
        {r.next && <p className="mt-3 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900">Next discussion: <b>{fmtDateTime(r.next)}</b></p>}
        {!r.held && !r.next && <p className="mt-3 text-sm text-slate-500">{r.notLogged ? 'The planned time passed, but attendance is not recorded.' : 'No discussion held or planned in this period.'}</p>}
      </li>))}</ul>
  </>
}

type Ranked = NonNullable<Analysis['ranking']>
/** Supervisors side by side. The best value of each measure is marked. */
function SupervisorTable({ rows }: { rows: Ranked }) {
  const COLS = SUPERVISOR_COLS
  const best = COLS.map((c) => { const v = rows.map(c.rate).filter((x): x is number => x != null); const m = Math.max(...v); return v.length > 1 && v.some((x) => x < m) ? m : null })
  const cols = 'xl:!grid xl:grid-cols-[minmax(0,2fr)_repeat(8,minmax(0,1fr))] xl:items-center xl:gap-3'
  return <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5">
    <div className="mb-3 flex items-center gap-3 font-semibold text-slate-800"><IconTile icon={ShieldCheck} hue="emerald" /> Supervisors side by side</div>
    <div className={`hidden border-b border-slate-200 px-3 pb-2 text-xs font-semibold text-slate-500 ${cols}`} aria-hidden><span>Supervisor</span>{COLS.map((c) => <span key={c.label} title={c.hint}>{c.label}</span>)}</div>
    <ol className="grid gap-3 md:grid-cols-2 xl:block">{rows.map((r, i) => <li key={r.p.id} className={`min-w-0 rounded-2xl p-3 max-xl:ring-1 max-xl:ring-slate-200 xl:rounded-none xl:border-b xl:border-slate-100 xl:py-4 ${cols}`}>
      <div className="flex min-w-0 items-center gap-3"><span className="w-6 shrink-0 text-center text-lg font-bold text-slate-400">{['🥇', '🥈', '🥉'][i] ?? i + 1}</span><Face name={r.p.full_name} /><span className="min-w-0 truncate font-semibold text-slate-800">{r.p.full_name}</span></div>
      <div className="max-xl:mt-3 max-xl:grid max-xl:grid-cols-4 max-xl:gap-2 xl:contents">{COLS.map((c, k) => {
        const top = best[k] != null && c.rate(r) === best[k]
        return <div key={c.label} title={c.hint} className={`min-w-0 max-xl:rounded-xl max-xl:px-1 max-xl:py-2 max-xl:text-center ${top ? 'max-xl:bg-emerald-50' : 'max-xl:bg-slate-50'}`}>
          <b className={`inline-flex items-center gap-1 ${c.bad?.(r) ? 'text-rose-700' : top ? 'text-emerald-700' : 'text-slate-900'}`}>{c.show(r)}{top && <Crown size={13} aria-label="Best" />}</b><span className="block text-[11px] leading-tight text-slate-500 xl:hidden">{c.label}</span></div>
      })}</div>
    </li>)}</ol>
    <p className="mt-3 text-xs text-slate-500"><Crown size={13} className="mr-1 inline text-emerald-700" /> marks the best in each measure. Score is out of 100; a supervisor with few shifts can still score high.</p>
  </div>
}
const SUPERVISOR_COLS: { label: string; hint: string; show: (r: Ranked[number]) => ReactNode; rate: (r: Ranked[number]) => number | null; bad?: (r: Ranked[number]) => boolean }[] = [
  { label: 'Score', hint: 'Ranking score out of 100, explained on the Supervision page', show: (r) => r.score, rate: (r) => r.score },
  { label: 'Shifts', hint: 'Shifts the supervisor checked in to', show: (r) => r.shifts, rate: (r) => r.shifts },
  { label: 'Reviewed', hint: 'Chats reviewed in total', show: (r) => r.chats.toLocaleString('en-US'), rate: (r) => r.chats },
  { label: 'Per shift', hint: 'Chats reviewed per shift', show: (r) => r.perShift, rate: (r) => r.perShift },
  { label: 'Coverage', hint: 'Chats reviewed ÷ chats resolved on their shifts', show: (r) => coverageLabel(r.coverage), rate: (r) => r.coverage, bad: (r) => r.coverage != null && r.coverage < 75 },
  { label: 'Updates', hint: 'Hourly updates sent out of the ones expected', show: (r) => (r.updatesPct == null ? '—' : `${r.updatesPct}%`), rate: (r) => r.updatesPct },
  { label: 'Avg late', hint: 'Average minutes late at check-in', show: (r) => `${r.avgLate} min`, rate: (r) => -r.avgLate, bad: (r) => r.avgLate > 15 },
  { label: 'Reports', hint: 'Final reports sent out of the shifts that ended', show: (r) => `${r.final}/${r.finalDue}`, rate: (r) => (r.finalDue ? r.final / r.finalDue : null), bad: (r) => r.final < r.finalDue },
]

function Assistants({ a }: { a: Analysis }) {
  const [sort, setSort] = useState<SortKey>('resolved')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)   // phones: whose chat type numbers are shown
  const val = (r: Analysis['rows'][number]) => (sort === 'notReviewed' ? r.mix.notReviewed : sort === 'name' ? 0 : r[sort])
  const rows = a.rows.filter((r) => r.p.full_name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((x, y) => val(y) - val(x) || x.p.full_name.localeCompare(y.p.full_name))
  const max = Math.max(1, ...a.rows.map((r) => r.resolved))
  const cols = 'lg:!grid lg:grid-cols-[2rem_minmax(0,1.7fr)_minmax(0,1.5fr)_4rem_minmax(0,1.2fr)_minmax(0,1.7fr)_4.5rem] lg:items-center lg:gap-4'
  return (
    <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <IconTile icon={Users} hue="violet" />
        <input className="input !w-auto min-w-0 flex-1 basis-40" type="search" placeholder="Find an assistant" aria-label="Find an assistant" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input !w-auto" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="resolved">Most resolved</option><option value="avg">Best average per shift</option><option value="shifts">Most shifts</option><option value="notReviewed">Most not reviewed</option><option value="quality">Best quality</option><option value="name">Name</option></select>
      </div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-label="Chat type colours">{CHAT_PARTS.map((t) => <li key={t.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: t.color }} />{t.short}</li>)}</ul>
      <div className={`hidden border-b border-slate-200 px-3 pb-2 text-xs font-semibold text-slate-500 ${cols}`} aria-hidden><span>#</span><span>Assistant</span><span>Resolved</span><span>Shifts</span><span>Average per shift</span><span>Chat types</span><span>Quality</span></div>
      {!rows.length ? <Empty>No assistant with this name.</Empty> : <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:block">{rows.map((r, i) => {
        const t = r.p.daily_resolved_target
        const small = (s: string) => <span className="text-xs font-normal text-slate-500 lg:hidden"> {s}</span>
        return <li key={r.p.id} onClick={() => setOpen(open === r.p.id ? null : r.p.id)} className={`flex min-w-0 flex-col gap-2 rounded-2xl p-3 max-lg:ring-1 max-lg:ring-slate-200 lg:rounded-none lg:border-b lg:border-slate-100 lg:hover:bg-violet-50/40 ${r.shifts ? '' : 'opacity-60'} ${cols}`}>
          <span className="hidden text-sm font-semibold text-slate-400 lg:block">{i + 1}</span>
          <div className="flex min-w-0 items-center gap-2 lg:gap-3"><Face name={r.p.full_name} size="h-8 w-8 text-xs lg:h-9 lg:w-9" />
            <div className="min-w-0 flex-1"><div className="line-clamp-2 text-sm font-semibold leading-tight text-slate-800 lg:truncate lg:text-base">{r.p.full_name}</div><div className="truncate text-xs text-slate-500">{categoryLabel(r.p.category)}<span className="max-lg:hidden">{r.group && ` · ${r.group.split(' ')[0]}'s group`}</span></div></div></div>
          <div><div className="flex items-baseline gap-1.5"><b className="text-xl text-slate-900 lg:text-lg">{r.resolved}</b>{small('resolved')}<span className="hidden text-xs text-slate-500 lg:inline">{r.share}%</span>{r.live && <span className="text-xs text-amber-700" title="Includes a shift with no report yet (live count)">live</span>}</div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-violet-600" style={{ width: `${(r.resolved / max) * 100}%` }} /></div></div>
          <div className="text-sm lg:text-base"><b className="text-slate-900">{r.shifts}</b>{small(r.shifts === 1 ? 'shift' : 'shifts')}</div>
          <div className="text-sm lg:text-base"><b className="text-slate-900">{r.avg}</b>{small('per shift')}{t ? <span className={`ml-1.5 inline-flex items-center gap-0.5 text-xs font-semibold ${r.avg >= t ? 'text-emerald-700' : 'text-amber-700'}`} title={`Personal target: ${t} per shift`}><Target size={12} /> {t}{r.avg >= t ? ' ✓' : ''}</span> : null}</div>
          <div className="min-w-0 max-lg:order-last max-lg:mt-auto"><MixBar mix={r.mix} /><div className={`mt-1 flex flex-wrap gap-x-2 text-xs text-slate-500 ${open === r.p.id ? '' : 'max-lg:hidden'}`}>{CHAT_PARTS.filter((x) => r.mix[x.key]).map((x) => <span key={x.key}>{x.short} <b className="text-slate-700">{r.mix[x.key]}</b></span>)}</div></div>
          <div className="text-sm lg:text-base"><b className={`inline-flex items-center gap-1 ${r.quality && r.quality < 4 ? 'text-rose-700' : 'text-slate-900'}`}>{r.quality ? <><Star size={13} className="fill-amber-400 text-amber-500" /> {r.quality}</> : '—'}</b>{small('quality')}</div>
        </li>
      })}</ul>}
      {a.supervisorChats.length > 0 && <div className="mt-5 border-t border-slate-200 pt-4">
        <h3 className="mb-2 text-sm font-semibold text-slate-700">Supervisors who answered chats</h3>
        <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4">{a.supervisorChats.map((r) => <li key={r.key} className="min-w-0 rounded-2xl p-3 ring-1 ring-slate-200">
          <div className="flex items-center gap-2"><Face name={r.name} size="h-8 w-8 text-xs" /><span className="min-w-0 text-sm font-semibold leading-tight text-slate-800">{r.name}</span></div>
          <div className="mt-2 mb-1.5"><b className="text-xl text-slate-900">{r.resolved}</b> <span className="text-xs text-slate-500">resolved</span></div>
          <MixBar mix={r.mix} /></li>)}</ul></div>}
      <p className="mt-3 text-xs text-slate-500 lg:hidden">Tap an assistant to see the number of each chat type.</p>
    </div>
  )
}

function excel(a: Analysis) {
  const mixCols = (m: Mix) => Object.fromEntries(CHAT_PARTS.map((t) => [t.label, m[t.key]]))
  exportExcel(`productivity-${a.from}-to-${a.to}`, [
    { name: 'Summary', rows: [
      { Item: 'Period', Value: `${a.from} to ${a.to}` }, { Item: 'Resolved chats', Value: a.total }, { Item: 'Average per day', Value: a.dayAvg }, { Item: 'Average per shift', Value: a.perShift },
      ...CHAT_PARTS.map((t) => ({ Item: t.label, Value: a.mix[t.key] })), ...(a.pastNote ? [{ Item: 'Note', Value: a.pastNote }] : []), { Item: 'Review quality (1-5)', Value: a.quality || '' }, { Item: 'Busiest day of the week', Value: a.topWeekday?.name ?? '' }, { Item: 'Peak hour', Value: a.peakHour ? hourRange(a.peakHour.hour) : '' }] },
    { name: 'Assistants', rows: [...a.rows].sort((x, y) => y.resolved - x.resolved).map((r) => ({ Assistant: r.p.full_name, Category: categoryLabel(r.p.category), Group: r.group, Shifts: r.shifts, Morning: r.morning, Night: r.night, 'Resolved chats': r.resolved, 'Avg resolved/shift': r.avg, Target: r.p.daily_resolved_target ?? '', ...mixCols(r.mix), 'Quality (1-5)': r.quality || '' } as Record<string, string | number>))
      .concat(a.supervisorChats.map((r) => ({ Assistant: r.name, Category: 'Supervisor', 'Resolved chats': r.resolved, ...mixCols(r.mix) }))) },
    { name: 'Discussions', rows: a.discussions.rows.map((r) => ({ Supervisor: r.p.full_name, 'In the group': r.group, 'Discussions held': r.held, Invited: r.invited, Attended: r.attended, 'Attendance %': r.attendance ?? '', 'Participation (1-5)': r.participation || '', 'Feedback written': r.feedback, 'Lessons covered': r.lessonsDone, 'Next discussion': r.next ? fmtDateTime(r.next) : '' })) },
    ...(a.ranking?.length ? [{ name: 'Supervisors', rows: a.ranking.map((r) => ({ Supervisor: r.p.full_name, 'Score (100)': r.score, Shifts: r.shifts, 'Chats reviewed': r.chats, 'Reviewed per shift': r.perShift, 'Coverage %': r.coverage ?? '', 'Updates sent': r.updates, 'Updates missed': r.missed, 'Avg late check-in (min)': r.avgLate, 'Final reports': r.final, 'Spot checks': r.spots, 'Answered on time': r.spotsOnTime })) }] : []),
    { name: 'Days of the week', rows: a.weekdays.map((w) => ({ Day: w.name, 'Days counted': w.days, 'Average chats': w.avg })) },
    { name: 'Hours', rows: a.hours.map((h) => ({ Hour: hourRange(h.hour), Chats: h.chats, 'Average per day': h.avg })) },
    { name: 'Daily', rows: a.daily.map((d) => ({ Date: d.date, Morning: d.Morning, Night: d.Night, Total: d.total })) },
    { name: 'Shift reports', rows: a.reports.map((r) => ({ Date: r.work_date, Shift: r.shift, Assistant: a.name(r.assistant_id), 'Resolved chats': r.chats_resolved, Notes: r.notes ?? '' })) },
  ])
}
