import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api.ts'
import { Button, Card, Logo, RunLoader, Screen } from '../ui.tsx'
import { openBotChat } from '../lib/telegram.ts'

// Contact-share is the sole verification: the coach shares their own contact with
// the bot (private-chat identity check). We poll link-status; once the webhook
// records the phone the session becomes active and the app refreshes into it.
export function Verify() {
  const queryClient = useQueryClient()
  const link = useQuery({
    queryKey: ['link-status'],
    refetchInterval: 3000,
    queryFn: () => api<{ status: string; phone: string | null }>('GET', '/auth/link-status'),
  })
  const status = link.data?.status

  useEffect(() => {
    if (status === 'active') void queryClient.invalidateQueries({ queryKey: ['session'] })
  }, [status, queryClient])

  return (
    <Screen title="Telefon raqamingiz" subtitle="Hisobingizni tasdiqlash uchun botga telefon raqamingizni ulashing.">
      <div className="flex justify-center py-3"><Logo size={88} animated label="Denotika" /></div>
      <Card>
        <div className="space-y-3">
          <p className="text-sm opacity-70">
            Bot chatiga o‘ting va “Telefon raqamni ulashish” tugmasini bosing. Raqam ulashilgach, ilova avtomatik ochiladi.
          </p>
          <Button full onClick={openBotChat}>Botni ochish</Button>
          <div className="flex items-center gap-2 text-sm text-hint"><span className="text-accent"><RunLoader size={18} /></span> Raqam ulashilishi kutilmoqda…</div>
        </div>
      </Card>
    </Screen>
  )
}
