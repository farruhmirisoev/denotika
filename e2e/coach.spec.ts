import { expect, som, telegramCalls, test, uuid } from './mock'

const JASUR = uuid(101)
const DILNOZA = uuid(102)
const amount = (n: string) => new RegExp(n.replace(/ /g, '\\D?'))

test.describe('coach dashboard', () => {
  test('shows month totals, debtors and paints Telegram chrome', async ({ page }) => {
    await page.goto('/app')
    await expect(page.getByText('Sardor Karimov')).toBeVisible()
    await expect(page.getByText('Kurash · Toshkent')).toBeVisible()

    const hero = page.locator('.card', { hasText: 'yig‘ildi' })
    await expect(hero).toContainText(amount('450 000'))
    await expect(hero).toContainText('2 / 4 to‘lagan')
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')

    const debtors = page.locator('section', { has: page.getByRole('heading', { name: 'Qarzdorlar' }) })
    await expect(debtors.getByText('Jasur Nazarov')).toBeVisible()
    await expect(debtors.getByText('Madina Aliyeva')).toBeVisible()
    await expect(debtors.getByText('Dilnoza Rahimova')).toHaveCount(0)

    const calls = await telegramCalls(page)
    expect(calls).toContainEqual(['setHeaderColor', '#0a0b0d'])
    expect(calls).toContainEqual(['ready'])
  })

  test('debtor row opens the student and the tab bar navigates', async ({ page }) => {
    await page.goto('/app')
    await page.getByRole('link', { name: /Jasur Nazarov/ }).click()
    await expect(page).toHaveURL(`/app/students/${JASUR}`)
    await expect(page.getByRole('heading', { name: 'Jasur Nazarov' })).toBeVisible()

    await page.getByRole('link', { name: 'Yig‘imlar' }).click()
    await expect(page).toHaveURL('/app/collections')
    await expect(page.getByText('Respublika turniri')).toBeVisible()
    await page.getByRole('link', { name: 'Eslatmalar' }).click()
    await expect(page).toHaveURL('/app/reminders')
    await page.getByRole('link', { name: 'Bosh' }).click()
    await expect(page).toHaveURL('/app')
  })
})

test.describe('students', () => {
  test('filters by status and searches by name', async ({ page }) => {
    await page.goto('/app/students')
    const rows = page.locator('a[href^="/app/students/"]')
    await expect(rows).toHaveCount(4)

    await page.getByRole('tab', { name: /Qarzdor/ }).click()
    await expect(rows).toHaveCount(2)
    await expect(rows.filter({ hasText: 'Madina Aliyeva' })).toContainText(amount('700 000'))

    await page.getByRole('tab', { name: /To‘lagan/ }).click()
    await expect(rows).toHaveCount(2)
    await expect(rows.first()).toContainText('To‘langan')

    await page.getByRole('tab', { name: /Hammasi/ }).click()
    await page.getByRole('textbox', { name: 'Qidirish' }).fill('bek')
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('Bekzod Sobirov')
  })

  test('adds a student', async ({ page, api }) => {
    await page.goto('/app/students')
    await page.getByRole('button', { name: 'O‘quvchi qo‘shish' }).click()
    await page.getByPlaceholder('Jasur Nazarov').fill('Aziza Karimova')
    await page.getByPlaceholder('+998901234567').fill('+998901230000')
    await page.getByPlaceholder('Nodira').fill('Gulnora')
    await page.getByRole('button', { name: 'Qo‘shish', exact: true }).click()

    await expect(page.getByText('Aziza Karimova')).toBeVisible()
    const request = api.last('POST', '/students')
    expect(request?.body).toMatchObject({ full_name: 'Aziza Karimova', parent_phone: '+998901230000', parent_name: 'Gulnora', relationship: 'guardian', group_id: null })
    expect(request?.headers['idempotency-key']).toBeTruthy()
  })
})

test.describe('payments', () => {
  test('records a full card payment through the sheet', async ({ page, api }) => {
    await page.goto(`/app/students/${JASUR}`)
    await expect(page.getByText('Muddati o‘tgan', { exact: true }).first()).toBeVisible()

    await page.getByRole('button', { name: 'To‘lov olish' }).click()
    const sheet = page.getByRole('dialog', { name: 'To‘lov qabul qilish' })
    await expect(sheet).toBeVisible()
    await sheet.getByRole('button', { name: 'To‘liq' }).click()
    await expect(sheet.getByRole('textbox')).toHaveValue('450000')
    await sheet.getByRole('radio', { name: 'Karta o‘tkazmasi' }).click()
    await expect(sheet.getByRole('radio', { name: 'Karta o‘tkazmasi' })).toHaveAttribute('aria-checked', 'true')
    await sheet.getByRole('button', { name: 'Tasdiqlash' }).click()

    const done = page.getByRole('dialog', { name: 'Qabul qilindi' })
    await expect(done).toBeVisible()
    await expect(done).toContainText('Karta o‘tkazmasi · Jasur Nazarov')

    const request = api.last('POST', '/payments')
    expect(request?.body).toEqual({ method: 'card_transfer', allocations: [{ charge_id: uuid(201), amount_minor: som(450_000) }] })
    expect(request?.headers['idempotency-key']).toBeTruthy()
    expect(request?.headers['x-coach-id']).toBe(uuid(1))
    expect(request?.headers['x-app-session']).toBe('test-session-token')
    expect(await telegramCalls(page)).toContainEqual(['haptic.notification', 'success'])

    await done.getByText('Yopish', { exact: true }).click()
    await expect(done).toBeHidden()
    await expect(page.getByText('Yopilgan')).toBeVisible()
    await expect(page.getByRole('button', { name: 'To‘lov olish' })).toBeDisabled()
  })

  test('blocks an overpayment before it reaches the server', async ({ page, api }) => {
    await page.goto(`/app/students/${JASUR}`)
    await page.getByRole('button', { name: 'To‘lov olish' }).click()
    const sheet = page.getByRole('dialog', { name: 'To‘lov qabul qilish' })
    await sheet.getByRole('textbox').fill('500000')
    await sheet.getByRole('button', { name: 'Tasdiqlash' }).click()
    await expect(sheet.getByText('Summa qarzdorlikdan oshib ketdi')).toBeVisible()
    expect(api.last('POST', '/payments')).toBeUndefined()
  })

  test('reverses a payment and restores the debt', async ({ page, api }) => {
    await page.goto(`/app/students/${DILNOZA}`)
    await expect(page.getByText('Yopilgan')).toBeVisible()
    await page.getByRole('button', { name: 'Bekor', exact: true }).click()
    await expect(page.getByText('Bekor qilingan')).toBeVisible()
    expect(api.last('POST', /\/payments\/.+\/reversal$/)?.body).toMatchObject({ reason: expect.any(String) })
    await expect(page.getByText('Muddati o‘tgan', { exact: true }).first()).toBeVisible()
  })
})

test('parent invite link opens in Telegram', async ({ page }) => {
  await page.goto(`/app/students/${JASUR}`)
  await page.getByRole('button', { name: 'Ulash' }).click()
  const sheet = page.getByRole('dialog', { name: 'Ulash havolasi' })
  await expect(sheet).toContainText('https://t.me/denotika_test_bot?start=inv_e2e')
  await sheet.getByRole('button', { name: 'Ochish' }).click()
  expect(await telegramCalls(page)).toContainEqual(['openTelegramLink', 'https://t.me/denotika_test_bot?start=inv_e2e'])
})
