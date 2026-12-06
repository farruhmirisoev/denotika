import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { phone as phoneSchema } from '@denotika/contracts'
import { useAuth, type AuthPhase } from '../session.tsx'
import { Button, Card, ErrorState, Field, Input, Screen } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'

// Two-step contact verification: the coach enters their own phone (must match
// the Telegram account via a private-chat check server-side), then a 6-digit
// app-generated code sent through Telegram. No SMS, no Telegram Login Widget.
export function Verify({ phase }: { phase: AuthPhase }) {
  const { submitContact, verifyOtp, resendOtp } = useAuth()
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(phase === 'otp_required')

  const request = useMutation({
    mutationFn: () => submitContact(phone.trim()),
    onSuccess: () => { setSent(true); haptic('success') },
    onError: () => haptic('error'),
  })
  const verify = useMutation({
    mutationFn: () => verifyOtp(code.trim()),
    onSuccess: () => haptic('success'),
    onError: () => haptic('error'),
  })
  const resend = useMutation({ mutationFn: () => resendOtp(), onError: () => haptic('error') })

  const phoneValid = phoneSchema.safeParse(phone.trim()).success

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
    <Screen title="Telefon raqamingiz" subtitle="Hisobingizni tasdiqlash uchun telefon raqamingizni kiriting.">
      <Card>
        <form
          className="space-y-3"
          onSubmit={event => { event.preventDefault(); request.mutate() }}
        >
          <Field label="Telefon" hint="Xalqaro formatda, masalan +998901234567">
            <Input
              inputMode="tel"
              value={phone}
              onChange={event => setPhone(event.target.value)}
              placeholder="+998"
            />
          </Field>
          {request.isError && <ErrorState message={(request.error as Error).message} />}
          <Button type="submit" full loading={request.isPending} disabled={!phoneValid}>Kod yuborish</Button>
        </form>
      </Card>
    </Screen>
  )
}
