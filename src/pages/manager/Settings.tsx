import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/hooks'
import { Card, ErrorBox, Field, Loading, PageHeader, Success } from '../../lib/ui'
import { DriveCard } from '../../components/DriveCard'
import { WEEK_DAYS } from '../../lib/time'

const NUM: [string, string][] = [
  ['update_interval_minutes', 'Supervisor update every (minutes)'], ['update_grace_minutes', 'Grace period before "missed" (minutes)'],
  ['spot_check_response_minutes', 'Spot check answer time (minutes)'], ['min_per_shift', 'Minimum assistants per shift'],
]
const CAP: [string, string][] = [
  ['morning_capacity', 'Morning'], ['night1_capacity', 'Night: leave at 1 AM'], ['night3_capacity', 'Night: stay until 3 AM'],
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
            <h3 className="font-semibold text-slate-800">Assistants per shift (Saturday – Thursday)</h3>
            <p className="text-xs text-slate-500 mb-2">How many assistants can choose each shift. When a shift is full, assistants can't pick it in My Schedule. 0 = no limit. Night: the 1 AM and 3 AM people all work 8 PM – 1 AM; only the 3 AM people work 1 AM – 3 AM.</p>
            <div className="grid md:grid-cols-3 gap-4">{CAP.map(([k, l]) => <Field key={k} label={l}><input className="input" type="number" min={0} value={data[k] ?? 0} onChange={(e) => set(k, Math.max(0, Number(e.target.value)))} /></Field>)}</div>
          </div>
          <div>
            <h3 className="font-semibold text-slate-800">Friday (its own numbers)</h3>
            <p className="text-xs text-slate-500 mb-2">The office team is off on Friday, so Friday can have more online places. Leave a box empty to use the same number as the other days.</p>
            <div className="grid md:grid-cols-3 gap-4">{CAP.map(([k, l]) => <Field key={k} label={`Friday · ${l}`}><input className="input" type="number" min={0} placeholder={String(data[k] ?? 0)} value={data['fri_' + k] ?? ''} onChange={(e) => set('fri_' + k, e.target.value === '' ? null : Math.max(0, Number(e.target.value)))} /></Field>)}</div>
          </div>
          <div className="grid md:grid-cols-3 gap-4">{TIMES.map(([k, l]) => <Field key={k} label={l}><input className="input" type="time" value={String(data[k]).slice(0, 5)} onChange={(e) => set(k, e.target.value)} /></Field>)}</div>
          <Field label="Schedule deadline day (for next week)"><select className="input !w-auto" value={data.schedule_deadline_dow} onChange={(e) => set('schedule_deadline_dow', Number(e.target.value))}>
            {[0, 1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={d}>{WEEK_DAYS[(d + 1) % 7]}</option>)}</select></Field>
          <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
          <button className="btn-primary">Save settings</button>
        </form>
      </Card>
      <DriveCard />
      <ResetCard />
    </>
  )
}

const RESET_PARTS: { k: string; label: string; hint: string }[] = [
  { k: 'schedules', label: 'Schedules', hint: 'Weekly schedules and shift change requests' },
  { k: 'attendance', label: 'Check-ins & daily reports', hint: 'Assistants\' check-ins, resolved chats and report corrections' },
  { k: 'supervision', label: 'Supervision', hint: 'Supervisor shifts, periodic updates, chat reviews, assistant splits and spot checks' },
  { k: 'lessons', label: 'Lessons & discussions', hint: 'Weekly lessons, who watched them and discussion sessions' },
  { k: 'evaluations', label: 'Monthly evaluations', hint: 'Written evaluations and students\' ratings' },
  { k: 'incidents', label: 'Incidents', hint: 'Reported problems and their uploaded files' },
  { k: 'help', label: 'Manager help requests', hint: 'Assistants\' requests to you and your replies' },
  { k: 'ednuva', label: 'Ednuva imports', hint: 'Uploaded Ednuva files and their numbers' },
  { k: 'notifications', label: 'Notifications', hint: 'Everyone\'s bell notifications' },
  { k: 'audit', label: 'Audit log', hint: 'The history of who changed what' },
]

