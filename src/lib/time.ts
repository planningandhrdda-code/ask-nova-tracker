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

/** The work day a moment belongs to: a night shift runs past midnight, so anything before 6 AM counts for the day before. */
export const workDayOf = (iso: string) => cairoParts(new Date(new Date(iso).getTime() - 6 * 3600000)).date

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

/** The only shift an assistant can check in to now: 6 AM–6 PM = today's morning, after 6 PM = tonight (until 6 AM). Same rule in the DB. */
export function checkinShift(d = new Date()): { work_date: string; shift: 'morning' | 'night' } {
  const { date, hour } = cairoParts(d)
  if (hour < 6) return { work_date: addDays(date, -1), shift: 'night' }
  if (hour >= 18) return { work_date: date, shift: 'night' }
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

// Work month runs from the 13th to the 12th of the next month. It is named after the month it starts in
// (key = YYYY-MM-01, e.g. "December 2026" = 13 Dec – 12 Jan).
export const shiftMonth = (key: string, n: number) => { const d = new Date(key.slice(0, 8) + '01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10) }
export function workMonthKey(date: string) { return Number(date.slice(8, 10)) >= 13 ? date.slice(0, 8) + '01' : shiftMonth(date, -1) }
export function workMonthRange(key: string) { return { from: key.slice(0, 8) + '13', to: shiftMonth(key, 1).slice(0, 8) + '12' } }
export const monthLabel = (key: string) => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
/** First day (the 13th) of the work month that contains this date. */
export function monthStart(date: string) { return workMonthRange(workMonthKey(date)).from }
/** Last day (the 12th) of the work month that contains this date. */
export function monthEnd(date: string) { return workMonthRange(workMonthKey(date)).to }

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
// Manager's rule (Dec 23): someone with 4 or more shifts that week may end every night at 1 AM.
export function nightRule(ends: (string | null | undefined)[], threeFull: boolean[] = [], totalShifts = 0): string | null {
  const n = ends.length
  if (!n || totalShifts >= 4) return null
  const late = ends.filter((e) => !e?.startsWith('01')).length
  const possible = ends.filter((e, i) => !e?.startsWith('01') || !threeFull[i]).length
  const need = Math.min(Math.ceil(n / 3), possible)
  return late >= need ? null : `You have ${n} night shift${n > 1 ? 's' : ''}: at least ${need} must end at 3 AM (one in every three nights, unless 3 AM is full or you take 4 shifts or more).`
}

// Supervisor cover hours inside a shift (time split, e.g. 8 PM-12 AM then 12-3 AM). Null = whole shift.
const SHIFT_BOUNDS = { morning: ['09:00', '18:00'], night: ['20:00', '03:00'] } as const
export function shiftTs(date: string, shift: string, t: string) {
  const day = shift === 'night' && Number(t.slice(0, 2)) < 12 ? addDays(date, 1) : date
  return new Date(`${day}T${t.slice(0, 5)}:00+02:00`)
}
export function coverWindow(s: { work_date: string; shift: string; cover_from?: string | null; cover_to?: string | null }) {
  const b = SHIFT_BOUNDS[s.shift as 'morning' | 'night'] ?? SHIFT_BOUNDS.morning
  return { start: shiftTs(s.work_date, s.shift, s.cover_from ?? b[0]), end: shiftTs(s.work_date, s.shift, s.cover_to ?? b[1]), split: !!(s.cover_from || s.cover_to) }
}
export const coverLabel = (s: { cover_from?: string | null; cover_to?: string | null }) =>
  s.cover_from || s.cover_to ? `${(s.cover_from ?? '').slice(0, 5)} – ${(s.cover_to ?? '').slice(0, 5)}` : 'Whole shift'
export const COVER_HOURS = { morning: ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'], night: ['20:00', '21:00', '22:00', '23:00', '00:00', '01:00', '02:00', '03:00'] }

/** Default "watch by" deadline for a weekly lesson: the first Sunday after the release day. */
export function nextSunday(date: string) {
  const d = new Date(date + 'T12:00:00Z').getUTCDay() // 0 = Sunday
  return addDays(date, d === 0 ? 7 : 7 - d)
}

export const isFriday = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay() === 5
/** Places per shift for a day: Friday has its own numbers in Settings (empty = same as other days). */
export function capFor(settings: any, date: string): { morning: number; night1: number; night3: number } {
  const f = isFriday(date)
  const v = (k: string) => Number((f && settings?.['fri_' + k] != null ? settings['fri_' + k] : settings?.[k]) ?? 0)
  return { morning: v('morning_capacity'), night1: v('night1_capacity'), night3: v('night3_capacity') }
}

/** When assistants may fill the week that starts on Saturday `start`: from the Tuesday before it (00:00)
 *  until the deadline day + time in Settings (default Thursday 23:00). Keys are "YYYY-MM-DD HH:MM" in Cairo time. */
export function fillWindow(start: string, settings: any) {
  const dow = Number(settings?.schedule_deadline_dow ?? 4) // 0 = Sunday … 6 = Saturday
  let d = addDays(start, -1)
  while (new Date(d + 'T12:00:00Z').getUTCDay() !== dow) d = addDays(d, -1)
  return { open: `${addDays(start, -4)} 00:00`, close: `${d} ${String(settings?.schedule_deadline_time ?? '23:00').slice(0, 5)}` }
}
