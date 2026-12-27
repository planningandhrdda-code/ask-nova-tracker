import { supabase } from './supabase'
import { fmtDate } from './time'

/** Chats from before the tracker was in use: one total per assistant for a whole period, with no day and no shift. */
export interface PastTotal { period_from: string; period_to: string; agent_name: string; assistant_id: string | null; chats: number; academic: number; other: number }

/** Totals whose whole period lies inside from–to. A period that is only partly inside cannot be divided by day,
 *  so it is left out and named in `partial`. */
export async function loadPastTotals(from: string, to: string) {
  const { data, error } = await supabase.from('past_totals').select('period_from, period_to, agent_name, assistant_id, chats, academic_pct')
    .lte('period_from', to).gte('period_to', from).order('period_from').order('agent_name')
  if (error) throw error
  const inside = data.filter((x) => x.period_from >= from && x.period_to <= to)
  // The academic share is an estimate of the total, so it is rounded on the running total: the parts always add up to it.
  let exact = 0
  const rows: PastTotal[] = inside.map(({ academic_pct, ...x }) => {
    const before = Math.round(exact)
    exact += (x.chats * academic_pct) / 100
    const academic = Math.round(exact) - before
    return { ...x, academic, other: x.chats - academic }
  })
  const label = (xs: { period_from: string; period_to: string }[]) => [...new Set(xs.map((x) => `${fmtDate(x.period_from)} – ${fmtDate(x.period_to)}`))].join(', ')
  return { rows, total: rows.reduce((t, x) => t + x.chats, 0), period: label(inside), partial: label(data.filter((x) => !inside.includes(x))) }
}
export type PastTotals = Awaited<ReturnType<typeof loadPastTotals>>
