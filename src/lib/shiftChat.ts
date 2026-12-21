import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { currentShift } from './time'

export type ChatMsg = {
  id: string; work_date: string; shift: string; supervisor_id: string; sender_id: string
  kind: 'text' | 'photo' | 'voice'; body: string | null; media_path: string | null
  is_announcement: boolean; reply_to: string | null; seen_by: string | null; seen_at: string | null; created_at: string
}

const READ_KEY = 'shift-chat-read'
export const markChatRead = () => { localStorage.setItem(READ_KEY, new Date().toISOString()); window.dispatchEvent(new Event('shift-chat-read')) }
const lastRead = () => localStorage.getItem(READ_KEY) ?? '1970-01-01T00:00:00Z'

/** Supervisor ids of the chats I can open on this shift (my own chat if I'm a supervisor; my supervisor(s) if I'm an assistant). */
export async function myRooms(workDate: string, shift: string): Promise<string[]> {
  const { data } = await supabase.rpc('my_shift_chats', { d: workDate, sh: shift })
  return ((data ?? []) as any[]).map((x) => (typeof x === 'string' ? x : x.my_shift_chats ?? Object.values(x)[0])) as string[]
}

/**
 * Unread count + a "new message" banner for the current shift's chats (assistants and supervisors).
 * Live through Supabase Realtime; quiet while the chat page is open.
 */
export function useShiftChatAlerts(me: { id: string; role: string } | null, onChatPage: boolean) {
  const [unread, setUnread] = useState(0)
  const [toast, setToast] = useState<ChatMsg | null>(null)
  const [hidden, setHidden] = useState(false)
  const rooms = useRef<string[]>([])
  const onPage = useRef(onChatPage)
  onPage.current = onChatPage

  // Follow the clock: when the morning ends and the night starts (app left open), switch to the new shift's chat.
  const shiftKey = () => { const c = currentShift(); return `${c.work_date}|${c.shift}` }
  const [key, setKey] = useState(shiftKey)
  useEffect(() => { const t = setInterval(() => setKey(shiftKey()), 60000); return () => clearInterval(t) }, [])

  useEffect(() => {
    if (!me || me.role === 'manager') return
    const cur = currentShift()
    let alive = true
    const count = async () => {
      if (!rooms.current.length) return setUnread(0)
      const { count } = await supabase.from('shift_chat_messages').select('id', { count: 'exact', head: true })
        .eq('work_date', cur.work_date).eq('shift', cur.shift).in('supervisor_id', rooms.current).neq('sender_id', me.id).gt('created_at', lastRead())
      if (alive) setUnread(count ?? 0)
    }
    myRooms(cur.work_date, cur.shift).then((r) => { rooms.current = r; count() })
    setUnread(0); setToast(null)
    const ch = supabase.channel('shift-chat-alerts-' + me.id + '-' + key)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'shift_chat_messages', filter: `work_date=eq.${cur.work_date}` }, (p) => {
        const m = p.new as ChatMsg
        if (m.shift !== cur.shift || m.sender_id === me.id || !rooms.current.includes(m.supervisor_id)) return
        if (onPage.current) return
        setUnread((n) => n + 1)
        setToast(m); setHidden(false)
      })
      .subscribe()
    const onRead = () => { setUnread(0); setToast(null) }
    // Backup in case the live connection drops: re-count every minute while the app is on screen.
    const poll = setInterval(() => { if (document.visibilityState === 'visible' && !onPage.current) count() }, 60000)
    window.addEventListener('shift-chat-read', onRead)
    // Rooms can change during the shift (a supervisor takes or hands over assistants).
    const t = setInterval(() => { if (document.visibilityState === 'visible') myRooms(cur.work_date, cur.shift).then((r) => { rooms.current = r; count() }) }, 5 * 60000)
    return () => { alive = false; supabase.removeChannel(ch); window.removeEventListener('shift-chat-read', onRead); clearInterval(t); clearInterval(poll) }
  }, [me?.id, me?.role, key])

  return { unread, toast, show: unread > 0 && !hidden, dismiss: () => setHidden(true) }
}

/** Shrink a photo before upload (max 1600px, JPEG). */
export async function compressImage(file: File): Promise<Blob> {
  try {
    const img = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise((res) => c.toBlob((b) => res(b ?? file), 'image/jpeg', 0.75))
  } catch { return file }
}
