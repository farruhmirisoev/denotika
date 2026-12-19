// Reminder message variables, shared by the worker (real sends) and the web
// app (live preview), so what the coach previews is what the parent gets.

import type { Language } from './language.ts'

export const REMINDER_VARIABLES = [
  { key: 'student_name', label: 'O‘quvchi ismi', sample: 'Jasur Nazarov' },
  { key: 'amount_due', label: 'Qarz summasi', sample: '450 000' },
  { key: 'due_date', label: 'To‘lov muddati', sample: '5-yanvar' },
  { key: 'coach_name', label: 'Murabbiy', sample: 'Murabbiy' },
  { key: 'event_name', label: 'To‘lov nomi', sample: 'Yanvar oyi' },
] as const

const MONTHS: Record<Language, string[]> = {
  uz: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'],
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}

// The messages Denotica writes itself. `uz` lists every Uzbek wording that was
// ever stored (the first is current); a template equal to one of these, in any
// language, goes to each parent in that parent's own language. A text the coach
// wrote is always sent exactly as written.
const SYSTEM_TEMPLATES: { uz: string[]; ru: string; en: string }[] = [
  {
    uz: [
      'Assalomu alaykum! {student_name} uchun {amount_due} so‘m to‘lov muddati — {due_date}. Hurmat bilan, {coach_name}.',
      'Assalomu alaykum! {student_name} uchun {amount_due} so‘m to‘lov muddati: {due_date}. Hurmat bilan, {coach_name}.',
      'Assalomu alaykum! {student_name} uchun {amount_due} so‘m to‘lov muddati: {due_date}. {coach_name}.',
    ],
    ru: 'Здравствуйте! {student_name}: оплата {amount_due} сум, срок — {due_date}. С уважением, {coach_name}.',
    en: 'Hello! {student_name}: payment of {amount_due} som, due {due_date}. Best regards, {coach_name}.',
  },
  {
    uz: ['{event_name}: {student_name} uchun {amount_due} so‘m. To‘lov muddati: {due_date}. {coach_name}.'],
    ru: '{event_name}: {student_name}, оплата {amount_due} сум. Срок — {due_date}. {coach_name}.',
    en: '{event_name}: {student_name}, payment of {amount_due} som. Due {due_date}. {coach_name}.',
  },
  {
    uz: ['Assalomu alaykum! {student_name} {lesson_date} kuni soat {lesson_time} dagi «{group_name}» mashg‘ulotiga kelmadi. Hurmat bilan, {coach_name}.'],
    ru: 'Здравствуйте! {student_name}: пропуск занятия «{group_name}» {lesson_date} в {lesson_time}. С уважением, {coach_name}.',
    en: 'Hello! {student_name} missed the “{group_name}” class on {lesson_date} at {lesson_time}. Best regards, {coach_name}.',
  },
]

/** The standard payment reminder in a language. */
export function defaultReminder(language: Language): string {
  const template = SYSTEM_TEMPLATES[0]
  return language === 'uz' ? template.uz[0] : template[language]
}

/** One of our own templates in another language; null for a coach's own text. */
export function localizeTemplate(template: string, language: Language): string | null {
  const match = SYSTEM_TEMPLATES.find(item => item.uz.includes(template) || item.ru === template || item.en === template)
  if (!match) return null
  if (language !== 'uz') return match[language]
  return match.uz.includes(template) ? template : match.uz[0]
}

/** Minor units -> "1 250 000" (or "100,05" with tiyin), no currency word. */
export function reminderAmount(minor: string): string {
  const amount = BigInt(minor)
  const abs = amount < 0n ? -amount : amount
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  const fraction = abs % 100n
  return `${amount < 0n ? '−' : ''}${whole}${fraction ? ',' + String(fraction).padStart(2, '0') : ''}`
}

/** "2026-01-05" -> "5-yanvar", "5 января" or "5 January". Other input passes through. */
export function reminderDate(iso: string, language: Language = 'uz'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!match) return iso
  return `${Number(match[3])}${language === 'uz' ? '-' : ' '}${MONTHS[language][Number(match[2]) - 1]}`
}

/** Client-side preview render: unknown placeholders are left visible. */
export function previewReminder(template: string, variables: Partial<Record<string, string>>): string {
  return template.replace(/\{([^{}]+)\}/g, (whole, key: string) => variables[key] ?? whole)
}
