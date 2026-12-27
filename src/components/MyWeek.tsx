import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { byId, useLoad, useTeam } from '../lib/hooks'
import { Card } from '../lib/ui'
import { WEEK_DAYS, addDays, fmtDate, nightEndLabel, todayCairo, weekDates, weekStart } from '../lib/time'

const first = (name?: string) => (name ?? '').split(' ')[0]

/** "My week" box: my shifts for this/next week and who I work with on each shift. */
export default function MyWeek() {
  const { profile } = useAuth()
  const me = profile!
  const isSup = me.role === 'supervisor'
  const team = useTeam()
  const people = byId(team.data)
  const [which, setWhich] = useState<'next' | 'this'>('this')
  const [hidden, setHidden] = useState(localStorage.getItem('myweek-hidden') === '1')
  const toggle = () => { localStorage.setItem('myweek-hidden', hidden ? '0' : '1'); setHidden(!hidden) }
  const start = addDays(weekStart(todayCairo()), which === 'next' ? 7 : 0)
  const dates = weekDates(start)
  const { data, loading } = useLoad(async () => {
    const [mine, sups, all] = await Promise.all([
      supabase.from('schedule_entries').select('work_date, shift, end_time, work_place, approved').eq('user_id', me.id).gte('work_date', dates[0]).lte('work_date', dates[6]),
      supabase.rpc('supervisor_schedule', { p_from: dates[0], p_to: dates[6] }),
      // Supervisors can read everyone's schedule; assistants only get the supervisors (above).
      isSup ? supabase.from('schedule_entries').select('user_id, work_date, shift, end_time').gte('work_date', dates[0]).lte('work_date', dates[6]).in('shift', ['morning', 'night']) : Promise.resolve({ data: [] as any[] }),
    ])
    return { mine: mine.data ?? [], sups: (sups.data ?? []) as any[], all: (all.data ?? []) as any[] }
  }, [start], { cache: 'my-week' })

  const today = todayCairo()
  return (
    <Card className="mb-6" title={<span className="flex items-center gap-2"><CalendarDays size={16} /> My week <span className="text-xs font-normal text-slate-500">· {fmtDate(dates[0])} – {fmtDate(dates[6])}</span></span>}
      actions={<div className="flex gap-2">{!hidden && <div className="flex rounded-lg border border-slate-300 overflow-hidden text-xs">
        <button className={`px-3 py-1 ${which === 'this' ? 'bg-brand-600 text-white' : 'bg-white'}`} onClick={() => setWhich('this')}>This week</button>
        <button className={`px-3 py-1 ${which === 'next' ? 'bg-brand-600 text-white' : 'bg-white'}`} onClick={() => setWhich('next')}>Next week</button>
      </div>}<button className="btn-secondary !py-1 text-xs" onClick={toggle}>{hidden ? 'Show' : 'Hide'}</button></div>}>
      {hidden ? <p className="text-xs text-slate-400 -my-2">Hidden. Press Show to see your week.</p> :
      loading || team.loading || !data ? <p className="text-sm text-slate-400">Loading…</p> : !data.mine.some((x: any) => x.shift !== 'off') ? (
        <p className="text-sm text-slate-500">No shifts saved for this week yet. Choose your days in <a href="#/my-schedule" className="text-brand-700 underline">My Schedule</a>.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
          {dates.map((d, i) => {
            const xs = data.mine.filter((x: any) => x.work_date === d && x.shift !== 'off').sort((a: any) => (a.shift === 'morning' ? -1 : 1))
            return (
              <div key={d} className={`rounded-lg border p-2.5 text-sm ${d === today ? 'border-brand-500 ring-1 ring-brand-200' : 'border-slate-200'} ${xs.length ? 'bg-white' : 'bg-slate-50'}`}>
                <div className="flex justify-between items-baseline"><b>{WEEK_DAYS[i].slice(0, 3)}</b><span className="text-xs text-slate-400">{fmtDate(d).split(' ').slice(1).join(' ')}</span></div>
                {!xs.length ? <div className="text-slate-400 mt-1">Off</div> : xs.map((x: any) => {
                  const night = x.shift === 'night'
                  const when = night ? `8 PM – ${nightEndLabel(x.end_time)}` : x.work_place === 'office' ? '10 AM – 6 PM · office' : x.work_place === 'home' ? '9 AM – 6 PM · home' : '9 AM – 6 PM'
                  const supIds = [...new Set(data.sups.filter((s: any) => s.work_date === d && s.shift === x.shift && s.user_id !== me.id).map((s: any) => s.user_id))]
                  const asstIds = isSup ? [...new Set(data.all.filter((s: any) => s.work_date === d && s.shift === x.shift && people[s.user_id]?.role === 'assistant').map((s: any) => s.user_id))] : []
                  return (
                    <div key={x.shift} className={`mt-1.5 rounded-md px-2 py-1.5 ${night ? 'bg-indigo-50' : 'bg-amber-50'}`}>
                      <div className={`font-semibold text-xs ${night ? 'text-indigo-700' : 'text-amber-700'}`}>{night ? 'Night' : 'Morning'}{!x.approved && <span className="text-slate-400 font-normal"> · not approved</span>}</div>
                      <div className="text-xs text-slate-600">{when}</div>
                      <div className="text-xs mt-1"><span className="text-slate-500">{isSup ? 'With: ' : 'Supervisor: '}</span>
                        {supIds.length ? <b>{supIds.map((id) => first(people[id]?.full_name)).join(', ')}</b> : <span className="text-slate-400">{isSup ? 'alone' : 'not set yet'}</span>}</div>
                      {isSup && <div className="text-xs mt-1"><span className="text-slate-500">Assistants ({asstIds.length}): </span>
                        {asstIds.map((id) => people[id]?.full_name).sort().join(', ') || '—'}</div>}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}
