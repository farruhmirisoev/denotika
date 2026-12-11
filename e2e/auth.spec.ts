import { expect, som, telegramCalls, test } from './mock'

test.describe('outside Telegram', () => {
  test.use({ telegram: false })
  test('asks to open the app in Telegram and calls no API', async ({ page, api }) => {
    await page.goto('/')
    await expect(page.getByText('Bu ilova Telegram ichida ishlaydi', { exact: false })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Denotika' })).toBeVisible()
    expect(api.requests).toEqual([])
  })
})

test.describe('contact verification', () => {
  test.use({ scenario: 'contact_required' })
  test('opens the bot, then enters the app once the contact is shared', async ({ page, api }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Telefon raqamingiz' })).toBeVisible()
    await page.getByRole('button', { name: 'Botni ochish' }).click()
    expect(await telegramCalls(page)).toContainEqual(['openTelegramLink', 'https://t.me/denotika_test_bot'])

    api.linkStatus = 'active' // the bot webhook recorded the shared contact
    await expect(page.getByText('Sardor Karimov')).toBeVisible({ timeout: 10_000 })
  })
})

test.describe('onboarding', () => {
  test.use({ scenario: 'onboarding' })
  test('saves the coach profile and lands on the dashboard', async ({ page, api }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Xush kelibsiz' })).toBeVisible()
    await page.getByPlaceholder('Aziz Karimov').fill('Sardor Karimov')
    await page.getByPlaceholder('Toshkent').fill('Toshkent')
    await page.getByPlaceholder('Futbol').fill('Kurash')
    await page.getByPlaceholder('500000').fill('450000')
    await page.getByRole('button', { name: 'Saqlash va boshlash' }).click()

    await expect(page.getByText('Kurash · Toshkent')).toBeVisible()
    expect(api.last('PATCH', '/profile')?.body).toEqual({
      full_name: 'Sardor Karimov', city: 'Toshkent', sport: 'Kurash', monthly_price_minor: som(450_000), timezone: 'Asia/Tashkent',
    })
  })
})
