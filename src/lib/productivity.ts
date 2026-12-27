import { fetchAll } from './fetchAll'
import { supabase, type Profile } from './supabase'
import { addDays, currentShift, fmtDate } from './time'

/** The four parts every resolved chat falls into. The type is known only for chats a supervisor reviewed. */
export const CHAT_PARTS = [
  { key: 'academic', label: 'Academic question', short: 'Academic', color: '#7c3aed' },
  { key: 'exam', label: 'Exam correction', short: 'Exam', color: '#ea580c' },
  { key: 'other', label: 'Other', short: 'Other', color: '#0891b2' },
  { key: 'notReviewed', label: 'Not reviewed yet', short: 'Not reviewed', color: '#94a3b8' },
] as const
export type Mix = Record<(typeof CHAT_PARTS)[number]['key'], number>
export const SHIFT_COLOR = { morning: '#d97706', night: '#4338ca' }

export const WEEKDAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const weekdayOf = (d: string) => (new Date(d + 'T12:00:00Z').getUTCDay() + 1) % 7
// A work day runs from the morning shift to the end of the night shift: 9 AM … 3 AM.
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2]
export const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`
export const hourRange = (h: number, n = 1) => `${hourLabel(h)} – ${hourLabel((h + n) % 24)}`

const FIRST_DAY = '2026-12-17'   // first day with data in the tracker
const round1 = (n: number) => Math.round(n * 10) / 10
export const share = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((t, x) => t + f(x), 0)

type Report = { assistant_id: string; work_date: string; shift: 'morning' | 'night'; chats_resolved: number; notes?: string | null; live?: boolean }
type Reviews = { assistant_id: string; work_date: string; shift: string; academic: number; exam: number; other: number; untyped: number; score_sum: number; score_n: number }

const loadReports = async (from: string, to: string) => {
  const [r, lc] = await Promise.all([
    fetchAll((a, b) => supabase.from('assistant_daily_reports').select('assistant_id, work_date, shift, chats_resolved, notes').gte('work_date', from).lte('work_date', to).order('id').range(a, b)),
    fetchAll((a, b) => supabase.from('live_counts').select('assistant_id, work_date, shift, chats_resolved').gte('work_date', from).lte('work_date', to).order('assistant_id').order('work_date').order('shift').range(a, b)),
  ])
  if (r.error || lc.error) throw r.error ?? lc.error
  const key = (x: any) => `${x.assistant_id}|${x.work_date}|${x.shift}`
  const done = new Set(r.data.map(key))
  // Shifts with no report yet (still running, or not submitted): use the live counter
  const live = lc.data.filter((x: any) => !done.has(key(x)) && x.chats_resolved > 0).map((x: any) => ({ ...x, live: true, notes: 'No report yet (live count)' }))
  return { reports: [...r.data, ...live] as Report[], submitted: r.data.length, live: live.length }
}

export async function loadProductivity(from: string, to: string) {
  const len = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1
  const pFrom = addDays(from, -len), pTo = addDays(from, -1)
  const [now, before, hours, reviews] = await Promise.all([
    loadReports(from, to),
    pFrom >= FIRST_DAY ? loadReports(pFrom, pTo) : null,
    fetchAll((a, b) => supabase.rpc('productivity_hours', { p_from: from, p_to: to }).order('work_date').order('hour').range(a, b)),
    fetchAll((a, b) => supabase.rpc('productivity_reviews', { p_from: from, p_to: to }).order('work_date').order('shift').order('assistant_id').range(a, b)),
  ])
  if (hours.error || reviews.error) throw hours.error ?? reviews.error
  return { from, to, ...now, before: before && { from: pFrom, to: pTo, reports: before.reports }, hours: hours.data as { work_date: string; hour: number; chats: number }[], reviews: reviews.data as Reviews[] }
}
export type ProductivityData = Awaited<ReturnType<typeof loadProductivity>>

/** Everything the page, the PDF and the Excel file show, worked out once so the three always agree. */
export function analyse(d: ProductivityData, team: Profile[]) {
  const people = Object.fromEntries(team.map((p) => [p.id, p])) as Record<string, Profile>
  const name = (id: string) => people[id]?.full_name ?? 'Unknown'
  const total = sum(d.reports, (r) => r.chats_resolved)

  // Today is still moving, so it is left out of the averages (unless it is all we have).
  const allDays = [...new Set(d.reports.map((r) => r.work_date))].sort()
  const running = currentShift().work_date
  const full = allDays.filter((x) => x !== running)
  const days = full.length ? full : allDays
  const inDays = new Set(days)

  // ---- chat types
  const key = (x: { assistant_id: string; work_date: string; shift: string }) => `${x.assistant_id}|${x.work_date}|${x.shift}`
  const revOf = new Map(d.reviews.map((r) => [key(r), r]))
  const mixOf = (rs: Report[]): Mix => {
    const m: Mix = { academic: 0, exam: 0, other: 0, notReviewed: 0 }
    for (const r of rs) {
      const v = revOf.get(key(r))
      if (v) { m.academic += v.academic; m.exam += v.exam; m.other += v.other + v.untyped }
      m.notReviewed += Math.max(0, r.chats_resolved - (v ? v.academic + v.exam + v.other + v.untyped : 0))
    }
    return m
  }
  const mix = mixOf(d.reports)
  const mixTotal = mix.academic + mix.exam + mix.other + mix.notReviewed

  // ---- days
  const daily = allDays.map((day) => {
    const rs = d.reports.filter((r) => r.work_date === day)
    const by = (s: string) => sum(rs.filter((r) => r.shift === s), (r) => r.chats_resolved)
    return { date: day, label: fmtDate(day), Morning: by('morning'), Night: by('night'), total: by('morning') + by('night'), running: day === running }
  })
  const weekdays = WEEKDAYS.map((w, i) => {
    const ds = daily.filter((x) => inDays.has(x.date) && weekdayOf(x.date) === i)
    return { name: w, short: w.slice(0, 3), days: ds.length, avg: ds.length ? Math.round(sum(ds, (x) => x.total) / ds.length) : 0 }
  })
  const topBy = <T,>(xs: T[], f: (x: T) => number) => xs.reduce<T | null>((b, x) => (f(x) > 0 && (!b || f(x) > f(b)) ? x : b), null)
  const topWeekday = topBy(weekdays, (x) => x.avg)
  const topDate = topBy(daily, (x) => x.total)
  const dayAvg = days.length ? Math.round(sum(daily.filter((x) => inDays.has(x.date)), (x) => x.total) / days.length) : 0

  // ---- hours (3 AM reports close the 2–3 AM hour)
  const hs = d.hours.filter((h) => inDays.has(h.work_date)).map((h) => ({ ...h, hour: h.hour >= 3 && h.hour < 9 ? (h.hour < 6 ? 2 : 9) : h.hour }))
  const hDays = new Set(hs.map((h) => h.work_date))
  const per = (n: number, k: number) => (k ? round1(Math.max(0, n) / k) : 0)
  const hours = HOURS.map((h) => { const n = sum(hs.filter((x) => x.hour === h), (x) => x.chats); return { hour: h, label: hourLabel(h), chats: Math.max(0, n), avg: per(n, hDays.size) } })
  const hourTotal = sum(hours, (h) => h.chats)
  const peakHour = topBy(hours, (h) => h.chats)
  // The three hours in a row, inside one shift, with the most chats
  const windows = hours.slice(0, -2).filter((h) => !(h.hour >= 16 && h.hour < 20)).map((h) => { const i = hours.indexOf(h); return { hour: h.hour, chats: hours[i].chats + hours[i + 1].chats + hours[i + 2].chats } })
  const peakWindow = topBy(windows, (w) => w.chats)
  const heat = WEEKDAYS.map((w, i) => {
    const k = [...hDays].filter((x) => weekdayOf(x) === i).length
    return { name: w, days: k, cells: HOURS.map((h) => per(sum(hs.filter((x) => x.hour === h && weekdayOf(x.work_date) === i), (x) => x.chats), k)) }
  })
  const heatMax = Math.max(1, ...heat.flatMap((r) => r.cells))

  // ---- assistants
  const assistants = team.filter((p) => p.role === 'assistant')
  const rows = assistants.map((p) => {
    const rs = d.reports.filter((r) => r.assistant_id === p.id)
    const rv = d.reviews.filter((r) => r.assistant_id === p.id)
    const resolved = sum(rs, (r) => r.chats_resolved), scores = sum(rv, (r) => r.score_n)
    const m = mixOf(rs)
    return {
      p, shifts: rs.length, morning: rs.filter((r) => r.shift === 'morning').length, night: rs.filter((r) => r.shift === 'night').length,
      resolved, share: share(resolved, total), live: rs.some((r) => r.live), avg: rs.length ? Math.round(resolved / rs.length) : 0,
      quality: scores ? round1(sum(rv, (r) => r.score_sum) / scores) : 0, mix: m, reviewed: m.academic + m.exam + m.other,
      group: people[p.discussion_supervisor_id ?? '']?.full_name ?? '',
    }
  }).filter((r) => r.shifts || r.p.active)
  const worked = rows.filter((r) => r.shifts > 0)
  const byName = (a: { p: Profile }, b: { p: Profile }) => a.p.full_name.localeCompare(b.p.full_name)
  // Online assistants only, as the manager asked.
  const topShifts = worked.filter((r) => r.p.category === 'online').sort((a, b) => b.shifts - a.shifts || b.resolved - a.resolved || byName(a, b)).slice(0, 5)
  const topResolved = [...worked].sort((a, b) => b.resolved - a.resolved || byName(a, b)).slice(0, 5)

  // ---- comparisons (average per shift, so a bigger team does not win just by size)
  const cmp = (label: string, f: (r: Report) => boolean, color: string) => { const rs = d.reports.filter(f); const t = sum(rs, (r) => r.chats_resolved); return { name: label, total: t, shifts: rs.length, perShift: rs.length ? Math.round(t / rs.length) : 0, color } }
  const compare = [
    { title: 'Shift', rows: [cmp('Morning', (r) => r.shift === 'morning', SHIFT_COLOR.morning), cmp('Night', (r) => r.shift === 'night', SHIFT_COLOR.night)] },
    { title: 'Team', rows: [cmp('Online', (r) => people[r.assistant_id]?.category === 'online', '#0891b2'), cmp('On-ground', (r) => people[r.assistant_id]?.category === 'on_ground', '#7c3aed')] },
    { title: 'Discussion group', rows: team.filter((p) => p.role === 'supervisor').map((s) => cmp(s.full_name, (r) => people[r.assistant_id]?.discussion_supervisor_id === s.id, '#7c3aed')).filter((x) => x.shifts) },
  ].map((g) => ({ ...g, rows: g.rows.filter((x) => x.shifts) })).filter((g) => g.rows.length)

  // ---- change against the same number of days before (per day, so an unfinished day can't distort it)
  const pDays = d.before ? new Set(d.before.reports.map((r) => r.work_date)).size : 0
  const pAvg = pDays ? Math.round(sum(d.before!.reports, (r) => r.chats_resolved) / pDays) : 0
  const change = pAvg && full.length ? { pct: Math.round(((dayAvg - pAvg) / pAvg) * 100), avg: pAvg, from: d.before!.from, to: d.before!.to } : null

  const reviewed = mixTotal - mix.notReviewed
  const quality = (() => { const n = sum(d.reviews, (r) => r.score_n); return n ? round1(sum(d.reviews, (r) => r.score_sum) / n) : 0 })()
  const perShift = d.reports.length ? Math.round(total / d.reports.length) : 0

  // ---- the story in words
  const findings: { title: string; text: string }[] = []
  if (total) {
    findings.push({ title: 'Volume', text: `The team resolved ${total.toLocaleString('en-US')} chats in ${d.reports.length} assistant shifts: ${dayAvg} a day and ${perShift} per shift on average.${change ? ` The daily average is ${change.pct === 0 ? 'the same as' : `${Math.abs(change.pct)}% ${change.pct > 0 ? 'higher' : 'lower'} than`} ${fmtDate(change.from)} – ${fmtDate(change.to)} (${change.avg} a day).` : ''}` })
    if (reviewed) {
      const top = CHAT_PARTS.slice(0, 3).reduce((b, x) => (mix[x.key] > mix[b.key] ? x : b), CHAT_PARTS[0] as (typeof CHAT_PARTS)[number])
      findings.push({ title: 'Chat types', text: `${top.label} is the biggest type: ${share(mix[top.key], reviewed)}% of the reviewed chats. ${mix.notReviewed ? `${mix.notReviewed.toLocaleString('en-US')} chats (${share(mix.notReviewed, mixTotal)}%) are not reviewed yet, so their type is not known.` : 'Every resolved chat has been reviewed.'}` })
    }
    if (topWeekday && topDate && allDays.length > 1) findings.push({ title: 'Busiest day', text: `${days.length >= 2 ? `${topWeekday.name} is the busiest day of the week with ${topWeekday.avg} chats on average. ` : ''}The highest single day was ${fmtDate(topDate.date)} with ${topDate.total} chats.` })
    if (peakHour && peakWindow) findings.push({ title: 'Peak hours', text: `Chats peak at ${hourRange(peakHour.hour)} (about ${peakHour.avg} a day). The strongest three hours are ${hourRange(peakWindow.hour, 3)}, with ${share(peakWindow.chats, hourTotal)}% of all chats.` })
    if (topResolved[0]) {
      const a = topResolved[0], b = topShifts[0], five = sum(topResolved, (x) => x.resolved)
      findings.push({ title: 'People', text: `${a.p.full_name} resolved the most chats (${a.resolved}).${b ? ` Among online assistants, ${b.p.full_name} worked the most shifts (${b.shifts}).` : ''}${worked.length > 5 ? ` The top five resolved ${share(five, total)}% of all chats.` : ''}` })
    }
  }

  // ---- what deserves attention
  const names = (xs: typeof rows) => xs.slice(0, 6).map((x) => x.p.full_name).join(', ') + (xs.length > 6 ? ` and ${xs.length - 6} more` : '')
  const actions: { title: string; text: string }[] = []
  if (peakWindow) actions.push({ title: 'Cover the peak', text: `Keep the most assistants online from ${hourLabel(peakWindow.hour)} to ${hourLabel((peakWindow.hour + 3) % 24)}, and avoid breaks in those hours.` })
  if (topWeekday && weekdays.filter((w) => w.days).length >= 5) actions.push({ title: `Plan more people on ${topWeekday.name}`, text: `It brings ${topWeekday.avg} chats on average, against ${dayAvg} on a usual day.` })
  if (mixTotal && mix.notReviewed / mixTotal > 0.15) actions.push({ title: 'Reviews are behind', text: `${share(mix.notReviewed, mixTotal)}% of the resolved chats are not reviewed. Ask supervisors to start with the assistants who have the most waiting.` })
  const under = worked.filter((r) => r.p.daily_resolved_target && r.shifts >= 2 && r.avg < r.p.daily_resolved_target)
  if (under.length) actions.push({ title: 'Below their target', text: `Average per shift is under the personal target for ${names(under)}.` })
  const slow = worked.filter((r) => !r.p.daily_resolved_target && r.shifts >= 3 && r.avg < perShift * 0.6)
  if (slow.length) actions.push({ title: 'Well below the team average', text: `${names(slow)} resolved under 60% of the team average of ${perShift} per shift. Check the reason first (shift times, longer academic chats, new in the team).` })
  const weak = worked.filter((r) => r.quality && r.reviewed >= 5 && r.quality < 4)
  if (weak.length) actions.push({ title: 'Quality needs support', text: `Review scores are under 4 out of 5 for ${names(weak)}.` })

  return { from: d.from, to: d.to, total, perShift, dayAvg, days, submitted: d.submitted, live: d.live, reports: d.reports, name, active: worked.length, reviewed, quality, mix, mixTotal, daily, weekdays, topWeekday, topDate,
    hours, hourTotal, peakHour, peakWindow, heat, heatHours: HOURS, heatMax, rows, topShifts, topResolved, compare, change, findings, actions }
}
export type Analysis = ReturnType<typeof analyse>
