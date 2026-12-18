import type { Coach } from '@denotika/contracts'
import { useAuth } from '../session.tsx'
import { Button, Card, Screen } from '../ui.tsx'
import { coachDetails } from '../lib/format.ts'
import { t } from '../lib/i18n.ts'

// A verified user linked to multiple coaches picks which context to act in.
// The choice is stored in memory and sent as x-coach-id on every request.
export function ContextPicker({ coaches }: { coaches: Coach[] }) {
  const { selectCoach, signOut } = useAuth()
  return (
    <Screen title={t('Kontekstni tanlang')} subtitle={t('Qaysi murabbiy sifatida davom etasiz?')}>
      <div className="space-y-3">
        {coaches.map(coach => (
          <Card key={coach.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-semibold">{coach.full_name}</p>
              {coachDetails(coach) && <p className="truncate text-sm text-hint">{coachDetails(coach)}</p>}
            </div>
            <Button onClick={() => selectCoach(coach.id)}>{t('Kirish')}</Button>
          </Card>
        ))}
      </div>
      <Button variant="ghost" full onClick={signOut}>{t('Chiqish')}</Button>
    </Screen>
  )
}
