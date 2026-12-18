import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Bell, ChevronRight, Layers, Trophy, Users2 } from 'lucide-react'
import type { Group, Plan, Rule, Summary } from '@denotika/contracts'
import { api, fetchAll } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Card, Screen, Skeleton } from '../ui.tsx'
import type { LucideIcon } from 'lucide-react'
import { ProfileCard } from '../features/ProfileCard.tsx'
import { t } from '../lib/i18n.ts'

type Entry = { to: string; title: string; hint: string; icon: LucideIcon; meta?: string }

/** Ko‘proq: the less-frequent sections that no longer fit the tab bar. */
export function More() {
  const { coachId } = useAuth()
  // Same query keys as the sections themselves, so counts come from cache.
  const dashboard = useQuery({ queryKey: ['dashboard', coachId], queryFn: () => api<{ data: Summary }>('GET', '/dashboard') })
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })
  const plans = useQuery({ queryKey: ['plans', coachId], queryFn: () => fetchAll<Plan>('/plans') })
  const rules = useQuery({ queryKey: ['rules', coachId], queryFn: () => fetchAll<Rule>('/reminder-rules') })

  const activeRules = rules.data?.data.filter(rule => rule.enabled).length
  const activePlans = plans.data?.data.filter(plan => !plan.archived_at).length
  const entries: Entry[] = [
    { to: '/app/collections', title: t('Yig‘imlar'), hint: t('Turnir, imtihon va boshqa bir martalik to‘lovlar'), icon: Trophy, meta: dashboard.data ? t('{n} faol', { n: dashboard.data.data.active_collections }) : undefined },
    { to: '/app/reminders', title: t('Eslatmalar'), hint: t('Ota-onalarga avtomatik to‘lov eslatmalari'), icon: Bell, meta: activeRules !== undefined ? t('{n} yoqilgan', { n: activeRules }) : undefined },
    { to: '/app/groups', title: t('Guruhlar'), hint: t('O‘quvchilarni guruhlarga ajrating'), icon: Users2, meta: groups.data ? t('{n} ta', { n: groups.data.data.length }) : undefined },
    { to: '/app/plans', title: t('Rejalar'), hint: t('Oylik to‘lov tariflari'), icon: Layers, meta: activePlans !== undefined ? t('{n} ta', { n: activePlans }) : undefined },
  ]

  return (
    <Screen title={t('Ko‘proq')}>
      <ProfileCard />
      <div className="space-y-2.5">
        {entries.map(entry => {
          const Icon = entry.icon
          return (
            <Link key={entry.to} to={entry.to} className="press block">
              <Card className="flex items-center gap-3.5 px-3.5 py-3.5">
                <span className="flex h-11 w-11 flex-none items-center justify-center rounded-[13px] border border-border-strong bg-surface text-accent">
                  <Icon size={21} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{entry.title}</p>
                  <p className="truncate text-xs text-hint">{entry.hint}</p>
                </div>
                {entry.meta ? <span className="shrink-0 text-xs font-semibold text-hint">{entry.meta}</span> : <Skeleton className="h-3 w-10" />}
                <ChevronRight size={16} className="shrink-0 text-hint" aria-hidden="true" />
              </Card>
            </Link>
          )
        })}
      </div>
    </Screen>
  )
}
