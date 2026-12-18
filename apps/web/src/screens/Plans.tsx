import { useState } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { name as nameSchema, parseSom, planInput, type Plan } from '@denotika/contracts'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, ConfirmSheet, Empty, ErrorState, Field, IconButton, Input, ListSkeleton, Money, Screen, Sheet } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'
import { ArchivedItems } from '../features/ArchivedItems.tsx'
import { somInputValue } from '../lib/format.ts'
import { useBack } from '../lib/back.ts'
import { t } from '../lib/i18n.ts'

// Subscription price templates. Creating a student with a plan snapshots the
// price into a subscription; later plan edits never rewrite issued charges.
export function Plans() {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  useBack('/app/more')

  // 'new' or the plan being edited.
  const [editing, setEditing] = useState<Plan | 'new' | null>(null)
  const [removing, setRemoving] = useState(false)
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [error, setError] = useState<unknown>(null)

  const list = useQuery({ queryKey: ['plans', coachId], queryFn: () => fetchAll<Plan>('/plans') })
  const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['plans', coachId] }); void queryClient.invalidateQueries({ queryKey: ['students', coachId] }) }
  const minor = (() => { try { return parseSom(price.trim()) } catch { return '' } })()

  const plan = editing && editing !== 'new' ? editing : null
  const open = (next: Plan | 'new') => {
    haptic('light'); setError(null); setEditing(next)
    setName(next === 'new' ? '' : next.name); setPrice(next === 'new' ? '' : somInputValue(next.amount_minor))
  }
  const save = useMutation({
    mutationFn: () => {
      const parsed = planInput.safeParse({ name: name.trim(), amount_minor: minor })
      if (!parsed.success) throw new Error(t('Nom va narxni to‘g‘ri kiriting'))
      return plan ? api('PATCH', `/plans/${plan.id}`, parsed.data) : api('POST', '/plans', parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success'); setEditing(null); refresh()
    },
    onError: e => { setError(e); haptic('error') },
  })
  const remove = useMutation({
    mutationFn: () => api('PATCH', `/plans/${plan!.id}`, { archived: true }),
    onSuccess: () => { haptic('success'); setRemoving(false); setEditing(null); refresh() },
    onError: () => haptic('error'),
  })

  return (
    <Screen title={t('Rejalar')} subtitle={t('Oylik to‘lov shablonlari')} action={<IconButton label={t('Reja qo‘shish')} onClick={() => open('new')}><Plus size={22} strokeWidth={2.8} /></IconButton>}>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={plan ? t('Rejani tahrirlash') : t('Yangi reja')}>
          <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(null); save.mutate() }}>
            <Field label={t('Reja nomi')}>
              <Input value={name} onChange={e => setName(e.target.value)} placeholder={t('Standart oylik')} />
            </Field>
            <Field label={t('Narxi (so‘m)')} hint={plan ? t('Yangi narx yangi o‘quvchilar uchun. Hozirgi o‘quvchi narxini uning sahifasida o‘zgartiring.') : undefined}>
              <Input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder="500000" />
            </Field>
            {error ? <ErrorState error={error} /> : null}
            <Button type="submit" full loading={save.isPending} disabled={!nameSchema.safeParse(name.trim()).success || !minor}>{t('Saqlash')}</Button>
            {plan && <Button type="button" full variant="ghost" onClick={() => { remove.reset(); setRemoving(true) }}>{t('Rejani arxivlash')}</Button>}
          </form>
      </Sheet>
      <ConfirmSheet open={removing} onClose={() => setRemoving(false)} title={t('Rejani arxivlaysizmi?')}
        body={t('Yangi o‘quvchilarga tanlanmaydi. Shu rejadagi o‘quvchilarga oylik yozilishi davom etadi. Arxivdan qaytarish mumkin.')}
        confirmLabel={t('Arxivlash')} loading={remove.isPending} error={remove.error} onConfirm={() => remove.mutate()} />
      {list.isPending ? <ListSkeleton rows={3} avatar={false} /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {!list.data ? null : list.data.data.length === 0 ? (
        <Empty title={t('Rejalar yo‘q')} hint={t('Narx shablonini yarating — o‘quvchi qo‘shishda avtomatik to‘ldiriladi.')} action={<Button onClick={() => open('new')}>{t('Reja yaratish')}</Button>} />
      ) : (
        <div className="space-y-2">
          {list.data?.data.map(item => (
            <button key={item.id} type="button" aria-label={t('{name}: tahrirlash', { name: item.name })} onClick={() => open(item)} className="press block w-full text-left">
              <Card className="flex items-center gap-3">
                <p className="min-w-0 flex-1 truncate font-semibold">{item.name}</p>
                <Money value={item.amount_minor} className="shrink-0 font-bold" />
                <ChevronRight size={16} className="shrink-0 text-hint" aria-hidden="true" />
              </Card>
            </button>
          ))}
        </div>
      )}
      <ArchivedItems kind="plans" />
    </Screen>
  )
}