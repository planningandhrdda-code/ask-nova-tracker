import { useCallback, useEffect, useState } from 'react'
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

export function useTeam() {
  return useLoad(async () => {
    const { data, error } = await supabase.from('profiles').select('*').order('full_name')
    if (error) throw error
    return data as Profile[]
  })
}

export const byId = (team: Profile[] | null) => Object.fromEntries((team ?? []).map((p) => [p.id, p])) as Record<string, Profile>
