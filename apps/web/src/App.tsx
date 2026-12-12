import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Bell, Home, Trophy, Users } from 'lucide-react'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { AuthProvider, useAuth } from './session.tsx'
import { applyTheme, haptic, onThemeChanged, useBackButton } from './lib/telegram.ts'
import { Button, Card, Logo, ScreenSkeleton, Splash, Wordmark } from './ui.tsx'
import { Dashboard } from './screens/Dashboard.tsx'
import { useRealtimeSync } from './lib/realtime.ts'

// Route-level code splitting: the coach lands on the Dashboard (kept in the
// entry chunk); every other screen loads on first visit.
const Verify = lazy(() => import('./screens/Verify.tsx').then(m => ({ default: m.Verify })))
const Onboarding = lazy(() => import('./screens/Onboarding.tsx').then(m => ({ default: m.Onboarding })))
const ContextPicker = lazy(() => import('./screens/ContextPicker.tsx').then(m => ({ default: m.ContextPicker })))
const Students = lazy(() => import('./screens/Students.tsx').then(m => ({ default: m.Students })))
const StudentDetail = lazy(() => import('./screens/StudentDetail.tsx').then(m => ({ default: m.StudentDetail })))
const Collections = lazy(() => import('./screens/Collections.tsx').then(m => ({ default: m.Collections })))
const Reminders = lazy(() => import('./screens/Reminders.tsx').then(m => ({ default: m.Reminders })))
const Plans = lazy(() => import('./screens/Plans.tsx').then(m => ({ default: m.Plans })))
const Groups = lazy(() => import('./screens/Groups.tsx').then(m => ({ default: m.Groups })))
const GroupDetail = lazy(() => import('./screens/GroupDetail.tsx').then(m => ({ default: m.GroupDetail })))
const CollectionDetail = lazy(() => import('./screens/CollectionDetail.tsx').then(m => ({ default: m.CollectionDetail })))
const ParentView = lazy(() => import('./screens/Parent.tsx').then(m => ({ default: m.ParentView })))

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
    <div className="flex min-h-full flex-col items-center justify-center gap-6 px-6 text-center">
      <Logo size={96} animated label="Denotika" />
      <Wordmark className="text-[1.8rem]" />
      <Card className="max-w-sm">
        <p className="text-sm text-hint">
          Bu ilova Telegram ichida ishlaydi. Davom etish uchun uni Telegram orqali oching.
        </p>
      </Card>
    </div>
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
      <Suspense fallback={<ScreenSkeleton />}>
        <Outlet />
      </Suspense>
      <nav className="fixed inset-x-0 bottom-0 z-10 px-4 pb-[max(env(safe-area-inset-bottom),16px)]" aria-label="Asosiy bo‘limlar">
        <div className="mx-auto flex max-w-md items-center justify-between gap-1 rounded-[24px] border border-border-strong bg-surface/90 p-1.5 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.8)] backdrop-blur-xl">
          {tabs.map(tab => {
            const Icon = tab.icon
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                aria-label={tab.label}
                onClick={() => haptic('selection')}
                className={({ isActive }) =>
                  `press flex min-h-12 items-center justify-center gap-2 rounded-[18px] text-[0.8rem] font-bold transition-[background-color,color,flex-grow] duration-300 ${isActive ? 'flex-[1.9] bg-accent px-3 text-accent-text' : 'flex-1 text-hint'}`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon size={isActive ? 18 : 21} strokeWidth={isActive ? 2.5 : 2} aria-hidden="true" />
                    {isActive && <span className="truncate">{tab.label}</span>}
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

function StartError() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 px-6 text-center">
      <Logo size={72} />
      <div className="space-y-2">
        <p className="display text-xl">Ulanib bo‘lmadi</p>
        <p className="mx-auto max-w-xs text-sm text-hint">Internet aloqasini tekshiring va qayta urinib ko‘ring.</p>
      </div>
      <Button onClick={() => window.location.reload()}>Qayta urinish</Button>
    </div>
  )
}

function Gate() {
  const { phase, coaches } = useAuth()
  switch (phase) {
    case 'not-telegram':
      return <NotTelegram />
    case 'loading':
      return <Splash />
    case 'error':
      return <StartError />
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
      return <Splash />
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
          <Route path="collections/:id" element={<CollectionDetail />} />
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
          <Suspense fallback={<Splash />}>
            <Root />
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
