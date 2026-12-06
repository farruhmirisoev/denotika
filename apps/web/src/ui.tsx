import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react'
import { formatSom } from '@denotika/contracts'
import { haptic } from './lib/telegram.ts'

// Shared presentational primitives. All colors come from the design tokens in
// index.css (@theme), never hard-coded, so the UI follows the Telegram theme.

export function Screen({ children, title, subtitle }: { children: ReactNode; title?: string; subtitle?: string }) {
  return (
    <div className="safe-top min-h-full">
      <div className="mx-auto max-w-md px-4 pt-5 pb-28">
        {title && <h1 className="text-2xl font-bold tracking-tight">{title}</h1>}
        {subtitle && <p className="mt-1 text-sm text-hint">{subtitle}</p>}
        <div className="pop-in mt-5 space-y-4">{children}</div>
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

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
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
    <div className="flex items-center justify-center gap-2 py-10 text-hint" role="status">
      <Spinner />
      <span className="text-sm">{label}</span>
    </div>
  )
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-10 text-center">
      <p className="font-semibold">{title}</p>
      {hint && <p className="text-sm text-hint">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card border-danger/40 px-4 py-6 text-center">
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
    neutral: 'bg-surface text-hint',
    danger: 'bg-danger/12 text-danger',
    success: 'bg-success/12 text-success',
    warning: 'bg-warning/12 text-warning',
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
