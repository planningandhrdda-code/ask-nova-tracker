import { useRef, useState } from 'react'
import { ArrowLeft, Download, ExternalLink, FileText, Folder, FolderPlus, Pencil, Trash2, Upload } from 'lucide-react'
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
    const files = filesOf(f.id)
    if (!confirm(`Delete the folder "${f.name}"${files.length ? ` and its ${files.length} file${files.length > 1 ? 's' : ''}` : ''}?`)) return
    if (files.length) await supabase.storage.from(BUCKET).remove(files.map((x: any) => x.path))
    const { error } = await supabase.from('attachment_folders').delete().eq('id', f.id)
    if (error) setErr(error.message); else { setMsg('Folder deleted.'); setFolderId(null); reload() }
  }
  async function saveName(e: React.FormEvent) {
    e.preventDefault(); if (!naming?.name.trim()) return
    const q = naming.id ? supabase.from('attachment_folders').update({ name: naming.name.trim() }).eq('id', naming.id) : supabase.from('attachment_folders').insert({ name: naming.name.trim() })
    const { error } = await q
    if (error) setErr(error.message); else { setNaming(null); setMsg(naming.id ? 'Folder renamed.' : 'Folder created.'); reload() }
  }

  return (
    <>
      <PageHeader title="Student's attachments" subtitle={isManager ? `Files we send to students. Everyone on the team can open and download them. ${size(used)} used of 1 GB.` : 'Files we send to students. Open or download what you need.'}
        actions={isManager && !folder && <button className="btn-primary" onClick={() => setNaming({ name: '' })}><FolderPlus size={16} /> New folder</button>} />
      {msg && <Success>{msg}</Success>}
      <ErrorBox error={err} />

      {!folder ? (
        !data.folders.length ? <Card><Empty>No folders yet.</Empty></Card> : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
            {data.folders.map((f: any) => (
              <div key={f.id} className="card p-4 hover:border-brand-500 cursor-pointer transition" onClick={() => setFolderId(f.id)}>
                <div className="flex items-start justify-between gap-2">
                  <Folder size={36} className="text-amber-500 fill-amber-100" />
                  {isManager && <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                    <button className="p-1 text-slate-400 hover:text-slate-700" title="Rename" onClick={() => setNaming({ id: f.id, name: f.name })}><Pencil size={14} /></button>
                    <button className="p-1 text-slate-400 hover:text-rose-600" title="Delete" onClick={() => removeFolder(f)}><Trash2 size={14} /></button>
                  </div>}
                </div>
                <div className="font-semibold mt-2 break-words">{f.name}</div>
                <div className="text-xs text-slate-500">{filesOf(f.id).length} file{filesOf(f.id).length === 1 ? '' : 's'}</div>
              </div>
            ))}
          </div>
        )
      ) : (
        <Card title={<span className="flex items-center gap-2"><button className="text-slate-500 hover:text-slate-800" onClick={() => setFolderId(null)} title="Back"><ArrowLeft size={18} /></button><Folder size={18} className="text-amber-500" /> {folder.name}</span>}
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
                    {isManager && <button className="p-1.5 text-slate-400 hover:text-rose-600" title="Delete" onClick={() => removeFile(f)}><Trash2 size={16} /></button>}
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      <Modal open={!!naming} onClose={() => setNaming(null)} title={naming?.id ? 'Rename folder' : 'New folder'}>
        <form className="space-y-3" onSubmit={saveName}>
          <Field label="Folder name"><input className="input" autoFocus required value={naming?.name ?? ''} onChange={(e) => setNaming({ ...naming!, name: e.target.value })} placeholder="e.g. Revision sheets" /></Field>
          <button className="btn-primary w-full">{naming?.id ? 'Save' : 'Create folder'}</button>
        </form>
      </Modal>
    </>
  )
}
