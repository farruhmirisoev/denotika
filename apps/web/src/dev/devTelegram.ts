// Local development only. Loaded by main.tsx when the app runs under
// `npm run dev:local` (VITE_DEV_BOT_TOKEN is set) outside Telegram.
//
// It plays the part of the Telegram client: lets you pick one of the seeded
// test users and signs initData for them with the *local* bot token, exactly
// as Telegram signs it with the real one. The api is unchanged and validates
// it the normal way. The hosted api uses the real, secret token, so these
// packets are worthless there; and this file is not part of production builds
// (main.tsx only imports it behind import.meta.env.DEV).

type DevUser = { id: number; first_name: string; label: string; hint: string }

const USERS: Record<string, DevUser> = {
  coach: { id: 9000001, first_name: 'Test murabbiy', label: 'Murabbiy', hint: 'Guruhlar, o‘quvchilar, to‘lovlar, darslar' },
  parent: { id: 9000002, first_name: 'Test ota-ona', label: 'Ota-ona', hint: 'Ikki farzand: Jasur va Dilnoza' },
  new: { id: 9000003, first_name: 'Yangi foydalanuvchi', label: 'Yangi foydalanuvchi', hint: 'Ro‘yxatdan o‘tishni sinash' },
  // Not in the seed, so the phone is never confirmed: always lands on the first page.
  first: { id: 9000004, first_name: 'Mehmon', label: 'Birinchi kirish', hint: 'Ilova bilan tanishuv va raqam so‘rash sahifasi' },
}
const STORE = 'denotika-dev-as'
const LANGUAGE_STORE = 'denotika-dev-lang'

const encoder = new TextEncoder()
async function hmac(key: Uint8Array, value: string): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, encoder.encode(value)))
}
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')

/** Same algorithm Telegram uses for Mini App initData. */
async function signInitData(user: DevUser, token: string, startParam: string, language: string): Promise<string> {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'dev-local',
    user: JSON.stringify({ id: user.id, first_name: user.first_name, language_code: language }),
  })
  if (startParam) params.set('start_param', startParam)
  const check = [...params.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => `${k}=${v}`).join('\n')
  const secret = await hmac(encoder.encode('WebAppData'), token)
  params.set('hash', hex(await hmac(secret, check)))
  return params.toString()
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration>, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  Object.assign(node.style, style)
  node.textContent = text
  return node
}

