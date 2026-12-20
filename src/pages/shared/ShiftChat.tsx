import { useEffect, useMemo, useRef, useState } from 'react'
import { Eye, Image as ImageIcon, Megaphone, Mic, Pin, Reply, Send, Square, Trash2, X } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { byId, useTeam } from '../../lib/hooks'
import { Empty, ErrorBox, Loading, PageHeader, shiftBadge } from '../../lib/ui'
import { currentShift, fmtDate, fmtDateTime, fmtTime } from '../../lib/time'
import { type ChatMsg, compressImage, markChatRead, myRooms } from '../../lib/shiftChat'

/** Shift chat: each supervisor has one chat per shift with the assistants they cover. Starts fresh every shift; announcements stay. */
export default function ShiftChat() {
  const { profile } = useAuth()
  const me = profile!
  const isMgr = me.role === 'manager'
  const team = useTeam()
  const people = byId(team.data)
  const cur = currentShift()
  const room = { work_date: cur.work_date, shift: cur.shift as string }
  const [rooms, setRooms] = useState<string[] | null>(null)
  const [sup, setSup] = useState<string | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})

  useEffect(() => {
    setRooms(null)
    myRooms(room.work_date, room.shift).then(async (r) => {
      // The manager sees every supervisor's chat of that shift; others only their own.
      let list = r
      if (isMgr) {
        const { data } = await supabase.from('shift_chat_messages').select('supervisor_id').eq('work_date', room.work_date).eq('shift', room.shift as any).limit(5000)
        const c: Record<string, number> = {}
        for (const m of data ?? []) c[m.supervisor_id] = (c[m.supervisor_id] ?? 0) + 1
        setCounts(c)
        list = [...new Set([...r, ...Object.keys(c)])]
      }
      setRooms(list)
      setSup((s) => (s && list.includes(s) ? s : me.role === 'supervisor' && list.includes(me.id) ? me.id : list[0] ?? null))
    })
  }, [room.work_date, room.shift])

  useEffect(() => { markChatRead() }, [])

  if (team.loading || !rooms) return <Loading />
  return (
    <>
      <PageHeader title={isMgr ? 'Shift chats' : 'Shift chat'}
        subtitle={<>{shiftBadge(room.shift)} {fmtDate(room.work_date)} · {isMgr ? "Each supervisor's chat with the assistants they cover. " : ''}Cleared when the shift ends; only announcements stay.</>}
      />
      {!rooms.length ? <div className="card p-6"><Empty>{isMgr ? 'No supervisor on this shift.' : me.role === 'supervisor' ? "You're not on this shift." : 'No supervisor is on your shift right now, or you are not on this shift.'}</Empty></div> : <>
        {rooms.length > 1 && <div className="mb-3 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 w-fit max-w-full">
          {rooms.map((r) => <button key={r} onClick={() => setSup(r)} className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${sup === r ? 'bg-white shadow text-brand-700' : 'text-slate-500'}`}>
            {people[r]?.full_name ?? 'Supervisor'}{isMgr && counts[r] ? <span className="ml-1.5 text-xs text-slate-400">{counts[r]}</span> : null}</button>)}
        </div>}
        {sup && <Room key={`${room.work_date}|${room.shift}|${sup}`} workDate={room.work_date} shift={room.shift} sup={sup} me={me} people={people} />}
      </>}
    </>
  )
}

function Room({ workDate, shift, sup, me, people }: { workDate: string; shift: string; sup: string; me: any; people: Record<string, any> }) {
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null)
  const [pinned, setPinned] = useState<ChatMsg[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [err, setErr] = useState<string | null>(null)
  const [showPins, setShowPins] = useState(() => window.innerWidth >= 640)
  const [replyTo, setReplyTo] = useState<ChatMsg | null>(null)
  const [reads, setReads] = useState<{ user_id: string; read_at: string }[]>([])
  const [seenOpen, setSeenOpen] = useState<string | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const isOwner = me.id === sup
  // Read receipt: everyone except the manager marks the chat as read while it's open.
  const markRead = () => {
    if (me.role === 'manager' || document.visibilityState !== 'visible') return
    supabase.from('shift_chat_reads').upsert({ work_date: workDate, shift, supervisor_id: sup, user_id: me.id, read_at: new Date().toISOString() }).then(() => {})
  }

  const sign = async (list: ChatMsg[]) => {
    const paths = list.filter((m) => m.media_path && !urls[m.media_path]).map((m) => m.media_path!)
    if (!paths.length) return
    const { data } = await supabase.storage.from('shift-chat').createSignedUrls(paths, 3600)
    setUrls((u) => ({ ...u, ...Object.fromEntries((data ?? []).filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl])) }))
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      const [m, p] = await Promise.all([
        supabase.from('shift_chat_messages').select('*').eq('work_date', workDate).eq('shift', shift as any).eq('supervisor_id', sup).order('created_at').limit(1000),
        // Announcements this supervisor made on earlier shifts stay pinned on top.
        supabase.from('shift_chat_messages').select('*').eq('supervisor_id', sup).eq('is_announcement', true).or(`work_date.neq.${workDate},shift.neq.${shift}`).order('created_at', { ascending: false }).limit(20),
      ])
      if (!alive) return
      if (m.error) setErr(m.error.message)
      setMsgs((m.data ?? []) as ChatMsg[]); setPinned((p.data ?? []) as ChatMsg[])
      sign([...(m.data ?? []), ...(p.data ?? [])] as ChatMsg[])
      const r = await supabase.from('shift_chat_reads').select('user_id, read_at').eq('work_date', workDate).eq('shift', shift as any).eq('supervisor_id', sup)
      if (alive) setReads(r.data ?? [])
      markRead()
    })()
    const onVis = () => markRead()
    document.addEventListener('visibilitychange', onVis)
    const ch = supabase.channel(`shift-chat-${workDate}-${shift}-${sup}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_chat_messages', filter: `supervisor_id=eq.${sup}` }, (p) => {
        if (p.eventType === 'DELETE') { const id = (p.old as any).id; setMsgs((l) => l?.filter((x) => x.id !== id) ?? l); setPinned((l) => l.filter((x) => x.id !== id)); return }
        const m = p.new as ChatMsg
        if (m.work_date !== workDate || m.shift !== shift) return
        setMsgs((l) => { if (!l) return l; const i = l.findIndex((x) => x.id === m.id); if (i >= 0) { const c = [...l]; c[i] = m; return c } return [...l, m] })
        sign([m]); markChatRead(); if (p.eventType === 'INSERT') markRead()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_chat_reads', filter: `supervisor_id=eq.${sup}` }, (p) => {
        const r = p.new as any
        if (!r?.user_id || r.work_date !== workDate || r.shift !== shift) return
        setReads((l) => [...l.filter((x) => x.user_id !== r.user_id), { user_id: r.user_id, read_at: r.read_at }])
      })
      .subscribe()
    return () => { alive = false; supabase.removeChannel(ch); document.removeEventListener('visibilitychange', onVis) }
  }, [workDate, shift, sup])

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [msgs?.length])
  const byMsg = useMemo(() => Object.fromEntries((msgs ?? []).map((m) => [m.id, m])), [msgs])

  async function send(v: { kind: ChatMsg['kind']; body?: string | null; file?: Blob; ext?: string; announcement: boolean }) {
    setErr(null)
    let media_path: string | null = null
    if (v.file) {
      media_path = `${workDate}-${shift}/${sup}/${crypto.randomUUID()}.${v.ext}`
      const { error } = await supabase.storage.from('shift-chat').upload(media_path, v.file, { contentType: v.file.type || undefined })
      if (error) { setErr(error.message); return false }
    }
    const { data, error } = await supabase.from('shift_chat_messages').insert({
      work_date: workDate, shift, supervisor_id: sup, kind: v.kind, body: v.body || null, media_path, is_announcement: v.announcement, reply_to: replyTo?.id ?? null,
    }).select().single()
    if (error) { setErr(error.message); return false }
    setReplyTo(null)
    setMsgs((l) => (l && !l.some((x) => x.id === data.id) ? [...l, data as ChatMsg] : l))
    sign([data as ChatMsg])
    return true
  }
  async function remove(m: ChatMsg) {
    if (!confirm(m.is_announcement ? 'Delete this announcement? It will also disappear from later chats.' : 'Delete this message?')) return
    const { error } = await supabase.from('shift_chat_messages').delete().eq('id', m.id)
    if (error) return setErr(error.message)
    if (m.media_path) await supabase.storage.from('shift-chat').remove([m.media_path])
    setMsgs((l) => l?.filter((x) => x.id !== m.id) ?? l); setPinned((l) => l.filter((x) => x.id !== m.id))
  }

  const supName = people[sup]?.full_name ?? 'Supervisor'
  const members = new Set((msgs ?? []).map((m) => m.sender_id))
  return (
    <div className="card flex flex-col overflow-hidden" style={{ height: 'calc(100dvh - 13rem)', minHeight: 420 }}>
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0"><div className="font-semibold truncate">{supName}'s chat</div>
          <div className="text-xs text-slate-400">{isOwner ? 'You and the assistants you cover on this shift' : `Supervisor + assistants on this shift${members.size ? ` · ${members.size} in the chat so far` : ''}`}</div></div>
      </div>

      {pinned.length > 0 && <div className="border-b border-amber-100 bg-amber-50/60 px-4 py-2">
        <button className="flex w-full items-center gap-2 text-xs font-semibold text-amber-800" onClick={() => setShowPins(!showPins)}>
          <Pin size={13} /> {pinned.length} announcement{pinned.length > 1 ? 's' : ''} from {supName.split(' ')[0]} <span className="ml-auto font-normal">{showPins ? 'Hide' : 'Show'}</span></button>
        {showPins && <div className="mt-2 max-h-32 sm:max-h-40 space-y-2 overflow-y-auto">{pinned.map((m) => (
          <div key={m.id} className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm">
            <div className="flex items-center justify-between gap-2 text-[11px] text-amber-700"><span>{fmtDateTime(m.created_at)}</span>{(m.sender_id === me.id || me.role === 'manager') && <button onClick={() => remove(m)} className="hover:text-rose-600"><Trash2 size={13} /></button>}</div>
            <Body m={m} url={m.media_path ? urls[m.media_path] : undefined} />
          </div>))}</div>}
      </div>}

      <div className="flex-1 overflow-y-auto bg-slate-50 px-3 py-4 space-y-3">
        {!msgs ? <Loading /> : !msgs.length ? <Empty>No messages yet on this shift. Say hi 👋</Empty> : msgs.map((m) => {
          const mine = m.sender_id === me.id
          const fromSup = m.sender_id === sup
          const q = m.reply_to ? byMsg[m.reply_to] : null
          // Seen = opened the chat after this message, or wrote something after it (covers people on an older app version).
          const seenMap = new Map<string, string>()
          for (const r of reads) if (r.user_id !== m.sender_id && new Date(r.read_at) >= new Date(m.created_at)) seenMap.set(r.user_id, r.read_at)
          for (const x of msgs) if (x.sender_id !== m.sender_id && x.created_at > m.created_at && !seenMap.has(x.sender_id)) seenMap.set(x.sender_id, x.created_at)
          const seenBy = [...seenMap].map(([user_id, read_at]) => ({ user_id, read_at }))
          const actions = <><div className={`mt-1 flex flex-wrap items-center gap-3 text-[11px] ${mine ? 'justify-end' : ''}`}>
            <button className={`flex items-center gap-0.5 ${seenBy.length ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`} onClick={() => setSeenOpen(seenOpen === m.id ? null : m.id)}><Eye size={12} /> {seenBy.length}</button>
            <button className="text-slate-500 hover:text-brand-700 flex items-center gap-0.5" onClick={() => setReplyTo(m)}><Reply size={12} /> Reply</button>
            {(mine || me.role === 'manager') && <button className="text-slate-400 hover:text-rose-600" onClick={() => remove(m)}><Trash2 size={12} /></button>}
          </div>
          {seenOpen === m.id && <div className={`mt-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm ${mine ? 'ml-auto' : ''} w-fit max-w-full`}>
            <div className="mb-1 font-semibold text-slate-600">Seen by {seenBy.length}</div>
            {!seenBy.length ? <div className="text-slate-400">Nobody yet</div> : seenBy.map((r) => <div key={r.user_id} className="flex justify-between gap-4"><span>{people[r.user_id]?.full_name ?? '—'}</span><span className="text-slate-400">{fmtTime(r.read_at)}</span></div>)}
          </div>}</>
          if (m.is_announcement) return <div key={m.id} className="rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-700"><Megaphone size={15} /> Announcement <span className="ml-auto font-normal normal-case text-amber-600">{people[m.sender_id]?.full_name} · {fmtTime(m.created_at)}</span></div>
            <div className="mt-1.5 text-[15px] text-slate-900"><Body m={m} url={m.media_path ? urls[m.media_path] : undefined} /></div>{actions}
          </div>
          return <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
            <div className="max-w-[85%] sm:max-w-[70%]">
              {!mine && <div className="mb-0.5 px-1 text-[11px] font-semibold text-slate-500">{people[m.sender_id]?.full_name ?? '—'}{fromSup && <span className="ml-1 text-brand-700">· Supervisor</span>}</div>}
              <div className={`rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? 'bg-brand-600 text-white rounded-br-sm' : fromSup ? 'bg-brand-50 border border-brand-200 rounded-bl-sm' : 'bg-white border border-slate-200 rounded-bl-sm'}`}>
                {q && <div className={`mb-1.5 rounded-lg border-l-4 px-2 py-1 text-xs ${mine ? 'border-white/60 bg-white/15' : 'border-brand-300 bg-slate-50'}`}>
                  <b>{people[q.sender_id]?.full_name?.split(' ')[0]}</b>: {q.kind === 'text' ? (q.body ?? '').slice(0, 90) : q.kind === 'photo' ? '📷 Photo' : '🎤 Voice note'}</div>}
                <Body m={m} url={m.media_path ? urls[m.media_path] : undefined} />
                <div className={`mt-0.5 text-right text-[10px] ${mine ? 'text-white/70' : 'text-slate-400'}`}>{fmtTime(m.created_at)}</div>
              </div>
              {actions}
            </div>
          </div>
        })}
        <div ref={bottom} />
      </div>

      <ErrorBox error={err} />
      <Composer canAnnounce={isOwner || me.role === 'manager'} replyTo={replyTo} replyName={replyTo ? people[replyTo.sender_id]?.full_name : ''} onCancelReply={() => setReplyTo(null)} onSend={send} />
    </div>
  )
}

