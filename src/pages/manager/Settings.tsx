import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/hooks'
import { Card, ErrorBox, Field, Loading, PageHeader, Success } from '../../lib/ui'
import { WEEK_DAYS } from '../../lib/time'

const NUM: [string, string][] = [
  ['update_interval_minutes', 'Supervisor update every (minutes)'], ['update_grace_minutes', 'Grace period before "missed" (minutes)'],
  ['spot_check_response_minutes', 'Spot check answer time (minutes)'], ['min_per_shift', 'Minimum assistants per shift'],
]
const TIMES: [string, string][] = [
  ['morning_online_start', 'Morning start (online)'], ['morning_onground_start', 'Morning start (on-ground)'], ['morning_end', 'Morning end'],
  ['night_start', 'Night start'], ['night_end', 'Night end'], ['schedule_deadline_time', 'Schedule deadline time'],
]

export default function Settings() {
  const { data, loading, setData } = useLoad(async () => (await supabase.from('app_settings').select('*').single()).data)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (loading || !data) return <Loading />
  const set = (k: string, v: any) => setData({ ...data, [k]: v })
  return (
    <>
      <PageHeader title="Settings" />
      <Card>
        <form className="space-y-6" onSubmit={async (e) => {
          e.preventDefault(); setMsg(null)
          const { error } = await supabase.from('app_settings').update(data).eq('id', 1)
          if (error) setErr(error.message); else setMsg('Saved.')
        }}>
          <div className="grid md:grid-cols-2 gap-4">{NUM.map(([k, l]) => <Field key={k} label={l}><input className="input" type="number" min={1} value={data[k]} onChange={(e) => set(k, Number(e.target.value))} /></Field>)}</div>
          <div className="grid md:grid-cols-3 gap-4">{TIMES.map(([k, l]) => <Field key={k} label={l}><input className="input" type="time" value={String(data[k]).slice(0, 5)} onChange={(e) => set(k, e.target.value)} /></Field>)}</div>
          <Field label="Schedule deadline day (for next week)"><select className="input !w-auto" value={data.schedule_deadline_dow} onChange={(e) => set('schedule_deadline_dow', Number(e.target.value))}>
            {[0, 1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={d}>{WEEK_DAYS[(d + 1) % 7]}</option>)}</select></Field>
          <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
          <button className="btn-primary">Save settings</button>
        </form>
      </Card>
    </>
  )
}
