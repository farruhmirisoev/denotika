import { useState } from 'react'
import { Select } from '../ui.tsx'

const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr']
const pad = (n: number) => String(n).padStart(2, '0')

/** Day / month / year pickers: a calendar is a poor fit for dates years back.
 * Emits an ISO date once all three are picked, '' while incomplete; the day is
 * clamped to the month's length (31 Fevral → 28/29). */
export function BirthDateField({ value, onChange, label, minYear = 1940 }: { value: string; onChange: (value: string) => void; label: string; minYear?: number }) {
  const [parts, setParts] = useState(() => {
    const [y = '', m = '', d = ''] = value ? value.split('-') : []
    return { y, m: m ? String(Number(m)) : '', d: d ? String(Number(d)) : '' }
  })
  const thisYear = new Date().getFullYear()
  const set = (patch: Partial<typeof parts>) => {
    const next = { ...parts, ...patch }
    if (next.y && next.m && next.d) {
      const last = new Date(Number(next.y), Number(next.m), 0).getDate()
      if (Number(next.d) > last) next.d = String(last)
      onChange(`${next.y}-${pad(Number(next.m))}-${pad(Number(next.d))}`)
    } else onChange('')
    setParts(next)
  }
  return (
    // A plain group, not <label>: a label forwards clicks to its first button.
    <div role="group" aria-label={label}>
    <span className="label">{label}</span>
    <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.35fr)_minmax(0,1fr)] gap-2 [&_.input-trigger]:min-w-0 [&_.input-trigger]:justify-center [&_.input-trigger]:px-2 [&_.input-trigger_svg]:hidden">
      <Select value={parts.d} onChange={d => set({ d })} title="Kun" placeholder="Kun"
        options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} />
      <Select value={parts.m} onChange={m => set({ m })} title="Oy" placeholder="Oy"
        options={MONTHS.map((label, i) => ({ value: String(i + 1), label }))} />
      <Select value={parts.y} onChange={y => set({ y })} title="Yil" placeholder="Yil"
        options={Array.from({ length: thisYear - minYear + 1 }, (_, i) => String(thisYear - i)).map(y => ({ value: y, label: y }))} />
    </div>
    </div>
  )
}
