import { useEffect, useRef } from 'react'
// Typed adapter over the Telegram Mini App WebApp SDK injected by
// https://telegram.org/js/telegram-web-app.js. We only ever read the *raw*
// initData string here; the server re-validates it via HMAC. Nothing from
// initDataUnsafe is trusted for authorization decisions.

type ThemeParams = {
  bg_color?: string
  text_color?: string
  hint_color?: string
  link_color?: string
  button_color?: string
  button_text_color?: string
  secondary_bg_color?: string
}

type WebAppUser = { id: number; first_name: string; last_name?: string; username?: string; language_code?: string }

type BackButton = { isVisible: boolean; show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void }
type MainButton = {
  isVisible: boolean; isActive: boolean; isLoading: boolean; text: string; color: string; textColor: string
  setText(t: string): MainButton; show(): MainButton; hide(): MainButton; enable(): MainButton; disable(): MainButton
  showProgress(leaveActive?: boolean): MainButton; hideProgress(): MainButton
  onClick(cb: () => void): MainButton; offClick(cb: () => void): MainButton
}
type Haptic = {
  impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void
  notificationOccurred(type: 'error' | 'success' | 'warning'): void
  selectionChanged(): void
}

export type TelegramWebApp = {
  initData: string
  initDataUnsafe: { user?: WebAppUser; start_param?: string; auth_date?: number; hash?: string }
  ready(): void
  expand(): void
  close(): void
  colorScheme: 'light' | 'dark'
  themeParams: ThemeParams
  isVersionAtLeast(v: string): boolean
  BackButton: BackButton
  MainButton: MainButton
  HapticFeedback: Haptic
  onEvent(event: 'themeChanged' | 'viewportChanged' | 'backButtonClicked', cb: () => void): void
  offEvent(event: 'themeChanged' | 'viewportChanged' | 'backButtonClicked', cb: () => void): void
  openTelegramLink(url: string): void
  requestContact?(callback: (shared: boolean) => void): void
  setHeaderColor?(color: string): void
  setBackgroundColor?(color: string): void
  setBottomBarColor?(color: string): void
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp }
  }
}

export const webapp = ((): TelegramWebApp | undefined => {
  if (typeof window === 'undefined') return undefined
  return window.Telegram?.WebApp
})()

export const isTelegram = !!webapp?.initData

// Raw initData sent to the server as x-telegram-init-data. Empty outside Telegram.
export const initData = webapp?.initData ?? ''

// start_param carries the invitation token from a t.me/<bot>?start=<token> deep link.
export const startParam = webapp?.initDataUnsafe?.start_param ?? ''

// Who opened the app and their Telegram app's language (e.g. "ru", "en-US").
// Display only: the server reads both from the signed initData.
export const telegramUserId = webapp?.initDataUnsafe?.user?.id ?? 0
export const telegramLanguageCode = webapp?.initDataUnsafe?.user?.language_code

// Bot username (VITE_BOT_USERNAME) used to open the private chat for contact sharing.
export const botUsername = (import.meta.env.VITE_BOT_USERNAME as string | undefined) ?? ''
export function openBotChat(): void {
  if (botUsername) webapp?.openTelegramLink(`https://t.me/${botUsername}`)
}

// Telegram's own "share your phone" popup (Bot API 6.9+). The contact is sent
// to the bot chat as the user's message, so the webhook verifies it exactly as
// a contact shared by hand. Resolves null when this client cannot ask.
export function requestContact(): Promise<boolean | null> {
  const app = webapp
  if (!app?.requestContact || !app.isVersionAtLeast('6.9')) return Promise.resolve(null)
  return new Promise(resolve => app.requestContact!(shared => resolve(shared)))
}

// The user's Telegram name, used only to pre-fill the sign-up field.
export function telegramName(): string {
  const user = webapp?.initDataUnsafe?.user
  return [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim()
}

// Open any t.me deep link (e.g. a parent invitation) inside Telegram.
export function openTelegramLink(url: string): void {
  if (webapp) webapp.openTelegramLink(url)
  else window.open(url, '_blank', 'noopener')
}

// Open the chat with the owner of a phone number, saved contact or not, with a
// message typed in. Telegram itself says so when the number has no account or
// its owner hides from number search.
export function writeToPhone(phone: string, text: string): void {
  openTelegramLink(`https://t.me/+${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`)
}

export function ready(): void {
  webapp?.ready()
  webapp?.expand()
}

// The app has a fixed dark brand palette (index.css). Paint Telegram's own
// chrome (header, background, bottom bar) to match so the frame is seamless.
export const BRAND_BG = '#0a0b0d'
export function applyTheme(): void {
  document.documentElement.style.colorScheme = 'dark'
  if (!webapp) return
  const paint = (fn: ((color: string) => void) | undefined, minVersion: string) => {
    if (!fn || !webapp.isVersionAtLeast(minVersion)) return
    try { fn.call(webapp, BRAND_BG) } catch { /* older clients reject custom colors */ }
  }
  paint(webapp.setHeaderColor, '6.1')
  paint(webapp.setBackgroundColor, '6.1')
  paint(webapp.setBottomBarColor, '7.10')
}

export function onThemeChanged(cb: () => void): () => void {
  webapp?.onEvent('themeChanged', cb)
  return () => webapp?.offEvent('themeChanged', cb)
}

export function haptic(kind: 'success' | 'error' | 'warning' | 'light' | 'medium' | 'selection' = 'light'): void {
  if (!webapp) return
  if (kind === 'light' || kind === 'medium') webapp.HapticFeedback.impactOccurred(kind)
  else if (kind === 'selection') webapp.HapticFeedback.selectionChanged()
  else webapp.HapticFeedback.notificationOccurred(kind)
}

// BackButton: one native listener dispatches to the most recently mounted
// screen's handler, so nested screens never stack duplicate callbacks.
const backStack: { current: () => void }[] = []
const dispatchBack = () => backStack[backStack.length - 1]?.current()
export function useBackButton(handler: () => void): void {
  const ref = useRef(handler)
  useEffect(() => { ref.current = handler })
  useEffect(() => {
    const btn = webapp?.BackButton
    if (!btn) return
    const entry = { current: () => ref.current() }
    if (backStack.length === 0) btn.onClick(dispatchBack)
    backStack.push(entry)
    btn.show()
    return () => {
      backStack.splice(backStack.indexOf(entry), 1)
      if (backStack.length === 0) { btn.offClick(dispatchBack); btn.hide() }
    }
  }, [])
}

export function openInTelegram(): void {
  webapp?.openTelegramLink('https://t.me/')
}
