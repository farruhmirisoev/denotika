import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CalendarDays, Home, LayoutGrid, Users, Wallet } from 'lucide-react'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { AuthProvider, useAuth } from './session.tsx'
import { applyTheme, haptic, onThemeChanged } from './lib/telegram.ts'
import { Button, Card, Logo, ScreenSkeleton, Splash, Wordmark } from './ui.tsx'
import { Dashboard } from './screens/Dashboard.tsx'
import { useRealtimeSync } from './lib/realtime.ts'
import { t, useLanguage, type Key } from './lib/i18n.ts'

// Route-level code splitting: the coach lands on the Dashboard (kept in the
// entry chunk); every other screen loads on first visit.
const Verify = lazy(() => import('./screens/Verify.tsx').then(m => ({ default: m.Verify })))
const LanguagePicker = lazy(() => import('./screens/LanguagePicker.tsx').then(m => ({ default: m.LanguagePicker })))
const Onboarding = lazy(() => import('./screens/Onboarding.tsx').then(m => ({ default: m.Onboarding })))
const ContextPicker = lazy(() => import('./screens/ContextPicker.tsx').then(m => ({ default: m.ContextPicker })))
const Students = lazy(() => import('./screens/Students.tsx').then(m => ({ default: m.Students })))
const StudentStats = lazy(() => import('./screens/StudentStats.tsx').then(m => ({ default: m.StudentStats })))
const StudentDetail = lazy(() => import('./screens/StudentDetail.tsx').then(m => ({ default: m.StudentDetail })))
const Collections = lazy(() => import('./screens/Collections.tsx').then(m => ({ default: m.Collections })))
const Reminders = lazy(() => import('./screens/Reminders.tsx').then(m => ({ default: m.Reminders })))
const Plans = lazy(() => import('./screens/Plans.tsx').then(m => ({ default: m.Plans })))
const Groups = lazy(() => import('./screens/Groups.tsx').then(m => ({ default: m.Groups })))
const GroupDetail = lazy(() => import('./screens/GroupDetail.tsx').then(m => ({ default: m.GroupDetail })))
const CollectionDetail = lazy(() => import('./screens/CollectionDetail.tsx').then(m => ({ default: m.CollectionDetail })))
const Payments = lazy(() => import('./screens/Payments.tsx').then(m => ({ default: m.Payments })))
const Schedule = lazy(() => import('./screens/Schedule.tsx').then(m => ({ default: m.Schedule })))
const Lesson = lazy(() => import('./screens/Lesson.tsx').then(m => ({ default: m.Lesson })))
const More = lazy(() => import('./screens/More.tsx').then(m => ({ default: m.More })))
const ParentHome = lazy(() => import('./screens/Parent.tsx').then(m => ({ default: m.ParentHome })))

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
      <Logo size={96} animated label="Denotica" />
      <Wordmark className="text-[1.8rem]" />
      <Card className="max-w-sm">
        <p className="text-sm text-hint">
          {t('Bu ilova Telegram ichida ishlaydi. Davom etish uchun uni Telegram orqali oching.')}
        </p>
      </Card>
    </div>
  )
}

// `match` lists the path prefixes that light a tab up: the Ko‘proq tab stays
// active inside the sections it opens (Yig‘imlar, Eslatmalar, Guruhlar, Rejalar).
const tabs: { to: string; label: Key; icon: typeof Home; match: string[] }[] = [
  { to: '/app', label: 'Bosh', icon: Home, match: [] },
  { to: '/app/students', label: 'O‘quvchilar', icon: Users, match: ['/app/students', '/app/student-stats'] },
  { to: '/app/schedule', label: 'Jadval', icon: CalendarDays, match: ['/app/schedule', '/app/lessons'] },
  { to: '/app/payments', label: 'To‘lovlar', icon: Wallet, match: ['/app/payments'] },
  { to: '/app/more', label: 'Ko‘proq', icon: LayoutGrid, match: ['/app/more', '/app/collections', '/app/reminders', '/app/groups', '/app/plans'] },
]
function isTabActive(tab: (typeof tabs)[number], path: string): boolean {
  const clean = path.replace(/\/+$/, '') || '/'
  if (tab.match.length === 0) return clean === tab.to
  return tab.match.some(prefix => clean === prefix || clean.startsWith(prefix + '/'))
}

function CoachShell() {
  const { pathname } = useLocation()
  useRealtimeSync(true)
  return (
    <>
      <Suspense fallback={<ScreenSkeleton />}>
        <Outlet />
      </Suspense>
      <nav className="fixed inset-x-0 bottom-0 z-10 px-4 pb-[max(env(safe-area-inset-bottom),16px)]" aria-label={t('Asosiy bo‘limlar')}>
        <div className="mx-auto flex max-w-md items-center justify-between gap-0.5 rounded-[24px] border border-border-strong bg-surface/90 p-1.5 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.8)] backdrop-blur-xl">
          {tabs.map(tab => {
            const Icon = tab.icon
            const isActive = isTabActive(tab, pathname)
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-label={t(tab.label)}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => haptic('selection')}
                className={`press flex min-h-12 items-center justify-center gap-1.5 rounded-[18px] text-[0.8rem] font-bold transition-[background-color,color,flex-grow] duration-300 ${isActive ? 'flex-[2.5] bg-accent px-2.5 text-accent-text' : 'flex-1 text-hint'}`}
              >
                <Icon size={isActive ? 18 : 21} strokeWidth={isActive ? 2.5 : 2} aria-hidden="true" />
                {isActive && <span className="truncate">{t(tab.label)}</span>}
              </Link>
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
        <p className="display text-xl">{t('Ulanib bo‘lmadi')}</p>
        <p className="mx-auto max-w-xs text-sm text-hint">{t('Internet aloqasini tekshiring va qayta urinib ko‘ring.')}</p>
      </div>
      <Button onClick={() => window.location.reload()}>{t('Qayta urinish')}</Button>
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
    case 'language':
      return <LanguagePicker />
    case 'contact_required':
      return <Verify />
    case 'onboarding':
      return <Onboarding />
    case 'parent':
      return <ParentHome />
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
          <Route path="student-stats" element={<StudentStats />} />
          <Route path="students/:id" element={<StudentDetail />} />
          <Route path="schedule" element={<Schedule />} />
          <Route path="lessons/:id" element={<Lesson />} />
          <Route path="payments" element={<Payments />} />
          <Route path="more" element={<More />} />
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

/** Remounts every screen when the language changes, so all text is rendered anew. */
function Localized() {
  return (
    <Suspense key={useLanguage()} fallback={<Splash />}>
      <Root />
    </Suspense>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={routerBase}>
        <AuthProvider>
          <Localized />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
