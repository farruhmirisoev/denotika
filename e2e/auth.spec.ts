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
    await expect(page.getByRole('heading', { name: 'Denotika' })).toBeVisible()
    await expect(page.getByText('Xush kelibsiz, Ustoz!')).toBeVisible()
    await page.getByRole('button', { name: 'Raqamni ulashish' }).click()
    expect(await telegramCalls(page)).toContainEqual(['requestContact'])
    await expect(page.getByRole('status')).toContainText('Raqam tasdiqlanmoqda')

    api.linkStatus = 'active' // the bot webhook recorded the shared contact
    await expect(page.getByText('Sardor Karimov')).toBeVisible({ timeout: 10_000 })
  })
  test('shows what the app does, with the button in reach on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto('/')
    const tour = page.getByRole('region', { name: 'Ilova imkoniyatlari' })
    await expect(tour.getByRole('heading', { name: 'Davomat' })).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Raqamni ulashish' })).toBeInViewport({ ratio: 1 })
    await tour.getByRole('button', { name: 'Yig‘imlar' }).click()
    await expect(tour.getByRole('heading', { name: 'Yig‘imlar' })).toBeInViewport()
    await expect(tour.getByRole('button', { name: 'Yig‘imlar' })).toHaveAttribute('aria-current', 'true')
  })
  test('turns the tour by itself until it is touched', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.clock.install()
    await page.goto('/')
    const tour = page.getByRole('region', { name: 'Ilova imkoniyatlari' })
    const dot = (name: string) => tour.getByRole('button', { name })
    await expect(dot('Davomat')).toHaveAttribute('aria-current', 'true')
    await page.clock.runFor(5000)
    await expect(dot('To‘lovlar')).toHaveAttribute('aria-current', 'true')
    await dot('Jadval').click()
    await expect(dot('Jadval')).toHaveAttribute('aria-current', 'true')
    await page.clock.runFor(10_000)
    await expect(dot('Jadval')).toHaveAttribute('aria-current', 'true')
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
    // The number is already confirmed: the welcome still shows, the phone step does not.
    await expect(page.getByText('Xush kelibsiz, Ustoz!')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Ilova imkoniyatlari' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Raqamni ulashish' })).toHaveCount(0)
    await expect(page.getByLabel('Ismingiz')).toHaveValue('Sardor')
    await expect(page.getByPlaceholder('Toshkent')).toHaveCount(0)
    await page.getByLabel('Ismingiz').fill('Sardor Karimov')
    await page.getByRole('button', { name: 'Boshlash' }).click()

    await expect(page.getByText('Sardor Karimov')).toBeVisible()
    expect(api.last('PATCH', '/profile')?.body).toEqual({ full_name: 'Sardor Karimov', timezone: 'Asia/Tashkent' })
  })

  test('keeps the tour and the button in reach on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto('/')
    await expect(page.getByRole('region', { name: 'Ilova imkoniyatlari' }).getByRole('heading', { name: 'Davomat' })).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Boshlash' })).toBeInViewport({ ratio: 1 })
  })

  test('lists first steps on an empty dashboard', async ({ page, api }) => {
    api.blank = true
    api.students = []
    await page.goto('/')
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

test('coach deletes the account only after ticking the confirmation', async ({ page, api }) => {
  await page.goto('/app/more')
  await page.getByRole('button', { name: 'Profilni tahrirlash' }).click()
  await page.getByRole('button', { name: 'Hisobni o‘chirish' }).click()
  const sheet = page.getByRole('dialog', { name: 'Hisobni o‘chirish' })
  await expect(sheet).toContainText('Ma’lumotlar arxivda saqlanadi')
  const confirm = sheet.getByRole('button', { name: 'O‘chirish', exact: true })
  await expect(confirm).toBeDisabled()
  await sheet.getByRole('button', { name: 'Ortga' }).click()
  await expect(sheet).toBeHidden()
  expect(api.last('DELETE', '/profile')).toBeUndefined()

  await page.getByRole('button', { name: 'Profilni tahrirlash' }).click()
  await page.getByRole('button', { name: 'Hisobni o‘chirish' }).click()
  await sheet.getByRole('checkbox', { name: 'Tushundim' }).check()
  api.overrides.set('DELETE /profile', { status: 503, json: { error: { code: 'DATABASE_UNAVAILABLE', message: 'x' } } })
  await confirm.click()
  await expect(sheet.getByRole('alert')).toBeVisible()
  api.overrides.delete('DELETE /profile')
  await confirm.click()
  await expect(page.getByText('Xush kelibsiz, Ustoz!')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Raqamni ulashish' })).toBeVisible()
})
