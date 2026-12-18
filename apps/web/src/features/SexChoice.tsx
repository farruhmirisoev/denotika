import { haptic } from '../lib/telegram.ts'
import { SEX } from '../lib/students.ts'
import { t } from '../lib/i18n.ts'

/** Two toggle chips; tapping the chosen one again clears it (sex is optional). */
export function SexChoice({ value, onChange }: { value: 'male' | 'female' | null; onChange: (value: 'male' | 'female' | null) => void }) {
  return (
    <div role="group" aria-label={t('Jinsi')}>
      <span className="label">{t('Jinsi')}</span>
      <div className="flex gap-2">
        {(['male', 'female'] as const).map(id => (
          <button key={id} type="button" aria-pressed={value === id}
            onClick={() => { haptic('selection'); onChange(value === id ? null : id) }}
            className={`press min-h-[44px] flex-1 rounded-[14px] border text-sm font-semibold ${value === id ? 'border-accent bg-accent text-accent-text' : 'border-border-strong bg-bg text-hint'}`}>
            {SEX[id]}
          </button>
        ))}
      </div>
    </div>
  )
}
