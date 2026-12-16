import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import Layout from './components/Layout'
import Login from './pages/Login'
import LinkLogin from './pages/LinkLogin'
import Notifications from './pages/shared/Notifications'
import Incidents from './pages/shared/Incidents'
import TeamSchedule from './pages/shared/TeamSchedule'
import Analytics from './pages/shared/Analytics'
import Lessons from './pages/shared/Lessons'
import Evaluations from './pages/shared/Evaluations'
import AssistantToday from './pages/assistant/Today'
import MySchedule from './pages/assistant/MySchedule'
import MyReports from './pages/assistant/MyReports'
import Feedback from './pages/assistant/Feedback'
import SupervisorShift from './pages/supervisor/Shift'
import ManagerDashboard from './pages/manager/Dashboard'
import Supervisors from './pages/manager/Supervisors'
import Team from './pages/manager/Team'
import Requests from './pages/manager/Requests'
import MonthlyReport from './pages/manager/MonthlyReport'
import Audit from './pages/manager/Audit'
import Settings from './pages/manager/Settings'
import Account from './pages/shared/Account'
import Help from './pages/shared/Help'
import Accounts from './pages/manager/Accounts'
import HelpRequests from './pages/manager/HelpRequests'
import EdnuvaCompare from './pages/manager/EdnuvaCompare'

function Protected() {
  const { session, profile, loading } = useAuth()
  if (loading) return <div className="p-10 text-slate-400">Loading…</div>
  if (!session) return <Navigate to="/login" replace />
  if (!profile) return <div className="p-10 text-slate-500">Your account has no profile yet. Ask the Academic Manager.</div>
  if (!profile.active) return <div className="p-10 text-slate-500">Your account is inactive. Ask the Academic Manager.</div>
  return <Layout />
}

function Home() {
  const { profile } = useAuth()
  if (profile?.role === 'manager') return <ManagerDashboard />
  if (profile?.role === 'supervisor') return <SupervisorShift />
  return <AssistantToday />
}

function RoleRoutes() {
  const { profile } = useAuth()
  const r = profile?.role
  const staff = r === 'manager' || r === 'supervisor'
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/l/:token" element={<LinkLogin />} />
      <Route element={<Protected />}>
        <Route index element={<Home />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="incidents" element={<Incidents />} />
        <Route path="account" element={<Account />} />
        {r !== 'manager' && <Route path="help" element={<Help />} />}
        {r !== 'manager' && <Route path="my-schedule" element={<MySchedule />} />}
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