function Body({ m, url }: { m: ChatMsg; url?: string }) {
  if (m.kind === 'photo') return <>{url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} className="max-h-72 rounded-lg" /></a> : <span className="text-xs opacity-70">Loading photo…</span>}{m.body && <div className="mt-1 whitespace-pre-wrap">{m.body}</div>}</>
  if (m.kind === 'voice') return <>{url ? <audio controls src={url} className="h-10 max-w-[240px]" /> : <span className="text-xs opacity-70">Loading voice note…</span>}{m.body && <div className="mt-1 whitespace-pre-wrap">{m.body}</div>}</>
  return <div className="whitespace-pre-wrap break-words">{m.body}</div>
}

function Composer({ canAnnounce, replyTo, replyName, onCancelReply, onSend }: {
  canAnnounce: boolean; replyTo: ChatMsg | null; replyName?: string; onCancelReply: () => void
  onSend: (v: { kind: ChatMsg['kind']; body?: string | null; file?: Blob; ext?: string; announcement: boolean }) => Promise<boolean>
}) {
  const [text, setText] = useState('')
  const [ann, setAnn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rec, setRec] = useState<{ r: MediaRecorder; started: number } | null>(null)
  const [secs, setSecs] = useState(0)
  const chunks = useRef<Blob[]>([])
  const cancelRec = useRef(false)
  const fileIn = useRef<HTMLInputElement>(null)

  useEffect(() => { if (!rec) return; const t = setInterval(() => setSecs(Math.round((Date.now() - rec.started) / 1000)), 500); return () => clearInterval(t) }, [rec])

  const go = async (v: Parameters<typeof onSend>[0]) => { setBusy(true); const ok = await onSend(v); setBusy(false); if (ok) { setText(''); setAnn(false) } }
  async function startRec() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      // mp4 plays everywhere (iPhone too); fall back to webm where mp4 recording isn't supported.
      const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => (window as any).MediaRecorder?.isTypeSupported?.(t))
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
      chunks.current = []; cancelRec.current = false
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data) }
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        setRec(null)
        if (cancelRec.current || !chunks.current.length) return
        const mime = r.mimeType || type || 'audio/webm'
        const blob = new Blob(chunks.current, { type: mime })
        go({ kind: 'voice', body: text.trim() || null, file: blob, ext: mime.includes('mp4') ? 'm4a' : 'webm', announcement: ann })
      }
      r.start(); setSecs(0); setRec({ r, started: Date.now() })
    } catch { alert('Could not use the microphone. Allow microphone access for this site and try again.') }
  }

  return (
    <div className={`border-t px-3 py-2 ${ann ? 'border-amber-200 bg-amber-50' : 'border-slate-100 bg-white'}`}>
      {replyTo && <div className="mb-2 flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 text-xs"><Reply size={12} /> Replying to <b>{replyName}</b>: <span className="truncate text-slate-500">{replyTo.kind === 'text' ? replyTo.body : replyTo.kind === 'photo' ? 'Photo' : 'Voice note'}</span><button className="ml-auto" onClick={onCancelReply}><X size={14} /></button></div>}
      {ann && <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-amber-700"><Megaphone size={13} /> Sending as an announcement: it stays on top of your chats on later shifts.</div>}
      {rec ? <div className="flex items-center gap-3 py-1">
        <span className="flex items-center gap-2 text-sm font-semibold text-rose-600"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-600" /> Recording {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
        <button className="btn-secondary !py-1.5 ml-auto" onClick={() => { cancelRec.current = true; rec.r.stop() }}>Cancel</button>
        <button className="btn-primary !py-1.5" onClick={() => rec.r.stop()}><Square size={14} /> Stop & send</button>
      </div> : <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) go({ kind: 'text', body: text.trim(), announcement: ann }) }}>
        {canAnnounce && <button type="button" title="Announcement" onClick={() => setAnn(!ann)} className={`shrink-0 rounded-lg p-2 ${ann ? 'bg-amber-400 text-white' : 'text-slate-500 hover:bg-slate-100'}`}><Megaphone size={20} /></button>}
        <button type="button" title="Photo" disabled={busy} onClick={() => fileIn.current?.click()} className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-slate-100"><ImageIcon size={20} /></button>
        <input ref={fileIn} type="file" accept="image/*" className="hidden" onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = ''
          if (f) go({ kind: 'photo', body: text.trim() || null, file: await compressImage(f), ext: 'jpg', announcement: ann })
        }} />
        <textarea rows={1} className="input min-h-[42px] max-h-32 flex-1 resize-none" placeholder={ann ? 'Write an announcement…' : 'Write a message…'} value={text}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit() } }} />
        {text.trim() ? <button className="btn-primary shrink-0 !px-3" disabled={busy}><Send size={18} /></button>
          : <button type="button" title="Voice note" disabled={busy} onClick={startRec} className="shrink-0 rounded-lg bg-brand-600 p-2.5 text-white hover:bg-brand-700"><Mic size={18} /></button>}
      </form>}
      {busy && <div className="mt-1 text-xs text-slate-400">Sending…</div>}
    </div>
  )
}

