import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { supabase, type Profile } from './supabase'

// Pages open with what they showed last time and are updated right away in the background, so moving
// between pages doesn't show a loading screen each time. Kept in memory only, and emptied when the signed-in person changes.
const KEEP = 10 * 60 * 1000
const pageCache = new Map<string, { at: number; d: unknown }>()
let cacheRound = 0
const fromCache = (key: string | null) => {
  const c = key ? pageCache.get(key) : undefined
  return c && Date.now() - c.at < KEEP ? c : undefined
}

// While a page is being updated after an action, it stays on screen but can't be used (so nothing is sent twice);
// the thin line on top shows it is working. Released after a few seconds even if the connection is stuck.
let working = 0
const listeners = new Set<(n: number) => void>()
function hold() {
  let done = false
  const set = (d: number) => { working += d; listeners.forEach((f) => f(working)) }
  const release = () => { if (!done) { done = true; clearTimeout(t); set(-1) } }
  const t = setTimeout(release, 8000)
  set(1)
  return release
}
/** True while a page is being updated after an action. */
export function useWorking() {
  const [n, setN] = useState(working)
  useEffect(() => { listeners.add(setN); setN(working); return () => { listeners.delete(setN) } }, [])
  return n > 0
}

type LoadOptions = {
  /** Fetch again quietly every minute and when the tab is shown again. */
  autoRefresh?: boolean
  /** A name for this data. Next time the page opens with it at once, then updates. Not for pages with forms filled from the data. */
  cache?: string
  /** With cache: the page can't be used until the update arrives (for pages where acting on old data would be wrong). */
  strict?: boolean
}

/** Run an async loader, expose data/loading/error and a reload function.
 *  loading = there is nothing to show yet; busy = also true while the data on screen is being updated.
 *  On a quiet refresh the loader gets quiet = true and should throw on any error, so a network blip keeps the last good data. */
export function useLoad<T>(fn: (quiet?: boolean) => Promise<T>, deps: unknown[] = [], { autoRefresh = false, cache, strict = false }: LoadOptions = {}) {
  const key = cache ? `${cache}|${JSON.stringify(deps)}` : null
  const latest = useRef(0)
  const [data, setData] = useState<T | null>(() => (fromCache(key)?.d as T) ?? null)
  const [loading, setLoading] = useState(() => !fromCache(key))
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const shown = useRef<string | null>(null)       // the deps the data on screen belongs to
  const release = useRef<(() => void) | null>(null)
  const rebuild = useRef<number | null>(null)     // scroll position to keep while the page is built again
  const id = JSON.stringify(deps)

  const run = useCallback(async (again: boolean) => {
    const n = ++latest.current   // an older answer never replaces a newer one
    const round = cacheRound
    const hit = again ? undefined : fromCache(key)
    if (hit) { setData(hit.d as T); setError(null); shown.current = id }
    const keep = shown.current === id   // the right data is on screen: leave it there while the new data comes
    setBusy(true); setLoading(!keep)
    release.current?.(); release.current = keep && (again || strict) ? hold() : null
    try {
      const d = await fn(!!hit)
      if (key && round === cacheRound) pageCache.set(key, { at: Date.now(), d })
      if (n === latest.current) {
        shown.current = id
        // Build the page again with the new data, so its forms start clean. This happens before the screen is painted.
        if (release.current) { rebuild.current = window.scrollY; setLoading(true) }
        setData(d); setError(null)
      }
    } catch (e: any) { if (n === latest.current && !hit) setError(e.message) }
    finally {
      if (n === latest.current) { setBusy(false); release.current?.(); release.current = null; if (rebuild.current === null) setLoading(false) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useLayoutEffect(() => {
    if (rebuild.current === null) return
    if (loading) setLoading(false)
    else { const y = rebuild.current; rebuild.current = null; if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y) }
  }, [loading, data])
  const reload = useCallback(() => run(true), [run])
  useEffect(() => { run(false); return () => { latest.current++; release.current?.(); release.current = null; rebuild.current = null } }, [run])
  useEffect(() => {
    if (!autoRefresh) return
    let last = Date.now(), alive = true
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return
      last = Date.now()
      const n = latest.current, round = cacheRound
      try {
        const d = await fn(true)
        if (alive && n === latest.current) { setData(d); if (key && round === cacheRound) pageCache.set(key, { at: Date.now(), d }) }
      } catch { /* keep the last good data */ }
    }
    const t = setInterval(refresh, 60000)
    const onVis = () => { if (Date.now() - last > 15000) refresh() }
    document.addEventListener('visibilitychange', onVis)
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRefresh, run])
  return { data, loading, busy, error, reload, setData }
}

// The team list is used on almost every page, so keep it for a few minutes instead of fetching it again each time.
// reload() (used after editing someone) always fetches fresh data.
const TEAM_TTL = 3 * 60 * 1000
let teamCache: { at: number; p: Promise<Profile[]> } | null = null
/** Forget everything kept in memory (called when the signed-in person changes). */
export const clearCaches = () => { teamCache = null; pageCache.clear(); cacheRound++ }
function fetchTeam(force: boolean) {
  if (!force && teamCache && Date.now() - teamCache.at < TEAM_TTL) return teamCache.p
  const p = (async () => {
    const { data, error } = await supabase.from('profiles').select('*').order('full_name')
    if (error) throw error
    return data as Profile[]
  })()
  const entry = { at: Date.now(), p }
  teamCache = entry
  p.catch(() => { if (teamCache === entry) teamCache = null })
  return p
}

export function useTeam() {
  const forced = useRef(false)
  const l = useLoad(() => { const f = forced.current; forced.current = false; return fetchTeam(f) }, [], { cache: 'team' })
  return { ...l, reload: () => { forced.current = true; return l.reload() } }
}

export const byId = (team: Profile[] | null) => Object.fromEntries((team ?? []).map((p) => [p.id, p])) as Record<string, Profile>
