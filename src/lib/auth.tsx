import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Profile } from './supabase'

interface AuthState { session: Session | null; profile: Profile | null; loading: boolean; refresh: () => Promise<void> }
const Ctx = createContext<AuthState>({ session: null, profile: null, loading: true, refresh: async () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const seq = useRef(0)
  async function load(s: Session | null, validate = false) {
    const n = ++seq.current
    if (s && validate) {
      // A saved login can be cancelled on the server. Check it once so the user goes back to the login page
      // instead of seeing "Not signed in" errors later.
      const { error } = await supabase.auth.getUser()
      if (n !== seq.current) return
      if (error && (error.status === 401 || error.status === 403)) { await supabase.auth.signOut({ scope: 'local' }); return }
    }
    let p: Profile | null = null
    if (s) p = (await supabase.from('profiles').select('*').eq('id', s.user.id).single()).data as Profile
    if (n !== seq.current) return
    setSession(s); setProfile(p); setLoading(false)
  }

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => { setTimeout(() => load(s, e === 'INITIAL_SESSION'), 0) })
    return () => sub.subscription.unsubscribe()
  }, [])

  return <Ctx.Provider value={{ session, profile, loading, refresh: () => load(session) }}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
