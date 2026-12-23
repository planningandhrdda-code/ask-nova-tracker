import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/hooks'
import { useAuth } from '../../lib/auth'
import { Card, Empty, Loading, PageHeader } from '../../lib/ui'
import { fmtDateTime } from '../../lib/time'

export default function Notifications() {
  const { profile } = useAuth()
  const { data, loading, reload } = useLoad(async () => {
    const { data } = await supabase.from('notifications').select('*').eq('user_id', profile!.id).order('created_at', { ascending: false }).limit(200)
    return data ?? []
  })
  async function markAll() {
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null).eq('user_id', profile!.id)
    reload()
  }
  return (
    <>
      <PageHeader title="Notifications" actions={<button className="btn-secondary" onClick={markAll}>Mark all as read</button>} />
      <Card>
        {loading ? <Loading /> : !data?.length ? <Empty>No notifications yet.</Empty> : (
          <ul className="divide-y divide-slate-100 -my-3">
            {data.map((n: any) => (
              <li key={n.id} className={`py-3 flex gap-3 ${n.read_at ? 'opacity-60' : ''}`}>
                <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${n.read_at ? 'bg-slate-200' : 'bg-brand-600'}`} />
                <div className="flex-1">
                  <div className="font-medium text-sm">{n.link ? <Link to={n.link} className="hover:text-brand-700">{n.title}</Link> : n.title}</div>
                  {n.body && <div className="text-sm text-slate-500 whitespace-pre-line" dir="auto">{n.body}</div>}
                </div>
                <div className="text-xs text-slate-400 whitespace-nowrap">{fmtDateTime(n.created_at)}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
