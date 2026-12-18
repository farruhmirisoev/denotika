import { createElement, Fragment, useSyncExternalStore, type ReactNode } from 'react'
import { supportedLanguage, type Language } from '@denotika/contracts/language'
import type { Dictionary, Entry, Key } from '../i18n/ru.ts'
import { telegramLanguageCode, telegramUserId } from './telegram.ts'

// Translations. The Uzbek text in the code is the key, so screens stay
// readable and Uzbek needs no dictionary; ru.ts and en.ts load on demand.
//
//   t('Saqlash')                      plain text
//   t('{n} ta dars', { n: 3 })        {n} also picks the plural form
//   t('Faol|tile')                    "|…" tells apart equal Uzbek texts
//
// t() reads the current language, so call it while rendering. Text in a
// module-level constant would freeze in the language the module loaded with.

export type { Key }

const LOAD: Record<Exclude<Language, 'uz'>, () => Promise<Dictionary>> = {
  ru: () => import('../i18n/ru.ts').then(module => module.ru),
  en: () => import('../i18n/en.ts').then(module => module.en),
}

let current: Language = 'uz'
let dictionary: Dictionary | null = null
let request = 0
const listeners = new Set<() => void>()

export const language = (): Language => current

/** Re-renders with the language; App remounts the screens when it changes. */
export function useLanguage(): Language {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, language)
}

export async function setLanguage(next: Language): Promise<void> {
  const id = ++request
  const loaded = next === 'uz' ? null : await LOAD[next]()
  if (id !== request) return
  dictionary = loaded
  current = next
  document.documentElement.lang = next
  for (const listener of listeners) listener()
}

// The picked language is remembered on the device per Telegram user, so the
// loading screen is already right before the server answers.
const STORE = `denotika-language:${telegramUserId}`
function remember(choice: Language | null): void {
  try { if (choice) localStorage.setItem(STORE, choice); else localStorage.removeItem(STORE) } catch { /* storage can be blocked */ }
}
function remembered(): Language | null {
  try { return supportedLanguage(localStorage.getItem(STORE)) } catch { return null }
}

/** The language of the user's Telegram app, when it is one of ours. */
export const telegramLanguage = supportedLanguage(telegramLanguageCode)

/** Before the first render: the remembered choice, else Telegram's language. */
export async function startLanguage(): Promise<void> {
  await setLanguage(remembered() ?? telegramLanguage ?? 'uz').catch(() => {})
}

/** A choice from the server (null: none made, follow Telegram). */
export async function applyChoice(choice: Language | null): Promise<void> {
  const next = choice ?? telegramLanguage ?? current
  if (next !== current) await setLanguage(next)
  remember(choice)
}

type Params = Record<string, string | number | bigint>

function pluralForm(count: number): 'one' | 'few' | 'many' {
  const n = Math.abs(count)
  if (current === 'ru') {
    const tens = n % 100
    const ones = n % 10
    if (ones === 1 && tens !== 11) return 'one'
    return ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? 'few' : 'many'
  }
  return n === 1 ? 'one' : 'many'
}

function template(key: Key, count: unknown): string {
  const entry: Entry | undefined = dictionary?.[key]
  if (entry === undefined) return key.split('|')[0]
  if (typeof entry === 'string') return entry
  const form = pluralForm(Number(count ?? 0))
  return form === 'few' ? entry.few ?? entry.many : entry[form]
}

export function t(key: Key, params?: Params): string {
  const text = template(key, params?.n)
  return params ? text.replace(/\{(\w+)\}/g, (whole, name: string) => name in params ? String(params[name]) : whole) : text
}

/** t() for text with elements inside: tx('{paid} / {all}', { paid: <b>3</b>, all: 5 }).
 * `count` picks the plural form. */
export function tx(key: Key, params: Record<string, ReactNode>, count?: number): ReactNode {
  const parts = template(key, count).split(/\{(\w+)\}/)
  return parts.map((part, index) => createElement(Fragment, { key: index }, index % 2 ? params[part] : part))
}

/** Text we suggested and then stored (e.g. the reason "Kasallik"): translated
 * when it is one of ours, as written when the coach typed it. */
export function tStored(value: string): string {
  return dictionary && Object.hasOwn(dictionary, value) ? t(value as Key) : value
}
