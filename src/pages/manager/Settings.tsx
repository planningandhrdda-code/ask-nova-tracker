import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/hooks'
import { Card, ErrorBox, Field, Loading, PageHeader, Success } from '../../lib/ui'
import { WEEK_DAYS } from '../../lib/time'

const NUM: [string, string][] = [
  ['update_interval_minutes', 'Supervisor update every (minutes)'], ['update_grace_minutes', 'Grace period before "missed" (minutes)'],
  ['spot_check_response_minutes', 'Spot check answer time (minutes)'], ['min_per_shift', 'Minimum assistants per shift'],
]
const CAP: [string, string][] = [
  ['morning_capacity', 'Morning'], ['night1_capacity', 'Night until 1 AM'], ['night3_capacity', 'Night until 3 AM'],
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
          <div>
            <h3 className="font-semibold text-slate-800">Assistants per shift (every day)</h3>
            <p className="text-xs text-slate-500 mb-2">How many assistants can choose each shift. When a shift is full, assistants can't pick it in My Schedule. 0 = no limit.</p>
            <div className="grid md:grid-cols-3 gap-4">{CAP.map(([k, l]) => <Field key={k} label={l}><input className="input" type="number" min={0} value={data[k] ?? 0} onChange={(e) => set(k, Math.max(0, Number(e.target.value)))} /></Field>)}</div>
          </div>
          <div className="grid md:grid-cols-3 gap-4">{TIMES.map(([k, l]) => <Field key={k} label={l}><input className="input" type="time" value={String(data[k]).slice(0, 5)} onChange={(e) => set(k, e.target.value)} /></Field>)}</div>
          <Field label="Schedule deadline day (for next week)"><select className="input !w-auto" value={data.schedule_deadline_dow} onChange={(e) => set('schedule_deadline_dow', Number(e.target.value))}>
            {[0, 1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={d}>{WEEK_DAYS[(d + 1) % 7]}</option>)}</select></Field>
          <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
          <button className="btn-primary">Save settings</button>
        </form>
      </Card>
      <ResetCard />
    </>
  )
}

function ResetCard() {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  return (
    <div className="card mt-6 border-red-300">
      <h2 className="text-lg font-semibold text-red-700">Danger zone: reset app data</h2>
      <p className="text-sm text-slate-600 mt-1">
        Deletes ALL activity: schedules, attendance, daily reports, supervisor shifts/updates/reviews, spot checks, lessons, discussion sessions,
        evaluations, incidents and their files, help requests, notifications and the audit log. Accounts, passwords and settings are kept.
        This cannot be undone.
      </p>
      <div className="flex flex-wrap items-end gap-3 mt-4">
        <Field label='Type RESET to confirm'><input className="input !w-48" value={text} onChange={(e) => setText(e.target.value)} placeholder="RESET" /></Field>
        <button className="btn-danger" disabled={text !== 'RESET' || busy} onClick={async () => {
          if (!window.confirm('Delete all activity data? This cannot be undone.')) return
          setBusy(true); setErr(null); setMsg(null)
          const { data: files } = await supabase.from('incident_attachments').select('storage_path')
          const paths = (files ?? []).map((f: any) => f.storage_path).filter(Boolean)
          for (let i = 0; i < paths.length; i += 100) await supabase.storage.from('evidence').remove(paths.slice(i, i + 100))
          const { error } = await supabase.rpc('reset_activity_data', { confirm: 'RESET' })
          setBusy(false)
          if (error) setErr(error.message); else { setMsg('All activity data was deleted. The app is fresh.'); setText('') }
        }}>{busy ? 'Resetting…' : 'Reset everything'}</button>
      </div>
      <div className="mt-3"><ErrorBox error={err} />{msg && <Success>{msg}</Success>}</div>
    </div>
  )
}
