import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Bell, Home, Trophy, Users } from 'lucide-react'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom'
import { useEffect } from 'react'
import { AuthProvider, useAuth } from './session.tsx'
import { applyTheme, onThemeChanged, useBackButton } from './lib/telegram.ts'
import { Card, Loading, ErrorState, Screen } from './ui.tsx'
import { Verify } from './screens/Verify.tsx'
import { Onboarding } from './screens/Onboarding.tsx'
import { ContextPicker } from './screens/ContextPicker.tsx'
import { Dashboard } from './screens/Dashboard.tsx'
import { Students } from './screens/Students.tsx'
import { StudentDetail } from './screens/StudentDetail.tsx'
import { Collections } from './screens/Collections.tsx'
import { Reminders } from './screens/Reminders.tsx'
import { Plans } from './screens/Plans.tsx'
import { Groups } from './screens/Groups.tsx'
import { GroupDetail } from './screens/GroupDetail.tsx'
import { ParentView } from './screens/Parent.tsx'
import { useRealtimeSync } from './lib/realtime.ts'

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: 1 } },
})

// Sub-path hosts (GitHub Pages) set Vite BASE_URL; the router must share it.
const routerBase = (() => {
  const base = import.meta.env.BASE_URL || '/'
  return base.endsWith('/') ? base.slice(0, -1) : base
})()

function NotTelegram() {
  return (
    <Screen title="Murabbiy">
      <Card>
        <p className="text-sm text-hint">
          Bu ilova Telegram ichida ishlaydi. Davom etish uchun uni Telegram orqali oching.
        </p>
      </Card>
    </Screen>
  )
}

const tabs = [
  { to: '/app', label: 'Bosh', end: true, icon: Home },
  { to: '/app/students', label: 'O‘quvchilar', end: false, icon: Users },
  { to: '/app/collections', label: 'Yig‘imlar', end: false, icon: Trophy },
  { to: '/app/reminders', label: 'Eslatmalar', end: false, icon: Bell },
]

function CoachShell() {
  const navigate = useNavigate()
  useBackButton(() => navigate(-1))
  useRealtimeSync(true)
  return (
    <>
      <Outlet />
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-md items-stretch justify-around">
          {tabs.map(tab => {
            const Icon = tab.icon
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `relative flex flex-1 flex-col items-center gap-1 px-1 py-2.5 text-[0.68rem] font-semibold transition-colors ${isActive ? 'text-accent' : 'text-hint'}`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={`absolute inset-x-4 top-0 h-0.5 rounded-full bg-accent transition-opacity ${isActive ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true" />
                    <Icon size={21} strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                    <span>{tab.label}</span>
                  </>
                )}
              </NavLink>
            )
          })}
        </div>
      </nav>
    </>
  )
}

function Gate() {
  const { phase, coaches } = useAuth()
  switch (phase) {
    case 'not-telegram':
      return <NotTelegram />
    case 'loading':
      return <Loading />
    case 'error':
      return <Screen title="Xatolik"><ErrorState message="Sessiyani ochib bo‘lmadi. Qayta urinib ko‘ring." /></Screen>
    case 'contact_required':
      return <Verify />
    case 'onboarding':
      return <Onboarding />
    case 'parent':
      return <ParentView />
    case 'coach':
      // coachId present is handled by Root's router; here only the picker remains.
      return <ContextPicker coaches={coaches} />
    default:
      return <Loading />
  }
}

function Root() {
  const { phase, coachId } = useAuth()
  useEffect(() => {
    applyTheme()
    return onThemeChanged(applyTheme)
  }, [])
  if (phase === 'coach' && coachId) {
    return (
      <Routes>
        <Route path="/app" element={<CoachShell />}>
          <Route index element={<Dashboard />} />
          <Route path="students" element={<Students />} />
          <Route path="students/:id" element={<StudentDetail />} />
          <Route path="collections" element={<Collections />} />
          <Route path="reminders" element={<Reminders />} />
          <Route path="plans" element={<Plans />} />
          <Route path="groups" element={<Groups />} />
          <Route path="groups/:id" element={<GroupDetail />} />
        </Route>
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    )
  }
  return <Gate />
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={routerBase}>
        <AuthProvider>
          <Root />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
