import { describe, expect, it } from 'vitest'
import { defaultReminder, localizeTemplate, reminderDate } from '../../packages/contracts/src/reminder.ts'
import { supportedLanguage } from '../../packages/contracts/src/language.ts'
import { en } from '../../apps/web/src/i18n/en.ts'
import { ru, type Entry } from '../../apps/web/src/i18n/ru.ts'

const forms = (entry: Entry) => typeof entry === 'string' ? [entry] : Object.values(entry)
const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()

describe('languages', () => {
  it('reads Telegram language codes', () => {
    expect(['ru', 'en-US', 'uz_UZ', 'RU'].map(supportedLanguage)).toEqual(['ru', 'en', 'uz', 'ru'])
    expect(['de', '', undefined, 'english'].map(supportedLanguage)).toEqual([null, null, null, null])
  })
  it('keeps every {placeholder} in every translation and form', () => {
    for (const dictionary of [ru, en] as Record<string, Entry>[]) {
      for (const [key, entry] of Object.entries(dictionary)) for (const text of forms(entry)) expect(holes(text), key).toEqual(holes(key))
    }
  })
  it('gives Russian counted texts all three forms', () => {
    for (const [key, entry] of Object.entries(ru as Record<string, Entry>)) if (typeof entry !== 'string') expect(entry.few, key).toBeTruthy()
  })
  it('translates our own reminder texts and leaves a coach’s text alone', () => {
    const stored = 'Assalomu alaykum! {student_name} uchun {amount_due} so‘m to‘lov muddati: {due_date}. Hurmat bilan, {coach_name}.'
    expect(localizeTemplate(stored, 'uz')).toBe(stored)
    expect(localizeTemplate(stored, 'ru')).toBe(defaultReminder('ru'))
    expect(localizeTemplate(defaultReminder('en'), 'uz')).toBe(defaultReminder('uz'))
    expect(localizeTemplate('Salom, {student_name}!', 'ru')).toBeNull()
    expect([reminderDate('2026-12-14'), reminderDate('2026-12-14', 'ru'), reminderDate('2026-12-14', 'en')]).toEqual(['14-dekabr', '14 декабря', '14 December'])
  })
})
