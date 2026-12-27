import { useState } from 'react'
import { Paperclip, Plus } from 'lucide-react'
import { pendingChanged } from '../../lib/pending'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { byId, useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../../lib/ui'
import { fmtDateTime } from '../../lib/time'
import { exportExcel } from '../../lib/export'

const TYPES: Record<string, string> = { student: 'Student problem', technical: 'Website / technical', misconduct: 'Assistant performance / misconduct', supervisor: 'Supervisors incidents' }
const STATUS = ['open', 'under_review', 'pending_action', 'resolved', 'rejected']
const statusTone: Record<string, string> = { open: 'red', under_review: 'amber', pending_action: 'blue', resolved: 'green', rejected: 'gray' }
const sevTone: Record<string, string> = { low: 'gray', medium: 'blue', high: 'amber', critical: 'red' }
const STUDENT_CATS = ['Rude / abusive behaviour', 'Repeated spam', 'Cheating / exam request', 'Personal data shared', 'Other']
const MISCONDUCT_CATS = ['Scientific mistake', 'Late / absent', 'Low productivity', 'Unprofessional tone', 'Not responding to supervisor', 'Other']
const SUPERVISOR_CATS = ['Late / absent', 'Missed hourly updates', 'Few chat reviews', 'Wrong or unfair review', 'No final report', 'Discussion not done', 'Unprofessional tone', 'Other']
const catsFor = (t: string) => (t === 'student' ? STUDENT_CATS : t === 'supervisor' ? SUPERVISOR_CATS : MISCONDUCT_CATS)

export default function Incidents() {
  const { profile } = useAuth()
  const me = profile!
  const staff = me.role !== 'assistant'
  const team = useTeam()
  const people = byId(team.data)
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<any>(null)
  const [f, setF] = useState({ type: '', status: '', severity: '', person: '' })

  const { data, loading, reload } = useLoad(async () => {
    let q = supabase.from('incidents').select('*, incident_attachments(*)').order('created_at', { ascending: false }).limit(500)
    if (f.type) q = q.eq('type', f.type)
    if (f.status) q = q.eq('status', f.status)
    if (f.severity) q = q.eq('severity', f.severity)
    if (f.person) q = q.or(`reported_by.eq.${f.person},subject_assistant_id.eq.${f.person}`)
    const { data } = await q
    return data ?? []
  }, [f.type, f.status, f.severity, f.person], { cache: 'incidents' })

  return (
    <>
      <PageHeader title={staff ? 'Incidents & Complaints' : 'Report a Problem'}
        actions={<>
          {me.role === 'manager' && data && <button className="btn-secondary" onClick={() => exportExcel('incidents', [{ name: 'Incidents', rows: data.map((i: any) => ({ Date: fmtDateTime(i.created_at), Type: TYPES[i.type], Title: i.title, Category: i.category, Severity: i.severity, Status: i.status, 'Reported by': people[i.reported_by]?.full_name, Assistant: people[i.subject_assistant_id]?.full_name, Resolution: i.resolution_notes })) }])}>Export Excel</button>}
          <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> New report</button>
        </>} />
      {staff && (
        <div className="flex flex-wrap gap-2 mb-4">
          <select className="input !w-auto" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">All types</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="input !w-auto" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">All statuses</option>{STATUS.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
          <select className="input !w-auto" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}><option value="">All severities</option>{['low', 'medium', 'high', 'critical'].map((s) => <option key={s}>{s}</option>)}</select>
          <select className="input !w-auto" value={f.person} onChange={(e) => setF({ ...f, person: e.target.value })}><option value="">Anyone</option>{team.data?.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
        </div>
      )}
      <Card>
        {loading ? <Loading /> : !data?.length ? <Empty>No reports.</Empty> : (
          <div className="overflow-x-auto -m-5"><table className="tbl">
            <thead><tr><th>Date</th><th>Type</th><th>Title</th><th>Severity</th><th>Status</th>{staff && <th>Reported by</th>}<th /></tr></thead>
            <tbody>{data.map((i: any) => (
              <tr key={i.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => setOpen(i)}>
                <td className="whitespace-nowrap">{fmtDateTime(i.created_at)}</td><td>{TYPES[i.type]}</td>
                <td className="font-medium">{i.title}{i.subject_assistant_id && <span className="text-slate-400 font-normal"> · {people[i.subject_assistant_id]?.full_name}</span>}</td>
                <td><Badge tone={sevTone[i.severity]}>{i.severity}</Badge></td><td><Badge tone={statusTone[i.status]}>{i.status.replace('_', ' ')}</Badge></td>
                {staff && <td>{people[i.reported_by]?.full_name}</td>}
                <td>{i.incident_attachments.length > 0 && <Paperclip size={14} className="text-slate-400" />}</td>
              </tr>))}</tbody></table></div>
        )}
      </Card>
      <NewIncident open={creating} onClose={() => setCreating(false)} onDone={() => { setCreating(false); reload() }} />
      <IncidentDetail incident={open} people={people} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload() }} />
    </>
  )
}

