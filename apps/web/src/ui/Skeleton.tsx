import type { ReactNode } from 'react'
import { t } from '../lib/i18n.ts'

// Shape-matched placeholders so screens don't jump when data arrives.
export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />
}

/** Rows shaped like the app's avatar + two lines + trailing amount cards. */
export function ListSkeleton({ rows = 4, avatar = true }: { rows?: number; avatar?: boolean }) {
  return (
    <div className="space-y-2" role="status" aria-label={t('Yuklanmoqda')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="card flex items-center gap-3 px-3 py-2.5" style={{ opacity: 1 - i * 0.16 }}>
          {avatar && <Skeleton className="h-[42px] w-[42px] flex-none rounded-[13px]" />}
          <div className="min-w-0 flex-1 space-y-2 py-1">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-2.5 w-3/5" />
          </div>
          <Skeleton className="h-4 w-16 flex-none" />
        </div>
      ))}
    </div>
  )
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="safe-top min-h-full" role="status" aria-label={t('Yuklanmoqda')}>
      <div className="mx-auto max-w-md space-y-4 px-4 pt-5 pb-32">{children}</div>
    </div>
  )
}

/** Generic screen: title + subtitle + list. Used as the route fallback. */
export function ScreenSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <Frame>
      <div className="space-y-2.5 pb-1">
        <Skeleton className="h-7 w-1/2" />
        <Skeleton className="h-3 w-1/3" />
      </div>
      <ListSkeleton rows={rows} />
    </Frame>
  )
}

export function DashboardSkeleton() {
  return (
    <Frame>
      <div className="flex items-center gap-3">
        <Skeleton className="h-11 w-11 rounded-[14px]" />
        <div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/5" /><Skeleton className="h-3 w-1/4" /></div>
        <Skeleton className="h-11 w-11 rounded-2xl" />
      </div>
      <div className="card space-y-3.5 p-5">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-9 w-3/5" />
        <Skeleton className="h-2 w-full rounded-full" />
        <div className="flex justify-between"><Skeleton className="h-3 w-1/4" /><Skeleton className="h-3 w-1/3" /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0, 1].map(i => <div key={i} className="card space-y-2.5 p-3.5"><Skeleton className="h-2.5 w-1/2" /><Skeleton className="h-5 w-3/4" /><Skeleton className="h-2.5 w-1/3" /></div>)}
      </div>
      <Skeleton className="h-4 w-1/3" />
      <ListSkeleton rows={3} />
    </Frame>
  )
}

/** Profile-style detail: avatar header, balance card, actions, history. */
export function DetailSkeleton() {
  return (
    <Frame>
      <div className="flex items-center gap-3.5">
        <Skeleton className="h-[60px] w-[60px] rounded-[16px]" />
        <div className="flex-1 space-y-2.5"><Skeleton className="h-6 w-3/5" /><Skeleton className="h-3 w-2/5" /></div>
      </div>
      <div className="card space-y-3.5 p-5">
        <Skeleton className="h-3 w-1/4" />
        <Skeleton className="h-9 w-1/2" />
        <div className="grid grid-cols-2 gap-2.5"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
      </div>
      <div className="grid grid-cols-[1.45fr_1fr] gap-2.5"><Skeleton className="h-12 rounded-[14px]" /><Skeleton className="h-12 rounded-[14px]" /></div>
      <Skeleton className="h-4 w-1/3" />
      <ListSkeleton rows={2} avatar={false} />
    </Frame>
  )
}
