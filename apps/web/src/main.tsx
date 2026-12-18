import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

// `npm run dev:local` only: stand in for the Telegram client in a normal
// browser. import.meta.env.DEV is false in production builds, so this branch
// and the dev module are dropped from the bundle.
if (import.meta.env.DEV && import.meta.env.VITE_DEV_BOT_TOKEN && !window.Telegram?.WebApp?.initData) {
  const { installDevTelegram } = await import('./dev/devTelegram.ts')
  await installDevTelegram(import.meta.env.VITE_DEV_BOT_TOKEN as string)
}

// Imported after the stand-in is in place: lib/telegram.ts reads
// window.Telegram when it first loads.
const [{ default: App }] = await Promise.all([
  import('./App.tsx'),
  import('./lib/i18n.ts').then(i18n => i18n.startLanguage()),
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
