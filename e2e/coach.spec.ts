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

    const nav = page.getByRole('navigation', { name: 'Asosiy bo‘limlar' })
    await nav.getByRole('link', { name: 'To‘lovlar' }).click()
    await expect(page).toHaveURL('/app/payments')
    await nav.getByRole('link', { name: 'Ko‘proq' }).click()
    await expect(page).toHaveURL('/app/more')
    await page.getByRole('link', { name: /Yig‘imlar/ }).click()
    await expect(page).toHaveURL('/app/collections')
    await expect(page.getByText('Respublika turniri')).toBeVisible()
    // Sections opened from Ko‘proq keep that tab lit.
    await expect(nav.getByRole('link', { name: 'Ko‘proq' })).toHaveAttribute('aria-current', 'page')
    await nav.getByRole('link', { name: 'Ko‘proq' }).click()
    await page.getByRole('link', { name: /Eslatmalar/ }).click()
    await expect(page).toHaveURL('/app/reminders')
    await nav.getByRole('link', { name: 'Bosh' }).click()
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

    // Filter + search survive opening a student and coming back.
    await rows.first().click()
    await page.goBack()
    await expect(page.getByRole('textbox', { name: 'Qidirish' })).toHaveValue('bek')
    await expect(rows).toHaveCount(1)
  })

  test('loads the whole roster past the first page', async ({ page, api }) => {
    for (let i = 0; i < 130; i++) {
      api.students.push({ id: uuid(2000 + i), full_name: `Sportchi ${String(i).padStart(3, '0')}`, group: 'U-12', group_id: null, parent_phone: '+998900000001', parent_name: '', linked: false })
    }
    await page.goto('/app/students')
    await expect(page.getByRole('tab', { name: /Hammasi/ })).toContainText('134')
    await page.getByRole('textbox', { name: 'Qidirish' }).fill('Sportchi 129')
    await expect(page.locator('a[href^="/app/students/"]')).toHaveCount(1)
    const listCalls = api.requests.filter(r => r.method === 'GET' && r.path === '/students')
    expect(listCalls.some(r => r.query.get('cursor') === '100')).toBe(true)
  })

  test('adds a student', async ({ page, api }) => {
    await page.goto('/app/students')
    await page.getByRole('button', { name: 'O‘quvchi qo‘shish' }).click()
    await page.getByPlaceholder('Jasur Nazarov').fill('Aziza Karimova')
    // Local format is accepted and normalised to +998…
    await page.getByPlaceholder('90 123 45 67').first().fill('90 123 00 00')
    await page.getByPlaceholder('Nodira').fill('Gulnora')
    const birth = page.getByRole('group', { name: 'Tug‘ilgan sana (ixtiyoriy)' })
    await birth.getByRole('button', { name: 'Kun' }).click()
    await page.getByRole('dialog', { name: 'Kun' }).getByRole('option', { name: '5', exact: true }).click()
    await birth.getByRole('button', { name: 'Oy' }).click()
    await page.getByRole('dialog', { name: 'Oy' }).getByRole('option', { name: 'Mart' }).click()
    await birth.getByRole('button', { name: 'Yil' }).click()
    await page.getByRole('dialog', { name: 'Yil' }).getByRole('option', { name: '2015' }).click()
    await page.getByRole('button', { name: 'Qo‘shish', exact: true }).click()

    await expect(page.getByText('Aziza Karimova')).toBeVisible()
    const request = api.last('POST', '/students')
    expect(request?.body).toMatchObject({ full_name: 'Aziza Karimova', parent_phone: '+998901230000', parent_name: 'Gulnora', relationship: 'guardian', group_id: null, birth_date: '2015-03-05' })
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
    await expect(sheet.getByRole('textbox').first()).toHaveValue('450000')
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
    // With nothing owed the coach can still take money up front.
    await expect(page.getByRole('button', { name: 'Oldindan to‘lov olish' })).toBeEnabled()
  })

  test('blocks an overpayment before it reaches the server', async ({ page, api }) => {
    await page.goto(`/app/students/${JASUR}`)
    await page.getByRole('button', { name: 'To‘lov olish' }).click()
    const sheet = page.getByRole('dialog', { name: 'To‘lov qabul qilish' })
    await sheet.getByRole('textbox').first().fill('500000')
    await sheet.getByRole('button', { name: 'Tasdiqlash' }).click()
    await expect(sheet.getByText('Summa qarzdan oshib ketdi.')).toBeVisible()
    expect(api.last('POST', '/payments')).toBeUndefined()
  })

  test('reverses a payment and restores the debt', async ({ page, api }) => {
    await page.goto(`/app/students/${DILNOZA}`)
    await expect(page.getByText('Yopilgan')).toBeVisible()
    await page.getByRole('button', { name: 'Bekor qilish', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: 'To‘lovni bekor qilish' })
    await expect(confirm).toContainText('qarz qayta ochiladi')
    // A reason is required before the destructive button unlocks.
    await expect(confirm.getByRole('button', { name: 'Bekor qilish' })).toBeDisabled()
    expect(api.last('POST', /\/payments\/.+\/reversal$/)).toBeUndefined()
    await confirm.getByRole('button', { name: 'Summa xato kiritilgan' }).click()
    await confirm.getByRole('button', { name: 'Bekor qilish' }).click()
    await expect(page.getByRole('img', { name: 'Bekor qilingan' })).toBeVisible()
    expect(api.last('POST', /\/payments\/.+\/reversal$/)?.body).toEqual({ reason: 'Summa xato kiritilgan' })
    await expect(page.getByText('Muddati o‘tgan', { exact: true }).first()).toBeVisible()
  })
})

