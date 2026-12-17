import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Profile } from './supabase'
import { clearTeamCache } from './hooks'

interface AuthState { session: Session | null; profile: Profile | null; loading: boolean; refresh: () => Promise<void> }
const Ctx = createContext<AuthState>({ session: null, profile: null, loading: true, refresh: async () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const seq = useRef(0)
  const lastUser = useRef<string | null>(null)
  const profileRef = useRef<Profile | null>(null)
  async function load(s: Session | null, validate = false, force = false) {
    const n = ++seq.current
    if ((s?.user.id ?? null) !== lastUser.current) { clearTeamCache(); lastUser.current = s?.user.id ?? null }
    try {
      if (s && validate) {
        // A saved login can be cancelled on the server (for example after signing out in another tab or
        // signing in to another account in the same browser). Check it once so the user goes back to the
        // login page instead of a page that never finishes loading.
        const { error } = await supabase.auth.getUser()
        if (n !== seq.current) return
        if (error && (error.status === 400 || error.status === 401 || error.status === 403)) {
          await supabase.auth.signOut({ scope: 'local' })
          if (n === seq.current) { setSession(null); setProfile(null) }
          return
        }
      }
      let p: Profile | null = null
      // Token refreshes and tab switches fire auth events too: keep the profile we already have for the same user.
      if (s && !force && profileRef.current?.id === s.user.id) p = profileRef.current
      else if (s) p = (await supabase.from('profiles').select('*').eq('id', s.user.id).single()).data as Profile
      profileRef.current = p
      if (n !== seq.current) return
      setSession(s); setProfile(p)
    } catch {
      if (n === seq.current) { setSession(null); setProfile(null) }
    } finally {
      if (n === seq.current) setLoading(false)
    }
  }

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => { setTimeout(() => load(s, e === 'INITIAL_SESSION'), 0) })
    return () => sub.subscription.unsubscribe()
  }, [])

  return <Ctx.Provider value={{ session, profile, loading, refresh: () => load(session, false, true) }}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
