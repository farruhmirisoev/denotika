import { useState, type ComponentProps, type InputHTMLAttributes, type ReactNode } from 'react'
import { Check, Search as SearchIcon, Undo2 } from 'lucide-react'
import { formatSom } from '@denotika/contracts/money'
import { haptic } from './lib/telegram.ts'
import { errorMessage } from './lib/errors.ts'
import { heroSize } from './lib/money.ts'
import { BrandLoader, Logo, RunLoader } from './ui/Logo.tsx'
import { Sheet } from './ui/Sheet.tsx'
import { t } from './lib/i18n.ts'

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
      {loading ? <RunLoader size={18} /> : null}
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

/** Photo (when `src` loads) or initials badge for a person; `status` adds a corner dot. */
export function Avatar({ name, size = 42, status, src }: { name: string; size?: number; status?: 'paid' | 'debt' | 'idle'; src?: string | null }) {
  const [failed, setFailed] = useState<string | null>(null)
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('') || '?'
  const dot = status === 'debt' ? 'bg-flare' : status === 'paid' ? 'bg-accent' : 'bg-[#5a626e]'
  const showPhoto = !!src && failed !== src
  return (
    <span
      className="num relative inline-flex flex-none items-center justify-center rounded-[13px] border border-border-strong bg-surface text-text"
      style={{ width: size, height: size, fontSize: size * 0.34, borderRadius: size >= 64 ? 22 : 13 }}
      aria-hidden="true"
    >
      {showPhoto
        ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} className="h-full w-full object-cover" style={{ borderRadius: 'inherit' }} />
        : initials}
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

/** Compact payment state for list rows: an icon with an accessible name (and a
 * tooltip) instead of a wide chip. The row's strikethrough and reason line carry the detail. */
export function PaymentStatus({ reversed }: { reversed: boolean }) {
  const label = reversed ? t('Bekor qilingan') : t('Qabul qilindi')
  return (
    <span role="img" aria-label={label} title={label}
      className={`flex h-9 w-9 flex-none items-center justify-center rounded-full ${reversed ? 'bg-danger/14 text-danger' : 'bg-accent/14 text-accent'}`}>
      {reversed ? <Undo2 size={17} strokeWidth={2.4} aria-hidden="true" /> : <Check size={17} strokeWidth={2.6} aria-hidden="true" />}
    </span>
  )
}

/** Group fill: bar plus "8 / 12 · 4 bo‘sh o‘rin". Flare when full. */
export function SeatBar({ count, capacity, label, full }: { count: number; capacity: number; label: string; full: boolean }) {
  return (
    <div className="space-y-1.5">
      <Progress value={count / capacity} tone={full ? 'flare' : 'accent'} />
      <p className={`text-xs ${full ? 'text-warning' : 'text-hint'}`}>{label}</p>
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

export function Textarea(props: ComponentProps<'textarea'>) {
  return <textarea {...props} className={`input ${props.className ?? ''}`} />
}

export { Select, type Option } from './ui/Select.tsx'
export { DatePicker } from './ui/DatePicker.tsx'
export { TimePicker } from './ui/TimePicker.tsx'
export { Sheet } from './ui/Sheet.tsx'
export { BrandLoader, Logo, LogoTile, RunLoader, Splash, Wordmark } from './ui/Logo.tsx'
export { Skeleton, ListSkeleton, DetailSkeleton, DashboardSkeleton, ScreenSkeleton } from './ui/Skeleton.tsx'

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2 px-0.5">
      <h2 className="section-title">{children}</h2>
      {action}
    </div>
  )
}

/** Inline brand spinner (kept as Spinner for small inline waits). */
export function Spinner() {
  return <RunLoader size={18} className="inline-block align-[-3px]" />
}

/** Route/first-load fallback. Prefer a shape-matched skeleton where possible. */
export function Loading({ label }: { label?: string }) {
  return <BrandLoader label={label} />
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

export function ErrorState({ error, message, onRetry }: { error?: unknown; message?: string; onRetry?: () => void }) {
  const text = message ?? errorMessage(error)
  return (
    <div className="card border-flare/40 bg-flare/8 px-4 py-4 text-center" role="alert">
      <p className="text-sm text-text">{text}</p>
      {onRetry && <div className="mt-3 flex justify-center"><Button variant="ghost" onClick={onRetry}>{t('Qayta urinish')}</Button></div>}
    </div>
  )
}

/** Big scoreboard number with a unit; shrinks for long sums (100 mln+). */
export function HeroAmount({ minor, tone = 'text' }: { minor: string; tone?: 'accent' | 'danger' | 'text' }) {
  const text = formatSom(minor)
  const color = tone === 'accent' ? 'text-accent' : tone === 'danger' ? 'text-danger' : 'text-text'
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <span className={`num leading-none ${heroSize(text)} ${color}`}>{text}</span>
      <span className="text-sm font-semibold text-hint">{t('so‘m')}</span>
    </p>
  )
}

/** On/off toggle. */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="switch disabled:opacity-50"
      onClick={() => { haptic('selection'); onChange(!checked) }}
    />
  )
}

/** "Show more" control for paged lists. */
export function LoadMore({ hasMore, loading, onClick }: { hasMore?: boolean; loading?: boolean; onClick: () => void }) {
  if (!hasMore) return null
  return <Button variant="ghost" full loading={loading} onClick={onClick}>{t('Yana ko‘rsatish')}</Button>
}

/** Bottom-sheet confirmation for destructive or irreversible actions. */
export function ConfirmSheet({ open, title, body, confirmLabel, onConfirm, onClose, loading, disabled, error, children }: {
  open: boolean; title: string; body?: ReactNode; confirmLabel: string; onConfirm: () => void; onClose: () => void
  loading?: boolean; disabled?: boolean; error?: unknown; children?: ReactNode
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        {body && <p className="text-sm text-hint">{body}</p>}
        {children}
        {error ? <ErrorState error={error} /> : null}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" full onClick={onClose}>{t('Ortga')}</Button>
          <Button variant="danger" full loading={loading} disabled={disabled} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </Sheet>
  )
}

export function Money({ value, className = '' }: { value: string; className?: string }) {
  return <span className={className}>{formatSom(value)} {t('so‘m')}</span>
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

/** Horizontal pill tabs used for list filters. */
export function FilterChips<T extends string>({ value, onChange, options, label }: { value: T; onChange: (value: T) => void; options: { id: T; label: string; count?: number }[]; label: string }) {
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]" role="tablist" aria-label={label}>
      {options.map(option => {
        const on = option.id === value
        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => { haptic('selection'); onChange(option.id) }}
            className={`press min-h-10 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[0.82rem] font-semibold transition-colors ${on ? 'border-text bg-text text-bg' : 'border-border-strong bg-card text-[#b4bcc6]'}`}
          >
            {option.label}{option.count !== undefined && <span className="ml-1.5 opacity-60">{option.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** Search field with a leading icon. */
export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="flex min-h-12 items-center gap-2.5 rounded-[14px] border border-border-strong bg-card px-3.5 text-hint focus-within:border-accent">
      <SearchIcon size={18} aria-hidden="true" />
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={t('Qidirish')}
        className="min-w-0 flex-1 bg-transparent text-[0.95rem] text-text outline-none placeholder:text-[#5d6570]"
      />
    </label>
  )
}
