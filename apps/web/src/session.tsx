import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Coach, Language, Session } from '@denotika/contracts'
import { api, bootstrapSession, clearSession, getCoach, setCoach } from './lib/api.ts'
import { initData, isTelegram, ready, startParam } from './lib/telegram.ts'
import { applyChoice, telegramLanguage } from './lib/i18n.ts'

// One place owns the auth lifecycle so every screen reads a consistent state:
// loading -> gated (not Telegram) -> language (only when Telegram's is not one
// of ours and none was picked) -> verifying (contact share) -> onboarding ->
// coach (with a selected context) or parent (read-only).
export type AuthPhase = 'loading' | 'not-telegram' | 'language' | 'contact_required' | 'onboarding' | 'coach' | 'parent' | 'error'

type AuthState = {
  phase: AuthPhase
  session: Session | null
  coachId: string
  coaches: Coach[]
  firstName: string
  selectCoach: (id: string) => void
  /** Save the picked language and switch the app to it. */
  chooseLanguage: (language: Language) => Promise<void>
  refresh: () => void
  signOut: () => void
  /** Delete (archive) the coach's account, then start over as a new visitor. */
  closeAccount: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

// eslint-disable-next-line react-refresh/only-export-components -- context hook colocated with its provider
export function useAuth(): AuthState {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}

type Bootstrap = Session & { challenge_id?: string }

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()

  useEffect(() => { ready() }, [])

  const bootstrap = useQuery({
    queryKey: ['session'],
    enabled: isTelegram && !!initData,
    retry: false,
    staleTime: Infinity,
    queryFn: async () => {
      const result = await bootstrapSession(startParam || undefined) as Bootstrap
      // Switch before the first screen shows. An older api sends no language;
      // a dictionary that fails to load must not block sign-in.
      if (result.language !== undefined) await applyChoice(result.language).catch(() => {})
      return result
    },
  })

  const session = bootstrap.data ?? null
  const coaches = useMemo(() => session?.contexts ?? [], [session])

  // When the session is active but has no coach context, decide whether the
  // caller is a linked parent (read-only) or a brand-new coach (onboarding).
  const probe = useQuery({
    queryKey: ['probe-parent'],
    enabled: session?.status === 'active' && coaches.length === 0,
    retry: false,
    queryFn: async () => {
      try {
        const result = await api<{ data: unknown[] }>('GET', '/parent/me')
        return (result.data?.length ?? 0) > 0
      } catch {
        return false
      }
    },
  })

  const parentMode = !!probe.data

  const coachId = useMemo(() => {
    const current = getCoach()
    if (current && coaches.some(c => c.id === current)) return current
    return coaches.length === 1 ? coaches[0].id : current
  }, [coaches])

  const selectCoach = useCallback((id: string) => {
    setCoach(id)
    queryClient.clear()
  }, [queryClient])

  const chooseLanguage = useCallback(async (language: Language) => {
    await api('PUT', '/me/language', { language })
    await applyChoice(language)
    queryClient.setQueryData<Bootstrap>(['session'], current => current && { ...current, language })
  }, [queryClient])

  const signOut = useCallback(() => {
    void api('DELETE', '/auth/session').catch(() => {})
    clearSession()
    queryClient.clear()
    void bootstrap.refetch()
  }, [queryClient, bootstrap])

  const closeAccount = useCallback(async () => {
    await api('DELETE', '/profile')
    clearSession()
    queryClient.clear()
    void bootstrap.refetch()
  }, [queryClient, bootstrap])

  const phase: AuthPhase = (() => {
    if (!isTelegram || !initData) return 'not-telegram'
    if (bootstrap.isError) return 'error'
    if (!session) return 'loading'
    if (session.language === null && !telegramLanguage) return 'language'
    if (session.status === 'contact_required') return 'contact_required'
    if (coaches.length > 0) return 'coach'
    if (probe.isPending) return 'loading'
    return parentMode ? 'parent' : 'onboarding'
  })()

  const value: AuthState = {
    phase,
    session,
    coachId,
    coaches,
    firstName: session?.first_name ?? '',
    selectCoach,
    chooseLanguage,
    refresh: () => { void bootstrap.refetch() },
    signOut,
    closeAccount,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
