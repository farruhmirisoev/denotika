import type { ReactNode } from 'react'
import { Logo } from '../ui.tsx'
import { t } from '../lib/i18n.ts'
import { Showcase } from './Showcase.tsx'

// The newcomer's page: brand on top, the tour centered, and the current step
// (phone number or name) at the bottom. Someone whose number is already
// confirmed starts at the name, so both steps carry the welcome.
export function Welcome({ children }: { children: ReactNode }) {
  return (
    <div className="safe-top safe-bottom flex min-h-full flex-col">
      <div className="stagger mx-auto flex w-full max-w-md flex-1 flex-col px-4 pt-5 pb-4">
        <header className="flex items-center gap-3">
          <Logo size={48} animated className="flex-none" />
          <div className="min-w-0">
            <h1 className="display text-[1.6rem] leading-none">Denotika</h1>
            <p className="mt-1 truncate text-sm text-hint">{t('Sport murabbiylari uchun ilova')}</p>
          </div>
        </header>
        <div className="my-auto space-y-3 pt-3 pb-4">
          <p className="text-center text-lg leading-tight font-semibold">{t('Xush kelibsiz, Ustoz!')}</p>
          <Showcase />
        </div>
        {children}
      </div>
    </div>
  )
}
