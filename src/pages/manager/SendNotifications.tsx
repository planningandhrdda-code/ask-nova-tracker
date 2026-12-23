import { useMemo, useState } from 'react'
import { BellRing, Send } from 'lucide-react'
import { supabase, type Profile } from '../../lib/supabase'
import { useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, PageHeader, Success } from '../../lib/ui'
import { currentShift, fmtDateTime } from '../../lib/time'

const AUDIENCES = [
  ['everyone', 'Everyone (supervisors + assistants)'],
  ['assistants', 'All assistants'],
  ['supervisors', 'Supervisors'],
  ['shift', 'On shift now'],
  ['trainees', 'In training'],
  ['pick', 'Choose people'],
] as const
type Aud = (typeof AUDIENCES)[number][0]
const LINKS: [string, string][] = [['/notifications', 'Notifications page'], ['/', 'Home (Today / My Shift)'], ['/my-schedule', 'My Schedule'], ['/final-schedule', 'Final Schedule'], ['/lessons', 'Lessons'], ['/training', 'Training'], ['/shift-chat', 'Shift chat'], ['/account', 'My Account']]

/** Manager: write a notification and send it to the team (it also goes to their phones), see who saw it, and set the automatic reminders. */
export default function SendNotifications() {
  return (
    <>
      <PageHeader title="Notifications" subtitle="Send your own message to the team. It shows in their Notifications and on their phones (for people who turned phone notifications on)." />
      <div className="space-y-6">
        <Compose />
        <AutoReminders />
      </div>
    </>
  )
}

