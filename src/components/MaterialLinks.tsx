import { useState } from 'react'
import { ExternalLink, Folder, Link2, Lock, Pencil, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Card, Empty, ErrorBox, Field, Modal, Success } from '../lib/ui'
import { COLORS, ColorPicker, IconBtn, Tile, colorOf } from '../pages/shared/Attachments'

type Link = { id?: string; name: string; url: string; color: string; visible_to: 'manager' | 'staff' | 'team' }
const WHO: Record<Link['visible_to'], string> = { team: 'Whole team', staff: 'Supervisors only', manager: 'Only me' }
const NEW: Link = { name: '', url: '', color: 'purple', visible_to: 'team' }

/** Accepts a pasted link with or without https:// and returns a safe https address, or null. */
export function cleanUrl(raw: string) {
  const t = raw.trim()
  if (!t || /\s/.test(t)) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t.replace(/^http:/i, 'https:') : `https://${t}`)
    return u.protocol === 'https:' && u.hostname.includes('.') ? u.href : null
  } catch { return null }
}

/** Confidential material: Drive links shown as folders. The database only returns the links this person may see. */
export default function MaterialLinks({ links, isManager, reload }: { links: any[]; isManager: boolean; reload: () => void }) {
  const [edit, setEdit] = useState<Link | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [formErr, setFormErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!edit) return
    const url = cleanUrl(edit.url)
    if (!url) return setFormErr('This is not a valid link. Copy it from Google Drive: Share → Copy link.')
    setBusy(true); setFormErr(null)
    const row = { name: edit.name.trim(), url, color: edit.color, visible_to: edit.visible_to }
    const { error } = edit.id ? await supabase.from('material_links').update(row).eq('id', edit.id) : await supabase.from('material_links').insert(row)
    setBusy(false)
    if (error) return setFormErr(error.message)
    setMsg(edit.id ? 'Link saved.' : 'Link added.'); setErr(null); setEdit(null); reload()
  }
  async function remove(l: any) {
    if (!confirm(`Remove "${l.name}" from here? The folder itself stays in Google Drive.`)) return
    const { error } = await supabase.from('material_links').delete().eq('id', l.id)
    if (error) setErr(error.message); else { setMsg('Link removed.'); reload() }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="flex min-w-0 flex-1 basis-60 items-center gap-2 text-sm text-slate-500"><Lock size={16} className="shrink-0 text-violet-600" />
          {isManager ? 'Google Drive links shown as folders. You choose who sees each one.' : 'Tap a folder to open it in Google Drive. Please do not share these links.'}</p>
        {isManager && <button className="btn-primary" onClick={() => { setFormErr(null); setEdit(NEW) }}><Link2 size={16} /> Add Drive link</button>}
      </div>
      {msg && <Success>{msg}</Success>}
      <ErrorBox error={err} />
      {!links.length ? <Card><Empty>{isManager ? 'No links yet. Press "Add Drive link" to add the first one.' : 'Nothing here yet.'}</Empty></Card> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
          {links.map((l) => (
            <Tile key={l.id} href={l.url} name={l.name} meta={isManager ? WHO[l.visible_to as Link['visible_to']] : 'Google Drive'}
              icon={<div className="relative"><Folder size={56} strokeWidth={1.5} className={colorOf(l.color).icon} /><ExternalLink size={16} className="absolute -right-1 -top-1 rounded bg-white p-0.5 text-slate-500 ring-1 ring-slate-200" /></div>}
              actions={isManager && <>
                <IconBtn title="Edit" onClick={() => { setFormErr(null); setEdit(l) }}><Pencil size={14} /></IconBtn>
                <IconBtn title="Remove" danger onClick={() => remove(l)}><Trash2 size={14} /></IconBtn>
              </>} />
          ))}
        </div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit link' : 'Add Drive link'}>
        {edit && <form className="space-y-3" onSubmit={save}>
          <ErrorBox error={formErr} />
          <Field label="Folder name"><input className="input" autoFocus required maxLength={120} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Chapter 3 answers" /></Field>
          <Field label="Google Drive link"><input className="input" required inputMode="url" autoCapitalize="none" autoCorrect="off" value={edit.url} onChange={(e) => setEdit({ ...edit, url: e.target.value })} placeholder="https://drive.google.com/..." /></Field>
          <Field label="Who sees it"><select className="input" value={edit.visible_to} onChange={(e) => setEdit({ ...edit, visible_to: e.target.value as Link['visible_to'] })}>
            {Object.entries(WHO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <p className="text-xs text-slate-500">People also need access in Google Drive itself. To keep it private, share the Drive folder with their emails, not "Anyone with the link".</p>
          <Field label="Colour"><ColorPicker value={COLORS[edit.color] ? edit.color : 'purple'} onChange={(color) => setEdit({ ...edit, color })} /></Field>
          <button className="btn-primary w-full" disabled={busy}>{edit.id ? 'Save' : 'Add link'}</button>
        </form>}
      </Modal>
    </>
  )
}
