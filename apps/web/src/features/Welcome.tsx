import type { ReactNode } from 'react'
import { t } from '../lib/i18n.ts'
import { Showcase } from './Showcase.tsx'

// The newcomer's page: the greeting, the tour, and the current step (phone
// number or name) at the bottom. Someone whose number is already confirmed
// starts at the name, so both steps carry the welcome. No logo or app name:
// the splash and Telegram's own bar have just shown them.
export function Welcome({ children }: { children: ReactNode }) {
  return (
    <div className="safe-top safe-bottom flex min-h-full flex-col">
      {/* Spare height is shared evenly above the greeting, below it and below the tour. */}
      <div className="stagger mx-auto flex w-full max-w-md flex-1 flex-col justify-between gap-5 px-4 pt-6 pb-4">
        <h1 className="my-auto text-center text-[clamp(1.2rem,6.4vw,1.75rem)] leading-tight font-bold">{t('Xush kelibsiz, Ustoz!')}</h1>
        <Showcase />
        <div className="mt-auto">{children}</div>
      </div>
    </div>
  )
}
