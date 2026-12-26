import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, type Profile } from './supabase'

/** Run an async loader, expose data/loading/error and a reload function.
 *  With autoRefresh the data is also fetched again quietly (no loading screen) every minute and when the tab is shown again;
 *  the loader then gets quiet = true and should throw on any error, so a network blip keeps the last good data. */
export function useLoad<T>(fn: (quiet?: boolean) => Promise<T>, deps: unknown[] = [], autoRefresh = false) {
  const latest = useRef(0)
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    const n = ++latest.current   // an older answer never replaces a newer one
    setLoading(true)
    try { const d = await fn(); if (n === latest.current) { setData(d); setError(null) } }
    catch (e: any) { if (n === latest.current) setError(e.message) }
    finally { if (n === latest.current) setLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { reload() }, [reload])
  useEffect(() => {
    if (!autoRefresh) return
    let last = Date.now(), alive = true
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return
      last = Date.now()
      const n = latest.current
      try { const d = await fn(true); if (alive && n === latest.current) setData(d) } catch { /* keep the last good data */ }
    }
    const t = setInterval(refresh, 60000)
    const onVis = () => { if (Date.now() - last > 15000) refresh() }
    document.addEventListener('visibilitychange', onVis)
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRefresh, reload])
  return { data, loading, error, reload, setData }
}

// The team list is used on almost every page, so keep it for a few minutes instead of fetching it again each time.
// reload() (used after editing someone) always fetches fresh data.
const TEAM_TTL = 3 * 60 * 1000
let teamCache: { at: number; p: Promise<Profile[]> } | null = null
export const clearTeamCache = () => { teamCache = null }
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
  const l = useLoad(() => { const f = forced.current; forced.current = false; return fetchTeam(f) })
  return { ...l, reload: () => { forced.current = true; return l.reload() } }
}

export const byId = (team: Profile[] | null) => Object.fromEntries((team ?? []).map((p) => [p.id, p])) as Record<string, Profile>
