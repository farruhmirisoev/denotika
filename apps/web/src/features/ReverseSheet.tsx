import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { reversalInput, type Payment } from '@denotika/contracts'
import { formatSom } from '@denotika/contracts/money'
import { api, idemKey } from '../lib/api.ts'
import { formatInstant } from '../lib/format.ts'
import { invalidateMoney } from '../lib/queries.ts'
import { haptic } from '../lib/telegram.ts'
import { useAuth } from '../session.tsx'
import { ConfirmSheet, Field, Textarea } from '../ui.tsx'
import { t, tStored } from '../lib/i18n.ts'

const REASONS = ['Summa xato kiritilgan', 'Boshqa o‘quvchiga yozilgan', 'Pul qaytarildi']

/** Confirm-and-reason flow for cancelling a payment. The ledger keeps the row;
 * the debt it covered reopens. */
export function ReverseSheet({ payment, onClose, onDone }: { payment: Payment | null; onClose: () => void; onDone?: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<unknown>(null)
  const close = () => { setReason(''); setError(null); onClose() }

  const reverse = useMutation({
    mutationFn: (paymentId: string) => {
      const parsed = reversalInput.safeParse({ reason: reason.trim() })
      if (!parsed.success) throw new Error(t('Sababni yozing (kamida 3 ta harf)'))
      return api('POST', `/payments/${paymentId}/reversal`, parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success')
      invalidateMoney(queryClient, coachId)
      close()
      onDone?.()
    },
    onError: e => { setError(e); haptic('error') },
  })

  return (
    <ConfirmSheet
      open={!!payment}
      onClose={close}
      title={t('To‘lovni bekor qilish')}
      body={payment ? t('{amount} so‘m ({date}) bekor qilinadi va qarz qayta ochiladi. Yozuv tarixda qoladi.', { amount: formatSom(payment.amount_minor), date: formatInstant(payment.received_at) }) : undefined}
      confirmLabel={t('Bekor qilish')}
      loading={reverse.isPending}
      disabled={reason.trim().length < 3}
      error={error}
      onConfirm={() => payment && reverse.mutate(payment.id)}
    >
      <Field label={t('Sabab')}>
        <Textarea rows={2} value={tStored(reason)} onChange={e => setReason(e.target.value)} placeholder={t('Masalan: summa xato kiritilgan')} />
      </Field>
      <div className="flex flex-wrap gap-2">
        {REASONS.map(text => (
          <button key={text} type="button" onClick={() => { haptic('selection'); setReason(text) }} className="press rounded-full border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-[#b4bcc6]">{tStored(text)}</button>
        ))}
      </div>
    </ConfirmSheet>
  )
}
