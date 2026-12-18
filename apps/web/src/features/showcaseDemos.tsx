import type { CSSProperties, ReactNode } from 'react'
import { Check, PiggyBank, Trophy } from 'lucide-react'
import { formatSom } from '@denotika/contracts/money'
import { defaultReminder, previewReminder, reminderAmount, reminderDate } from '@denotika/contracts/reminder'
import { dateNames } from '../i18n/dates.ts'
import { language, t } from '../lib/i18n.ts'
import { Avatar, Chip, Eyebrow, LogoTile } from '../ui.tsx'

// The moving pictures in the feature tour: plain markup whose parts appear on a
// timeline. <Show at={600}> comes in 600 ms after the card is in view.
const FEE = '45000000'
const at = (ms: number, more?: CSSProperties) => ({ '--at': `${ms}ms`, ...more }) as CSSProperties

function Show({ at: ms, children, className = '' }: { at: number; children: ReactNode; className?: string }) {
  return <div className={`demo-in ${className}`} style={at(ms)}>{children}</div>
}

/** `from` gives way to `to` in the same spot. */
function Swap({ at: ms, from, to, end }: { at: number; from: ReactNode; to: ReactNode; end?: boolean }) {
  return (
    <span className={`inline-grid items-center ${end ? 'justify-items-end' : 'justify-items-start'}`}>
      <span className="demo-out col-start-1 row-start-1" style={at(ms)}>{from}</span>
      <span className="demo-in col-start-1 row-start-1" style={at(ms + 150)}>{to}</span>
    </span>
  )
}

function Sum({ minor, sign = '', className = '' }: { minor: string; sign?: string; className?: string }) {
  return <span className={`num whitespace-nowrap ${className}`}>{sign}{formatSom(minor)} <span className="text-xs font-semibold text-hint">{t('so‘m')}</span></span>
}

export function AttendanceDemo() {
  const rows = [
    { name: 'Jasur Nazarov', chip: <Chip tone="success">{t('Keldi')}</Chip> },
    { name: 'Malika Karimova', chip: <Chip tone="warning">{t('Kechikdi')}</Chip> },
    { name: 'Sardor Aliyev', chip: <Chip tone="danger">{t('Kelmadi')}</Chip> },
  ]
  return (
    <div className="space-y-2.5">
      {rows.map(({ name, chip }, index) => (
        <div key={name} className="flex items-center gap-3">
          <Avatar name={name} size={36} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</span>
          <Show at={500 + index * 600}>{chip}</Show>
        </div>
      ))}
    </div>
  )
}

export function PaymentDemo() {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Eyebrow>{t('Joriy qarz')}</Eyebrow>
        <Swap end at={1500} from={<Chip tone="danger">{t('Muddati o‘tgan')}</Chip>} to={<Chip tone="success">{t('Yopilgan|debt')}</Chip>} />
      </div>
      <Swap at={1500} from={<Sum minor={FEE} className="text-3xl text-danger" />} to={<Sum minor="0" className="text-3xl text-accent" />} />
      <Show at={700} className="flex items-center gap-2.5 rounded-xl bg-surface px-3 py-2.5 text-sm">
        <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-accent/14 text-accent"><Check size={14} strokeWidth={3} /></span>
        <span className="min-w-0 flex-1 truncate text-hint">{t('Naqd')}</span>
        <Sum minor={FEE} sign="+" />
      </Show>
    </div>
  )
}

export function ReminderDemo() {
  // The text parents really get, in the reader's language.
  const message = previewReminder(defaultReminder(language()), {
    student_name: 'Jasur', amount_due: reminderAmount(FEE), due_date: reminderDate('2026-01-05', language()), coach_name: 'Aziz Karimov',
  })
  return (
    <div className="flex items-end gap-2">
      <LogoTile size={30} />
      <div className="grid min-w-0 flex-1 items-end">
        <span className="demo-out col-start-1 row-start-1 inline-flex gap-1 justify-self-start rounded-2xl rounded-bl-md bg-surface px-3.5 py-3" style={at(1100)}>
          {[0, 1, 2].map(dot => <span key={dot} className="demo-dot h-1.5 w-1.5 rounded-full bg-hint" style={at(dot * 160)} />)}
        </span>
        <Show at={1250} className="col-start-1 row-start-1 rounded-2xl rounded-bl-md bg-surface px-3.5 py-2.5">
          <p className="text-xs font-semibold text-accent">Denotika</p>
          <p className="mt-0.5 text-[0.8rem] leading-snug">{message}</p>
          <p className="mt-0.5 text-right text-[0.68rem] tabular-nums text-hint">10:00</p>
        </Show>
      </div>
    </div>
  )
}

export function ScheduleDemo() {
  const groups = { a: { name: 'U-12', time: '17:00', tone: 'bg-accent text-accent-text' }, b: { name: 'U-16', time: '18:30', tone: 'bg-text text-bg' } }
  const week = ['a', 'b', 'a', 'b', 'a', 'b', null] as const
  return (
    <div className="grid grid-cols-7 gap-1">
      {week.map((group, index) => (
        <div key={index} className="space-y-1.5 text-center">
          <p className="text-[0.68rem] font-bold uppercase text-hint">{dateNames().daysShort[index]}</p>
          <div className="relative h-24 rounded-lg bg-surface">
            {group && (
              <Show at={300 + index * 220} className={`absolute inset-x-0 rounded-md py-1.5 whitespace-nowrap ${group === 'a' ? 'top-0' : 'bottom-0'} ${groups[group].tone}`}>
                <p className="text-[0.66rem] leading-tight font-bold">{groups[group].name}</p>
                <p className="text-[0.6rem] leading-tight tracking-tight tabular-nums">{groups[group].time}</p>
              </Show>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

export function BalanceDemo() {
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-accent/25 bg-accent/8 px-3.5 py-3">
        <p className="flex items-center gap-1.5 text-xs text-hint"><PiggyBank size={15} className="text-accent" />{t('Balans (oldindan)')}</p>
        <div className="mt-1"><Swap at={1500} from={<Sum minor="90000000" sign="+" className="text-2xl text-accent" />} to={<Sum minor={FEE} sign="+" className="text-2xl text-accent" />} /></div>
      </div>
      <Show at={600} className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3.5 py-2.5 text-sm">
        <span className="min-w-0 truncate">{dateNames().long[1]} <span className="num ml-1">{formatSom(FEE)}</span></span>
        <Swap end at={1500} from={<Chip>{t('Kutilmoqda')}</Chip>} to={<Chip tone="success">{t('To‘langan')}</Chip>} />
      </Show>
    </div>
  )
}

export function CollectionDemo() {
  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-surface text-accent"><Trophy size={19} /></span>
        <span className="min-w-0 flex-1 truncate font-semibold">{t('Turnir')}</span>
        <span className="num text-xl">
          <Swap end at={900} from="9 / 15" to={<Swap end at={1800} from="12 / 15" to={<span className="text-accent">15 / 15</span>} />} />
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface"><div className="demo-fill h-full rounded-full bg-accent" style={at(800)} /></div>
      <div className="flex gap-1.5">
        {['Jasur Nazarov', 'Malika Karimova', 'Sardor Aliyev', 'Laylo Yusupova', 'Bekzod Tosh'].map((name, index) => (
          <Show key={name} at={700 + index * 280}><Avatar name={name} size={36} status="paid" /></Show>
        ))}
      </div>
    </div>
  )
}
