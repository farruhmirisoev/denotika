import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ChevronDown } from 'lucide-react'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { haptic } from '../lib/telegram.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, ErrorState } from '../ui.tsx'
import { t } from '../lib/i18n.ts'

/** What the coach archived, at the foot of a list, each with a way back. Shows nothing when empty. */
export function ArchivedItems({ kind }: { kind: 'groups' | 'plans' }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const list = useQuery({ queryKey: [kind, coachId, 'archived'], queryFn: () => fetchAll<{ id: string; name: string }>(`/${kind}?archived=true`) })
  const restore = useMutation({
    mutationFn: (id: string) => kind === 'groups' ? api('POST', `/groups/${id}/restore`, {}, idemKey()) : api('PATCH', `/plans/${id}`, { archived: false }),
    onSuccess: () => { haptic('success'); for (const key of [kind, 'students']) void queryClient.invalidateQueries({ queryKey: [key, coachId] }) },
    onError: () => haptic('error'),
  })
  const items = list.data?.data ?? []
  if (items.length === 0) return null
  return (
    <section className="space-y-2">
      <button type="button" aria-expanded={open} onClick={() => { haptic('light'); setOpen(!open) }} className="press flex min-h-11 w-full items-center gap-2 px-1 text-sm font-semibold text-hint">
        <Archive size={16} aria-hidden="true" />{t('Arxiv')} · {items.length}
        <ChevronDown size={16} className={`ml-auto transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && items.map(item => (
        <Card key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <p className="truncate text-sm font-semibold text-hint">{item.name}</p>
          <Button variant="ghost" loading={restore.isPending && restore.variables === item.id} onClick={() => restore.mutate(item.id)}>{t('Qaytarish|restore')}</Button>
        </Card>
      ))}
      {restore.isError ? <ErrorState error={restore.error} /> : null}
    </section>
  )
}
