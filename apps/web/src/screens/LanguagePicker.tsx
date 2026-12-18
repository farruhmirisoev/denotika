import { useState } from 'react'
import type { Language } from '@denotika/contracts'
import { Card, ErrorState, Logo } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'
import { useAuth } from '../session.tsx'

// First visit of someone whose Telegram is in a language we do not speak.
// Not translated on purpose: it is shown before we know what they read.
const OPTIONS: { value: Language; name: string; hint: string }[] = [
  { value: 'uz', name: 'O‘zbekcha', hint: 'Tilni tanlang' },
  { value: 'ru', name: 'Русский', hint: 'Выберите язык' },
  { value: 'en', name: 'English', hint: 'Choose your language' },
]

export function LanguagePicker() {
  const { chooseLanguage } = useAuth()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function pick(language: Language) {
    haptic('selection')
    setSaving(true); setError(null)
    try { await chooseLanguage(language) } catch (failure) { setError(failure); setSaving(false); haptic('error') }
  }

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-8 px-4 py-10">
      <h1 className="flex justify-center"><Logo size={96} animated label="Denotika" /></h1>
      <div className="space-y-2.5">
        {OPTIONS.map(option => (
          <button key={option.value} type="button" lang={option.value} disabled={saving} onClick={() => void pick(option.value)} className="press block w-full text-left disabled:opacity-60">
            <Card className="px-5 py-4">
              <p className="text-lg font-semibold">{option.name}</p>
              <p className="text-sm text-hint">{option.hint}</p>
            </Card>
          </button>
        ))}
        {error !== null && <ErrorState error={error} />}
      </div>
    </div>
  )
}
