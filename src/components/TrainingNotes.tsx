import { useRef, useState } from 'react'
import { FileText, Trash2, Upload } from 'lucide-react'
import { supabase, type Profile } from '../lib/supabase'
import { ErrorBox } from '../lib/ui'
import { NOTES_BUCKET, NOTES_MAX_MB, notesCall, uploadNote, type Note } from '../lib/trainingNotes'

/** Trainee: "Upload your notes", next to "I watched it". */
export function UploadNotesButton({ itemId, userId, onDone, onError }: { itemId: string; userId: string; onDone: () => void; onError: (m: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  async function upload(list: FileList | null) {
    const files = Array.from(list ?? [])
    if (input.current) input.current.value = ''
    if (!files.length) return
    onError(null)
    const failed: string[] = []
    for (let i = 0; i < files.length; i++) {
      setBusy(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : 'Uploading…')
      try { await uploadNote(itemId, userId, files[i]) } catch (e: any) { failed.push(e.message) }
    }
    setBusy(null); onDone()
    if (failed.length) onError(failed.join(' '))
  }
  return (
    <>
      <input ref={input} type="file" multiple className="hidden" accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt" onChange={(e) => upload(e.target.files)} />
      <button type="button" title={`Photos, PDF or Office files, up to ${NOTES_MAX_MB} MB each`} disabled={!!busy} onClick={() => input.current?.click()}
        className="btn rounded-xl bg-fuchsia-50 text-fuchsia-700 ring-1 ring-fuchsia-200 hover:bg-fuchsia-100"><Upload size={15} /> {busy ?? 'Upload your notes'}</button>
    </>
  )
}

/** The uploaded files of a session. Trainees see their own; staff see everyone's, with the name. */
export function NotesList({ notes, people, me, canDelete, reload }: { notes: Note[]; people: Record<string, Profile>; me: Profile; canDelete: boolean; reload: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (!notes.length) return null
  const staff = me.role !== 'trainee'
  async function open(n: Note) {
    setErr(null)
    const tab = window.open('', '_blank') // opened before waiting, or iPhone blocks it
    const { data, error } = await supabase.storage.from(NOTES_BUCKET).createSignedUrl(n.storage_path, 600)
    if (error || !data) { tab?.close(); return setErr(error?.message ?? 'Could not open the file.') }
    if (tab) tab.location.href = data.signedUrl; else window.location.href = data.signedUrl
  }
  async function act(n: Note, action: 'send' | 'delete') {
    if (action === 'delete' && !confirm(`Delete “${n.file_name}”? It is removed from the app and from Google Drive.`)) return
    setBusy(n.id); setErr(null)
    try { const r = await notesCall({ action, id: n.id }); if (r.ok === false) setErr(r.error) } catch (e: any) { setErr(e.message) }
    setBusy(null); reload()
  }
  return (
    <div className="mt-3 rounded-xl bg-fuchsia-50/60 p-3">
      <div className="mb-2 text-xs font-semibold text-fuchsia-800">{staff ? 'Trainees’ notes' : 'Your notes'} ({notes.length})</div>
      <ul className="space-y-1.5">{notes.map((n) => (
        <li key={n.id} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-fuchsia-100">
          <FileText size={16} className="shrink-0 text-fuchsia-500" />
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => open(n)}>
            <span className="block truncate font-medium text-slate-700 hover:underline" dir="auto">{n.file_name}</span>
            {staff ? <span className="block truncate text-xs text-slate-500">{people[n.trainee_id]?.full_name ?? '—'}</span> : <span className="block text-xs font-medium text-emerald-700">✓ Uploaded</span>}
          </button>
          {staff && (n.drive_url ? <a href={n.drive_url} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-semibold text-emerald-700 underline">In Drive</a>
            : <button type="button" disabled={!!busy} title={n.drive_error ?? undefined} className="shrink-0 text-xs font-semibold text-amber-700 underline" onClick={() => act(n, 'send')}>{busy === n.id ? 'Sending…' : 'Send to Drive'}</button>)}
          {(canDelete || n.trainee_id === me.id) && <button type="button" aria-label={`Delete ${n.file_name}`} disabled={!!busy} className="shrink-0 p-1 text-slate-400 hover:text-rose-600" onClick={() => act(n, 'delete')}><Trash2 size={15} /></button>}
        </li>))}</ul>
      <ErrorBox error={err} />
    </div>
  )
}
