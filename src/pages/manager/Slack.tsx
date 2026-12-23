import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, PageHeader, Success } from '../../lib/ui'
import { fmtDateTime } from '../../lib/time'

type SlackUser = { id: string; name: string; real_name: string; display_name: string; email: string }

async function slackCall(body: any) {
  const { data, error } = await supabase.functions.invoke('slack-reminders', { body })
  if (error) {
    let msg = error.message
    try { msg = (await (error as any).context.json()).error ?? msg } catch { /* keep */ }
    throw new Error(msg)
  }
  return data
}
const label = (u?: SlackUser) => (u ? (u.real_name || u.display_name || u.name) + (u.name ? ` (@${u.name})` : '') : '')

export default function Slack() {
  return (
    <>
      <PageHeader title="Slack reminders" subtitle="Ask Nova Bot posts today's shifts in the team channel and sends each person a private reminder before their shift, if they are late to check in, or if nothing is logged on the app for a long time." />
      <div className="space-y-6">
        <Connection />
        <Options />
        <Picture />
        <People />
        <SentLog />
      </div>
    </>
  )
}

function Connection() {
  const [saved, setSaved] = useState<boolean | null>(null)
  const [token, setToken] = useState('')
  const [status, setStatus] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const check = async () => {
    setErr(null)
    const { data } = await supabase.rpc('slack_token_saved'); setSaved(!!data)
    if (data) { try { setStatus(await slackCall({ action: 'status' })) } catch (e: any) { setErr(e.message); setStatus(null) } }
  }
  useEffect(() => { check() }, [])
  return (
    <Card title="1. Connect the bot" actions={saved ? <Badge tone="green">Token saved</Badge> : saved === false ? <Badge tone="red">No token yet</Badge> : null}>
      {status && <div className="text-sm text-slate-700 mb-3 space-y-1">
        <div>Bot: <b>{status.bot}</b> in workspace <b>{status.team}</b></div>
        <div>Channel: {status.inChannel ? <Badge tone="green">#{status.channelName} — bot is in the channel</Badge> : <Badge tone="red">Bot is not in the channel yet. In Slack, open #supportteam-announcement and type /invite @Ask Nova Bot</Badge>}</div>
      </div>}
      <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
        e.preventDefault(); setMsg(null); setErr(null)
        const { error } = await supabase.rpc('set_slack_token', { p_token: token })
        if (error) setErr(error.message); else { setToken(''); setMsg('Token saved.'); check() }
      }}>
        <Field label={saved ? 'Replace Bot User OAuth Token' : 'Bot User OAuth Token (starts with xoxb-)'}>
          <input className="input !w-96 max-w-full" type="password" autoComplete="off" placeholder="xoxb-…" value={token} onChange={(e) => setToken(e.target.value)} />
        </Field>
        <button className="btn-primary" disabled={!token.trim().startsWith('xoxb-')}>Save token</button>
        <button type="button" className="btn-secondary" onClick={check}>Check connection</button>
      </form>
      <p className="text-xs text-slate-500 mt-2">The token is stored on the server and can't be read back from the app.</p>
      <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
    </Card>
  )
}

const NUMS: [string, string, string][] = [
  ['before_minutes', 'Remind before the shift (minutes)', 'App / phone notification this many minutes before each person\u2019s shift starts.'],
  ['late_minutes', 'Late after (minutes)', 'If they haven\u2019t checked in this long after the start.'],
  ['idle_minutes', 'Nothing logged for (minutes)', 'Assistants: Resolved count unchanged. Supervisors: no chat review or update.'],
  ['report_after_minutes', 'Missing report: first message after shift end (minutes)', 'Assistants: daily report. Supervisors: final shift report. Only people who checked in.'],
  ['report_every_minutes', 'Missing report: repeat every (minutes)', 'Keeps reminding until the report is submitted (stops after 24 hours).'],
]
const TOGGLES: [string, string][] = [
  ['app_reminders', 'Personal reminders are ON (sent in the app + phone notification, not Slack)'], ['app_before', 'Before-shift reminder'], ['app_late', 'Late check-in reminder'], ['app_checkout', 'Not checked out after the shift (you are told too)'], ['app_idle', '"Nothing logged" reminder'], ['app_report', 'Missing report reminder (after the shift)'], ['app_update', 'Supervisors: periodic update late (interval + grace from Settings)'], ['supervisors_too', 'Send the same to supervisors'], ['lesson_announce', 'New lesson post in the channel (details + deadline)'],
]

