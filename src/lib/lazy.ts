import { createElement, lazy, useState, type ComponentType } from 'react'
import { hardRefresh } from './refresh'

// Each page is downloaded on its own, so the app opens without waiting for all of them.
// After a new version is published the old files are gone: open the app again to get the new ones (once, not in a loop).
const AGAIN = 'nova-reopened'
function reopen() {
  if (!navigator.onLine) return false
  try {
    if (Date.now() - Number(sessionStorage.getItem(AGAIN) ?? 0) < 60000) return false
    sessionStorage.setItem(AGAIN, String(Date.now()))
  } catch { return false }
  hardRefresh()
  return true
}

type Page = { default: ComponentType }
export function lazyPage(get: () => Promise<Page>) {
  let ready: ComponentType | null = null
  const load = () => get().then((m) => { ready = m.default; return m })
  const Waiting = lazy(() => load().catch((e) => { if (reopen()) return new Promise<Page>(() => {}); throw e }))
  // Already downloaded: show it at once (React's lazy would flash the loading screen for a moment even then).
  function LazyPage() {
    const [C] = useState<ComponentType>(() => ready ?? Waiting)
    return createElement(C)
  }
  return Object.assign(LazyPage, { preload: () => load().catch(() => {}) })
}

/** Download something only used now and then (Excel, PDF). Returns null, after telling the person, if it can't be downloaded. */
export async function loadPart<T>(get: () => Promise<T>): Promise<T | null> {
  try { return await get() }
  catch { window.alert('The file could not be made. Check your internet connection, refresh the page and try again.'); return null }
}
