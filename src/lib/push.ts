import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Phone notifications (Web Push). Every app notification is also sent to the phones/browsers the person turned this on for.
// iPhone: only works from the Home Screen app (Share → Add to Home Screen), iOS 16.4 or newer.
const BASE = import.meta.env.BASE_URL

export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true
/** iPhone in Safari (not the Home Screen app): has to add it to the Home Screen first. */
export const needsHomeScreen = () => isIOS() && !isStandalone()

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE }).catch(() => {})
  // A tap on a notification while the app is open: go to that page.
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'open' && e.data.url) window.location.href = e.data.url })
}

function b64ToBytes(b64: string) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}
const deviceName = () => { const u = navigator.userAgent
  return `${/iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'Device'}${isStandalone() ? ' app' : ' browser'}` }

export type PushState = 'unsupported' | 'homescreen' | 'blocked' | 'off' | 'on'

export async function pushState(): Promise<PushState> {
  if (needsHomeScreen()) return 'homescreen'
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  const reg = await navigator.serviceWorker.getRegistration(BASE)
  const sub = await reg?.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

/** Must be called straight from a button tap (iPhone asks for permission only then). */
export async function turnPushOn(): Promise<PushState> {
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off'
  const reg = (await navigator.serviceWorker.getRegistration(BASE)) ?? (await navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE }))
  await navigator.serviceWorker.ready
  let key = (await supabase.rpc('push_public_key')).data as string | null
  if (!key) { const r = await supabase.functions.invoke('push-send', { body: { action: 'keys' } }); key = r.data?.publicKey ?? null }
  if (!key) throw new Error('Could not get the notification key. Try again.')
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }))
  const j = sub.toJSON() as any
  const { error } = await supabase.rpc('save_push_subscription', { p_endpoint: sub.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_device: deviceName() })
  if (error) throw error
  return 'on'
}

export async function turnPushOff() {
  const reg = await navigator.serviceWorker?.getRegistration(BASE)
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe().catch(() => {})
}

export async function sendTestPush() {
  const { data, error } = await supabase.functions.invoke('push-send', { body: { action: 'test' } })
  if (error) throw error
  return data as { sent: number; devices: number }
}

export function usePushState() {
  const [state, setState] = useState<PushState | null>(null)
  useEffect(() => { pushState().then(setState).catch(() => setState('unsupported')) }, [])
  return [state, setState] as const
}
