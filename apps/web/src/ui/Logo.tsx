// Denotica mark: a running-track "D" (open at the start line) with two ledger
// bars, leaning forward 9°. `animated` traces the track, slides the bars and
// runs a pace dot around it (CSS + SMIL; reduced-motion users get it static).

import { t } from '../lib/i18n.ts'

const TRACK = 'M24 12H32A20 20 0 0 1 32 52H14V22'

type LogoProps = {
  size?: number
  animated?: boolean
  /** volt: lime track on dark. ink: all-dark, for use on a Volt tile. */
  tone?: 'volt' | 'ink'
  className?: string
  label?: string
}

export function Logo({ size = 32, animated = false, tone = 'volt', className, label }: LogoProps) {
  const track = tone === 'volt' ? 'var(--color-accent)' : 'var(--color-bg)'
  const bars = tone === 'volt' ? 'var(--color-text)' : 'var(--color-bg)'
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true }
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} {...a11y}>
      <g transform="translate(7 0) skewX(-9)">
        <path
          d={TRACK}
          pathLength={100}
          className={animated ? 'dn-trace' : undefined}
          fill="none"
          stroke={track}
          strokeWidth={tone === 'ink' ? 7 : 6.5}
          strokeLinecap="square"
        />
        <rect x="22" y="26" width="14" height={tone === 'ink' ? 4.5 : 4} fill={bars} className={animated ? 'dn-bar' : undefined} />
        <rect x="22" y="34" width="8" height={tone === 'ink' ? 4.5 : 4} fill={bars} className={animated ? 'dn-bar dn-bar-2' : undefined} />
        {animated && tone === 'volt' ? (
          <circle r="1.9" fill="var(--color-bg)">
            <animateMotion dur="2.8s" repeatCount="indefinite" path={TRACK} />
          </circle>
        ) : null}
      </g>
    </svg>
  )
}

/** App icon: ink mark on a Volt rounded tile (bot avatar, header badge). */
export function LogoTile({ size = 44 }: { size?: number }) {
  return (
    <span
      className="inline-flex flex-none items-center justify-center bg-accent"
      style={{ width: size, height: size, borderRadius: size * 0.32 }}
      aria-hidden="true"
    >
      <Logo size={size * 0.68} tone="ink" />
    </span>
  )
}

export function Wordmark({ className = '' }: { className?: string }) {
  return <span className={`display leading-none ${className}`}>Denotica</span>
}

/** Small brand spinner: a runner segment lapping the logo track. Inherits color. */
export function RunLoader({ size = 18, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} aria-hidden="true">
      <g transform="translate(7 0) skewX(-9)" fill="none" strokeWidth={size < 28 ? 9 : 6.5} strokeLinecap="square">
        <path d={TRACK} stroke="currentColor" opacity={0.22} />
        <path d={TRACK} pathLength={100} stroke="currentColor" className="dn-run" />
      </g>
    </svg>
  )
}

/** In-page brand loader (route chunks, first loads without a skeleton). */
export function BrandLoader({ label }: { label?: string }) {
  return (
    <div className="flex min-h-[45vh] flex-col items-center justify-center gap-3 text-accent" role="status" aria-label={label ?? t('Yuklanmoqda')}>
      <RunLoader size={46} />
      {label && <span className="text-sm text-hint">{label}</span>}
    </div>
  )
}

/** Full-screen brand loader shown while the app starts. */
export function Splash({ label }: { label?: string }) {
  return (
    <div className="relative flex min-h-full flex-col items-center justify-center gap-7 overflow-hidden px-8" role="status" aria-label={label ?? t('Yuklanmoqda')}>
      <Logo size={132} animated label="Denotica" />
      <div className="flex flex-col items-center gap-2">
        <Wordmark className="text-[2rem]" />
        <span className="text-[0.68rem] font-semibold uppercase tracking-[0.34em] text-hint">{t('Murabbiy uchun')}</span>
      </div>
      <div className="absolute inset-x-0 bottom-24 flex flex-col items-center gap-3">
        <div className="h-[3px] w-28 overflow-hidden rounded-full bg-surface">
          <div className="h-full w-2/5 rounded-full bg-accent" style={{ animation: 'loader-slide 1.4s cubic-bezier(0.65,0,0.35,1) infinite' }} />
        </div>
        {label && <span className="text-[0.8rem] text-hint">{label}</span>}
      </div>
    </div>
  )
}
