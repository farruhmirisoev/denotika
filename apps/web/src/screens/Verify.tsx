import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useAuth, type AuthPhase } from '../session.tsx'
import { api } from '../lib/api.ts'
import { Button, Card, ErrorState, Field, Input, Screen, Spinner } from '../ui.tsx'
import { haptic, openBotChat } from '../lib/telegram.ts'

// Two-step contact verification: the coach shares their own contact with the bot
// (private-chat identity check server-side), then enters a 6-digit app-generated
// code sent through Telegram. No SMS, no Telegram Login Widget.
export function Verify({ phase }: { phase: AuthPhase }) {
  const { submitContact, verifyOtp, resendOtp } = useAuth()
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(phase === 'otp_required')

  // The phone is established by sharing the own contact with the bot, not typed.
  // Poll link-status until the webhook records it, then request the OTP code.
  const link = useQuery({
    queryKey: ['link-status'],
    enabled: !sent,
    refetchInterval: 3000,
    queryFn: () => api<{ status: string; phone: string | null }>('GET', '/auth/link-status'),
  })
  const sharedPhone = link.data?.phone ?? ''

  const request = useMutation({
    mutationFn: () => submitContact(sharedPhone),
    onSuccess: () => { setSent(true); haptic('success') },
    onError: () => haptic('error'),
  })
  const verify = useMutation({
    mutationFn: () => verifyOtp(code.trim()),
    onSuccess: () => haptic('success'),
    onError: () => haptic('error'),
  })
  const resend = useMutation({ mutationFn: () => resendOtp(), onError: () => haptic('error') })

  if (sent) {
    return (
      <Screen title="Kodni kiriting" subtitle="Telegram orqali yuborilgan 6 xonali kodni kiriting.">
        <Card>
          <form
            className="space-y-3"
            onSubmit={event => { event.preventDefault(); verify.mutate() }}
          >
            <Field label="Kod">
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={event => setCode(event.target.value.replace(/\D/g, ''))}
                placeholder="123456"
              />
            </Field>
            {verify.isError && <ErrorState message={(verify.error as Error).message} />}
            <Button type="submit" full loading={verify.isPending} disabled={code.length !== 6}>Tasdiqlash</Button>
            <Button type="button" variant="ghost" full onClick={() => resend.mutate()} disabled={resend.isPending}>
              Kodni qayta yuborish
            </Button>
          </form>
        </Card>
      </Screen>
    )
  }

  return (
    <Screen title="Telefon raqamingiz" subtitle="Hisobingizni tasdiqlash uchun botga telefon raqamingizni ulashing.">
      <Card>
        {sharedPhone ? (
          <div className="space-y-3">
            <p className="text-sm opacity-70">Raqam ulashildi: {sharedPhone}</p>
            {request.isError && <ErrorState message={(request.error as Error).message} />}
            <Button full loading={request.isPending} onClick={() => request.mutate()}>Kod yuborish</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm opacity-70">
              Bot chatiga o‘ting va “Telefon raqamni ulashish” tugmasini bosing. Raqam ulashilgach, kod yuborish tugmasi shu yerda paydo bo‘ladi.
            </p>
            <Button full onClick={openBotChat}>Botni ochish</Button>
            <div className="flex items-center gap-2 text-sm opacity-70"><Spinner /> Raqam kutilmoqda…</div>
          </div>
        )}
      </Card>
    </Screen>
  )
}
