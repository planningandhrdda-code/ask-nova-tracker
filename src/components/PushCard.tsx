import { useState } from 'react'
import { BellRing, Share, SquarePlus, X } from 'lucide-react'
import { Card, ErrorBox } from '../lib/ui'
import { isIOS, sendTestPush, turnPushOff, turnPushOn, usePushState, type PushState } from '../lib/push'

/** My Account: turn phone notifications on / off, with the iPhone "Add to Home Screen" steps. */
export function PushCard() {
  const [state, setState] = usePushState()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const run = async (f: () => Promise<any>) => { setBusy(true); setErr(null); setMsg(null); try { await f() } catch (e: any) { setErr(e.message ?? String(e)) } finally { setBusy(false) } }
  return (
    <Card title={<span className="flex items-center gap-2"><BellRing size={18} className="text-brand-600" /> Phone notifications</span>} className="max-w-md">
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">Get your Ask Nova notifications on this phone, even when the app is closed (feedback, discussions, requests, reminders…).</p>
        {state === null && <p className="text-slate-400">Checking…</p>}
        {state === 'homescreen' && <HomeScreenSteps />}
        {state === 'unsupported' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">This browser can't show notifications. {isIOS() ? 'Update the iPhone to iOS 16.4 or newer, then open Ask Nova from the Home Screen.' : 'Use Chrome, Edge, Firefox or Safari.'}</p>}
        {state === 'blocked' && <p className="rounded-lg bg-rose-50 px-3 py-2 text-rose-700">Notifications are blocked for Ask Nova. {isIOS() ? 'Open iPhone Settings → Notifications → Ask Nova → Allow Notifications.' : 'Allow them in the browser\u2019s site settings (the lock icon next to the address), then come back.'}</p>}
        {state === 'off' && <button className="btn-primary w-full" disabled={busy} onClick={() => run(async () => { const s = await turnPushOn(); setState(s); if (s === 'on') { const r = await sendTestPush(); setMsg(r.sent ? 'Done ✓ A test notification was sent to this phone.' : 'Turned on.') } })}>
          <BellRing size={16} /> {busy ? 'Turning on…' : 'Turn on notifications on this phone'}</button>}
        {state === 'on' && <>
          <div className="rounded-lg bg-emerald-50 px-3 py-2 font-medium text-emerald-700">✓ On for this phone</div>
          <div className="flex gap-2">
            <button className="btn-secondary flex-1" disabled={busy} onClick={() => run(async () => { const r = await sendTestPush(); setMsg(r.sent ? `Test sent to ${r.sent} device${r.sent > 1 ? 's' : ''}.` : 'No device got it. Turn it off and on again.') })}>Send a test</button>
            <button className="btn-secondary flex-1" disabled={busy} onClick={() => run(async () => { await turnPushOff(); setState('off') })}>Turn off</button>
          </div>
        </>}
        {msg && <p className="text-emerald-700">{msg}</p>}
        <ErrorBox error={err} />
        <p className="text-xs text-slate-400">Turn it on separately on each phone or computer you use.</p>
      </div>
    </Card>
  )
}

function HomeScreenSteps() {
  return (
    <div className="rounded-xl bg-brand-50 p-3 text-slate-700 ring-1 ring-brand-100">
      <div className="mb-2 font-semibold text-brand-800">On iPhone, add Ask Nova to your Home Screen first:</div>
      <ol className="space-y-1.5">
        <li>1. In Safari, tap <Share size={15} className="inline text-sky-600" /> <b>Share</b> (bottom of the screen).</li>
        <li>2. Tap <SquarePlus size={15} className="inline" /> <b>Add to Home Screen</b>, then <b>Add</b>.</li>
        <li>3. Open <b>Ask Nova</b> from the new icon, sign in (username and password, or <b>Sign in with my personal link</b> and paste it), and go to <b>My Account</b>.</li>
        <li>4. Tap <b>Turn on notifications</b> and press <b>Allow</b>.</li>
      </ol>
    </div>
  )
}

/** Small banner on top of the app until notifications are on (or the person closes it). */
export function PushBanner({ onOpen }: { onOpen: () => void }) {
  const [state] = usePushState()
  const [hidden, setHidden] = useState(() => localStorage.getItem('push-banner-hidden') === '1')
  if (hidden || !state || !(['off', 'homescreen'] as PushState[]).includes(state)) return null
  return (
    <div className="print:hidden flex items-center gap-3 bg-brand-50 px-4 py-2 text-sm text-brand-800 ring-1 ring-brand-100">
      <BellRing size={16} className="shrink-0" />
      <button className="min-w-0 flex-1 text-left" onClick={onOpen}>Get Ask Nova notifications on your phone. <b className="underline">Turn on</b></button>
      <button aria-label="Close" onClick={() => { localStorage.setItem('push-banner-hidden', '1'); setHidden(true) }}><X size={16} /></button>
    </div>
  )
}