function Options() {
  const { data, loading, setData } = useLoad(async () => (await supabase.from('slack_config').select('*').single()).data)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (loading || !data) return <Card title="2. When to send"><Loading /></Card>
  const set = (k: string, v: any) => setData({ ...data, [k]: v })
  return (
    <Card title="2. When to send" actions={data.enabled ? <Badge tone="green">ON</Badge> : <Badge tone="gray">OFF</Badge>}>
      <form className="space-y-5" onSubmit={async (e) => {
        e.preventDefault(); setMsg(null); setErr(null)
        const { error } = await supabase.from('slack_config').update({ ...data, updated_at: new Date().toISOString() }).eq('id', 1)
        if (error) setErr(error.message); else setMsg('Saved.')
      }}>
        <label className="flex items-center gap-3 rounded-lg border border-slate-200 p-3 cursor-pointer">
          <input type="checkbox" className="h-5 w-5" checked={data.enabled} onChange={(e) => set('enabled', e.target.checked)} />
          <span><b>Slack reminders are {data.enabled ? 'ON' : 'OFF'}</b><span className="block text-xs text-slate-500">Checked every 5 minutes. Only approved schedule entries are used.</span></span>
        </label>
        <div className="grid md:grid-cols-2 gap-4">
          <Field label="Channel post time (every day)" hint="Picture of today's morning + night shifts in the channel."><input className="input" type="time" value={String(data.daily_post_time).slice(0, 5)} onChange={(e) => set('daily_post_time', e.target.value)} /></Field>
          <Field label="Extra night post time (optional)" hint="Leave empty for no second post."><input className="input" type="time" value={data.night_post_time ? String(data.night_post_time).slice(0, 5) : ''} onChange={(e) => set('night_post_time', e.target.value || null)} /></Field>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-3">
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={data.stars_enabled} onChange={(e) => set('stars_enabled', e.target.checked)} />"Shift stars" thank-you post at the end of each shift</label>
          <p className="text-xs text-slate-600">Picture in the channel thanking the 2 assistants with the most resolved chats, with their shift details (share of chats, check in/out, time worked, quality score).</p>
          <div className="grid md:grid-cols-2 gap-4">
            <Field label="After the morning shift"><input className="input" type="time" value={String(data.stars_morning_time).slice(0, 5)} onChange={(e) => set('stars_morning_time', e.target.value)} /></Field>
            <Field label="After the night shift"><input className="input" type="time" value={String(data.stars_night_time).slice(0, 5)} onChange={(e) => set('stars_night_time', e.target.value)} /></Field>
          </div>
        </div>
        <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 space-y-3">
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={data.rules_enabled} onChange={(e) => set('rules_enabled', e.target.checked)} />"Shift rules" picture at the start of each shift</label>
          <div className="grid md:grid-cols-3 gap-4">
            <Field label="Version"><select className="input" value={data.rules_lang} onChange={(e) => set('rules_lang', e.target.value)}><option value="mix">Mixed (Arabic + English terms)</option><option value="en">English</option></select></Field>
            <Field label="Morning shift post"><input className="input" type="time" value={String(data.rules_morning_time).slice(0, 5)} onChange={(e) => set('rules_morning_time', e.target.value)} /></Field>
            <Field label="Night shift post"><input className="input" type="time" value={String(data.rules_night_time).slice(0, 5)} onChange={(e) => set('rules_night_time', e.target.value)} /></Field>
          </div>
          <div className="flex gap-3 text-xs"><a className="text-violet-700 underline" href={`${import.meta.env.BASE_URL}slack/shift-rules-mix.png`} target="_blank" rel="noreferrer">See Mixed version</a><a className="text-violet-700 underline" href={`${import.meta.env.BASE_URL}slack/shift-rules-en.png`} target="_blank" rel="noreferrer">See English version</a></div>
        </div>
        <div className="grid md:grid-cols-3 gap-4">{NUMS.map(([k, l, hint]) => <Field key={k} label={l} hint={hint}><input className="input" type="number" min={1} value={data[k]} onChange={(e) => set(k, Number(e.target.value))} /></Field>)}</div>
        <div className="grid sm:grid-cols-2 gap-2">{TOGGLES.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={data[k]} onChange={(e) => set(k, e.target.checked)} />{l}</label>)}</div>
        <Field label="Channel ID" hint="Default is #supportteam-announcement."><input className="input !w-60" value={data.channel_id} onChange={(e) => set('channel_id', e.target.value.trim())} /></Field>
        <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
        <button className="btn-primary">Save</button>
      </form>
    </Card>
  )
}

function Picture() {
  const [img, setImg] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const run = async (what: string, fn: () => Promise<void>) => { setBusy(what); setErr(null); setMsg(null); try { await fn() } catch (e: any) { setErr(e.message) } setBusy('') }
  return (
    <Card title="3. Today's picture">
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" disabled={!!busy} onClick={() => run('preview', async () => { const d = await slackCall({ action: 'preview' }); setImg('data:image/png;base64,' + d.png) })}>{busy === 'preview' ? 'Making…' : 'Preview today\u2019s picture'}</button>
        <button className="btn-primary" disabled={!!busy} onClick={() => { if (confirm('Post today\u2019s picture in the Slack channel now?')) run('post', async () => { await slackCall({ action: 'post_today' }); setMsg('Posted in the channel.') }) }}>{busy === 'post' ? 'Posting…' : 'Post it in the channel now'}</button>
      </div>
      <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
      {img && <img src={img} alt="Today's shifts" className="mt-4 max-w-full w-[600px] rounded-lg border border-slate-200" />}
    </Card>
  )
}

