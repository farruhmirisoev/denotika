import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api.ts'
import { Button, Card, RunLoader } from '../ui.tsx'
import { haptic, openBotChat, requestContact } from '../lib/telegram.ts'
import { Welcome } from '../features/Welcome.tsx'
import { t } from '../lib/i18n.ts'

type Step = 'idle' | 'waiting' | 'declined' | 'unsupported'

// The first page a newcomer sees: a tour of the app, then the phone number.
// Contact-share is the sole verification. Telegram's own popup sends the
// user's contact to the bot chat; the webhook checks it belongs to this
// Telegram account, and we poll link-status until the session turns active.
// Older clients without the popup fall back to sharing in the bot chat.
export function Verify() {
  const queryClient = useQueryClient()
  const [step, setStep] = useState<Step>('idle')
  const link = useQuery({
    queryKey: ['link-status'],
    refetchInterval: 3000,
    queryFn: () => api<{ status: string; phone: string | null }>('GET', '/auth/link-status'),
  })
  const status = link.data?.status

  useEffect(() => {
    if (status === 'active') void queryClient.invalidateQueries({ queryKey: ['session'] })
  }, [status, queryClient])

  async function share() {
    haptic('light')
    const shared = await requestContact()
    if (shared === null) { setStep('unsupported'); return }
    setStep(shared ? 'waiting' : 'declined')
    if (shared) void link.refetch()
  }

  return (
    <Welcome>
      <Card>
        <div className="space-y-3">
          {step === 'unsupported' ? (
            <>
              <p className="text-sm text-hint">
                {t('Telegram ilovangiz bu oynani qo‘llamaydi. Bot chatiga o‘ting va “Telefon raqamni ulashish” tugmasini bosing — ilova o‘zi davom etadi.')}
              </p>
              <Button full onClick={openBotChat}>{t('Botni ochish')}</Button>
            </>
          ) : step === 'waiting' ? (
            <div role="status" className="flex items-center gap-2 text-sm text-hint"><span className="text-accent"><RunLoader size={18} /></span> {t('Raqam tasdiqlanmoqda…')}</div>
          ) : (
            <>
              <div>
                <p className="font-semibold">{t('Bir marta raqamingizni ulashing')}</p>
                <p className="mt-1 text-sm text-hint">{t('Parol kerak emas: Telegram raqamingiz shu hisobga bog‘lanadi.')}</p>
              </div>
              {step === 'declined' && <p role="alert" className="text-sm text-warning">{t('Raqam ulashilmadi. Davom etish uchun qayta urinib ko‘ring.')}</p>}
              <Button full onClick={() => void share()}>{t('Raqamni ulashish')}</Button>
            </>
          )}
        </div>
      </Card>
    </Welcome>
  )
}
