import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, CalendarDays, ClipboardList, AlertTriangle, Users, BarChart3, ShieldCheck, BookOpen,
  Bell, LogOut, Menu, FileText, Inbox, Settings, Star, Clock, History, LifeBuoy, KeyRound, UserCog, Scale, Paperclip,
  CalendarCheck,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'

type Item = { to: string; label: string; icon: any }
const NAV: Record<string, Item[]> = {
  assistant: [
    { to: '/', label: 'Today', icon: LayoutDashboard },
    { to: '/my-schedule', label: 'My Schedule', icon: CalendarDays },
    { to: '/final-schedule', label: 'Final Schedule', icon: CalendarCheck },
    { to: '/my-reports', label: 'My Reports', icon: ClipboardList },
    { to: '/feedback', label: 'Feedback & Evaluations', icon: Star },
    { to: '/incidents', label: 'Report a Problem', icon: AlertTriangle },
    { to: '/attachments', label: "Student's attachments", icon: Paperclip },
    { to: '/help', label: 'Manager Help', icon: LifeBuoy },
    { to: '/account', label: 'My Account', icon: UserCog },
  ],
  supervisor: [
    { to: '/', label: 'My Shift', icon: Clock },
    { to: '/my-schedule', label: 'My Schedule', icon: CalendarDays },
    { to: '/team-schedule', label: 'Team Schedule', icon: Users },
    { to: '/final-schedule', label: 'Final Schedule', icon: CalendarCheck },
    { to: '/discussions', label: 'Lesson Discussions', icon: BookOpen },
    { to: '/evaluations', label: 'Monthly Evaluations', icon: Star },
    { to: '/incidents', label: 'Incidents', icon: AlertTriangle },
    { to: '/analytics', label: 'Productivity', icon: BarChart3 },
    { to: '/help', label: 'Manager Help', icon: LifeBuoy },
    { to: '/attachments', label: "Student's attachments", icon: Paperclip },
    { to: '/account', label: 'My Account', icon: UserCog },
  ],
  manager: [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/team-schedule', label: 'Team Schedule', icon: CalendarDays },
    { to: '/final-schedule', label: 'Final Schedule', icon: CalendarCheck },
    { to: '/supervisors', label: 'Supervision', icon: ShieldCheck },
    { to: '/analytics', label: 'Productivity', icon: BarChart3 },
    { to: '/incidents', label: 'Incidents', icon: AlertTriangle },
    { to: '/help-requests', label: 'Assistants Requests', icon: LifeBuoy },
    { to: '/requests', label: 'Schedule & Corrections', icon: Inbox },
    { to: '/lessons', label: 'Lessons & Discussions', icon: BookOpen },
    { to: '/attachments', label: "Student's attachments", icon: Paperclip },
    { to: '/evaluations', label: 'Monthly Evaluations', icon: Star },
    { to: '/ednuva', label: 'Ednuva Compare', icon: Scale },
    { to: '/monthly-report', label: 'Monthly Report', icon: FileText },
    { to: '/team', label: 'Team', icon: Users },
    { to: '/accounts', label: 'Assistants Accounts', icon: KeyRound },
    { to: '/audit', label: 'Audit Log', icon: History },
    { to: '/settings', label: 'Settings', icon: Settings },
    { to: '/account', label: 'My Account', icon: UserCog },
  ],
}

export default function Layout() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    if (!profile) return
    const load = () => supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null).eq('user_id', profile.id)
      .then(({ count }) => setUnread(count ?? 0))
    load()
    // Check every 2 minutes, but only while the app is open on screen; check right away when coming back to it.
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, 120000)
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [profile])

  const newVersion = useNewVersion()
  if (!profile) return null
  const items = NAV[profile.role]

  return (
    <div className="min-h-screen lg:flex">
      <aside className={`print:hidden fixed inset-y-0 left-0 z-40 w-64 flex flex-col bg-white border-r border-slate-200 transform transition lg:translate-x-0 lg:sticky lg:top-0 lg:h-screen lg:shrink-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex shrink-0 items-center gap-2 px-5 h-16 border-b border-slate-100">
          <img src={import.meta.env.BASE_URL + "favicon.svg"} className="h-8 w-8" />
          <div>
            <div className="font-bold text-slate-900 leading-tight">Ask Nova</div>
            <div className="text-xs text-slate-400">Team Tracker</div>
          </div>
        </div>
        <nav className="flex-1 min-h-0 p-3 space-y-0.5 overflow-y-auto">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/'} onClick={() => setOpen(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}>
              <i.icon size={18} /> {i.label}
            </NavLink>
          ))}
        </nav>
        <div className="shrink-0 p-3 border-t border-slate-100 bg-white">
          <div className="px-3 text-sm font-medium truncate">{profile.full_name}</div>
          <div className="px-3 text-xs text-slate-400 capitalize mb-2">{profile.role}</div>
          <button className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
            onClick={async () => { await supabase.auth.signOut(); nav('/login') }}>
            <LogOut size={18} /> Sign out
          </button>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="flex-1 min-w-0">
        {newVersion && (
          <div className="print:hidden bg-brand-600 text-white text-sm px-4 py-2 flex items-center justify-center gap-3">
            A new version of the app is available.
            <button className="rounded-md bg-white text-brand-700 font-semibold px-3 py-1" onClick={() => window.location.reload()}>Refresh now</button>
          </div>
        )}
        <header className="print:hidden sticky top-0 z-20 h-16 bg-white/80 backdrop-blur border-b border-slate-200 flex items-center justify-between px-4 lg:px-8">
          <button className="lg:hidden text-slate-600" onClick={() => setOpen(true)}><Menu /></button>
          <div className="text-sm text-slate-500 hidden sm:block">
            {new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' })} · Cairo time
          </div>
          <NavLink to="/notifications" className="relative text-slate-600 hover:text-brand-700">
            <Bell />
            {unread > 0 && <span className="absolute -top-1.5 -right-2 bg-rose-600 text-white text-[10px] font-bold rounded-full px-1.5">{unread}</span>}
          </NavLink>
        </header>
        <main className="p-4 lg:p-8 max-w-7xl"><Outlet /></main>
        {profile.role !== 'manager' && (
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
function useNewVersion() {
  const [stale, setStale] = useState(false)
  useEffect(() => {
    if (import.meta.env.DEV) return
    const check = () => fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json()).then((v) => { if (v.build && v.build !== __BUILD_ID__) setStale(true) }).catch(() => {})
    check()
    const t = setInterval(check, 3 * 60000)
    const onFocus = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onFocus)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onFocus) }
  }, [])
  return stale
}
