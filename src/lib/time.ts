// All business logic uses Egypt time (Africa/Cairo).
export const TZ = 'Africa/Cairo'

export function cairoParts(d = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), weekday: p.weekday }
}

export const todayCairo = () => cairoParts().date

export function addDays(date: string, n: number) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** The shift that is running (or just ended) now. Night shift belongs to the date it started. */
export function currentShift(d = new Date()): { work_date: string; shift: 'morning' | 'night' } {
  const { date, hour } = cairoParts(d)
  if (hour < 6) return { work_date: addDays(date, -1), shift: 'night' }
  if (hour >= 19) return { work_date: date, shift: 'night' }
  return { work_date: date, shift: 'morning' }
}

/** Is a shift actually in progress right now (inside its working hours)? */
export function shiftLive(d = new Date()): 'morning' | 'night' | null {
  const { hour } = cairoParts(d)
  if (hour >= 9 && hour < 18) return 'morning'
  if (hour >= 20 || hour < 3) return 'night'
  return null
}

// Week runs Saturday -> Friday
export const WEEK_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

export function weekStart(date: string) {
  const d = new Date(date + 'T12:00:00Z')
  const dow = d.getUTCDay() // 0 Sun..6 Sat
  const back = (dow + 1) % 7 // days since Saturday
  return addDays(date, -back)
}

export const weekDates = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i))

export function monthStart(date: string) { return date.slice(0, 8) + '01' }
export function monthEnd(date: string) {
  const d = new Date(monthStart(date) + 'T12:00:00Z')
  d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0)
  return d.toISOString().slice(0, 10)
}

export function fmtTime(ts?: string | null) {
  if (!ts) return '—'
  return new Date(ts).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
}
export function fmtDateTime(ts?: string | null) {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}
export function fmtDate(date?: string | null) {
  if (!date) return '—'
  return new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })
}
export const minutesSince = (ts: string) => Math.round((Date.now() - new Date(ts).getTime()) / 60000)

// Night shift ends at 1 AM or 3 AM. Rule: at least one night out of every three must end at 3 AM
// (1 night -> 3 AM; 2 or 3 nights -> at least 1 at 3 AM; 4-6 nights -> at least 2 ...).
export const nightEndLabel = (end?: string | null) => (end?.startsWith('01') ? '1 AM' : '3 AM')
// threeFull[i] = the 3 AM places on that night are already full. Those nights don't count against the
// rule: if 3 AM is full, the assistant may finish at 1 AM.
export function nightRule(ends: (string | null | undefined)[], threeFull: boolean[] = []): string | null {
  const n = ends.length
  if (!n) return null
  const late = ends.filter((e) => !e?.startsWith('01')).length
  const possible = ends.filter((e, i) => !e?.startsWith('01') || !threeFull[i]).length
  const need = Math.min(Math.ceil(n / 3), possible)
  return late >= need ? null : `You have ${n} night shift${n > 1 ? 's' : ''}: at least ${need} must end at 3 AM (one in every three nights, unless 3 AM is full).`
}
