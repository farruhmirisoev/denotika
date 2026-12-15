import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { profileInput } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { coachDetails } from '../lib/format.ts'
import { haptic } from '../lib/telegram.ts'
import { useAuth } from '../session.tsx'
import { Avatar, Button, Card, ErrorState, Field, Input, Sheet } from '../ui.tsx'

/** The coach's own profile: the name parents see, plus optional city and sport. */
export function ProfileCard() {
  const { coachId, coaches, refresh } = useAuth()
  const coach = coaches.find(item => item.id === coachId)
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [fullName, setFullName] = useState('')
  const [city, setCity] = useState('')
  const [sport, setSport] = useState('')
  const [error, setError] = useState('')

  const save = useMutation({
    mutationFn: () => {
      const parsed = profileInput.safeParse({ full_name: fullName.trim(), city: city.trim(), sport: sport.trim() })
      if (!parsed.success) throw new Error('Ismingizni kiriting (kamida 2 harf)')
      return api('PATCH', '/profile', parsed.data)
    },
    onSuccess: () => {
      haptic('success'); setOpen(false); refresh()
      void queryClient.invalidateQueries({ queryKey: ['profile'] })
    },
    onError: failure => { setError(failure.message); haptic('error') },
  })

  if (!coach) return null
  const details = coachDetails(coach)
  const edit = () => { setFullName(coach.full_name); setCity(coach.city); setSport(coach.sport); setError(''); setOpen(true) }

  return (
    <>
      <button type="button" className="press block w-full text-left" onClick={edit} aria-label="Profilni tahrirlash">
        <Card className="flex items-center gap-3.5 px-3.5 py-3.5">
          <Avatar name={coach.full_name} size={44} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{coach.full_name}</p>
            <p className={`truncate text-xs ${details ? 'text-hint' : 'text-accent'}`}>{details || 'Profilni to‘ldiring'}</p>
          </div>
          <ChevronRight size={16} className="shrink-0 text-hint" aria-hidden="true" />
        </Card>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Profil">
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(''); save.mutate() }}>
          <Field label="Ismingiz" hint="Ota-onalarga boradigan xabarlarda ko‘rinadi">
            <Input value={fullName} onChange={event => setFullName(event.target.value)} placeholder="Aziz Karimov" />
          </Field>
          <Field label="Shahar (ixtiyoriy)">
            <Input value={city} onChange={event => setCity(event.target.value)} placeholder="Toshkent" />
          </Field>
          <Field label="Sport turi (ixtiyoriy)">
            <Input value={sport} onChange={event => setSport(event.target.value)} placeholder="Futbol" />
          </Field>
          {error && <ErrorState message={error} />}
          <Button type="submit" full loading={save.isPending}>Saqlash</Button>
        </form>
      </Sheet>
    </>
  )
}
