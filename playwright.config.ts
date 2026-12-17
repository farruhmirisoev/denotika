import { defineConfig } from '@playwright/test'

// Browser e2e for the Telegram Mini App. Runs against the Vite dev server with
// the Telegram WebApp SDK and the REST API mocked in-page (see e2e/mock.ts), so
// it needs no Supabase project, bot token or network. Realtime is disabled by
// blanking the Supabase env vars; the app then falls back to query refetches.
const PORT = 5188

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    reducedMotion: 'reduce',
    locale: 'uz-UZ',
    timezoneId: 'Asia/Tashkent',
  },
  projects: [
    {
      name: 'mobile-390',
      use: {
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
        // PW_CHANNEL=chrome runs on the installed Google Chrome instead of the
        // bundled Chromium (useful when `npx playwright install` hasn't run).
        channel: process.env.PW_CHANNEL || undefined,
      },
    },
  ],
  webServer: {
    command: `npm run dev --workspace @denotika/web -- --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      BASE_PATH: '/',
      VITE_API_URL: '/api/v1',
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_ANON_KEY: '',
      VITE_BOT_USERNAME: 'denotika_test_bot',
    },
  },
})
