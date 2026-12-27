import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCheck, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/hooks'
import { useAuth } from '../../lib/auth'
import { Card, Empty, ErrorBox, Loading, PageHeader } from '../../lib/ui'
import { fmtDateTime } from '../../lib/time'

export default function Notifications() {
  const { profile } = useAuth()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const { data, error, reload } = useLoad(async () => {
    const { data, error } = await supabase.from('notifications').select('*').eq('user_id', profile!.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(200)
    if (error) throw error
    return data
  }, [], { cache: 'notifications' })
  // Deleting only hides the row (deleted_at): the row itself stops the same reminder from being sent again.
  async function run(which: 'read' | 'delete-one' | 'delete-read' | 'delete-all', id?: string) {
    const now = new Date().toISOString()
    setBusy(true); setErr(null)
    const mine = (patch: any) => supabase.from('notifications').update(patch).eq('user_id', profile!.id).is('deleted_at', null)
    const { error } = which === 'read' ? await mine({ read_at: now }).is('read_at', null)
      : which === 'delete-one' ? await mine({ deleted_at: now }).eq('id', id!)
      : which === 'delete-read' ? await mine({ deleted_at: now }).not('read_at', 'is', null)
      : await mine({ deleted_at: now }).lte('created_at', data?.[0]?.created_at ?? now) // not the ones that arrived after the page opened
    setBusy(false)
    if (error) setErr(error.message)
    await reload()
    window.dispatchEvent(new Event('notifications-changed'))
  }
  const read = (data ?? []).filter((n: any) => n.read_at).length
  return (
    <>
      <PageHeader title="Notifications" actions={!!data?.length && <>
        <button className="btn-secondary" disabled={busy || read === data.length} onClick={() => run('read')}><CheckCheck size={16} /> Mark all as read</button>
        <button className="btn-secondary" disabled={busy || !read} onClick={() => confirm('Delete all the notifications you have already read?') && run('delete-read')}><Trash2 size={16} /> Delete read</button>
        <button className="btn-secondary text-rose-600" disabled={busy} onClick={() => confirm('Delete ALL your notifications, including the ones you have not read?') && run('delete-all')}><Trash2 size={16} /> Delete all</button>
      </>} />
      <ErrorBox error={err ?? error} />
      <Card>
        {!data ? !error && <Loading /> : !data.length ? <Empty>No notifications.</Empty> : (
          <ul className="divide-y divide-slate-100 -my-3">
            {data.map((n: any) => (
              <li key={n.id} className="py-3 flex gap-3">
                <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${n.read_at ? 'bg-slate-200' : 'bg-brand-600'}`} />
                <div className={`flex-1 min-w-0 ${n.read_at ? 'opacity-60' : ''}`}>
                  <div className="font-medium text-sm">{n.link ? <Link to={n.link} className="hover:text-brand-700">{n.title}</Link> : n.title}</div>
                  {n.body && <div className="text-sm text-slate-500 whitespace-pre-line" dir="auto">{n.body}</div>}
                  <div className="mt-0.5 text-xs text-slate-500">{fmtDateTime(n.created_at)}</div>
                </div>
                <button type="button" aria-label="Delete this notification" title="Delete" disabled={busy} className="shrink-0 self-start rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" onClick={() => run('delete-one', n.id)}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
