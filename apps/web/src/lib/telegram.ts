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

// Bot username (VITE_BOT_USERNAME) used to open the private chat for contact sharing.
export const botUsername = (import.meta.env.VITE_BOT_USERNAME as string | undefined) ?? ''
export function openBotChat(): void {
  if (botUsername) webapp?.openTelegramLink(`https://t.me/${botUsername}`)
}

// Open any t.me deep link (e.g. a parent invitation) inside Telegram.
export function openTelegramLink(url: string): void {
  if (webapp) webapp.openTelegramLink(url)
  else window.open(url, '_blank', 'noopener')
}

export function ready(): void {
  webapp?.ready()
  webapp?.expand()
}

// Mirror Telegram theme colors onto CSS custom properties consumed by @theme tokens.
export function applyTheme(): void {
  const params = webapp?.themeParams ?? {}
  const root = document.documentElement
  const map: Record<string, string | undefined> = {
    '--tg-theme-bg-color': params.bg_color,
    '--tg-theme-text-color': params.text_color,
    '--tg-theme-hint-color': params.hint_color,
    '--tg-theme-link-color': params.link_color,
    '--tg-theme-button-color': params.button_color,
    '--tg-theme-button-text-color': params.button_text_color,
    '--tg-theme-secondary-bg-color': params.secondary_bg_color,
  }
  for (const [key, value] of Object.entries(map)) {
    if (value) root.style.setProperty(key, value)
    else root.style.removeProperty(key)
  }
  root.style.colorScheme = webapp?.colorScheme ?? 'light'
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

// BackButton wrapper: shows the native back affordance and returns a disposer.
export function useBackButton(handler: () => void): () => void {
  const btn = webapp?.BackButton
  if (!btn) return () => {}
  const cb = () => handler()
  btn.show()
  btn.onClick(cb)
  return () => {
    btn.offClick(cb)
    btn.hide()
  }
}

export function openInTelegram(): void {
  webapp?.openTelegramLink('https://t.me/')
}
