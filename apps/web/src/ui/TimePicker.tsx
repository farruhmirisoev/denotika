import { useEffect, useRef, useState } from 'react'
import { Clock } from 'lucide-react'
import { Sheet } from './Sheet.tsx'
import { haptic } from '../lib/telegram.ts'
import { t } from '../lib/i18n.ts'

const pad = (n: number) => String(n).padStart(2, '0')
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i))
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i))

// Sleek replacement for <input type="time">: a field-like trigger opening a
// bottom sheet with scroll-snapping hour/minute columns. Value is HH:MM.
export function TimePicker({
  value, onChange, title = t('Vaqtni tanlang'), placeholder = t('Vaqtni tanlang'),
}: {
  value: string
  onChange: (value: string) => void
  title?: string
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [hour, setHour] = useState('09')
  const [minute, setMinute] = useState('00')
  const hourRef = useRef<HTMLDivElement>(null)
  const minuteRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    hourRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'center' })
    minuteRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'center' })
  }, [open])

  const openPicker = () => {
    const match = /^(\d{2}):(\d{2})$/.exec(value)
    setHour(match ? match[1] : '09')
    setMinute(match ? match[2] : '00')
    haptic('light')
    setOpen(true)
  }
  const commit = () => {
    haptic('success')
    onChange(`${hour}:${minute}`)
    setOpen(false)
  }

  return (
    <>
      <button
        type="button"
        className="input-trigger"
        data-placeholder={value ? undefined : 'true'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openPicker}
      >
        <span className="truncate tabular-nums">{value || placeholder}</span>
        <Clock size={18} className="shrink-0 text-hint" aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="section-title mb-2 text-center">{t('Soat')}</p>
            <div className="time-col" ref={hourRef}>
              {HOURS.map(item => (
                <button key={item} type="button" className="time-cell" data-selected={item === hour ? 'true' : undefined}
                  onClick={() => { haptic('selection'); setHour(item) }}>{item}</button>
              ))}
            </div>
          </div>
          <div>
            <p className="section-title mb-2 text-center">{t('Daqiqa')}</p>
            <div className="time-col" ref={minuteRef}>
              {MINUTES.map(item => (
                <button key={item} type="button" className="time-cell" data-selected={item === minute ? 'true' : undefined}
                  onClick={() => { haptic('selection'); setMinute(item) }}>{item}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-2xl font-bold tabular-nums">{hour}:{minute}</span>
          <button type="button" className="btn btn-primary" onClick={commit}>{t('Tayyor')}</button>
        </div>
      </Sheet>
    </>
  )
}
