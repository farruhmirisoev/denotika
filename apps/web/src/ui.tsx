import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react'
import { formatSom } from '@denotika/contracts/money'
import { haptic } from './lib/telegram.ts'
import { Logo } from './ui/Logo.tsx'

// Shared presentational primitives. All colors come from the Night Session
// brand tokens in index.css (@theme), never hard-coded.

export function Screen({ children, title, subtitle, action }: { children: ReactNode; title?: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="safe-top min-h-full">
      <div className="mx-auto max-w-md px-4 pt-5 pb-32">
        {(title || action) && (
          <header className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              {title && <h1 className="display truncate text-[1.75rem] leading-[1.05]">{title}</h1>}
              {subtitle && <p className="mt-1.5 truncate text-sm text-hint">{subtitle}</p>}
            </div>
            {action}
          </header>
        )}
        <div className="stagger mt-5 space-y-4">{children}</div>
      </div>
    </div>
  )
}

type ButtonProps = {
  children: ReactNode
  onClick?: () => void
  variant?: 'primary' | 'ghost' | 'danger'
  disabled?: boolean
  loading?: boolean
  type?: 'button' | 'submit'
  full?: boolean
}
export function Button({ children, onClick, variant = 'primary', disabled, loading, type = 'button', full }: ButtonProps) {
  const classes = ['btn', variant === 'primary' ? 'btn-primary' : variant === 'danger' ? 'btn-danger' : 'btn-ghost', full ? 'w-full' : ''].join(' ')
  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      onClick={() => { haptic('light'); onClick?.() }}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card p-4 ${className}`}>{children}</div>
}

/** Square Volt icon button for a screen's primary action (e.g. add). */
export function IconButton({ label, onClick, children, tone = 'accent' }: { label: string; onClick?: () => void; children: ReactNode; tone?: 'accent' | 'ghost' }) {
  const cls = tone === 'accent'
    ? 'bg-accent text-accent-text shadow-[var(--shadow-accent)]'
    : 'border border-border-strong bg-card text-text'
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => { haptic('light'); onClick?.() }}
      className={`press inline-flex h-12 w-12 flex-none items-center justify-center rounded-2xl ${cls}`}
    >
      {children}
    </button>
  )
}

/** Initials badge for a person; `status` adds a corner dot. */
export function Avatar({ name, size = 42, status }: { name: string; size?: number; status?: 'paid' | 'debt' | 'idle' }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('') || '?'
  const dot = status === 'debt' ? 'bg-flare' : status === 'paid' ? 'bg-accent' : 'bg-[#5a626e]'
  return (
    <span
      className="num relative inline-flex flex-none items-center justify-center rounded-[13px] border border-border-strong bg-surface text-text"
      style={{ width: size, height: size, fontSize: size * 0.34 }}
      aria-hidden="true"
    >
      {initials}
      {status && <span className={`absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full border-2 border-card ${dot}`} />}
    </span>
  )
}

/** Thin progress bar that fills from the left when it mounts. */
export function Progress({ value, tone = 'accent', className = '' }: { value: number; tone?: 'accent' | 'flare'; className?: string }) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  return (
    <div className={`h-2 overflow-hidden rounded-full bg-surface ${className}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
      <div className={`bar-fill h-full rounded-full ${tone === 'flare' ? 'bg-flare' : 'bg-accent'}`} style={{ width: `${pct * 100}%` }} />
    </div>
  )
}

/** Segmented control (radio group) for 2–4 short options. */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (value: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1.5 rounded-2xl border border-border-strong bg-bg p-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(option => {
        const on = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => { haptic('selection'); onChange(option.value) }}
            className={`press min-h-11 rounded-xl px-2 text-sm font-semibold transition-colors ${on ? 'bg-text text-bg' : 'text-hint'}`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/** Uppercase meta label used above numbers in stat tiles. */
export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-hint ${className}`}>{children}</span>
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-hint">{hint}</span>}
    </label>
  )
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`input ${props.className ?? ''}`} />
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`input ${props.className ?? ''}`} />
}

export { Select, type Option } from './ui/Select.tsx'
export { DatePicker } from './ui/DatePicker.tsx'
export { TimePicker } from './ui/TimePicker.tsx'
export { Sheet } from './ui/Sheet.tsx'
export { Logo, LogoTile, Splash, Wordmark } from './ui/Logo.tsx'

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2 px-0.5">
      <h2 className="section-title">{children}</h2>
      {action}
    </div>
  )
}

export function Spinner() {
  return (
    <span
      className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent align-[-2px]"
      aria-hidden="true"
    />
  )
}

export function Loading({ label = 'Yuklanmoqda…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 py-10 text-hint" role="status">
      <span className="text-accent"><Spinner /></span>
      <span className="text-sm">{label}</span>
    </div>
  )
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 border-dashed px-6 py-10 text-center">
      <Logo size={34} />
      <p className="mt-1 font-semibold">{title}</p>
      {hint && <p className="text-sm text-hint">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card border-flare/40 bg-flare/8 px-4 py-5 text-center">
      <p className="font-semibold text-danger">Xatolik</p>
      <p className="mt-1 text-sm text-hint">{message}</p>
      {onRetry && <div className="mt-3 flex justify-center"><Button variant="ghost" onClick={onRetry}>Qayta urinish</Button></div>}
    </div>
  )
}

export function Money({ value, className = '' }: { value: string; className?: string }) {
  return <span className={className}>{formatSom(value)} so‘m</span>
}

export function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'danger' | 'success' | 'warning' }) {
  const tones: Record<string, string> = {
    neutral: 'border border-border-strong bg-surface text-[#b4bcc6]',
    danger: 'bg-flare/15 text-danger',
    success: 'bg-accent text-accent-text',
    warning: 'bg-warning/14 text-warning',
  }
  return <span className={`chip ${tones[tone]}`}>{children}</span>
}

export function Row({ label, value, tone }: { label: string; value: ReactNode; tone?: 'danger' | 'success' }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="text-sm text-hint">{label}</span>
      <span className={`text-sm font-semibold ${tone === 'danger' ? 'text-danger' : tone === 'success' ? 'text-success' : ''}`}>{value}</span>
    </div>
  )
}
