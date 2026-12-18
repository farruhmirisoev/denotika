import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Check, ChevronRight } from 'lucide-react'
import type { Group, Plan } from '@denotika/contracts'
import { fetchAll } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Card, Chip, SectionTitle } from '../ui.tsx'
import { t } from '../lib/i18n.ts'

// Dashboard card for a new coach: the four things to set up, in order, each
// ticked off as it is done. Disappears once all four are done.
export function FirstSteps({ studentCount }: { studentCount: number }) {
  const { coachId } = useAuth()
  // Same cache keys as the Guruhlar and Rejalar screens.
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })
  const plans = useQuery({ queryKey: ['plans', coachId], queryFn: () => fetchAll<Plan>('/plans') })
  if (groups.isPending || plans.isPending || groups.isError || plans.isError) return null

  const groupList = groups.data.data
  const unscheduled = groupList.find(group => !group.schedule?.length)
  const steps = [
    { title: t('Guruh yarating'), hint: t('Masalan: U-12 yoki kattalar'), to: '/app/groups', done: groupList.length > 0 },
    { title: t('Dars vaqtini belgilang'), hint: t('Davomat shu jadval bo‘yicha olinadi'), to: unscheduled ? `/app/groups/${unscheduled.id}` : '/app/groups', done: groupList.some(group => group.schedule?.length) },
    { title: t('Oylik narxni kiriting'), hint: t('To‘lov har oy o‘zi hisoblanadi'), to: '/app/plans', done: plans.data.data.length > 0 },
    { title: t('O‘quvchi qo‘shing'), hint: t('Ota-onasi Telegram orqali ulanadi'), to: '/app/students', done: studentCount > 0 },
  ]
  const doneCount = steps.filter(step => step.done).length
  if (doneCount === steps.length) return null
  const next = steps.findIndex(step => !step.done)

  return (
    <section aria-label={t('Boshlash uchun')}>
      <SectionTitle action={<Chip>{doneCount} / {steps.length}</Chip>}>{t('Boshlash uchun')}</SectionTitle>
      <div className="space-y-2">
        {steps.map((step, index) => (
          <Link key={step.title} to={step.to} className="press block">
            <Card className={`flex items-center gap-3 px-3.5 py-3 ${index === next ? 'border-accent/50' : ''} ${step.done ? 'opacity-60' : ''}`}>
              <span
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${step.done ? 'bg-accent text-accent-text' : index === next ? 'border border-accent text-accent' : 'border border-border-strong text-hint'}`}
                aria-hidden="true"
              >
                {step.done ? <Check size={16} strokeWidth={3} /> : index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`truncate font-semibold ${step.done ? 'line-through' : ''}`}>{step.title}</p>
                <p className="truncate text-xs text-hint">{step.done ? t('Bajarildi') : step.hint}</p>
              </div>
              <ChevronRight size={16} className="shrink-0 text-hint" aria-hidden="true" />
            </Card>
          </Link>
        ))}
      </div>
    </section>
  )
}
