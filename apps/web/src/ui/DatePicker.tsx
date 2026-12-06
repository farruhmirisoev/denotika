import { useState } from 'react'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import { Sheet } from './Sheet.tsx'
import { haptic } from '../lib/telegram.ts'
import { parseISODate } from '../lib/format.ts'

const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr']
const DOW = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya']
const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`

// Sleek replacement for <input type="date">: a field-like trigger opening a
// themed calendar bottom sheet. Value is an ISO YYYY-MM-DD string.
export function DatePicker({
  value, onChange, min, title = 'Sanani tanlang', placeholder = 'Sanani tanlang',
}: {
  value: string
  onChange: (value: string) => void
  min?: string
  title?: string
  placeholder?: string
}) {
  const selected = parseISODate(value)
  const today = new Date()
  const [open, setOpen] = useState(false)
  const [view, setView] = useState(() => ({ y: selected?.y ?? today.getFullYear(), m: selected?.m ?? today.getMonth() }))

  const firstWeekday = (new Date(view.y, view.m, 1).getDay() + 6) % 7
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate()
  const todayISO = iso(today.getFullYear(), today.getMonth(), today.getDate())
  const label = selected ? `${selected.d} ${MONTHS[selected.m]} ${selected.y}` : placeholder

  const shift = (delta: number) => {
    haptic('light')
    setView(prev => {
      const next = new Date(prev.y, prev.m + delta, 1)
      return { y: next.getFullYear(), m: next.getMonth() }
    })
  }
  const pick = (day: number) => {
    haptic('selection')
    onChange(iso(view.y, view.m, day))
    setOpen(false)
  }

  return (
    <>
      <button
        type="button"
        className="input-trigger"
        data-placeholder={selected ? undefined : 'true'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          haptic('light')
          if (selected) setView({ y: selected.y, m: selected.m })
          setOpen(true)
        }}
      >
        <span className="truncate">{label}</span>
        <Calendar size={18} className="shrink-0 text-hint" aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        <div className="mb-3 flex items-center justify-between">
          <button type="button" className="cal-nav" onClick={() => shift(-1)} aria-label="Oldingi oy"><ChevronLeft size={18} /></button>
          <span className="text-sm font-bold">{MONTHS[view.m]} {view.y}</span>
          <button type="button" className="cal-nav" onClick={() => shift(1)} aria-label="Keyingi oy"><ChevronRight size={18} /></button>
        </div>
        <div className="cal-grid mb-1">
          {DOW.map(day => <span key={day} className="cal-dow">{day}</span>)}
        </div>
        <div className="cal-grid">
          {Array.from({ length: firstWeekday }).map((_, index) => <span key={`blank-${index}`} />)}
          {Array.from({ length: daysInMonth }).map((_, index) => {
            const day = index + 1
            const dayISO = iso(view.y, view.m, day)
            const disabled = !!min && dayISO < min
            return (
              <button
                key={day}
                type="button"
                className="cal-day"
                disabled={disabled}
                data-selected={dayISO === value ? 'true' : undefined}
                data-today={dayISO === todayISO ? 'true' : undefined}
                aria-label={`${day} ${MONTHS[view.m]} ${view.y}`}
                aria-pressed={dayISO === value}
                onClick={() => pick(day)}
              >
                {day}
              </button>
            )
          })}
        </div>
      </Sheet>
    </>
  )
}
