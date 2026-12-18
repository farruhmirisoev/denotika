import { useId, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Sheet } from './Sheet.tsx'
import { haptic } from '../lib/telegram.ts'
import { t } from '../lib/i18n.ts'

export type Option = { value: string; label: string }

// Sleek replacement for the native <select>: a field-like trigger that opens a
// bottom sheet of options with a checkmark on the active one.
export function Select({
  value, onChange, options, placeholder = t('Tanlang…'), title = t('Tanlang'), disabled,
}: {
  value: string
  onChange: (value: string) => void
  options: Option[]
  placeholder?: string
  title?: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const labelId = useId()
  const selected = options.find(option => option.value === value)

  return (
    <>
      <button
        type="button"
        className="input-trigger"
        data-placeholder={selected ? undefined : 'true'}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={labelId}
        onClick={() => { haptic('light'); setOpen(true) }}
      >
        <span id={labelId} className="truncate">{selected ? selected.label : placeholder}</span>
        <ChevronDown size={18} className="shrink-0 text-hint" aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        <div className="space-y-1" role="listbox" aria-label={title}>
          {options.map(option => {
            const active = option.value === value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={active}
                className="option-row"
                data-selected={active ? 'true' : undefined}
                onClick={() => { haptic('selection'); onChange(option.value); setOpen(false) }}
              >
                <span className="truncate">{option.label}</span>
                {active && <Check size={18} className="shrink-0 text-accent" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      </Sheet>
    </>
  )
}
