import { useEffect, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { Loading, PageHeader } from '../../lib/ui'
import { WEEK_DAYS, addDays, fmtDate, fmtTime, todayCairo, weekDates, weekStart } from '../../lib/time'
import { exportSchedulePdf } from './TeamSchedule'

// The approved ("final") weekly schedule, same layout as the PDF export. Always live, visible to everyone.
const rgb = (c: number[]) => `rgb(${c.join(',')})`
type G = { label: string; sub: string; color: number[]; pick: (x: any) => boolean; place?: boolean }

export default function FinalSchedule() {
  const [start, setStart] = useState(weekStart(todayCairo()))
  const dates = weekDates(start)
  return (
    <>
      <PageHeader title="Final Schedule" subtitle={`Approved schedule · week of ${fmtDate(dates[0])} – ${fmtDate(dates[6])}`} actions={<>
        <button className="btn-secondary" onClick={() => setStart(addDays(start, -7))}>← Prev</button>
        <button className="btn-secondary" onClick={() => setStart(weekStart(todayCairo()))}>This week</button>
        <button className="btn-secondary" onClick={() => setStart(addDays(start, 7))}>Next →</button>
      </>} />
      <FinalTable dates={dates} />
    </>
  )
}

export function FinalTable({ dates }: { dates: string[] }) {
  const { profile } = useAuth()
  const start = dates[0]
  const { data, loading, reload } = useLoad(async () => {
    const { data, error } = await supabase.rpc('final_schedule', { p_from: dates[0], p_to: dates[6] })
    if (error) throw error
    return { rows: data ?? [], at: new Date().toISOString() }
  }, [start])
  // Refresh by itself every 2 minutes so it is always up to date.
  useEffect(() => { const t = setInterval(() => reload(), 120000); return () => clearInterval(t) }, [start])

  const rows: any[] = data?.rows ?? []
  const at = (d: string) => rows.filter((x) => x.work_date === d)
  const names = (xs: any[]) => xs.map((x) => x.full_name).sort((a: string, b: string) => a.localeCompare(b))
  const isFull = (x: any) => x.role === 'assistant' && x.category === 'on_ground'
  const isPart = (x: any) => x.role === 'assistant' && x.category !== 'on_ground'
  const isSup = (x: any) => x.role === 'supervisor'
  const night1 = (x: any) => x.shift === 'night' && x.end_time?.startsWith('01')
  const night3 = (x: any) => x.shift === 'night' && !x.end_time?.startsWith('01')
  const blocks = [
    { title: 'MORNING SHIFT · 9 AM – 6 PM', band: [253, 186, 116], bandText: [124, 45, 18], total: [255, 237, 213], light: [255, 251, 235], shift: 'morning',
      sup: { label: 'Morning supervisors', sub: '9 AM – 6 PM', color: [234, 88, 12], cell: [255, 237, 213], text: [154, 52, 18], pick: (x: any) => isSup(x) && x.shift === 'morning' },
      groups: [
        { label: 'Full time', sub: 'Office team', color: [217, 119, 6], pick: (x: any) => isFull(x) && x.shift === 'morning', place: true },
        { label: 'Part time', sub: 'Morning online · 9 AM – 6 PM', color: [245, 158, 11], pick: (x: any) => isPart(x) && x.shift === 'morning' },
      ] as G[] },
    { title: 'NIGHT SHIFT · 8 PM – 3 AM', band: [196, 181, 253], bandText: [46, 16, 101], total: [237, 233, 254], light: [239, 246, 255], shift: 'night',
      sup: { label: 'Night supervisors', sub: '8 PM – 3 AM', color: [109, 40, 217], cell: [237, 233, 254], text: [76, 29, 149], pick: (x: any) => isSup(x) && x.shift === 'night' },
      groups: [
        { label: 'Part time', sub: 'Night until 3 AM · 8 PM – 3 AM', color: [79, 70, 229], pick: (x: any) => isPart(x) && night3(x) },
        { label: 'Part time', sub: 'Night until 1 AM · 8 PM – 1 AM', color: [37, 99, 235], pick: (x: any) => isPart(x) && night1(x) },
      ] as G[] },
  ]
  const me = (n: string) => n === profile?.full_name
  const nameList = (ns: string[]) => ns.map((n) => <div key={n} className={me(n) ? 'font-bold underline decoration-2' : ''}>{n}</div>)
  const labelCell = (g: { label: string; sub: string; color: number[] }, bold = false) => (
    <td className="sticky left-0 z-10 align-top px-2.5 py-2 text-white min-w-[150px]" style={{ background: rgb(g.color) }}>
      <div className={`text-[13px] ${bold ? 'font-extrabold' : 'font-bold'}`}>{g.label}</div><div className="text-[11px] opacity-90">{g.sub}</div></td>)

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2 mb-3">
        {data && <span className="text-xs text-slate-500 mr-auto">Approved shifts only · updated {fmtTime(data.at)}</span>}
        <button className="btn-secondary !py-1.5" onClick={() => reload()}><RefreshCw size={16} /> Refresh</button>
        {data && rows.length > 0 && <button className="btn-secondary !py-1.5" onClick={() => exportSchedulePdf(dates, rows.map((x) => ({ ...x, approved: true })),
          Object.values(Object.fromEntries(rows.map((x) => [x.user_id, { id: x.user_id, full_name: x.full_name, role: x.role, category: x.category }]))), `Final schedule · ${fmtDate(dates[0])} – ${fmtDate(dates[6])}`)}><Download size={16} /> PDF</button>}
      </div>
      {loading || !data ? <Loading /> : !rows.length ? (
        <div className="card p-10 text-center text-slate-500">Nothing approved for this week yet.</div>
      ) : (
        <div className="card overflow-hidden"><div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead><tr className="bg-slate-800 text-white">
              <th className="sticky left-0 z-10 bg-slate-800 px-2 py-2" />
              {dates.map((d, i) => <th key={d} className={`px-2 py-2 text-center min-w-[120px] ${d === todayCairo() ? 'bg-brand-600' : ''}`}><div className="font-bold">{WEEK_DAYS[i]}</div><div className="text-[11px] font-normal opacity-80">{fmtDate(d).split(' ').slice(1).join(' ')}</div></th>)}
            </tr></thead>
            <tbody>{blocks.map((bl) => [
              <tr key={bl.title + 't'}><td colSpan={8} className="px-3 py-1.5 font-bold text-[12px] tracking-wide" style={{ background: rgb(bl.band), color: rgb(bl.bandText) }}>{bl.title}</td></tr>,
              <tr key={bl.title + 's'} className="border-y-2 border-slate-800">{labelCell(bl.sup, true)}
                {dates.map((d) => { const n = names(at(d).filter(bl.sup.pick)); return <td key={d} className="align-top px-2 py-2 font-bold border-x border-slate-200" style={{ background: rgb(bl.sup.cell), color: rgb(bl.sup.text) }}>{n.length ? nameList(n) : <span className="text-slate-300">—</span>}</td> })}</tr>,
              ...bl.groups.map((g, gi) => <tr key={bl.title + gi} className="border-b border-slate-200">{labelCell(g)}
                {dates.map((d) => {
                  const xs = at(d).filter(g.pick)
                  if (g.place && xs.length) {
                    const home = xs.filter((x) => x.work_place === 'home'), ground = xs.filter((x) => x.work_place !== 'home')
                    return <td key={d} className="align-top px-2 py-2 border-x border-slate-200" style={{ background: home.length ? 'rgb(253,224,71)' : rgb(bl.light), color: home.length ? 'rgb(113,63,18)' : undefined }}>
                      {ground.length > 0 && <div className="mb-1"><div className="text-[10px] font-bold opacity-70">ON GROUND · 10 AM</div>{nameList(names(ground))}</div>}
                      {home.length > 0 && <div className="font-semibold"><div className="text-[10px] font-bold">FROM HOME · 9 AM</div>{nameList(names(home))}</div>}</td>
                  }
                  const n = names(xs)
                  return <td key={d} className="align-top px-2 py-2 border-x border-slate-200" style={{ background: rgb(bl.light) }}>{n.length ? nameList(n) : <span className="text-slate-300">—</span>}</td>
                })}</tr>),
              <tr key={bl.title + 'n'} className="font-bold" style={{ background: rgb(bl.total), color: rgb(bl.bandText) }}>
                <td className="sticky left-0 z-10 px-2.5 py-1.5" style={{ background: rgb(bl.total) }}>Total {bl.shift} assistants</td>
                {dates.map((d) => <td key={d} className="text-center py-1.5">{at(d).filter((x) => x.role === 'assistant' && x.shift === bl.shift).length}</td>)}</tr>,
            ])}</tbody>
          </table></div>
          <p className="text-xs text-slate-500 px-4 py-3 border-t border-slate-100">Only approved shifts are shown. It updates by itself when a change is approved. Full time = office team; Part time = online assistants.{profile?.role !== 'manager' && ' Your name is underlined.'}</p>
        </div>
      )}
    </>
  )
}
