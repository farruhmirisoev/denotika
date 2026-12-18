// The languages the app and the bot speak. Uzbek is the source language and
// the fallback.
export const LANGUAGES = ['uz', 'ru', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

/** Telegram's language_code ("ru", "en-US", …) -> one of ours, or null when we
 * do not speak it (or Telegram did not say). */
export function supportedLanguage(code: unknown): Language | null {
  if (typeof code !== 'string') return null
  const base = code.toLowerCase().split(/[-_]/)[0]
  return LANGUAGES.find(language => language === base) ?? null
}
