import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Requests waiting for the manager: shown on the Dashboard and as a number in the menu.
export type Pending = { help: number; schedule: number; corrections: number; incidents: number; total: number }
const ZERO: Pending = { help: 0, schedule: 0, corrections: 0, incidents: 0, total: 0 }

export function usePending(enabled: boolean) {
  const [p, setP] = useState<Pending>(ZERO)
  useEffect(() => {
    if (!enabled) return
    const head = { count: 'exact' as const, head: true }
    const load = async () => {
      const [h, s, c, i, l] = await Promise.all([
        supabase.from('help_requests').select('id', head).eq('status', 'open'),
        supabase.from('schedule_change_requests').select('id', head).eq('status', 'pending'),
        supabase.from('report_corrections').select('id', head).eq('status', 'pending'),
        supabase.from('incidents').select('id', head).eq('status', 'open'),
        supabase.from('low_shift_requests').select('id', head).eq('status', 'pending'),
      ])
      const v = { help: h.count ?? 0, schedule: (s.count ?? 0) + (l.count ?? 0), corrections: c.count ?? 0, incidents: i.count ?? 0 }
      setP({ ...v, total: v.help + v.schedule + v.corrections + v.incidents })
    }
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, 60000)
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    window.addEventListener('pending-changed', load)
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); window.removeEventListener('pending-changed', load); document.removeEventListener('visibilitychange', onVis) }
  }, [enabled])
  return p
}
export const pendingChanged = () => window.dispatchEvent(new Event('pending-changed'))
