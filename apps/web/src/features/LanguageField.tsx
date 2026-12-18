import type { Language } from '@denotika/contracts'
import { Field, Segmented } from '../ui.tsx'
import { t } from '../lib/i18n.ts'

// Each language is written in itself, so anyone can find their own.
const OPTIONS: { value: Language; label: string }[] = [
  { value: 'uz', label: 'O‘zbekcha' },
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
]

export function LanguageField({ value, onChange }: { value: Language; onChange: (language: Language) => void }) {
  return <Field label={t('Til')}><Segmented label={t('Til')} value={value} onChange={onChange} options={OPTIONS} /></Field>
}
