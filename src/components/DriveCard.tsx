import { useState } from 'react'
import { Check, Copy, HardDrive } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useLoad } from '../lib/hooks'
import { driveScript } from '../lib/driveScript'
import { notesCall } from '../lib/trainingNotes'
import { Badge, Card, ErrorBox, Field, Loading, Success } from '../lib/ui'

const folderIdOf = (v: string) => v.match(/folders\/([A-Za-z0-9_-]+)/)?.[1] ?? v.trim()

/** Settings: connect the trainees' notes to a Google Drive folder. */
export function DriveCard() {
  const { data, error, reload } = useLoad(async () => {
    const [c, n] = await Promise.all([
      supabase.from('drive_config').select('*').eq('id', 1).single(),
      supabase.from('training_notes').select('id', { count: 'exact', head: true }).is('drive_file_id', null),
    ])
    if (c.error) throw c.error
    return { cfg: c.data as any, waiting: n.count ?? 0 }
  })
  const [folder, setFolder] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (!data) return error ? <ErrorBox error={error} /> : <Loading />
  const { cfg, waiting } = data
  const connected = !!cfg.script_url && !!cfg.folder_id

  async function sendWaiting() {
    let total = 0
    for (;;) { // 10 files per call
      const r = await notesCall({ action: 'sync' })
      total += r.sent
      if (r.error) throw new Error(`${total} sent. ${r.error}`)
      if (r.sent < 10) return total
    }
  }
  async function run(fn: () => Promise<string>) {
    setBusy(true); setErr(null); setMsg(null)
    try { setMsg(await fn()) } catch (e: any) { setErr(e.message) } finally { setBusy(false); reload() }
  }
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const { error } = await supabase.from('drive_config').update({ folder_id: folderIdOf(folder ?? cfg.folder_id ?? '') || null, script_url: (url ?? cfg.script_url ?? '').trim() || null, updated_at: new Date().toISOString() }).eq('id', 1)
      if (error) throw new Error(error.message.includes('drive_config_script_url_check') ? 'This is not a web app link. It starts with https://script.google.com/macros/s/ and ends with /exec' : error.message)
      const t = await notesCall({ action: 'test' })
      if (!t.ok) throw new Error(t.error)
      const sent = await sendWaiting()
      return `Connected to “${t.folder}”.${sent ? ` ${sent} waiting file${sent > 1 ? 's' : ''} sent.` : ''}`
    })
  }

  return (
    <Card className="mt-6" title={<span className="flex items-center gap-2"><HardDrive size={18} className="text-brand-600" /> Training notes → Google Drive</span>}
      actions={connected ? <Badge tone="green">Link saved</Badge> : <Badge tone="amber">Not connected</Badge>}>
      <p className="text-sm text-slate-600">Notes that trainees upload are saved in your Drive folder, in a folder with each trainee's name. Until it is connected, they are kept in the app and sent later.</p>
      <details className="mt-4 rounded-xl bg-slate-50 p-4" open={!connected}>
        <summary className="cursor-pointer text-sm font-semibold text-slate-700">How to connect (once, about 5 minutes, on a computer)</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600">
          <li><button type="button" className="btn-secondary !py-1" onClick={async () => { await navigator.clipboard.writeText(driveScript(cfg.script_key)); setCopied(true); setTimeout(() => setCopied(false), 2000) }}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy the script'}</button></li>
          <li>Open <a className="text-brand-700 underline" href="https://script.google.com/create" target="_blank" rel="noreferrer">script.google.com</a> with the Google account that owns the folder, delete what is there, paste, and save.</li>
          <li>On top choose <b>allowDrive</b>, press <b>Run</b> and allow the permission.</li>
          <li>Press <b>Deploy → New deployment → Web app</b>. Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Press Deploy.</li>
          <li>Copy the <b>Web app URL</b>, paste it below and press Save.</li>
        </ol>
        <p className="mt-3 text-xs text-slate-500">The script has a secret key inside, so don't share it.</p>
      </details>
      <form className="mt-4 space-y-3" onSubmit={save}>
        <Field label="Drive folder link"><input className="input" required value={folder ?? cfg.folder_id ?? ''} onChange={(e) => setFolder(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" /></Field>
        <Field label="Web app URL"><input className="input" required value={url ?? cfg.script_url ?? ''} onChange={(e) => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" /></Field>
        <ErrorBox error={err} />{msg && <Success>{msg}</Success>}
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary" disabled={busy}>{busy ? 'Working…' : 'Save and test'}</button>
          {connected && waiting > 0 && <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => `${await sendWaiting()} sent to Drive.`)}>Send {waiting} waiting file{waiting > 1 ? 's' : ''}</button>}
        </div>
      </form>
    </Card>
  )
}