function People() {
  const { data: people, loading, setData } = useLoad(async () => (await supabase.from('profiles').select('id, full_name, role, slack_user_id').eq('active', true).neq('role', 'manager').order('role', { ascending: false }).order('full_name')).data ?? [])
  const [users, setUsers] = useState<SlackUser[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const loadUsers = async () => { try { setUsers((await slackCall({ action: 'slack_users' })).users) } catch (e: any) { setErr(e.message) } }
  useEffect(() => { loadUsers() }, [])
  if (loading || !people) return <Card title="4. Slack accounts"><Loading /></Card>
  const byId = Object.fromEntries(users.map((u) => [u.id, u]))
  const linked = people.filter((p: any) => p.slack_user_id).length
  const save = async (id: string, slack_user_id: string | null) => {
    setErr(null)
    const { error } = await supabase.from('profiles').update({ slack_user_id }).eq('id', id)
    if (error) setErr(error.message); else setData(people.map((p: any) => (p.id === id ? { ...p, slack_user_id } : p)))
  }
  return (
    <Card title={`4. Slack accounts (${linked}/${people.length} linked)`} actions={
      <button className="btn-secondary" disabled={!!busy || !users.length} onClick={async () => {
        setBusy('auto'); setErr(null); setMsg(null)
        try {
          const r = await slackCall({ action: 'auto_link' })
          const { data } = await supabase.from('profiles').select('id, full_name, role, slack_user_id').eq('active', true).neq('role', 'manager').order('role', { ascending: false }).order('full_name')
          setData(data ?? []); setMsg(`Matched ${r.linked.length} by name. Check the rest by hand.`)
        } catch (e: any) { setErr(e.message) }
        setBusy('')
      }}>{busy === 'auto' ? 'Matching…' : 'Match by name'}</button>}>
      <p className="text-xs text-slate-500 mb-3">Pick each person's Slack account. Nobody without a Slack account gets private messages.</p>
      <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
      {!users.length && <Empty>Save the bot token first to load the Slack members.</Empty>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-500 border-b"><th className="py-2 pr-3">Name</th><th className="pr-3">Role</th><th className="pr-3">Slack account</th><th></th></tr></thead>
          <tbody>{people.map((p: any) => (
            <tr key={p.id} className="border-b border-slate-100">
              <td className="py-2 pr-3 font-medium whitespace-nowrap">{p.full_name}</td>
              <td className="pr-3 capitalize">{p.role}</td>
              <td className="pr-3">
                <select className="input !w-72 max-w-full" value={p.slack_user_id ?? ''} onChange={(e) => save(p.id, e.target.value || null)}>
                  <option value="">— Not linked —</option>
                  {p.slack_user_id && !byId[p.slack_user_id] && <option value={p.slack_user_id}>{p.slack_user_id}</option>}
                  {users.slice().sort((a, b) => label(a).localeCompare(label(b))).map((u) => <option key={u.id} value={u.id}>{label(u)}</option>)}
                </select>
              </td>
              <td className="text-right">
                {p.slack_user_id && <button className="text-brand-600 hover:underline text-xs whitespace-nowrap" disabled={!!busy} onClick={async () => {
                  setBusy(p.id); setErr(null); setMsg(null)
                  try { await slackCall({ action: 'test_dm', user_id: p.id }); setMsg(`Test message sent to ${p.full_name}.`) } catch (e: any) { setErr(e.message) }
                  setBusy('')
                }}>{busy === p.id ? 'Sending…' : 'Send test message'}</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Card>
  )
}

const KIND: Record<string, string> = { channel: 'Channel picture', stars: 'Shift stars', rules: 'Shift rules', before: 'Before shift', late: 'Late check-in', idle: 'Nothing logged' }
function SentLog() {
  const { data, loading, reload } = useLoad(async () => (await supabase.from('slack_sent').select('key, kind, sent_at, ok, error, profiles(full_name)').order('sent_at', { ascending: false }).limit(60)).data ?? [])
  return (
    <Card title="5. Last messages sent" actions={<button className="btn-secondary" onClick={reload}>Refresh</button>}>
      {loading ? <Loading /> : !data?.length ? <Empty>Nothing sent yet.</Empty> : (
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-slate-500 border-b"><th className="py-2 pr-3">Time</th><th className="pr-3">Type</th><th className="pr-3">To</th><th>Result</th></tr></thead>
          <tbody>{data.map((r: any) => (
            <tr key={r.key} className="border-b border-slate-100">
              <td className="py-2 pr-3 whitespace-nowrap">{fmtDateTime(r.sent_at)}</td>
              <td className="pr-3">{KIND[r.kind] ?? r.kind}</td>
              <td className="pr-3">{r.profiles?.full_name ?? 'Channel'}</td>
              <td>{r.ok ? <Badge tone="green">Sent</Badge> : <Badge tone="red">{r.error ?? 'Failed'}</Badge>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </Card>
  )
}
