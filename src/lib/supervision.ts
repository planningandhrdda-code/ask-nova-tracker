import { supabase } from './supabase'
import { cleanShift, coveragePct } from './coverage'
import { coverWindow } from './time'
import { avg, pct } from './ui'

// How a supervisor's work is measured. Shared by the Supervision and Productivity pages so both always show the same numbers.

/** Everything needed to work out supervision numbers between two days (null if any part failed).
 *  Supervision records come in short form: chat_reviews holds one { resolved } per review. */
export async function loadRange(a: string, b: string) {
  const range = (t: string, cols: string) => supabase.from(t).select(cols).gte('work_date', a).lte('work_date', b) as any
  const [ss, sched, att, reps, asg, lc, sr, rc] = await Promise.all([
    range('supervisor_shifts', '*, supervisor_updates(id)').order('check_in_at', { ascending: false }),
    range('schedule_entries', 'user_id, work_date, shift').neq('shift', 'off'),
    range('attendance', 'user_id, work_date, shift'),
    range('assistant_daily_reports', 'assistant_id, work_date, shift, chats_resolved'),
    range('shift_assignments', 'work_date, shift, assistant_id, supervisor_id'),
    range('live_counts', 'assistant_id, work_date, shift, chats_resolved'),
    supabase.rpc('split_resolved', { p_from: a, p_to: b }),
    supabase.rpc('supervision_brief', { p_from: a, p_to: b }),
  ])
  if ([ss, sched, att, reps, asg, lc, rc].some((x) => x.error)) return null
  const split: Record<string, number> = Object.fromEntries((sr.data ?? []).map((x: any) => [`${x.supervisor_shift_id}|${x.assistant_id}`, x.resolved]))
  const brief = new Map<string, any[]>((rc.data ?? []).map((x: any) => [x.supervisor_shift_id, x.records]))
  const shifts = ss.data.map((s: any) => cleanShift({ ...s, supervision_records: (brief.get(s.id) ?? []).map((r) => ({
    assistant_id: r.assistant_id, created_at: r.created_at, acknowledged_at: r.acknowledged_at, notes: r.noted ? 'yes' : null,
    chat_reviews: Array.from({ length: r.chats }, (_, i) => ({ resolved: i < r.resolved })) })) }))
  return { ss: shifts as any[], sched: sched.data, att: att.data, reps: reps.data, asg: asg.data, lc: lc.data, split, hasSplit: !sr.error }
}

/** Everything measured about one supervisor shift. d = the rows of loadRange (or the same shape) that cover its day. */
export function shiftStats(s: any, d: any, people: Record<string, any>, interval: number) {
  const same = (x: any) => x.work_date === s.work_date && x.shift === s.shift
  // Every supervisor shift of the same day + shift (more than one = split by assistants or by time).
  const teamSS = d.ss.filter(same); const pool = teamSS.some((t: any) => t.id === s.id) ? teamSS : [...teamSS, s]
  const timeSplit = (x: any) => !!(x?.cover_from || x?.cover_to)
  // The supervisor's assistants: the ones they took in "Split assistants", plus anyone nobody took.
  // With a time split, an assistant taken by the other supervisor is shared too.
  const takenBy = (id: string) => d.asg.find((x: any) => same(x) && x.assistant_id === id)?.supervisor_id
  const sharedWith = (sup: string) => timeSplit(s) && timeSplit(pool.find((t: any) => t.supervisor_id === sup))
  const onShift = new Set([...d.sched, ...d.att].filter((x: any) => same(x) && people[x.user_id]?.role === 'assistant').map((x: any) => x.user_id)
    .filter((id: string) => !takenBy(id) || takenBy(id) === s.supervisor_id || sharedWith(takenBy(id)!)))
  // Time split (cover hours): each supervisor gets their own reviews and only the chats resolved in their hours.
  const byTime = timeSplit(s) && d.hasSplit
  const fullResolved = (id: string) => d.reps.find((x: any) => same(x) && x.assistant_id === id)?.chats_resolved ?? d.lc.find((x: any) => same(x) && x.assistant_id === id)?.chats_resolved
  const resolvedOf = (id: string) => byTime ? (d.split[`${s.id}|${id}`] ?? 0) : fullResolved(id)
  const resolvedTotal = [...onShift].reduce((t: number, id) => t + (resolvedOf(id) ?? 0), 0)
  const reviewedAny = new Set(s.supervision_records.map((r: any) => r.assistant_id))
  // Only the supervisor's own hours count (whole shift, or their part of a time split).
  const win = coverWindow(s)
  const end = win.end.getTime()
  const fullMin = (win.end.getTime() - win.start.getTime()) / 60000
  // While the shift is still running, only the hours that have passed are expected so far.
  const passedMin = s.final_submitted_at ? fullMin : Math.max(0, Math.min(fullMin, (Date.now() - win.start.getTime()) / 60000))
  const expected = Math.floor(passedMin / interval)
  const lateEntries = s.supervision_records.filter((r: any) => end - new Date(r.created_at).getTime() < 30 * 60000).length
  const chats = s.supervision_records.reduce((n: number, r: any) => n + r.chat_reviews.length, 0)
  // Assistants for whom the supervisor reviewed more resolved chats than the assistant reported (counted once per assistant).
  const mismatchIds = [...reviewedAny].filter((aid: any) => {
    const rep = d.reps.find((x: any) => x.assistant_id === aid && x.work_date === s.work_date && x.shift === s.shift)
    const reviewed = s.supervision_records.filter((y: any) => y.assistant_id === aid).reduce((n: number, y: any) => n + y.chat_reviews.filter((c: any) => c.resolved === true).length, 0)
    return rep && reviewed > rep.chats_resolved
  }) as string[]
  const inconsistent = mismatchIds.length
  return {
    expected, updates: s.supervisor_updates.length,
    missed: Math.max(0, expected - s.supervisor_updates.length), chats, lateMin: Math.round((new Date(s.check_in_at).getTime() - win.start.getTime()) / 60000),
    batch: s.supervision_records.length >= 3 && lateEntries / s.supervision_records.length > 0.7,
    ack: pct(s.supervision_records.filter((r: any) => r.acknowledged_at).length, s.supervision_records.length), inconsistent, mismatchIds, resolvedTotal,
  }
}

