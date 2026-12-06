import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { name as nameSchema, parseSom, planInput, type Plan } from '@denotika/contracts'
import { api, idemKey, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Empty, ErrorState, Field, Input, Loading, Money, Screen } from '../ui.tsx'
import { haptic, useBackButton } from '../lib/telegram.ts'
import { useNavigate } from 'react-router-dom'

// Subscription price templates. Creating a student with a plan snapshots the
// price into a subscription; later plan edits never rewrite issued charges.
export function Plans() {
  const { coachId } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  useBackButton(() => navigate('/app/students'))

  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [error, setError] = useState('')

  const list = useQuery({ queryKey: ['plans', coachId], queryFn: () => api<Page<Plan>>('GET', '/plans') })
  const minor = (() => { try { return parseSom(price.trim()) } catch { return '' } })()

  const create = useMutation({
    mutationFn: () => {
      const parsed = planInput.safeParse({ name: name.trim(), amount_minor: minor })
      if (!parsed.success) throw new Error('Nom va narxni to‘g‘ri kiriting')
      return api('POST', '/plans', parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success'); setName(''); setPrice(''); setAdding(false); setError('')
      void queryClient.invalidateQueries({ queryKey: ['plans', coachId] })
    },
    onError: e => { setError((e as Error).message); haptic('error') },
  })

  return (
    <Screen title="Rejalar" subtitle="Oylik to‘lov shablonlari">
      <Button full onClick={() => setAdding(true)}>+ Yangi reja</Button>
      {adding && (
        <Card>
          <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(''); create.mutate() }}>
            <Field label="Reja nomi">
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="Standart oylik" />
            </Field>
            <Field label="Narxi (so‘m)">
              <Input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder="500000" />
            </Field>
            {error && <ErrorState message={error} />}
            <div className="flex gap-2">
              <Button type="submit" full loading={create.isPending} disabled={!nameSchema.safeParse(name.trim()).success || !minor}>Saqlash</Button>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>Bekor</Button>
            </div>
          </form>
        </Card>
      )}
      {list.isPending ? <Loading /> : null}
      {list.isError ? <ErrorState message={(list.error as Error).message} onRetry={() => void list.refetch()} /> : null}
      {list.data?.data.length === 0 && !adding ? (
        <Empty title="Rejalar yo‘q" hint="Narx shablonini yarating — o‘quvchi qo‘shishda avtomatik to‘ldiriladi." />
      ) : (
        <div className="space-y-2">
          {list.data?.data.map(plan => (
            <Card key={plan.id} className="flex items-center justify-between gap-3">
              <p className="truncate font-semibold">{plan.name}</p>
              <Money value={plan.amount_minor} className="shrink-0 font-bold" />
            </Card>
          ))}
        </div>
      )}
    </Screen>
  )
}