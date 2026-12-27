import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Download, File, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, Folder, FolderPlus, Lock, Paperclip, Pencil, Presentation, Trash2, Upload } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Success } from '../../lib/ui'
import { fmtDate } from '../../lib/time'
import MaterialLinks from '../../components/MaterialLinks'

const MAX_MB = 50 // Supabase free plan: 50 MB per file, 1 GB in total
const BUCKET = 'student-files'
// Folder colours (full class names so Tailwind keeps them).
export const COLORS: Record<string, { icon: string; dot: string }> = {
  amber: { icon: 'text-amber-500 fill-amber-200', dot: 'bg-amber-400' },
  red: { icon: 'text-rose-500 fill-rose-200', dot: 'bg-rose-500' },
  orange: { icon: 'text-orange-500 fill-orange-200', dot: 'bg-orange-500' },
  green: { icon: 'text-emerald-600 fill-emerald-200', dot: 'bg-emerald-500' },
  teal: { icon: 'text-teal-500 fill-teal-200', dot: 'bg-teal-500' },
  blue: { icon: 'text-blue-600 fill-blue-200', dot: 'bg-blue-600' },
  purple: { icon: 'text-violet-600 fill-violet-200', dot: 'bg-violet-600' },
  pink: { icon: 'text-pink-500 fill-pink-200', dot: 'bg-pink-500' },
  gray: { icon: 'text-slate-500 fill-slate-200', dot: 'bg-slate-500' },
}
export const colorOf = (c?: string) => COLORS[c ?? 'amber'] ?? COLORS.amber
const size = (b?: number | null) => (b == null ? '—' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`)

/** Attachments: Students attachments (folders of files that go out to students; everyone views, the manager manages)
 *  and Confidential material (Drive links, shown only to the people the manager chose). */
export default function Attachments() {
  const { profile } = useAuth()
  const isManager = profile!.role === 'manager'
  const [section, setSection] = useState<'students' | 'confidential'>('students')
  // A "new file" notification opens its folder (?folder=…).
  const [params, setParams] = useSearchParams()
  const linked = params.get('folder')
  const [folderId, setFolderId] = useState<string | null>(linked)
  const [naming, setNaming] = useState<{ id?: string; name: string; color: string } | null>(null)
  const [renaming, setRenaming] = useState<{ f: any; name: string } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const { data, reload } = useLoad(async () => {
    const [f, s, l] = await Promise.all([
      supabase.from('attachment_folders').select('*').order('created_at'),
      supabase.from('student_files').select('*').order('created_at', { ascending: false }),
      supabase.from('material_links').select('*').order('created_at'),
    ])
    return { folders: f.data ?? [], files: s.data ?? [], links: l.data ?? [] }
  })
  useEffect(() => {
    if (!linked) return
    setSection('students'); setFolderId(linked); reload()
    setParams({}, { replace: true })
  }, [linked])
  if (!data) return <Loading />
  const folder = data.folders.find((f: any) => f.id === folderId)
  const filesOf = (id: string) => data.files.filter((x: any) => x.folder_id === id)
  const childrenOf = (id: string | null) => data.folders.filter((f: any) => (f.parent_id ?? null) === id)
  const descendants = (id: string): string[] => [id, ...childrenOf(id).flatMap((c: any) => descendants(c.id))]
  const trail: any[] = []
  for (let f = folder; f; f = data.folders.find((x: any) => x.id === f.parent_id)) trail.unshift(f)
  const subfolders = childrenOf(folder?.id ?? null)
  const used = data.files.reduce((t: number, x: any) => t + (x.size ?? 0), 0)

  async function open(f: any, download: boolean) {
    const { data: u, error } = await supabase.storage.from(BUCKET).createSignedUrl(f.path, 600, download ? { download: f.name } : undefined)
    if (error) return setErr(error.message)
    window.open(u.signedUrl, '_blank')
  }
  async function upload(list: FileList | null) {
    if (!list?.length || !folder) return
    setErr(null); setMsg(null)
    const files = Array.from(list)
    const big = files.filter((f) => f.size > MAX_MB * 1024 * 1024)
    if (big.length) return setErr(`Too big (max ${MAX_MB} MB per file): ${big.map((f) => f.name).join(', ')}`)
    const added: string[] = []
    let problem: string | null = null
    for (const f of files) {
      setBusy(`Uploading ${added.length + 1} of ${files.length}: ${f.name}`)
      const path = `${folder.id}/${Date.now()}-${f.name.replace(/[^\w.\-]+/g, '_')}`
      const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined })
      if (up.error) { problem = `${f.name}: ${up.error.message}`; break }
      const ins = await supabase.from('student_files').insert({ folder_id: folder.id, name: f.name, path, size: f.size, mime: f.type || null }).select('id').single()
      if (ins.error) { problem = `${f.name}: ${ins.error.message}`; break }
      added.push(ins.data.id)
    }
    // One notification to the assistants for the whole upload, with the file names and the folder.
    if (added.length) {
      const { data: told, error } = await supabase.rpc('notify_new_files', { p_files: added })
      setMsg(`${added.length} file${added.length > 1 ? 's' : ''} uploaded.${error ? '' : ` ${told} assistant${told === 1 ? '' : 's'} notified.`}`)
      if (error) problem = problem ?? `The assistants were not notified: ${error.message}`
    }
    setErr(problem); setBusy(null); if (fileInput.current) fileInput.current.value = ''; reload()
  }
  async function removeFile(f: any) {
    if (!confirm(`Delete "${f.name}"?`)) return
    await supabase.storage.from(BUCKET).remove([f.path])
    const { error } = await supabase.from('student_files').delete().eq('id', f.id)
    if (error) setErr(error.message); else { setMsg('File deleted.'); reload() }
  }
  async function removeFolder(f: any) {
    const ids = descendants(f.id)
    const files = data!.files.filter((x: any) => ids.includes(x.folder_id))
    const inner = ids.length - 1
    if (!confirm(`Delete the folder "${f.name}"${inner ? `, the ${inner} folder${inner > 1 ? 's' : ''} inside it` : ''}${files.length ? ` and ${files.length} file${files.length > 1 ? 's' : ''}` : ''}?`)) return
    if (files.length) await supabase.storage.from(BUCKET).remove(files.map((x: any) => x.path))
    const { error } = await supabase.from('attachment_folders').delete().eq('id', f.id) // inner folders and file rows go with it
    if (error) setErr(error.message); else { setMsg('Folder deleted.'); if (folderId && ids.includes(folderId)) setFolderId(f.parent_id ?? null); reload() }
  }
  async function renameFile(e: React.FormEvent) {
    e.preventDefault(); if (!renaming?.name.trim()) return
    const ext = renaming.f.name.includes('.') ? renaming.f.name.slice(renaming.f.name.lastIndexOf('.')) : ''
    let name = renaming.name.trim()
    if (ext && !name.toLowerCase().endsWith(ext.toLowerCase())) name += ext // keep the file type (e.g. .pdf)
    const { error } = await supabase.from('student_files').update({ name }).eq('id', renaming.f.id)
    if (error) setErr(error.message); else { setRenaming(null); setMsg('File renamed.'); reload() }
  }
  async function saveName(e: React.FormEvent) {
    e.preventDefault(); if (!naming?.name.trim()) return
    const q = naming.id ? supabase.from('attachment_folders').update({ name: naming.name.trim(), color: naming.color }).eq('id', naming.id) : supabase.from('attachment_folders').insert({ name: naming.name.trim(), parent_id: folderId, color: naming.color })
    const { error } = await q
    if (error) setErr(error.message); else { setNaming(null); setMsg(naming.id ? 'Folder renamed.' : 'Folder created.'); reload() }
  }

  const confidential = section === 'confidential'
  const tabs = <div className="mb-5 grid grid-cols-2 gap-2 sm:inline-grid" role="tablist">
    {([['students', 'Students attachments', Paperclip], ['confidential', 'Confidential material', Lock]] as const).map(([k, label, Icon]) => { const on = (k === 'confidential') === confidential; return (
      <button key={k} role="tab" aria-selected={on} onClick={() => { setSection(k); setMsg(null); setErr(null) }}
        className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 transition ${on ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}><Icon size={16} className="shrink-0" /> {label}</button>) })}
  </div>
  if (confidential) return <><PageHeader title="Attachments" />{tabs}<MaterialLinks links={data.links} isManager={isManager} reload={reload} /></>

  return (
    <>
      <PageHeader title="Attachments" subtitle={isManager ? `Files we send to students. Everyone on the team can open and download them. ${size(used)} used of 1 GB.` : 'Files we send to students. Open or download what you need.'}
        actions={isManager && <button className="btn-primary" onClick={() => setNaming({ name: '', color: 'amber' })}><FolderPlus size={16} /> {folder ? `New folder in ${folder.name}` : 'New folder'}</button>} />
      {tabs}
      {msg && <Success>{msg}</Success>}
      <ErrorBox error={err} />

      {folder && <div className="flex flex-wrap items-center gap-1 text-sm mb-3">
        <button className="text-slate-500 hover:text-slate-800 mr-1" onClick={() => setFolderId(folder.parent_id ?? null)} title="Back"><ArrowLeft size={18} /></button>
        <button className="text-brand-700 hover:underline" onClick={() => setFolderId(null)}>All folders</button>
        {trail.map((f: any) => <span key={f.id} className="flex items-center gap-1"><ChevronRight size={14} className="text-slate-400" />
          {f.id === folder.id ? <b>{f.name}</b> : <button className="text-brand-700 hover:underline" onClick={() => setFolderId(f.id)}>{f.name}</button>}</span>)}
      </div>}

      {folder && isManager && <div className="flex flex-wrap gap-2 mb-4">
        <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
        <button className="btn-primary" disabled={!!busy} onClick={() => fileInput.current?.click()}><Upload size={16} /> Upload files</button>
        <span className="self-center text-xs text-slate-500">Assistants get a notification with the file names.</span>
      </div>}
      {busy && <p className="text-sm text-brand-700 mb-3">{busy}…</p>}

      {!subfolders.length && !(folder && filesOf(folder.id).length) ? (
        <Card><Empty>{folder ? <>This folder is empty.{isManager && ' Upload files or make a folder inside it.'}</> : 'No folders yet.'}</Empty></Card>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
          {subfolders.map((f: any) => { const nf = childrenOf(f.id).length, nfi = filesOf(f.id).length; return (
            <Tile key={f.id} onOpen={() => setFolderId(f.id)} icon={<Folder size={56} strokeWidth={1.5} className={colorOf(f.color).icon} />}
              name={f.name} meta={`${nf ? `${nf} folder${nf === 1 ? '' : 's'} · ` : ''}${nfi} file${nfi === 1 ? '' : 's'}`}
              actions={isManager && <>
                <IconBtn title="Rename / colour" onClick={() => setNaming({ id: f.id, name: f.name, color: f.color ?? 'amber' })}><Pencil size={14} /></IconBtn>
                <IconBtn title="Delete" danger onClick={() => removeFolder(f)}><Trash2 size={14} /></IconBtn>
              </>} />
          ) })}
          {folder && filesOf(folder.id).map((f: any) => { const t = fileType(f.name); return (
            <Tile key={f.id} onOpen={() => open(f, false)} name={f.name} meta={`${size(f.size)} · ${fmtDate(f.created_at.slice(0, 10)).split(' ').slice(1).join(' ')}`}
              icon={<div className="relative"><t.Icon size={52} strokeWidth={1.4} className={t.color} />
                <span className={`absolute -bottom-1 left-1/2 -translate-x-1/2 rounded px-1.5 text-[10px] font-bold text-white ${t.badge}`}>{t.label}</span></div>}
              actions={<>
                <IconBtn title="Download" onClick={() => open(f, true)}><Download size={14} /></IconBtn>
                {isManager && <IconBtn title="Rename" onClick={() => setRenaming({ f, name: f.name })}><Pencil size={14} /></IconBtn>}
                {isManager && <IconBtn title="Delete" danger onClick={() => removeFile(f)}><Trash2 size={14} /></IconBtn>}
              </>} />
          ) })}
        </div>
      )}

      <Modal open={!!renaming} onClose={() => setRenaming(null)} title="Rename file">
        <form className="space-y-3" onSubmit={renameFile}>
          <Field label="File name"><input className="input" autoFocus required value={renaming?.name ?? ''} onChange={(e) => setRenaming({ ...renaming!, name: e.target.value })} /></Field>
          <p className="text-xs text-slate-500">The file type (like .pdf) is kept automatically.</p>
          <button className="btn-primary w-full">Save</button>
        </form>
      </Modal>
      <Modal open={!!naming} onClose={() => setNaming(null)} title={naming?.id ? 'Edit folder' : folder ? `New folder in ${folder.name}` : 'New folder'}>
        <form className="space-y-3" onSubmit={saveName}>
          <Field label="Folder name"><input className="input" autoFocus required value={naming?.name ?? ''} onChange={(e) => setNaming({ ...naming!, name: e.target.value })} placeholder="e.g. Revision sheets" /></Field>
          <Field label="Colour"><ColorPicker value={naming?.color ?? 'amber'} onChange={(color) => setNaming({ ...naming!, color })} /></Field>
          <button className="btn-primary w-full">{naming?.id ? 'Save' : 'Create folder'}</button>
        </form>
      </Modal>
    </>
  )
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return <div className="flex flex-wrap gap-2">{Object.entries(COLORS).map(([k, c]) => (
    <button type="button" key={k} title={k} aria-label={k} aria-pressed={value === k} onClick={() => onChange(k)}
      className={`h-8 w-8 rounded-full ${c.dot} ${value === k ? 'ring-2 ring-offset-2 ring-slate-800' : ''}`} />))}</div>
}
/** A folder or file tile. With href it is a real link that opens in a new tab. */
export function Tile({ icon, name, meta, actions, onOpen, href }: { icon: React.ReactNode; name: string; meta: string; actions?: React.ReactNode; onOpen?: () => void; href?: string }) {
  if (href) return (
    <div className="card relative flex flex-col items-center text-center p-3 pt-5 hover:border-brand-500 hover:shadow-md transition" title={name}>
      <a href={href} target="_blank" rel="noopener noreferrer" className="flex w-full flex-col items-center">
        <span className="h-16 flex items-center justify-center">{icon}</span>
        <span className="mt-2 text-sm font-medium leading-snug line-clamp-2 break-words w-full" dir="auto">{name}</span>
        <span className="text-[11px] text-slate-500 mt-0.5">{meta}</span>
      </a>
      {actions && <div className="flex gap-0.5 mt-2">{actions}</div>}
    </div>
  )
  return (
    <div className="card group relative flex flex-col items-center text-center p-3 pt-5 cursor-pointer hover:border-brand-500 hover:shadow-md transition" onClick={onOpen} title={name}>
      <div className="h-16 flex items-center justify-center">{icon}</div>
      <div className="mt-2 text-sm font-medium leading-snug line-clamp-2 break-words w-full">{name}</div>
      <div className="text-[11px] text-slate-400 mt-0.5">{meta}</div>
      {actions && <div className="flex gap-0.5 mt-2" onClick={(e) => e.stopPropagation()}>{actions}</div>}
    </div>
  )
}
export function IconBtn({ title, onClick, danger, children }: { title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return <button title={title} onClick={onClick} className={`p-1.5 rounded-md text-slate-400 hover:bg-slate-100 ${danger ? 'hover:text-rose-600' : 'hover:text-slate-700'}`}>{children}</button>
}
function fileType(name: string) {
  const ext = (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '').toLowerCase()
  const t = (Icon: any, color: string, badge: string) => ({ Icon, color, badge, label: (ext || 'file').toUpperCase().slice(0, 4) })
  if (ext === 'pdf') return t(FileText, 'text-rose-500 fill-rose-50', 'bg-rose-500')
  if (['doc', 'docx', 'rtf', 'odt', 'txt'].includes(ext)) return t(FileText, 'text-blue-600 fill-blue-50', 'bg-blue-600')
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return t(FileSpreadsheet, 'text-emerald-600 fill-emerald-50', 'bg-emerald-600')
  if (['ppt', 'pptx', 'odp', 'key'].includes(ext)) return t(Presentation, 'text-orange-500 fill-orange-50', 'bg-orange-500')
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'svg'].includes(ext)) return t(FileImage, 'text-violet-500 fill-violet-50', 'bg-violet-500')
  if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) return t(FileVideo, 'text-pink-500 fill-pink-50', 'bg-pink-500')
  if (['mp3', 'wav', 'm4a', 'ogg'].includes(ext)) return t(FileAudio, 'text-cyan-600 fill-cyan-50', 'bg-cyan-600')
  if (['zip', 'rar', '7z'].includes(ext)) return t(FileArchive, 'text-yellow-600 fill-yellow-50', 'bg-yellow-600')
  return t(File, 'text-slate-500 fill-slate-50', 'bg-slate-500')
}
