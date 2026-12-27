import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, lastRole, useAuth } from './lib/auth'
import Layout from './components/Layout'
import { hardRefresh } from './lib/refresh'
import { lazyPage } from './lib/lazy'
import Login from './pages/Login'
import LinkLogin from './pages/LinkLogin'

const Notifications = lazyPage(() => import('./pages/shared/Notifications'))
const Incidents = lazyPage(() => import('./pages/shared/Incidents'))
const TeamSchedule = lazyPage(() => import('./pages/shared/TeamSchedule'))
const FinalSchedule = lazyPage(() => import('./pages/shared/FinalSchedule'))
const ShiftChat = lazyPage(() => import('./pages/shared/ShiftChat'))
const Analytics = lazyPage(() => import('./pages/shared/Analytics'))
const Lessons = lazyPage(() => import('./pages/shared/Lessons'))
const Evaluations = lazyPage(() => import('./pages/shared/Evaluations'))
const AssistantToday = lazyPage(() => import('./pages/assistant/Today'))
const MySchedule = lazyPage(() => import('./pages/assistant/MySchedule'))
const MyReports = lazyPage(() => import('./pages/assistant/MyReports'))
const Feedback = lazyPage(() => import('./pages/assistant/Feedback'))
const SupervisorShift = lazyPage(() => import('./pages/supervisor/Shift'))
const Attachments = lazyPage(() => import('./pages/shared/Attachments'))
const ManagerDashboard = lazyPage(() => import('./pages/manager/Dashboard'))
const Supervisors = lazyPage(() => import('./pages/manager/Supervisors'))
const Team = lazyPage(() => import('./pages/manager/Team'))
const Requests = lazyPage(() => import('./pages/manager/Requests'))
const MonthlyReport = lazyPage(() => import('./pages/manager/MonthlyReport'))
const Audit = lazyPage(() => import('./pages/manager/Audit'))
const Settings = lazyPage(() => import('./pages/manager/Settings'))
const Slack = lazyPage(() => import('./pages/manager/Slack'))
const SendNotifications = lazyPage(() => import('./pages/manager/SendNotifications'))
const Account = lazyPage(() => import('./pages/shared/Account'))
const Help = lazyPage(() => import('./pages/shared/Help'))
const Accounts = lazyPage(() => import('./pages/manager/Accounts'))
const HelpRequests = lazyPage(() => import('./pages/manager/HelpRequests'))
const EdnuvaCompare = lazyPage(() => import('./pages/manager/EdnuvaCompare'))
const Training = lazyPage(() => import('./pages/shared/Training'))

// The home page of the last person who used this device starts downloading straight away.
const HOME: Record<string, { preload: () => void }> = { manager: ManagerDashboard, supervisor: SupervisorShift, assistant: AssistantToday, trainee: Training }
HOME[lastRole() ?? '']?.preload()

// Once the first page is open, download the others this person can use, so moving between them is instant.
const EVERYONE = [Notifications, Account, Training]
const TEAM = [Incidents, Attachments, FinalSchedule, ShiftChat]
const OTHERS: Record<string, { preload: () => Promise<unknown> }[]> = {
  trainee: EVERYONE,
  assistant: [MySchedule, MyReports, Feedback, ...TEAM, Help, ...EVERYONE],
  supervisor: [Lessons, MySchedule, TeamSchedule, Analytics, Evaluations, ...TEAM, Help, ...EVERYONE],
  manager: [Supervisors, Analytics, Lessons, TeamSchedule, Requests, HelpRequests, ...TEAM, MonthlyReport, Evaluations, EdnuvaCompare, Team, Accounts, Settings, Slack, SendNotifications, Audit, ...EVERYONE],
}
function usePreload(role?: string) {
  useEffect(() => {
    if (!role) return
    let stop = false
    const t = setTimeout(async () => { for (const p of OTHERS[role] ?? []) { if (stop) return; await p.preload() } }, 2000)
    return () => { stop = true; clearTimeout(t) }
  }, [role])
}

// If the app is still loading after a few seconds (usually a broken saved login), offer a way out.
function SlowLoading() {
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = window.setTimeout(() => setSlow(true), 6000); return () => window.clearTimeout(t) }, [])
  return <div className="p-10 text-slate-500">
    <p>Loading…</p>
    {slow && <div className="mt-4 space-y-3 max-w-md">
      <p className="text-sm">This is taking longer than usual. Try reloading. If it still doesn't open, sign out and sign in again.</p>
      <div className="flex gap-2">
        <button className="btn-primary" onClick={() => hardRefresh()}>Reload</button>
        <button className="btn-secondary" onClick={async () => {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          Object.keys(localStorage).filter((k) => k.startsWith('sb-')).forEach((k) => localStorage.removeItem(k))
          window.location.hash = '#/login'; window.location.reload()
        }}>Sign out and sign in again</button>
      </div>
    </div>}
  </div>
}

function Protected() {
  const { session, profile, loading } = useAuth()
  if (loading) return <SlowLoading />
  if (!session) return <Navigate to="/login" replace />
  if (!profile) return <div className="p-10 text-slate-500">Your account has no profile yet. Ask the Academic Manager.</div>
  if (!profile.active) return <div className="p-10 text-slate-500">Your account is inactive. Ask the Academic Manager.</div>
  return <Layout />
}

function Home() {
  const { profile } = useAuth()
  if (profile?.role === 'manager') return <ManagerDashboard />
  if (profile?.role === 'supervisor') return <SupervisorShift />
  if (profile?.role === 'trainee') return <Navigate to="/training" replace />
  return <AssistantToday />
}

function RoleRoutes() {
  const { profile } = useAuth()
  const r = profile?.role
  usePreload(r)
  const staff = r === 'manager' || r === 'supervisor'
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/l/:token" element={<LinkLogin />} />
      <Route element={<Protected />}>
        <Route index element={<Home />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="account" element={<Account />} />
        <Route path="training" element={<Training />} />
        {r !== 'trainee' && <>
        <Route path="incidents" element={<Incidents />} />
        <Route path="attachments" element={<Attachments />} />
        <Route path="final-schedule" element={<FinalSchedule />} />
        <Route path="shift-chat" element={<ShiftChat />} />
        </>}
        {r !== 'manager' && r !== 'trainee' && <Route path="help" element={<Help />} />}
        {r !== 'manager' && r !== 'trainee' && <Route path="my-schedule" element={<MySchedule />} />}
        {r === 'assistant' && <>
          <Route path="my-reports" element={<MyReports />} />
          <Route path="feedback" element={<Feedback />} />
        </>}
        {staff && <>
          <Route path="team-schedule" element={<TeamSchedule />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="evaluations" element={<Evaluations />} />
          <Route path="discussions" element={<Lessons />} />
        </>}
        {r === 'manager' && <>
          <Route path="supervisors" element={<Supervisors />} />
          <Route path="team" element={<Team />} />
          <Route path="requests" element={<Requests />} />
          <Route path="lessons" element={<Lessons />} />
          <Route path="monthly-report" element={<MonthlyReport />} />
          <Route path="ednuva" element={<EdnuvaCompare />} />
          <Route path="audit" element={<Audit />} />
          <Route path="settings" element={<Settings />} />
          <Route path="slack" element={<Slack />} />
          <Route path="send-notifications" element={<SendNotifications />} />
          <Route path="accounts" element={<Accounts />} />
          <Route path="help-requests" element={<HelpRequests />} />
        </>}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return <AuthProvider><HashRouter><RoleRoutes /></HashRouter></AuthProvider>
}
