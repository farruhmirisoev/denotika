import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { parseSom, profileInput } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, ErrorState, Field, Input, Logo, Screen } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'
import { errorMessage } from '../lib/errors.ts'

// First-run coach profile. Saving creates the coach's first context, after
// which the session bootstrap returns it and the app switches to the coach view.
export function Onboarding() {
  const { firstName, refresh } = useAuth()
  const [fullName, setFullName] = useState('')
  const [city, setCity] = useState('')
  const [sport, setSport] = useState('')
  const [price, setPrice] = useState('')
  const [formError, setFormError] = useState('')

  const save = useMutation({
    mutationFn: () => {
      let amount: string
      try {
        amount = parseSom(price.trim() || '0')
      } catch {
        throw new Error('Narxni to‘g‘ri kiriting (masalan 500000 yoki 500000.50)')
      }
      const parsed = profileInput.safeParse({
        full_name: fullName.trim(), city: city.trim(), sport: sport.trim(),
        monthly_price_minor: amount, timezone: 'Asia/Tashkent',
      })
      if (!parsed.success) throw new Error('Barcha maydonlarni to‘ldiring (ism, shahar, sport turi kamida 2 belgi)')
      return api('PATCH', '/profile', parsed.data)
    },
    onSuccess: () => { haptic('success'); refresh() },
    onError: error => { setFormError(errorMessage(error)); haptic('error') },
  })

  return (
    <Screen title="Xush kelibsiz" subtitle={firstName ? `${firstName}, profilingizni to‘ldiring` : 'Profilingizni to‘ldiring'}>
      <div className="flex justify-center py-3"><Logo size={88} animated label="Denotika" /></div>
      <Card>
        <form
          className="space-y-3"
          onSubmit={event => { event.preventDefault(); setFormError(''); save.mutate() }}
        >
          <Field label="To‘liq ism">
            <Input value={fullName} onChange={event => setFullName(event.target.value)} placeholder="Aziz Karimov" />
          </Field>
          <Field label="Shahar">
            <Input value={city} onChange={event => setCity(event.target.value)} placeholder="Toshkent" />
          </Field>
          <Field label="Sport turi">
            <Input value={sport} onChange={event => setSport(event.target.value)} placeholder="Futbol" />
          </Field>
          <Field label="Oylik narx (so‘m)" hint="Standart oylik to‘lov; keyin o‘zgartirish mumkin">
            <Input inputMode="decimal" value={price} onChange={event => setPrice(event.target.value)} placeholder="500000" />
          </Field>
          {formError && <ErrorState message={formError} />}
          <Button type="submit" full loading={save.isPending}>Saqlash va boshlash</Button>
        </form>
      </Card>
    </Screen>
  )
}
