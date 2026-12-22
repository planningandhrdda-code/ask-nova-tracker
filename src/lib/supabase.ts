import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY)

export const EMAIL_DOMAIN = 'ask-nova.team'
export const usernameToEmail = (u: string) => `${u.trim().toLowerCase()}@${EMAIL_DOMAIN}`

export type Role = 'manager' | 'supervisor' | 'assistant' | 'trainee'
export type Shift = 'morning' | 'night' | 'off'

export interface Profile {
  id: string
  username: string
  full_name: string
  role: Role
  category: 'online' | 'on_ground' | null
  discussion_supervisor_id: string | null
  is_newcomer: boolean
  training_lead?: boolean
  daily_resolved_target: number | null
  active: boolean
  joined_on: string
  ednuva_name?: string | null
}

export async function must<T>(p: PromiseLike<{ data: T; error: any }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data
}
