import { Component, Suspense, useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, CalendarDays, ClipboardList, AlertTriangle, Users, BarChart3, ShieldCheck, BookOpen,
  Bell, LogOut, Menu, FileText, Inbox, Settings, Star, Clock, History, LifeBuoy, KeyRound, UserCog, Scale, Paperclip, GraduationCap,
  CalendarCheck, MessagesSquare, X,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { usePending } from '../lib/pending'
import { useShiftChatAlerts } from '../lib/shiftChat'
import { supabase } from '../lib/supabase'
import { PushBanner } from './PushCard'
import { Loading } from '../lib/ui'
import { turnPushOff } from '../lib/push'
import { hardRefresh } from '../lib/refresh'
import { useWorking } from '../lib/hooks'

type Tab = { to: string; label: string }
type Item = { to: string; label: string; icon: any; group?: Tab[] }
const NAV: Record<string, Item[]> = {
  assistant: [
    { to: '/', label: 'Today', icon: LayoutDashboard },
    { to: '/shift-chat', label: 'Shift chat', icon: MessagesSquare },
    { to: '/my-schedule', label: 'My Schedule', icon: CalendarDays },
    { to: '/final-schedule', label: 'Final Schedule', icon: CalendarCheck },
    { to: '/my-reports', label: 'My Reports', icon: ClipboardList },
    { to: '/feedback', label: 'Feedback & Evaluations', icon: Star },
    { to: '/incidents', label: 'Report a Problem', icon: AlertTriangle },
    { to: '/attachments', label: 'Attachments', icon: Paperclip },
    { to: '/help', label: 'Manager Help', icon: LifeBuoy },
    { to: '/account', label: 'My Account', icon: UserCog },
  ],
  supervisor: [
    { to: '/', label: 'My Shift', icon: Clock },
    { to: '/shift-chat', label: 'Shift chat', icon: MessagesSquare },
    { to: '/my-schedule', label: 'My Schedule', icon: CalendarDays },
    { to: '/team-schedule', label: 'Team Schedule', icon: Users },
    { to: '/discussions', label: 'Lesson Discussions', icon: BookOpen },
    { to: '/training', label: 'Training', icon: GraduationCap },
    { to: '/evaluations', label: 'Monthly Evaluations', icon: Star },
    { to: '/incidents', label: 'Incidents', icon: AlertTriangle },
    { to: '/analytics', label: 'Productivity', icon: BarChart3 },
    { to: '/help', label: 'Manager Help', icon: LifeBuoy },
    { to: '/attachments', label: 'Attachments', icon: Paperclip },
    { to: '/account', label: 'My Account', icon: UserCog },
  ],
  trainee: [
    { to: '/training', label: 'Training', icon: GraduationCap },
    { to: '/account', label: 'My Account', icon: UserCog },
  ],
  manager: [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/team-schedule', label: 'Team Schedule', icon: CalendarDays },
    { to: '/supervisors', label: 'Supervision', icon: ShieldCheck },
    { to: '/shift-chat', label: 'Shift chats', icon: MessagesSquare },
    { to: '/analytics', label: 'Productivity', icon: BarChart3 },
    { to: '/incidents', label: 'Incidents & Requests', icon: Inbox, group: [
      { to: '/incidents', label: 'Incidents' }, { to: '/requests', label: 'Schedule & Corrections' }, { to: '/help-requests', label: 'Assistants Requests' }] },
    { to: '/lessons', label: 'Lessons & Discussions', icon: BookOpen },
    { to: '/training', label: 'Training', icon: GraduationCap },
    { to: '/attachments', label: 'Attachments', icon: Paperclip },
    { to: '/monthly-report', label: 'Team Evaluation', icon: Star, group: [
      { to: '/monthly-report', label: 'Monthly Report' }, { to: '/evaluations', label: 'Monthly Evaluations' }, { to: '/ednuva', label: 'Ednuva Compare' }] },
    { to: '/team', label: 'Team', icon: Users },
    { to: '/accounts', label: 'Assistants Accounts', icon: KeyRound },
    { to: '/settings', label: 'Settings', icon: Settings, group: [{ to: '/settings', label: 'Settings' }, { to: '/send-notifications', label: 'Notifications' }, { to: '/slack', label: 'Slack' }, { to: '/audit', label: 'Audit Log' }] },
    { to: '/account', label: 'My Account', icon: UserCog },
  ],
}

export default function Layout() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    if (!profile) return
    const load = () => supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null).is('deleted_at', null).eq('user_id', profile.id)
      .then(({ count }) => setUnread(count ?? 0))
    load()
    window.addEventListener('notifications-changed', load)
    // Check every 2 minutes, but only while the app is open on screen; check right away when coming back to it.
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, 120000)
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); window.removeEventListener('notifications-changed', load); document.removeEventListener('visibilitychange', onVis) }
  }, [profile])

  const newVersion = useNewVersion()
  const working = useWorking()
  const [refreshing, setRefreshing] = useState(false)
  const pending = usePending(profile?.role === 'manager')
  const chat = useShiftChatAlerts(profile && profile.role !== 'trainee' ? { id: profile.id, role: profile.role } : null, loc.pathname === '/shift-chat')
  if (!profile) return null
  const items = NAV[profile.role]
  // Grouped pages (manager): one menu item, and tabs on top of the page.
  const inGroup = (i: Item) => !!i.group?.some((t) => loc.pathname === t.to)
  const group = items.find(inGroup)?.group

  return (
    <div className="min-h-screen lg:flex">
      <aside className={`print:hidden fixed inset-y-0 left-0 z-40 w-64 flex flex-col bg-white border-r border-slate-200 transform transition lg:translate-x-0 lg:sticky lg:top-0 lg:h-screen lg:shrink-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex shrink-0 items-center gap-2 px-5 h-16 border-b border-slate-100">
          <img src={import.meta.env.BASE_URL + "favicon.svg?v=2"} className="h-8 w-8" />
          <div>
            <div className="font-bold text-slate-900 leading-tight">Ask Nova</div>
            <div className="text-xs text-slate-400">Team Tracker</div>
          </div>
        </div>
        <nav className="flex-1 min-h-0 p-3 space-y-0.5 overflow-y-auto">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/'} onClick={() => setOpen(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${isActive || inGroup(i) ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}>
              <i.icon size={18} /> {i.label}
              {i.to === '/shift-chat' && chat.unread > 0 && <span className="ml-auto rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">{chat.unread}</span>}
              {i.to === '/incidents' && profile.role === 'manager' && pending.total > 0 && <span className="ml-auto rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">{pending.total}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="shrink-0 p-3 border-t border-slate-100 bg-white">
          <div className="px-3 text-sm font-medium truncate">{profile.full_name}</div>
          <div className="px-3 text-xs text-slate-400 capitalize mb-2">{profile.role}</div>
          <button className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
            onClick={async () => { await turnPushOff().catch(() => {}); await supabase.auth.signOut(); nav('/login') }}>
            <LogOut size={18} /> Sign out
          </button>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="flex-1 min-w-0">
        {newVersion && (
          <div className="print:hidden bg-brand-600 text-white text-sm px-4 py-2 flex items-center justify-center gap-3">
            A new version of the app is available.
            <button className="rounded-md bg-white text-brand-700 font-semibold px-3 py-1" disabled={refreshing} onClick={() => { setRefreshing(true); setTimeout(() => setRefreshing(false), 5000); hardRefresh(newVersion || undefined) }}>{refreshing ? 'Refreshing…' : 'Refresh now'}</button>
          </div>
        )}
        {loc.pathname !== '/account' && <PushBanner onOpen={() => nav('/account')} />}
        <header className="print:hidden sticky top-0 z-20 h-16 bg-white/80 backdrop-blur border-b border-slate-200 flex items-center justify-between px-4 lg:px-8">
          <button className="lg:hidden relative text-slate-600" onClick={() => setOpen(true)}><Menu />{chat.unread > 0 && <span className="absolute -top-1 -right-1.5 h-2.5 w-2.5 rounded-full bg-rose-600" />}</button>
          <div className="text-sm text-slate-500 hidden sm:block">
            {new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' })} · Cairo time
          </div>
          <NavLink to="/notifications" className="relative text-slate-600 hover:text-brand-700">
            <Bell />
            {unread > 0 && <span className="absolute -top-1.5 -right-2 bg-rose-600 text-white text-[10px] font-bold rounded-full px-1.5">{unread}</span>}
          </NavLink>
        </header>
        {chat.show && loc.pathname !== '/shift-chat' && (
          <div className="print:hidden sticky top-16 z-20 px-3 pt-2">
            <div className={`mx-auto flex max-w-xl items-center gap-3 rounded-xl px-4 py-3 shadow-lg ${chat.toast?.is_announcement ? 'bg-amber-400 text-slate-900' : 'bg-rose-600 text-white'}`}>
              <MessagesSquare size={20} className="shrink-0" />
              <button className="min-w-0 flex-1 text-left text-sm" onClick={() => { chat.dismiss(); nav('/shift-chat') }}>
                <div className="font-semibold">{chat.toast?.is_announcement ? '📢 New announcement' : `${chat.unread} new message${chat.unread > 1 ? 's' : ''} in your shift chat`}</div>
                {chat.toast && <div className="truncate opacity-80">{chat.toast.kind === 'photo' ? '📷 Photo' : chat.toast.kind === 'voice' ? '🎤 Voice note' : chat.toast.body}</div>}
              </button>
              <button className="rounded-md bg-white/20 px-3 py-1 text-xs font-semibold" onClick={() => { chat.dismiss(); nav('/shift-chat') }}>Open</button>
              <button onClick={chat.dismiss}><X size={16} /></button>
            </div>
          </div>
        )}
        {working && <div className="print:hidden pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-brand-100"><div className="h-full w-1/3 bg-brand-600 animate-[slide_1s_ease-in-out_infinite]" /></div>}
        <main className="p-4 lg:p-8 max-w-7xl" inert={working}>
          {group && <div className="print:hidden mb-5 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 w-fit max-w-full">
            {group.map((t) => { const n = ({ '/incidents': pending.incidents, '/requests': pending.schedule + pending.corrections, '/help-requests': pending.help } as Record<string, number>)[t.to] ?? 0
              return <NavLink key={t.to} to={t.to} className={({ isActive }) => `rounded-lg px-4 py-1.5 text-sm font-semibold transition ${isActive ? 'bg-white shadow text-brand-700' : 'text-slate-500 hover:text-slate-800'}`}>{t.label}{n > 0 && <span className="ml-1.5 rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">{n}</span>}</NavLink> })}
          </div>}
          <PageProblem key={loc.pathname}><Suspense fallback={<Loading />}><Outlet /></Suspense></PageProblem>
        </main>
        {profile.role !== 'manager' && profile.role !== 'trainee' && loc.pathname !== '/shift-chat' && (
          <NavLink to="/help" className="print:hidden fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full bg-brand-600 px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-brand-700">
            <LifeBuoy size={18} /> Manager help
          </NavLink>
        )}
      </div>
    </div>
  )
}

declare const __BUILD_ID__: string

// Tells people to refresh when a newer version has been published, so nobody keeps using an old copy from the browser cache.
// Checked every 3 minutes and whenever the app comes back to the screen (e.g. after switching apps).
function useNewVersion() {
  const [stale, setStale] = useState('')
  useEffect(() => {
    if (import.meta.env.DEV) return
    const check = () => fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json()).then((v) => { if (v.build && v.build !== __BUILD_ID__) setStale(String(v.build)) }).catch(() => {})
    check()
    const t = setInterval(check, 3 * 60000)
    const onFocus = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onFocus)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onFocus) }
  }, [])
  return stale
}

// A page that can't be opened (no connection, or its file is gone after a new version) shows a way out instead of a blank screen.
class PageProblem extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="py-10 text-center text-slate-500">
      <p>This page could not be opened. Check your internet connection and try again.</p>
      <button className="btn-primary mt-4" onClick={() => hardRefresh()}>Reload</button>
    </div>
  }
}
