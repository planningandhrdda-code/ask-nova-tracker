import { useState } from 'react'
import { LifeBuoy } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, PageHeader, Success } from '../../lib/ui'
import { fmtDateTime } from '../../lib/time'

export const HELP_CATEGORIES = ['Schedule / shift change', 'Technical problem', 'Student situation', 'Scientific question', 'Leave / personal', 'Account / password', 'Other']
export const statusTone: Record<string, string> = { open: 'red', in_progress: 'amber', done: 'green' }

export default function Help() {
  const { profile } = useAuth()
  const [v, setV] = useState({ category: HELP_CATEGORIES[0], urgency: 'normal', message: '' })
  const [err, setErr] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  const [edit, setEdit] = useState<{ id: string; message: string } | null>(null)
  const { data, loading, reload } = useLoad(async () => (await supabase.from('help_requests').select('*').eq('requester_id', profile!.id).order('created_at', { ascending: false })).data ?? [])
  return (
    <>
      <PageHeader title="Manager Help" subtitle="Need something from the Academic Manager? Send it here and you'll get a reply in the app." />
      <div className="grid lg:grid-cols-2 gap-6">
        <Card title={<span className="flex items-center gap-2"><LifeBuoy size={18} /> New request</span>}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault(); setErr(null); setOk(false)
            const { error } = await supabase.from('help_requests').insert({ ...v, requester_id: profile!.id })
            if (error) setErr(error.message); else { setOk(true); setV({ ...v, message: '' }); reload() }
          }}>
            <Field label="What is it about?"><select className="input" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>{HELP_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="What do you need?"><textarea className="input" rows={5} required value={v.message} onChange={(e) => setV({ ...v, message: e.target.value })} /></Field>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" checked={v.urgency === 'normal'} onChange={() => setV({ ...v, urgency: 'normal' })} /> Normal</label>
              <label className="flex items-center gap-2"><input type="radio" checked={v.urgency === 'urgent'} onChange={() => setV({ ...v, urgency: 'urgent' })} /> <span className="text-rose-600 font-medium">Urgent</span></label>
            </div>
            <ErrorBox error={err} />{ok && <Success>Sent to the manager.</Success>}
            <button className="btn-primary w-full">Send request</button>
          </form>
        </Card>
        <Card title="My requests">
          {loading ? <Loading /> : !data?.length ? <Empty>No requests yet.</Empty> : (
            <ul className="space-y-3">{data.map((r: any) => (
              <li key={r.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex justify-between gap-2"><span className="font-medium">{r.category} {r.urgency === 'urgent' && <Badge tone="red">Urgent</Badge>}</span><Badge tone={statusTone[r.status]}>{r.status.replace('_', ' ')}</Badge></div>
                <div className="text-xs text-slate-400">{fmtDateTime(r.created_at)}</div>
                {edit && edit.id === r.id ? (
                  <div className="mt-2 space-y-2">
                    <textarea className="input" rows={4} value={edit.message} onChange={(e) => setEdit({ ...edit, message: e.target.value })} />
                    <div className="flex gap-2">
                      <button className="btn-primary" onClick={async () => {
                        const { error } = await supabase.from('help_requests').update({ message: edit.message }).eq('id', r.id)
                        if (error) setErr(error.message); else { setEdit(null); reload() }
                      }}>Save</button>
                      <button className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button>
                    </div>
                  </div>
                ) : <p className="mt-1 whitespace-pre-wrap">{r.message}</p>}
                {r.status === 'open' && edit?.id !== r.id && (
                  <div className="mt-2 flex gap-3 text-xs">
                    <button className="text-brand-700 hover:underline" onClick={() => setEdit({ id: r.id, message: r.message })}>Edit</button>
                    <button className="text-rose-600 hover:underline" onClick={async () => {
                      if (!window.confirm('Delete this request?')) return
                      const { error } = await supabase.from('help_requests').delete().eq('id', r.id)
                      if (error) setErr(error.message); else reload()
                    }}>Delete</button>
                  </div>
                )}
                {r.manager_reply && <div className="mt-2 rounded-md bg-brand-50 p-2"><b>Manager:</b> {r.manager_reply} <span className="text-xs text-slate-400">· {fmtDateTime(r.replied_at)}</span></div>}
              </li>))}</ul>
          )}
        </Card>
      </div>
    </>
  )
}
