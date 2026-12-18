import { useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, Download, ExternalLink, FileText, Folder, FolderPlus, Pencil, Trash2, Upload } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Success } from '../../lib/ui'
import { fmtDate } from '../../lib/time'

const MAX_MB = 50 // Supabase free plan: 50 MB per file, 1 GB in total
const BUCKET = 'student-files'
const size = (b?: number | null) => (b == null ? '—' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`)

/** Student's attachments: folders of files that go out to students. Everyone views; the manager manages. */
export default function Attachments() {
  const { profile } = useAuth()
  const isManager = profile!.role === 'manager'
  const [folderId, setFolderId] = useState<string | null>(null)
  const [naming, setNaming] = useState<{ id?: string; name: string } | null>(null)
  const [renaming, setRenaming] = useState<{ f: any; name: string } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const { data, loading, reload } = useLoad(async () => {
    const [f, s] = await Promise.all([
      supabase.from('attachment_folders').select('*').order('created_at'),
      supabase.from('student_files').select('*').order('created_at', { ascending: false }),
    ])
    return { folders: f.data ?? [], files: s.data ?? [] }
  })
  if (loading || !data) return <Loading />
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
    let done = 0
    for (const f of files) {
      setBusy(`Uploading ${done + 1} of ${files.length}: ${f.name}`)
      const path = `${folder.id}/${Date.now()}-${f.name.replace(/[^\w.\-]+/g, '_')}`
      const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined })
      if (up.error) { setBusy(null); return setErr(`${f.name}: ${up.error.message}`) }
      const ins = await supabase.from('student_files').insert({ folder_id: folder.id, name: f.name, path, size: f.size, mime: f.type || null })
      if (ins.error) { setBusy(null); return setErr(ins.error.message) }
      done++
    }
    setBusy(null); setMsg(`${done} file${done > 1 ? 's' : ''} uploaded.`); if (fileInput.current) fileInput.current.value = ''; reload()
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
    const q = naming.id ? supabase.from('attachment_folders').update({ name: naming.name.trim() }).eq('id', naming.id) : supabase.from('attachment_folders').insert({ name: naming.name.trim(), parent_id: folderId })
    const { error } = await q
    if (error) setErr(error.message); else { setNaming(null); setMsg(naming.id ? 'Folder renamed.' : 'Folder created.'); reload() }
  }

  return (
    <>
      <PageHeader title="Student's attachments" subtitle={isManager ? `Files we send to students. Everyone on the team can open and download them. ${size(used)} used of 1 GB.` : 'Files we send to students. Open or download what you need.'}
        actions={isManager && <button className="btn-primary" onClick={() => setNaming({ name: '' })}><FolderPlus size={16} /> {folder ? `New folder in ${folder.name}` : 'New folder'}</button>} />
      {msg && <Success>{msg}</Success>}
      <ErrorBox error={err} />

      {folder && <div className="flex flex-wrap items-center gap-1 text-sm mb-3">
        <button className="text-slate-500 hover:text-slate-800 mr-1" onClick={() => setFolderId(folder.parent_id ?? null)} title="Back"><ArrowLeft size={18} /></button>
        <button className="text-brand-700 hover:underline" onClick={() => setFolderId(null)}>All folders</button>
        {trail.map((f: any) => <span key={f.id} className="flex items-center gap-1"><ChevronRight size={14} className="text-slate-400" />
          {f.id === folder.id ? <b>{f.name}</b> : <button className="text-brand-700 hover:underline" onClick={() => setFolderId(f.id)}>{f.name}</button>}</span>)}
      </div>}

      {!folder && !subfolders.length && <Card><Empty>No folders yet.</Empty></Card>}
      {subfolders.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 mb-6">
          {subfolders.map((f: any) => { const nf = childrenOf(f.id).length, nfi = filesOf(f.id).length; return (
            <div key={f.id} className="card p-4 hover:border-brand-500 cursor-pointer transition" onClick={() => setFolderId(f.id)}>
              <div className="flex items-start justify-between gap-2">
                <Folder size={36} className="text-amber-500 fill-amber-100" />
                {isManager && <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                  <button className="p-1 text-slate-400 hover:text-slate-700" title="Rename" onClick={() => setNaming({ id: f.id, name: f.name })}><Pencil size={14} /></button>
                  <button className="p-1 text-slate-400 hover:text-rose-600" title="Delete" onClick={() => removeFolder(f)}><Trash2 size={14} /></button>
                </div>}
              </div>
              <div className="font-semibold mt-2 break-words">{f.name}</div>
              <div className="text-xs text-slate-500">{nf ? `${nf} folder${nf === 1 ? '' : 's'} · ` : ''}{nfi} file{nfi === 1 ? '' : 's'}</div>
            </div>
          ) })}
        </div>
      )}

      {folder && (
        <Card title={<span className="flex items-center gap-2"><Folder size={18} className="text-amber-500" /> Files in {folder.name}</span>}
          actions={isManager && <>
            <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
            <button className="btn-primary !py-1" disabled={!!busy} onClick={() => fileInput.current?.click()}><Upload size={15} /> Upload files</button>
          </>}>
          {busy && <p className="text-sm text-brand-700 mb-3">{busy}…</p>}
          {!filesOf(folder.id).length ? <Empty>No files in this folder yet.{isManager && ' Press "Upload files" to add PDFs, images or any other file.'}</Empty> : (
            <div className="overflow-x-auto -m-5"><table className="tbl">
              <thead><tr><th>File</th><th className="hidden sm:table-cell">Size</th><th className="hidden sm:table-cell">Added</th><th /></tr></thead>
              <tbody>{filesOf(folder.id).map((f: any) => (
                <tr key={f.id}>
                  <td><button className="flex items-center gap-2 text-left font-medium hover:text-brand-700" onClick={() => open(f, false)}><FileText size={16} className="text-slate-400 shrink-0" /><span className="break-words min-w-0">{f.name}<span className="block sm:hidden text-xs font-normal text-slate-400">{size(f.size)} · {fmtDate(f.created_at.slice(0, 10))}</span></span></button></td>
                  <td className="whitespace-nowrap text-slate-500 hidden sm:table-cell">{size(f.size)}</td>
                  <td className="whitespace-nowrap text-slate-500 hidden sm:table-cell">{fmtDate(f.created_at.slice(0, 10))}</td>
                  <td className="whitespace-nowrap text-right">
                    <button className="p-1.5 text-slate-500 hover:text-brand-700" title="Open" onClick={() => open(f, false)}><ExternalLink size={16} /></button>
                    <button className="p-1.5 text-slate-500 hover:text-brand-700" title="Download" onClick={() => open(f, true)}><Download size={16} /></button>
                    {isManager && <button className="p-1.5 text-slate-400 hover:text-slate-700" title="Rename" onClick={() => setRenaming({ f, name: f.name })}><Pencil size={16} /></button>}
                    {isManager && <button className="p-1.5 text-slate-400 hover:text-rose-600" title="Delete" onClick={() => removeFile(f)}><Trash2 size={16} /></button>}
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      <Modal open={!!renaming} onClose={() => setRenaming(null)} title="Rename file">
        <form className="space-y-3" onSubmit={renameFile}>
          <Field label="File name"><input className="input" autoFocus required value={renaming?.name ?? ''} onChange={(e) => setRenaming({ ...renaming!, name: e.target.value })} /></Field>
          <p className="text-xs text-slate-500">The file type (like .pdf) is kept automatically.</p>
          <button className="btn-primary w-full">Save</button>
        </form>
      </Modal>
      <Modal open={!!naming} onClose={() => setNaming(null)} title={naming?.id ? 'Rename folder' : folder ? `New folder in ${folder.name}` : 'New folder'}>
        <form className="space-y-3" onSubmit={saveName}>
          <Field label="Folder name"><input className="input" autoFocus required value={naming?.name ?? ''} onChange={(e) => setNaming({ ...naming!, name: e.target.value })} placeholder="e.g. Revision sheets" /></Field>
          <button className="btn-primary w-full">{naming?.id ? 'Save' : 'Create folder'}</button>
        </form>
      </Modal>
    </>
  )
}