function NewIncident({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { profile } = useAuth()
  const me = profile!
  const team = useTeam()
  const types = me.role === 'assistant' ? ['student', 'technical'] : ['student', 'technical', 'misconduct', 'supervisor']
  const [v, setV] = useState<any>({ type: 'student', severity: 'medium', blocked_work: false })
  const [files, setFiles] = useState<File[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: string, val: any) => setV({ ...v, [k]: val })

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      const big = files.find((f) => f.size > 50 * 1024 * 1024)
      if (big) throw new Error(`${big.name} is larger than 50 MB. Upload it to Google Drive and paste the link in the description.`)
      const { data: inc, error } = await supabase.from('incidents').insert({
        type: v.type, title: v.title, category: v.category || null, description: v.description,
        occurred_at: v.occurred_at ? new Date(v.occurred_at).toISOString() : new Date().toISOString(),
        chat_ref: v.chat_ref || null, severity: v.severity, blocked_work: v.blocked_work,
        subject_assistant_id: v.subject_assistant_id || null, recommended_action: v.recommended_action || null, reported_by: me.id,
      }).select().single()
      if (error) throw error
      for (const file of files) {
        const path = `${me.id}/${inc.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`
        const up = await supabase.storage.from('evidence').upload(path, file)
        if (up.error) throw up.error
        await supabase.from('incident_attachments').insert({ incident_id: inc.id, storage_path: path, mime_type: file.type, uploaded_by: me.id })
      }
      setV({ type: 'student', severity: 'medium', blocked_work: false }); setFiles([]); onDone()
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="New report">
      <form className="space-y-3" onSubmit={submit}>
        <Field label="Type"><select className="input" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value, subject_assistant_id: null, category: null })}>{types.map((t) => <option key={t} value={t}>{TYPES[t]}</option>)}</select></Field>
        {(v.type === 'misconduct' || v.type === 'supervisor') && <Field label={v.type === 'supervisor' ? 'Supervisor' : 'Assistant'}><select className="input" required value={v.subject_assistant_id ?? ''} onChange={(e) => set('subject_assistant_id', e.target.value)}><option value="" />{team.data?.filter((p) => p.role === (v.type === 'supervisor' ? 'supervisor' : 'assistant') && p.active && p.id !== me.id).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>}
        <Field label="Title"><input className="input" required value={v.title ?? ''} onChange={(e) => set('title', e.target.value)} /></Field>
        {v.type !== 'technical' && <Field label="Category"><select className="input" value={v.category ?? ''} onChange={(e) => set('category', e.target.value)}><option value="" />{catsFor(v.type).map((c) => <option key={c}>{c}</option>)}</select></Field>}
        <Field label="Description"><textarea className="input" rows={4} required value={v.description ?? ''} onChange={(e) => set('description', e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="When did it happen?"><input className="input" type="datetime-local" value={v.occurred_at ?? ''} onChange={(e) => set('occurred_at', e.target.value)} /></Field>
          <Field label="Chat ID / reference"><input className="input" value={v.chat_ref ?? ''} onChange={(e) => set('chat_ref', e.target.value)} /></Field>
          <Field label="Severity"><select className="input" value={v.severity} onChange={(e) => set('severity', e.target.value)}>{['low', 'medium', 'high', 'critical'].map((s) => <option key={s}>{s}</option>)}</select></Field>
          {v.type === 'technical' && <label className="flex items-center gap-2 text-sm mt-6"><input type="checkbox" checked={v.blocked_work} onChange={(e) => set('blocked_work', e.target.checked)} /> It stopped me from working</label>}
        </div>
        {(v.type === 'misconduct' || v.type === 'supervisor') && <Field label="Recommended action"><input className="input" value={v.recommended_action ?? ''} onChange={(e) => set('recommended_action', e.target.value)} /></Field>}
        <Field label="Screenshots / videos" hint="Max 50 MB per file. Hide students' personal data before uploading.">
          <input className="input" type="file" multiple accept="image/*,video/*" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        </Field>
        <ErrorBox error={err} />
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Submitting…' : 'Submit report'}</button>
      </form>
    </Modal>
  )
}

function IncidentDetail({ incident, people, onClose, onSaved }: { incident: any; people: Record<string, any>; onClose: () => void; onSaved: () => void }) {
  const { profile } = useAuth()
  const canManage = profile?.role === 'manager' || incident?.assigned_to === profile?.id
  const [status, setStatus] = useState('')
  const [notes, setNotes] = useState('')
  const [assignee, setAssignee] = useState('')
  const [links, setLinks] = useState<Record<string, string>>({})
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [editing, setEditing] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)

  if (incident && loadedFor !== incident.id) {
    setLoadedFor(incident.id); setEditing(null); setErr(null); setStatus(incident.status); setNotes(incident.resolution_notes ?? ''); setAssignee(incident.assigned_to ?? '')
    Promise.all(incident.incident_attachments.map(async (a: any) => {
      const { data } = await supabase.storage.from('evidence').createSignedUrl(a.storage_path, 3600)
      return [a.id, data?.signedUrl ?? ''] as const
    })).then((xs) => setLinks(Object.fromEntries(xs)))
  }
  if (!incident) { if (loadedFor) setLoadedFor(null); return null }
  const isMine = incident.reported_by === profile?.id && incident.status === 'open'
  if (editing) return (
    <Modal open onClose={onClose} title="Edit report">
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setErr(null)
        const { error } = await supabase.from('incidents').update({
          title: editing.title, description: editing.description, severity: editing.severity, chat_ref: editing.chat_ref || null,
          category: editing.category || null, blocked_work: editing.blocked_work,
        }).eq('id', incident.id)
        if (error) setErr(error.message); else onSaved()
      }}>
        <Field label="Title"><input className="input" required value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></Field>
        {incident.type !== 'technical' && <Field label="Category"><select className="input" value={editing.category ?? ''} onChange={(e) => setEditing({ ...editing, category: e.target.value })}><option value="" />{catsFor(incident.type).map((c) => <option key={c}>{c}</option>)}</select></Field>}
        <Field label="Description"><textarea className="input" rows={4} required value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Chat ID / reference"><input className="input" value={editing.chat_ref ?? ''} onChange={(e) => setEditing({ ...editing, chat_ref: e.target.value })} /></Field>
          <Field label="Severity"><select className="input" value={editing.severity} onChange={(e) => setEditing({ ...editing, severity: e.target.value })}>{['low', 'medium', 'high', 'critical'].map((s) => <option key={s}>{s}</option>)}</select></Field>
          {incident.type === 'technical' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!editing.blocked_work} onChange={(e) => setEditing({ ...editing, blocked_work: e.target.checked })} /> It stopped me from working</label>}
        </div>
        <ErrorBox error={err} />
        <div className="flex gap-2"><button className="btn-primary">Save changes</button><button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button></div>
      </form>
    </Modal>
  )
  return (
    <Modal open onClose={onClose} title={incident.title}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-2"><Badge tone="purple">{TYPES[incident.type]}</Badge><Badge tone={sevTone[incident.severity]}>{incident.severity}</Badge>{incident.blocked_work && <Badge tone="red">Blocked work</Badge>}{incident.category && <Badge>{incident.category}</Badge>}</div>
        <p className="whitespace-pre-wrap">{incident.description}</p>
        <div className="grid grid-cols-2 gap-2 text-slate-500">
          <div>Reported by: <b className="text-slate-700">{people[incident.reported_by]?.full_name}</b></div>
          <div>Happened: {fmtDateTime(incident.occurred_at)}</div>
          {incident.subject_assistant_id && <div>{incident.type === 'supervisor' ? 'Supervisor' : 'Assistant'}: <b className="text-slate-700">{people[incident.subject_assistant_id]?.full_name}</b></div>}
          {incident.chat_ref && <div>Chat: {incident.chat_ref}</div>}
          <div>Submitted: {fmtDateTime(incident.created_at)}</div>
          <div>Updated: {fmtDateTime(incident.updated_at)}</div>
          {incident.resolved_at && <div>Resolved: {fmtDateTime(incident.resolved_at)}</div>}
        </div>
        {incident.recommended_action && <p><b>Recommended action:</b> {incident.recommended_action}</p>}
        {incident.incident_attachments.length > 0 && <div><div className="label">Attachments</div>
          <div className="grid grid-cols-2 gap-2">{incident.incident_attachments.map((a: any) => links[a.id] ? (
            a.mime_type?.startsWith('video') ? <video key={a.id} src={links[a.id]} controls className="rounded-lg w-full" /> :
              <a key={a.id} href={links[a.id]} target="_blank"><img src={links[a.id]} className="rounded-lg border w-full" /></a>
          ) : null)}</div></div>}
        {isMine && (
          <div className="flex gap-2 border-t border-slate-100 pt-3">
            <button className="btn-secondary" onClick={() => setEditing({ ...incident })}>Edit</button>
            <button className="btn-danger" onClick={async () => {
              if (!window.confirm('Delete this report and its files?')) return
              const paths = incident.incident_attachments.map((a: any) => a.storage_path)
              if (paths.length) await supabase.storage.from('evidence').remove(paths)
              const { error } = await supabase.from('incidents').delete().eq('id', incident.id)
              if (error) setErr(error.message); else onSaved()
            }}>Delete</button>
            <span className="text-xs text-slate-400 self-center">You can edit or delete while it is still open.</span>
          </div>
        )}
        <ErrorBox error={err} />
        {canManage ? (
          <div className="border-t border-slate-100 pt-3 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Status"><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>{STATUS.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select></Field>
              {profile?.role === 'manager' && <Field label="Responsible reviewer"><select className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}><option value="">—</option>{Object.values(people).filter((p: any) => p.role !== 'assistant').map((p: any) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>}
            </div>
            <Field label="Resolution notes"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <button className="btn-primary" onClick={async () => {
              await supabase.from('incidents').update({
                status, resolution_notes: notes || null, assigned_to: assignee || null, updated_at: new Date().toISOString(),
                resolved_at: ['resolved', 'rejected'].includes(status) ? (incident.resolved_at ?? new Date().toISOString()) : null,
              }).eq('id', incident.id)
              pendingChanged(); onSaved()
            }}>Save</button>
          </div>
        ) : incident.resolution_notes && <p className="bg-slate-50 rounded-lg p-3"><b>Resolution:</b> {incident.resolution_notes}</p>}
      </div>
    </Modal>
  )
}
