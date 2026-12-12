import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { name as nameSchema, parseSom, planInput, type Plan } from '@denotika/contracts'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Empty, ErrorState, Field, IconButton, Input, ListSkeleton, Money, Screen, Sheet } from '../ui.tsx'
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
  const [error, setError] = useState<unknown>(null)

  const list = useQuery({ queryKey: ['plans', coachId], queryFn: () => fetchAll<Plan>('/plans') })
  const minor = (() => { try { return parseSom(price.trim()) } catch { return '' } })()

  const create = useMutation({
    mutationFn: () => {
      const parsed = planInput.safeParse({ name: name.trim(), amount_minor: minor })
      if (!parsed.success) throw new Error('Nom va narxni to‘g‘ri kiriting')
      return api('POST', '/plans', parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success'); setName(''); setPrice(''); setAdding(false); setError(null)
      void queryClient.invalidateQueries({ queryKey: ['plans', coachId] })
    },
    onError: e => { setError(e); haptic('error') },
  })

  return (
    <Screen title="Rejalar" subtitle="Oylik to‘lov shablonlari" action={<IconButton label="Reja qo‘shish" onClick={() => setAdding(true)}><Plus size={22} strokeWidth={2.8} /></IconButton>}>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Yangi reja">
          <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(null); create.mutate() }}>
            <Field label="Reja nomi">
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="Standart oylik" />
            </Field>
            <Field label="Narxi (so‘m)">
              <Input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder="500000" />
            </Field>
            {error ? <ErrorState error={error} /> : null}
            <Button type="submit" full loading={create.isPending} disabled={!nameSchema.safeParse(name.trim()).success || !minor}>Saqlash</Button>
          </form>
      </Sheet>
      {list.isPending ? <ListSkeleton rows={3} avatar={false} /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {!list.data ? null : list.data.data.length === 0 ? (
        <Empty title="Rejalar yo‘q" hint="Narx shablonini yarating — o‘quvchi qo‘shishda avtomatik to‘ldiriladi." action={<Button onClick={() => setAdding(true)}>Reja yaratish</Button>} />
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