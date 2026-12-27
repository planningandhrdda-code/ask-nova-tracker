import { fetchAll } from './fetchAll'
import { supabase } from './supabase'
import { addDays, workMonthRange } from './time'
import { avg, pct } from './ui'
import { ednuvaFor } from './ednuva'
import { loadPastTotals } from './pastTotals'

export async function loadMonth(month: string) {
  // month = work-month key (YYYY-MM-01); data covers the 13th of that month to the 12th of the next.
  const { from, to } = workMonthRange(month)
  const [reps, revs, evals, lessons, disc, ednuva, past] = await Promise.all([
    fetchAll((a, b) => supabase.from('assistant_daily_reports').select('assistant_id, work_date, chats_resolved').gte('work_date', from).lte('work_date', to).order('id').range(a, b)),
    fetchAll((a, b) => supabase.from('chat_reviews').select('accuracy, clarity, tone, supervision_records!inner(assistant_id, supervisor_shifts!inner(work_date))').gte('supervision_records.supervisor_shifts.work_date', from).lte('supervision_records.supervisor_shifts.work_date', to).order('id').range(a, b)),
    supabase.from('monthly_evaluations').select('*').eq('month', month),
    supabase.from('lessons').select('id, lesson_views(user_id)').gte('released_on', from).lte('released_on', to),
    supabase.from('discussion_attendance').select('assistant_id, attended, participation, discussion_sessions!inner(held_at)').gte('discussion_sessions.held_at', from + 'T00:00:00+02:00').lt('discussion_sessions.held_at', addDays(to, 1) + 'T00:00:00+02:00'),
    ednuvaFor(from, to),
    loadPastTotals(from, to),
  ])
  // A failed read must show as an error, not as missing numbers in the report.
  const failed = [reps, revs, evals, lessons, disc].find((r) => r.error)
  if (failed) throw failed.error
  return { month, from, to, reps: reps.data ?? [], revs: revs.data ?? [], evals: evals.data ?? [], lessons: lessons.data ?? [], disc: disc.data ?? [], ednuva, past }
}

export type MonthData = Awaited<ReturnType<typeof loadMonth>>

export function statsFor(m: MonthData, id: string) {
  const rs = m.reps.filter((r: any) => r.assistant_id === id)
  const rv = m.revs.filter((r: any) => r.supervision_records?.assistant_id === id)
  const d = m.disc.filter((x: any) => x.assistant_id === id)
  // Shift reports, plus the total from before the tracker was in use (it has no shifts)
  const resolved = [...rs, ...m.past.rows.filter((x) => x.assistant_id === id).map((x) => ({ chats_resolved: x.chats }))].reduce((s: number, r: any) => s + r.chats_resolved, 0)
  const weeks = Math.max(1, Math.round((new Date(m.to).getTime() - new Date(m.from).getTime()) / (7 * 86400000)))
  return {
    responded: resolved,
    resolved,
    shifts: rs.length,
    shiftsPerWeek: Math.round((rs.length / weeks) * 10) / 10,
    quality: avg(rv.flatMap((r: any) => [r.accuracy, r.clarity, r.tone].filter(Boolean))),
    reviewed: rv.length,
    discussion: d.length ? `${d.filter((x: any) => x.attended).length}/${d.length}` : '—',
    participation: avg(d.map((x: any) => x.participation).filter(Boolean)),
    lessonsWatched: m.lessons.length ? `${m.lessons.filter((l: any) => l.lesson_views.some((v: any) => v.user_id === id)).length}/${m.lessons.length}` : '—',
    lessonsPct: pct(m.lessons.filter((l: any) => l.lesson_views.some((v: any) => v.user_id === id)).length, m.lessons.length),
    evaluation: m.evals.find((e: any) => e.assistant_id === id),
    ednuva: m.ednuva.by[id] ?? null,
    /** Students' rating: from Ednuva imports when there are any, else what the supervisor typed. */
    studentRating: (m.ednuva.by[id]?.rating ?? m.evals.find((e: any) => e.assistant_id === id)?.student_rating ?? null) as number | null,
  }
}
