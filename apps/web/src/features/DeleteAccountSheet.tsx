import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { haptic } from '../lib/telegram.ts'
import { t } from '../lib/i18n.ts'
import { useAuth } from '../session.tsx'
import { ConfirmSheet } from '../ui.tsx'

/** Says what the coach loses and needs a tick before the button works. */
export function DeleteAccountSheet({ onClose }: { onClose: () => void }) {
  const { closeAccount } = useAuth()
  const navigate = useNavigate()
  const [understood, setUnderstood] = useState(false)
  const close = useMutation({
    mutationFn: closeAccount,
    onSuccess: () => { haptic('success'); void navigate('/app', { replace: true }) },
    onError: () => haptic('error'),
  })
  const notes = [
    t('Guruhlar, o‘quvchilar va to‘lovlar ilovadan yo‘qoladi'),
    t('Ota-onalar ma’lumotni ko‘rmaydi, eslatmalar to‘xtaydi'),
    t('Buni ilovada qaytarib bo‘lmaydi'),
    t('Ma’lumotlar arxivda saqlanadi'),
  ]
  return (
    <ConfirmSheet open title={t('Hisobni o‘chirish')} confirmLabel={t('O‘chirish')} onClose={onClose}
      onConfirm={() => close.mutate()} loading={close.isPending} disabled={!understood} error={close.error}>
      <ul className="list-disc space-y-1.5 pl-5 text-sm text-hint marker:text-danger">
        {notes.map(note => <li key={note}>{note}</li>)}
      </ul>
      <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
        <input type="checkbox" className="h-5 w-5 flex-none accent-accent" checked={understood} onChange={event => setUnderstood(event.target.checked)} />
        {t('Tushundim')}
      </label>
    </ConfirmSheet>
  )
}
