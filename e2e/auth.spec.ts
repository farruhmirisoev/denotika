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
  test('shares the phone from inside the app, then enters once the bot confirms it', async ({ page, api }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Tasdiqlash' })).toBeVisible()
    await page.getByRole('button', { name: 'Raqamni ulashish' }).click()
    expect(await telegramCalls(page)).toContainEqual(['requestContact'])
    await expect(page.getByRole('status')).toContainText('Raqam tasdiqlanmoqda')

    api.linkStatus = 'active' // the bot webhook recorded the shared contact
    await expect(page.getByText('Sardor Karimov')).toBeVisible({ timeout: 10_000 })
  })
  test('asks again when the popup is dismissed, and falls back to the bot chat on old clients', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __contactAnswer: boolean }).__contactAnswer = false })
    await page.goto('/')
    await page.getByRole('button', { name: 'Raqamni ulashish' }).click()
    await expect(page.getByRole('alert')).toContainText('Raqam ulashilmadi')

    await page.evaluate(() => { delete (window as unknown as { Telegram: { WebApp: { requestContact?: unknown } } }).Telegram.WebApp.requestContact })
    await page.getByRole('button', { name: 'Raqamni ulashish' }).click()
    await page.getByRole('button', { name: 'Botni ochish' }).click()
    expect(await telegramCalls(page)).toContainEqual(['openTelegramLink', 'https://t.me/denotika_test_bot'])
  })
})

test.describe('onboarding', () => {
  test.use({ scenario: 'onboarding' })
  test('signs up with the Telegram name in one tap', async ({ page, api }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Xush kelibsiz' })).toBeVisible()
    await expect(page.getByLabel('Ismingiz')).toHaveValue('Sardor')
    await expect(page.getByPlaceholder('Toshkent')).toHaveCount(0)
    await page.getByLabel('Ismingiz').fill('Sardor Karimov')
    await page.getByRole('button', { name: 'Boshlash' }).click()

    await expect(page.getByText('Sardor Karimov')).toBeVisible()
    expect(api.last('PATCH', '/profile')?.body).toEqual({ full_name: 'Sardor Karimov', timezone: 'Asia/Tashkent' })
  })

  test('explains the app and lists first steps on an empty dashboard', async ({ page, api }) => {
    api.blank = true
    api.students = []
    await page.goto('/')
    await expect(page.getByText('Oylik to‘lovlar va qarzlar')).toBeVisible()
    await page.getByRole('button', { name: 'Boshlash' }).click()

    const steps = page.getByRole('region', { name: 'Boshlash uchun' })
    await expect(steps.getByText('0 / 4')).toBeVisible()
    await expect(steps.getByRole('link')).toHaveText([/Guruh yarating/, /Dars vaqtini belgilang/, /Oylik narxni kiriting/, /O‘quvchi qo‘shing/])
    // No students yet: no misleading "all paid on time".
    await expect(page.getByText('Qarzdorlar yo‘q')).toHaveCount(0)
    await steps.getByRole('link', { name: /Guruh yarating/ }).click()
    await expect(page).toHaveURL(/\/app\/groups$/)
  })
})

test('coach edits name, city and sport from Ko‘proq', async ({ page, api }) => {
  await page.goto('/app/more')
  await page.getByRole('button', { name: 'Profilni tahrirlash' }).click()
  const sheet = page.getByRole('dialog', { name: 'Profil' })
  await sheet.getByLabel('Shahar (ixtiyoriy)').fill('Samarqand')
  await sheet.getByLabel('Sport turi (ixtiyoriy)').fill('')
  await sheet.getByRole('button', { name: 'Saqlash' }).click()
  await expect(sheet).toBeHidden()
  expect(api.last('PATCH', '/profile')?.body).toEqual({ full_name: 'Sardor Karimov', city: 'Samarqand', sport: '' })
  await expect(page.getByRole('button', { name: 'Profilni tahrirlash' })).toContainText('Samarqand')
})