function pickUser(): Promise<string> {
  return new Promise(resolve => {
    const wrap = el('div', { position: 'fixed', inset: '0', background: '#0a0b0d', color: '#f4f5f7', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', padding: '24px', overflowY: 'auto', fontFamily: 'system-ui, sans-serif', zIndex: '2147483647' })
    const column = el('div', { width: '100%', maxWidth: '400px', display: 'flex', flexDirection: 'column', gap: '12px' })
    column.append(el('p', { margin: '0', fontSize: '12px', letterSpacing: '0.12em', color: '#c8ff2e' }, 'LOCAL DEV'))
    column.append(el('h1', { margin: '0 0 8px', fontSize: '22px' }, 'Kim sifatida kirasiz?'))
    for (const [key, user] of Object.entries(USERS)) {
      const button = el('button', { width: '100%', boxSizing: 'border-box', textAlign: 'left', padding: '14px 16px', borderRadius: '14px', border: '1px solid #2a2e35', background: '#15171b', color: 'inherit', font: 'inherit', cursor: 'pointer' })
      button.append(el('div', { fontWeight: '600', fontSize: '16px' }, user.label), el('div', { fontSize: '13px', color: '#8b929c', marginTop: '2px' }, user.hint))
      button.onclick = () => { wrap.remove(); resolve(key) }
      column.append(button)
    }
    column.append(el('p', { margin: '8px 0 0', fontSize: '12px', color: '#8b929c' }, 'Ma’lumotlarni boshlang‘ich holatga qaytarish: npm run dev:reset'))
    wrap.append(column)
    document.body.append(wrap)
  })
}

/** Small bar on top: who you are, Telegram's back button, switch user. */
function devBar(user: DevUser, back: { visible: boolean; handlers: Set<() => void> }): { refresh: () => void } {
  const bar = el('div', { position: 'fixed', top: '6px', left: '50%', transform: 'translateX(-50%)', zIndex: '2147483647', display: 'flex', gap: '4px', alignItems: 'center', padding: '3px', borderRadius: '999px', background: 'rgba(200,255,46,0.14)', border: '1px solid rgba(200,255,46,0.35)', fontFamily: 'system-ui, sans-serif', fontSize: '11px', color: '#c8ff2e', backdropFilter: 'blur(6px)' })
  const pill = { border: '0', background: 'transparent', color: 'inherit', font: 'inherit', padding: '3px 8px', borderRadius: '999px', cursor: 'pointer' }
  const backBtn = el('button', { ...pill, fontWeight: '700' }, '← Orqaga')
  backBtn.onclick = () => back.handlers.forEach(fn => fn())
  const who = el('button', pill, `DEV · ${user.label} ⇄`)
  who.title = 'Boshqa foydalanuvchi sifatida kirish'
  who.onclick = () => { sessionStorage.removeItem(STORE); location.reload() }
  bar.append(backBtn, who)
  document.body.append(bar)
  const refresh = () => { backBtn.style.display = back.visible ? '' : 'none' }
  refresh()
  return { refresh }
}

export async function installDevTelegram(token: string): Promise<void> {
  const url = new URL(location.href)
  // ?dev_as=coach|parent|new|first skips the picker; ?startapp=<token> mimics an invite link.
  let who = url.searchParams.get('dev_as') ?? sessionStorage.getItem(STORE) ?? ''
  if (!(who in USERS)) who = await pickUser()
  sessionStorage.setItem(STORE, who)
  const user = USERS[who]
  // ?lang=ru|en|de… plays a Telegram app in that language; it sticks for the tab.
  const language = url.searchParams.get('lang') ?? sessionStorage.getItem(LANGUAGE_STORE) ?? 'uz'
  sessionStorage.setItem(LANGUAGE_STORE, language)
  const startParam = url.searchParams.get('startapp') ?? ''
  const initData = await signInitData(user, token, startParam, language)

  const back = { visible: false, handlers: new Set<() => void>() }
  const bar = devBar(user, back)
  const noop = () => {}
  const mainButton = {
    isVisible: false, isActive: true, isLoading: false, text: '', color: '', textColor: '',
    setText() { return mainButton }, show() { return mainButton }, hide() { return mainButton }, enable() { return mainButton }, disable() { return mainButton },
    showProgress() { return mainButton }, hideProgress() { return mainButton }, onClick() { return mainButton }, offClick() { return mainButton },
  }
  window.Telegram = {
    WebApp: {
      initData,
      initDataUnsafe: { user: { id: user.id, first_name: user.first_name, language_code: language }, start_param: startParam || undefined, auth_date: Math.floor(Date.now() / 1000) },
      ready: noop, expand: noop, close: noop,
      colorScheme: 'dark', themeParams: {},
      // Pretend to be an old client so optional features (contact popup,
      // header colours) are skipped instead of half-working.
      isVersionAtLeast: () => false,
      BackButton: {
        get isVisible() { return back.visible },
        show() { back.visible = true; bar.refresh() },
        hide() { back.visible = false; bar.refresh() },
        onClick(cb) { back.handlers.add(cb) },
        offClick(cb) { back.handlers.delete(cb) },
      },
      MainButton: mainButton,
      HapticFeedback: { impactOccurred: noop, notificationOccurred: noop, selectionChanged: noop },
      onEvent: noop, offEvent: noop,
      openTelegramLink: (link: string) => { window.open(link, '_blank', 'noopener') },
    },
  }
}
