import { supabase } from './supabase'

export async function adminCall(body: any) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body })
  if (error) {
    let msg = error.message
    try { msg = (await (error as any).context.json()).error ?? msg } catch { /* keep */ }
    if (msg === 'Not signed in') {
      await supabase.auth.signOut({ scope: 'local' })
      throw new Error('Your login session has expired. Please sign in again, then try once more.')
    }
    throw new Error(msg)
  }
  return data
}