/** Coverage of several shifts together: all reviewed ÷ all resolved. */
export const covOf = (st: { chats: number; resolvedTotal: number }[]) => coveragePct(st.reduce((n, x) => n + x.chats, 0), st.reduce((n, x) => n + x.resolvedTotal, 0))

/** A spot check counts when it was answered before the deadline, or late but counted by the manager. */
export const spotOk = (x: any) => !!x.responded_at && (x.responded_at <= x.due_at || !!x.counted_at)

/** One supervisor's totals over their shifts. isRunning tells which shift is still going on now. */
export function supervisorTotals(sup: any, d: any, allSpots: any[], people: Record<string, any>, interval: number, isRunning: (s: any) => boolean) {
  const mine = d.ss.filter((s: any) => s.supervisor_id === sup.id) as any[]
  const st = mine.map((s) => shiftStats(s, d, people, interval))
  const spots = allSpots.filter((s: any) => s.supervisor_id === sup.id)
  const add = (f: (x: (typeof st)[number]) => number) => st.reduce((n, x) => n + f(x), 0)
  return {
    sup, mine, st, shifts: mine.length, final: mine.filter((s) => s.final_submitted_at).length, running: mine.filter((s) => !s.final_submitted_at && isRunning(s)).length,
    updates: add((x) => x.updates), missed: add((x) => x.missed), coverage: covOf(st), chats: add((x) => x.chats), resolvedTotal: add((x) => x.resolvedTotal),
    avgLate: avg(st.map((x) => Math.max(0, x.lateMin))), ack: avg(st.map((x) => x.ack)), batch: st.filter((x) => x.batch).length, inconsistent: add((x) => x.inconsistent),
    spots: spots.length, spotsOnTime: spots.filter(spotOk).length,
  }
}

/** Ranking score out of 100 (only things the supervisor controls), best first.
 *  Reviews are compared by the total number each supervisor did in the chosen period. */
export function rankSupervisors<T extends ReturnType<typeof supervisorTotals>>(summary: T[]) {
  const maxReviews = Math.max(1, ...summary.map((x) => x.chats))
  return summary.filter((x) => x.shifts > 0).map((x) => {
    const parts = {
      coverage: (x.coverage ?? 100) / 100 * 20,
      updates: (x.updates + x.missed ? x.updates / (x.updates + x.missed) : 1) * 20,
      reviews: x.chats / maxReviews * 15,
      spots: (x.spots ? x.spotsOnTime / x.spots : 1) * 15,
      final: (x.shifts - x.running ? x.final / (x.shifts - x.running) : 1) * 10,   // a shift still running isn't counted
      punctual: Math.max(0, 1 - x.avgLate / 60) * 10,
      live: (1 - x.batch / x.shifts) * 10,
    }
    return { ...x, parts, score: Math.round(Object.values(parts).reduce((a, b) => a + b, 0)) }
  }).sort((a, b) => b.score - a.score)
}
