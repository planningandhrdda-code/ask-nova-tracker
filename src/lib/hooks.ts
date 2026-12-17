import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, type Profile } from './supabase'

/** Run an async loader, expose data/loading/error and a reload function. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    setLoading(true)
    try { setData(await fn()); setError(null) } catch (e: any) { setError(e.message) } finally { setLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { reload() }, [reload])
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
