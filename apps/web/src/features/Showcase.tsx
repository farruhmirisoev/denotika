import { useEffect, useRef, useState, type ReactNode } from 'react'
import { haptic } from '../lib/telegram.ts'
import { t, type Key } from '../lib/i18n.ts'
import { AttendanceDemo, BalanceDemo, CollectionDemo, PaymentDemo, ReminderDemo, ScheduleDemo } from './showcaseDemos.tsx'

// The tour's cards, in order. To add, drop or move a feature, edit this list;
// the carousel follows.
const FEATURES: { title: Key; text: Key; Demo: () => ReactNode }[] = [
  { title: 'Davomat', text: 'Har darsda kim kelganini belgilaysiz', Demo: AttendanceDemo },
  { title: 'To‘lovlar', text: 'Kim to‘lagan, kim qarzdor — darrov ko‘rinadi', Demo: PaymentDemo },
  { title: 'Eslatmalar', text: 'Ota-onaga xabar Telegram orqali o‘zi boradi', Demo: ReminderDemo },
  { title: 'Jadval', text: 'Haftalik darslar bir joyda', Demo: ScheduleDemo },
  { title: 'Balans', text: 'Oldindan to‘langan pul keyingi oyga o‘tadi', Demo: BalanceDemo },
  { title: 'Yig‘imlar', text: 'Turnir va imtihon uchun pul yig‘asiz', Demo: CollectionDemo },
]

const TURN_MS = 4500

const stillPage = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Swipeable tour of what the app does, one card per entry in FEATURES. It turns
// by itself until the visitor touches it. A card plays its demo when it comes
// into view and rewinds once it is fully out, so only one demo moves at a time.
export function Showcase() {
  const track = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(0)
  const [playing, setPlaying] = useState<ReadonlySet<number>>(() => new Set([0]))
  const [auto, setAuto] = useState(() => !stillPage())

  useEffect(() => {
    const root = track.current
    if (!root || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const index = [...root.children].indexOf(entry.target)
        if (entry.intersectionRatio >= 0.6) {
          setCurrent(index)
          setPlaying(now => now.has(index) ? now : new Set(now).add(index))
        } else if (!entry.isIntersecting) {
          setPlaying(now => now.has(index) ? new Set([...now].filter(item => item !== index)) : now)
        }
      }
    }, { root, threshold: [0, 0.6] })
    for (const slide of root.children) observer.observe(slide)
    return () => observer.disconnect()
  }, [])

  function go(index: number) {
    const root = track.current
    // Scrolls the track only; scrollIntoView could move the page as well.
    root?.scrollTo({ left: index * root.clientWidth, behavior: stillPage() ? 'auto' : 'smooth' })
  }

  useEffect(() => {
    if (!auto) return
    const timer = setTimeout(() => go((current + 1) % FEATURES.length), TURN_MS)
    return () => clearTimeout(timer)
  }, [auto, current])

  const stop = () => setAuto(false)
  return (
    <section aria-label={t('Ilova imkoniyatlari')} onPointerDown={stop} onWheel={stop} onKeyDown={stop}>
      <div ref={track} tabIndex={0} role="group" aria-label={t('Ilova imkoniyatlari')} className="showcase-track card flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain">
        {FEATURES.map(({ title, text, Demo }, index) => (
          <div key={title} role="group" aria-label={`${index + 1} / ${FEATURES.length}`} className="w-full shrink-0 snap-center snap-always">
            {/* A small phone, cut off at the bottom, so the demo reads as a picture and not as controls. */}
            <div aria-hidden="true" className={`demo showcase-stage relative h-38 overflow-hidden select-none ${playing.has(index) ? 'demo-play' : ''}`}>
              <div className="absolute top-3 left-1/2 h-60 w-[300px] origin-top -translate-x-1/2 scale-[0.78] rounded-t-[34px] border-[5px] border-b-0 border-[#3a414b] bg-bg px-3.5">
                <div className="mx-auto mt-2 mb-2 h-1.5 w-14 rounded-full bg-[#3a414b]" />
                <div className="flex h-36 flex-col justify-center"><Demo /></div>
              </div>
            </div>
            <div className="border-t border-border px-4 py-3">
              <h2 className="section-title">{t(title)}</h2>
              <p className="mt-1 min-h-10 text-sm text-hint">{t(text)}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="-mb-2 flex justify-center">
        {FEATURES.map(({ title }, index) => (
          <button
            key={title}
            type="button"
            aria-label={t(title)}
            aria-current={index === current ? 'true' : undefined}
            onClick={() => { haptic('selection'); stop(); go(index) }}
            className="flex h-8 min-w-7 items-center justify-center"
          >
            <span className={`h-1.5 rounded-full transition-[width,background-color] duration-300 ${index === current ? 'w-5 bg-accent' : 'w-1.5 bg-border-strong'}`} />
          </button>
        ))}
      </div>
    </section>
  )
}