function ResetCard() {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pick, setPick] = useState<Record<string, boolean>>({})
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const rangeText = from || to ? `from ${from || 'the beginning'} to ${to || 'today'}` : 'for all dates'
  const chosen = RESET_PARTS.filter((x) => pick[x.k])
  const all = chosen.length === RESET_PARTS.length
  return (
    <div className="card mt-6 border-red-300 p-5">
      <h2 className="text-lg font-semibold text-red-700">Danger zone: reset app data</h2>
      <p className="text-sm text-slate-600 mt-1">
        Tick what you want to delete. Accounts, passwords and settings are always kept. This cannot be undone.
      </p>
      <div className="flex gap-3 mt-3 text-xs">
        <button type="button" className="text-brand-700 underline" onClick={() => setPick(Object.fromEntries(RESET_PARTS.map((x) => [x.k, true])))}>Select all</button>
        <button type="button" className="text-slate-500 underline" onClick={() => setPick({})}>Clear</button>
      </div>
      <div className="grid sm:grid-cols-2 gap-2 mt-2">
        {RESET_PARTS.map((x) => (
          <label key={x.k} className={`flex items-start gap-3 rounded-lg border px-3 py-2 cursor-pointer ${pick[x.k] ? 'border-red-300 bg-red-50' : 'border-slate-200 hover:bg-slate-50'}`}>
            <input type="checkbox" className="mt-1" checked={!!pick[x.k]} onChange={(e) => setPick({ ...pick, [x.k]: e.target.checked })} />
            <span><span className="font-medium text-sm">{x.label}</span><span className="block text-xs text-slate-500">{x.hint}</span></span>
          </label>
        ))}
      </div>
      <div className="mt-4">
        <span className="label">Dates (optional)</span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-slate-500">From</span><input className="input !w-auto" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-sm text-slate-500">To</span><input className="input !w-auto" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          {(from || to) && <button type="button" className="text-xs text-slate-500 underline" onClick={() => { setFrom(''); setTo('') }}>Clear dates</button>}
        </div>
        <p className="text-xs text-slate-500 mt-1">Leave both empty to delete all dates. Only data dated inside the range is deleted (shift date, lesson release date, evaluation month, or the day it was created).</p>
      </div>
      <div className="flex flex-wrap items-end gap-3 mt-4">
        <Field label='Type RESET to confirm'><input className="input !w-48" value={text} onChange={(e) => setText(e.target.value)} placeholder="RESET" /></Field>
        <button className="btn-danger" disabled={text !== 'RESET' || busy || !chosen.length} onClick={async () => {
          if (!window.confirm(`Delete: ${chosen.map((x) => x.label).join(', ')}\n${rangeText}?\n\nThis cannot be undone.`)) return
          setBusy(true); setErr(null); setMsg(null)
          if (pick.incidents) {
            const { data: files } = await supabase.from('incident_attachments').select('storage_path, incidents(created_at)')
            const day = (ts: string) => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' })
            const paths = (files ?? []).filter((f: any) => { const d = day(f.incidents?.created_at); return (!from || d >= from) && (!to || d <= to) })
              .map((f: any) => f.storage_path).filter(Boolean)
            for (let i = 0; i < paths.length; i += 100) await supabase.storage.from('evidence').remove(paths.slice(i, i + 100))
          }
          const { error } = await supabase.rpc('reset_selected', { confirm: 'RESET', parts: chosen.map((x) => x.k), p_from: from || null, p_to: to || null })
          setBusy(false)
          if (error) setErr(error.message); else { setMsg(`Deleted ${chosen.map((x) => x.label).join(', ')} ${rangeText}.`); setText(''); setPick({}) }
        }}>{busy ? 'Deleting…' : all ? 'Delete everything selected' : chosen.length ? `Delete ${chosen.length} selected` : 'Choose what to delete'}</button>
      </div>
      <div className="mt-3"><ErrorBox error={err} />{msg && <Success>{msg}</Success>}</div>
    </div>
  )
}
