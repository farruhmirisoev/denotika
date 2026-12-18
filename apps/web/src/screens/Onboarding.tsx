import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { profileInput } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, ErrorState, Field, Input, Logo, Screen } from '../ui.tsx'
import { haptic, telegramName } from '../lib/telegram.ts'
import { errorMessage } from '../lib/errors.ts'
import { t } from '../lib/i18n.ts'

// First-run coach sign-up: a name only, pre-filled from Telegram. City and sport
// live in the profile (Ko‘proq) and prices in Rejalar, so nothing else is asked
// here (Verify already showed what the app does). Saving creates the coach's first context and the app switches to it.
export function Onboarding() {
  const { firstName, refresh } = useAuth()
  const [fullName, setFullName] = useState(() => telegramName() || firstName)
  const [formError, setFormError] = useState('')

  const save = useMutation({
    mutationFn: () => {
      const parsed = profileInput.safeParse({ full_name: fullName.trim(), timezone: 'Asia/Tashkent' })
      if (!parsed.success) throw new Error(t('Ismingizni kiriting (kamida 2 harf)'))
      return api('PATCH', '/profile', parsed.data)
    },
    onSuccess: () => { haptic('success'); refresh() },
    onError: error => { setFormError(errorMessage(error)); haptic('error') },
  })

  return (
    <Screen title={t('Bir qadam qoldi')}>
      <div className="flex justify-center py-3"><Logo size={88} animated label="Denotika" /></div>
      <Card>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); setFormError(''); save.mutate() }}>
          <Field label={t('Ismingiz')} hint={t('Ota-onalarga boradigan xabarlarda ko‘rinadi. Keyin o‘zgartirish mumkin.')}>
            <Input value={fullName} onChange={event => setFullName(event.target.value)} placeholder="Aziz Karimov" autoComplete="name" />
          </Field>
          {formError && <ErrorState message={formError} />}
          <Button type="submit" full loading={save.isPending}>{t('Boshlash')}</Button>
        </form>
      </Card>
    </Screen>
  )
}