test.describe('student balance', () => {
  test('takes three months up front, pays the open month and keeps the rest', async ({ page, api }) => {
    await page.goto(`/app/students/${JASUR}`)
    await page.getByRole('button', { name: 'To‘lov olish' }).click()
    const sheet = page.getByRole('dialog', { name: 'To‘lov qabul qilish' })
    await sheet.getByRole('button', { name: /^3 oy/ }).click()
    await expect(sheet.getByLabel('Oldindan (balansga)')).toHaveValue('1350000')
    await sheet.getByRole('button', { name: 'Tasdiqlash' }).click()
    const done = page.getByRole('dialog', { name: 'Qabul qilindi' })
    await expect(done).toContainText('1 350 000')
    await expect(done).toContainText('Shundan 1 350 000 so‘m balansga')
    expect(api.last('POST', '/payments')?.body).toEqual({ method: 'cash', allocations: [], student_id: JASUR, credit_minor: som(1_350_000) })
    await done.getByText('Yopish', { exact: true }).click()
    // The open December charge was paid from it; two months remain.
    await expect(page.getByText('Yopilgan')).toBeVisible()
    await expect(page.getByText('Balans (oldindan)')).toBeVisible()
    await expect(page.getByText('+900 000 so‘m')).toBeVisible()
    await expect(page.getByText('2 oyga yetadi')).toBeVisible()
  })

  test('refunds part of the balance', async ({ page, api }) => {
    api.credit[JASUR] = BigInt(som(900_000))
    await page.goto(`/app/students/${JASUR}`)
    await page.getByRole('button', { name: 'Qaytarish' }).click()
    const sheet = page.getByRole('dialog', { name: 'Pulni qaytarish' })
    await expect(sheet.getByLabel('Summa')).toHaveValue('900000')
    await sheet.getByLabel('Summa').fill('400000')
    await sheet.getByRole('button', { name: 'Qaytarish' }).click()
    await expect(sheet).toBeHidden()
    expect(api.last('POST', `/students/${JASUR}/refunds`)?.body).toEqual({ amount_minor: som(400_000), method: 'cash' })
    await expect(page.getByText('+500 000 so‘m')).toBeVisible()
    await expect(page.getByText('1 oyga yetadi')).toBeVisible()
  })

  test('pays a collection from the balance and forgives a debt', async ({ page, api }) => {
    const ZARINA = uuid(103)
    api.credit[ZARINA] = BigInt(som(100_000))
    await page.goto(`/app/students/${ZARINA}`)
    await page.getByRole('tab', { name: 'Hisoblar' }).click()
    await page.getByRole('button', { name: 'Respublika turniri: amallar' }).click()
    const actions = page.getByRole('dialog', { name: 'Respublika turniri' })
    await expect(actions).toContainText('Balansdan 100 000 so‘m yechiladi.')
    await actions.getByRole('button', { name: 'Balansdan to‘lash' }).click()
    await expect(actions).toBeHidden()
    expect(api.last('POST', `/charges/${uuid(203)}/pay-from-credit`)).toBeTruthy()

    await page.getByRole('button', { name: 'Dekabr · oylik: amallar' }).click()
    await page.getByRole('dialog', { name: 'Dekabr · oylik' }).getByRole('button', { name: 'Qarzni kechirish' }).click()
    const confirm = page.getByRole('dialog', { name: 'Qarzni kechirasizmi?' })
    await expect(confirm).toContainText('500 000 so‘m qarzdan olib tashlanadi')
    await confirm.getByRole('button', { name: 'Kechirish' }).click()
    await expect(confirm).toBeHidden()
    expect(api.last('POST', `/charges/${uuid(202)}/write-off`)?.body).toEqual({ reason: 'Kechirildi' })
    await expect(page.getByText('Kechirildi', { exact: true })).toBeVisible()
  })
})

test('server errors are shown in plain Uzbek, never as codes', async ({ page, api }) => {
  api.overrides.set('GET /dashboard', { status: 503, json: { error: { code: 'DATABASE_UNAVAILABLE', message: 'DATABASE_UNAVAILABLE' }, request_id: 't' } })
  await page.goto('/app')
  await expect(page.getByRole('alert')).toContainText('Server vaqtincha ishlamayapti')
  await expect(page.getByText('DATABASE_UNAVAILABLE')).toHaveCount(0)
  api.overrides.clear()
  await page.getByRole('button', { name: 'Qayta urinish' }).click()
  await expect(page.getByText('Sardor Karimov')).toBeVisible()
})

test('parent invite is sent to the chat with their number', async ({ page }) => {
  await page.goto(`/app/students/${JASUR}`)
  await page.getByRole('button', { name: 'Ota-onani botga ulash' }).click()
  const sheet = page.getByRole('dialog', { name: 'Ulash havolasi' })
  await expect(sheet).toContainText('https://t.me/denotika_test_bot?start=inv_e2e')
  await expect(sheet).toContainText('+998 90 123 45 67')
  await sheet.getByRole('button', { name: 'Yuborish' }).click()
  const opened = (await telegramCalls(page)).filter(([name]) => name === 'openTelegramLink').map(([, url]) => new URL(String(url)))
  expect(opened).toHaveLength(1)
  expect(opened[0].origin + opened[0].pathname).toBe('https://t.me/+998901234567')
  expect(opened[0].searchParams.get('text')).toMatch(/^Assalomu alaykum!.*\nhttps:\/\/t\.me\/denotika_test_bot\?start=inv_e2e$/)
})