function Compose() {
  const team = useTeam()
  const extra = useLoad(async () => {
    const cs = currentShift()
    const [onShift, push] = await Promise.all([
      supabase.from('schedule_entries').select('user_id').eq('work_date', cs.work_date).eq('shift', cs.shift).eq('approved', true),
      supabase.rpc('push_status'),
    ])
    return { onShift: new Set((onShift.data ?? []).map((x: any) => x.user_id as string)), push: new Set(((push.data ?? []) as any[]).map((x) => x.user_id as string)), shift: cs.shift }
  })
  const history = useLoad(async () => { const { data, error } = await supabase.rpc('custom_notification_stats'); if (error) throw error; return (data ?? []) as any[] })
  const [aud, setAud] = useState<Aud>('everyone')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [link, setLink] = useState('/notifications')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  const people = useMemo(() => (team.data ?? []).filter((p) => p.active && p.role !== 'manager').sort((a, b) => a.full_name.localeCompare(b.full_name)), [team.data])
  const to: Profile[] = useMemo(() => people.filter((p) => {
    if (aud === 'everyone') return p.role === 'assistant' || p.role === 'supervisor'
    if (aud === 'assistants') return p.role === 'assistant'
    if (aud === 'supervisors') return p.role === 'supervisor'
    if (aud === 'trainees') return p.role === 'trainee'
    if (aud === 'shift') return !!extra.data?.onShift.has(p.id)
    return picked.has(p.id)
  }), [people, aud, picked, extra.data])
  if (team.loading) return <Loading />
  const phones = to.filter((p) => extra.data?.push.has(p.id)).length
  const audLabel = aud === 'pick' ? to.map((p) => p.full_name.split(' ')[0]).join(', ') : aud === 'shift' ? `On ${extra.data?.shift ?? ''} shift` : AUDIENCES.find((a) => a[0] === aud)![1]

  async function send(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    if (!to.length) return setErr('Choose who gets it.')
    if (!window.confirm(`Send "${title.trim()}" to ${to.length} ${to.length === 1 ? 'person' : 'people'}?`)) return
    setBusy(true)
    const { error } = await supabase.rpc('send_custom_notification', { p_title: title, p_body: body, p_link: link, p_audience: audLabel, p_user_ids: to.map((p) => p.id) })
    setBusy(false)
    if (error) return setErr(error.message)
    setMsg(`Sent to ${to.length} ${to.length === 1 ? 'person' : 'people'}.`); setTitle(''); setBody(''); history.reload()
  }

  return (
    <>
      <Card title={<span className="flex items-center gap-2"><Send size={18} className="text-brand-600" /> Send a notification</span>}>
        <form className="space-y-4" onSubmit={send}>
          <Field label="Send to">
            <div className="flex flex-wrap gap-2">{AUDIENCES.map(([k, l]) => <button type="button" key={k} onClick={() => setAud(k)}
              className={`rounded-full px-3 py-1.5 text-sm ring-1 ${aud === k ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}>{l}</button>)}</div>
          </Field>
          {aud === 'pick' && <div className="rounded-lg border border-slate-200 p-3">
            <div className="mb-2 flex gap-3 text-xs"><button type="button" className="text-brand-700 underline" onClick={() => setPicked(new Set(people.map((p) => p.id)))}>Select all</button><button type="button" className="text-brand-700 underline" onClick={() => setPicked(new Set())}>Clear</button></div>
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{people.map((p) => <label key={p.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={picked.has(p.id)} onChange={(e) => { const s = new Set(picked); if (e.target.checked) s.add(p.id); else s.delete(p.id); setPicked(s) }} />
              <span>{p.full_name}</span>{p.role !== 'assistant' && <span className="text-xs text-slate-400">{p.role}</span>}</label>)}</div>
          </div>}
          <div className="grid gap-4 md:grid-cols-[1fr_240px]">
            <Field label="Title"><input className="input" dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="e.g. Meeting tomorrow at 7 PM" /></Field>
            <Field label="When they tap it, open"><select className="input" value={link} onChange={(e) => setLink(e.target.value)}>{LINKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          </div>
          <Field label="Message (optional)"><textarea className="input min-h-24" dir="auto" value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} placeholder="Write the details here…" /></Field>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span>Goes to <b>{to.length}</b> {to.length === 1 ? 'person' : 'people'}{extra.data && <> · <BellRing size={14} className="inline text-emerald-600" /> <b>{phones}</b> of them get it on their phone</>}</span>
            <button className="btn-primary" disabled={busy || !to.length || !title.trim()}><Send size={16} /> {busy ? 'Sending…' : 'Send'}</button>
          </div>
          {aud === 'shift' && extra.data && !to.length && <p className="text-xs text-amber-700">Nobody is on the {extra.data.shift} shift in the approved schedule right now.</p>}
          <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
        </form>
      </Card>

      <Card title="Sent by you" actions={<button className="btn-secondary !py-1 text-sm" onClick={history.reload}>Refresh</button>}>
        {history.loading ? <Loading /> : !history.data?.length ? <Empty>Nothing sent yet.</Empty> : (
          <div className="divide-y divide-slate-100 -my-2">{history.data.map((h) => (
            <div key={h.id} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0"><div className="font-medium" dir="auto">{h.title}</div>{h.body && <div className="text-sm text-slate-500 whitespace-pre-line" dir="auto">{h.body}</div>}
                  <div className="mt-1 text-xs text-slate-400">{fmtDateTime(h.created_at)} · to {h.audience}</div></div>
                <button className="shrink-0" onClick={() => setOpen(open === h.id ? null : h.id)} title="Who hasn't seen it">
                  <Badge tone={h.seen >= h.recipients ? 'green' : 'amber'}>Seen {h.seen} / {h.recipients}</Badge></button>
              </div>
              {open === h.id && <div className="mt-2 text-xs text-slate-600">{h.unseen_names ? <>Not seen yet: <span className="text-rose-600">{h.unseen_names}</span></> : 'Everyone saw it ✓'}</div>}
            </div>))}</div>
        )}
      </Card>
    </>
  )
}

const NUMS: [string, string, string][] = [
  ['before_minutes', 'Before the shift (minutes)', 'Reminder this many minutes before each person\u2019s shift starts.'],
  ['late_minutes', 'Late check-in after (minutes)', 'If they haven\u2019t checked in this long after the start.'],
  ['idle_minutes', 'Nothing logged for (minutes)', 'Assistants: Resolved count unchanged. Supervisors: no chat review or update.'],
  ['report_after_minutes', 'After the shift: first reminder (minutes)', 'Missing report, or report sent but not checked out.'],
  ['report_every_minutes', 'After the shift: repeat every (minutes)', 'Keeps reminding until done (stops after 24 hours).'],
]
const TOGGLES: [string, string][] = [
  ['app_before', 'Before-shift reminder'], ['app_late', 'Late check-in'], ['app_checkout', 'Not checked out after the shift (you are told too)'],
  ['app_report', 'Missing report after the shift'], ['app_idle', '"Nothing logged" reminder'], ['app_update', 'Supervisors: periodic update late'], ['supervisors_too', 'Send the same reminders to supervisors'],
]

function AutoReminders() {
  const { data, loading, setData } = useLoad(async () => (await supabase.from('slack_config').select('*').single()).data)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (loading || !data) return <Card title="Automatic reminders"><Loading /></Card>
  const set = (k: string, v: any) => setData({ ...data, [k]: v })
  return (
    <Card title="Automatic reminders" actions={data.app_reminders ? <Badge tone="green">ON</Badge> : <Badge tone="gray">OFF</Badge>}>
      <form className="space-y-5" onSubmit={async (e) => {
        e.preventDefault(); setMsg(null); setErr(null)
        const patch: any = { app_reminders: data.app_reminders, updated_at: new Date().toISOString() }
        for (const [k] of [...NUMS, ...TOGGLES]) patch[k] = data[k]
        const { error } = await supabase.from('slack_config').update(patch).eq('id', 1)
        if (error) setErr(error.message); else setMsg('Saved.')
      }}>
        <label className="flex items-center gap-3 rounded-lg border border-slate-200 p-3 cursor-pointer">
          <input type="checkbox" className="h-5 w-5" checked={data.app_reminders} onChange={(e) => set('app_reminders', e.target.checked)} />
          <span><b>Automatic reminders are {data.app_reminders ? 'ON' : 'OFF'}</b><span className="block text-xs text-slate-500">Each person gets their own reminders in the app and on their phone. Checked every 5 minutes, approved schedule only.</span></span>
        </label>
        <div className="grid md:grid-cols-3 gap-4">{NUMS.map(([k, l, hint]) => <Field key={k} label={l} hint={hint}><input className="input" type="number" min={1} value={data[k]} onChange={(e) => set(k, Number(e.target.value))} /></Field>)}</div>
        <div className="grid sm:grid-cols-2 gap-2">{TOGGLES.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!data[k]} onChange={(e) => set(k, e.target.checked)} />{l}</label>)}</div>
        <p className="text-xs text-slate-500">You also get notifications on your phone for: late check-ins, missing reports and updates, requests, help, incidents and spot checks.</p>
        <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
        <button className="btn-primary">Save</button>
      </form>
    </Card>
  )
}
