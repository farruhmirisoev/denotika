import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Coach, Session } from '@denotika/contracts'
import { api, bootstrapSession, clearSession, getCoach, setCoach } from './lib/api.ts'
import { initData, isTelegram, ready, startParam } from './lib/telegram.ts'

// One place owns the auth lifecycle so every screen reads a consistent state:
// loading -> gated (not Telegram) -> verifying (contact/otp) -> onboarding ->
// coach (with a selected context) or parent (read-only).
export type AuthPhase = 'loading' | 'not-telegram' | 'contact_required' | 'otp_required' | 'onboarding' | 'coach' | 'parent' | 'error'

type AuthState = {
  phase: AuthPhase
  session: Session | null
  coachId: string
  coaches: Coach[]
  challengeId: string
  firstName: string
  selectCoach: (id: string) => void
  refresh: () => void
  signOut: () => void
  submitContact: (phone: string) => Promise<void>
  verifyOtp: (code: string) => Promise<void>
  resendOtp: () => Promise<void>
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
  // Only the OTP challenge id from an explicit resend/verify needs local state;
  // everything else is derived from query results so no effect writes state.
  const [otpChallenge, setOtpChallenge] = useState('')

  useEffect(() => { ready() }, [])

  const bootstrap = useQuery({
    queryKey: ['session'],
    enabled: isTelegram && !!initData,
    retry: false,
    queryFn: () => bootstrapSession(startParam || undefined) as Promise<Bootstrap>,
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
  const challengeId = otpChallenge || bootstrap.data?.challenge_id || ''

  const coachId = useMemo(() => {
    const current = getCoach()
    if (current && coaches.some(c => c.id === current)) return current
    return coaches.length === 1 ? coaches[0].id : current
  }, [coaches])

  const selectCoach = useCallback((id: string) => {
    setCoach(id)
    queryClient.clear()
  }, [queryClient])

  const signOut = useCallback(() => {
    void api('DELETE', '/auth/session').catch(() => {})
    clearSession()
    queryClient.clear()
    void bootstrap.refetch()
  }, [queryClient, bootstrap])

  const submitContact = useCallback(async (phone: string) => {
    const result = await api<{ challenge_id: string }>('POST', '/auth/otp/request', { phone })
    setOtpChallenge(result.challenge_id)
  }, [])

  const resendOtp = useCallback(async () => {
    await api('POST', '/auth/otp/resend', { challenge_id: challengeId })
  }, [challengeId])

  const verifyOtp = useCallback(async (code: string) => {
    await api('POST', '/auth/otp/verify', { challenge_id: challengeId, code })
    queryClient.clear()
    await bootstrap.refetch()
  }, [challengeId, queryClient, bootstrap])

  const phase: AuthPhase = (() => {
    if (!isTelegram || !initData) return 'not-telegram'
    if (bootstrap.isError) return 'error'
    if (!session) return 'loading'
    if (session.status === 'contact_required') return 'contact_required'
    if (session.status === 'otp_required') return 'otp_required'
    if (coaches.length > 0) return 'coach'
    if (probe.isPending) return 'loading'
    return parentMode ? 'parent' : 'onboarding'
  })()

  const value: AuthState = {
    phase,
    session,
    coachId,
    coaches,
    challengeId,
    firstName: session?.first_name ?? '',
    selectCoach,
    refresh: () => { void bootstrap.refetch() },
    signOut,
    submitContact,
    verifyOtp,
    resendOtp,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
