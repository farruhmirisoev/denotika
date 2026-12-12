import { expect, test, uuid } from './mock'

// Fixed month: the mock ledger is dated December 2026.
const DEC = '/app/payments?month=2026-12'

test('shows the month total, the split and day-grouped payments', async ({ page, api }) => {
  api.payments.push({ id: uuid(302), student_id: uuid(103), amount_minor: '15000000', method: 'cash', received_at: '2026-12-05T08:30:00Z', reversed_at: null, allocations: [{ charge_id: uuid(203), amount_minor: '15000000' }] })
  await page.goto(DEC)
  await expect(page.getByText('Dekabr 2026')).toBeVisible()
  await expect(page.getByText('2 ta to‘lov')).toBeVisible()
  await expect(page.getByText(/600\D?000/).first()).toBeVisible()
  const rows = page.getByRole('button', { name: /Dilnoza Rahimova|Madina Aliyeva/ })
  await expect(rows).toHaveCount(2)
  // What the payment covered is shown, not just the method.
  await expect(rows.filter({ hasText: 'Madina Aliyeva' })).toContainText('Respublika turniri')
  const totals = api.last('GET', '/payments/totals')
  expect(totals?.query.get('from')).toBeTruthy()
  expect(totals?.query.get('to')).toBeTruthy()
})

test('filters by method, name and group, and keeps them in the URL', async ({ page, api }) => {
  await page.goto(DEC)
  const row = page.getByRole('button', { name: /Dilnoza Rahimova/ })
  await expect(row).toBeVisible()

  await page.getByRole('tab', { name: 'Naqd' }).click()
  await expect(page.getByText('Hech narsa topilmadi')).toBeVisible()
  expect(api.last('GET', '/payments/totals')?.query.get('method')).toBe('cash')
  await page.getByRole('tab', { name: 'Karta' }).click()
  await expect(row).toBeVisible()
  await expect(page).toHaveURL(/f=card_transfer/)

  await page.getByRole('textbox', { name: 'Qidirish' }).fill('madina')
  await expect(page.getByText('Hech narsa topilmadi')).toBeVisible()
  await expect(page).toHaveURL(/q=madina/)
  expect(api.last('GET', '/payments')?.query.get('q')).toBe('madina')
  await page.getByRole('button', { name: 'Filtrlarni tozalash' }).click()
  await expect(row).toBeVisible()

  await page.getByRole('button', { name: 'Barcha guruhlar' }).click()
  await page.getByRole('option', { name: 'U-14' }).click()
  await expect(page.getByText('Hech narsa topilmadi')).toBeVisible()
  expect(api.last('GET', '/payments')?.query.get('group_id')).toBe(uuid(12))
})

test('steps between months and switches to all time', async ({ page, api }) => {
  await page.goto(DEC)
  await page.getByRole('button', { name: 'Oldingi oy' }).click()
  await expect(page.getByText('Noyabr 2026')).toBeVisible()
  await expect(page.getByText('Bu oyda to‘lov yo‘q')).toBeVisible()
  await page.getByRole('button', { name: 'Barcha vaqt' }).click()
  await expect(page).toHaveURL(/month=all/)
  await expect(page.getByRole('button', { name: /Dilnoza Rahimova/ })).toBeVisible()
  expect(api.last('GET', '/payments/totals')?.query.get('from')).toBeNull()
})

test('a payment opens its details and can be cancelled from there', async ({ page, api }) => {
  await page.goto(DEC)
  await page.getByRole('button', { name: /Dilnoza Rahimova/ }).click()
  const detail = page.getByRole('dialog', { name: 'To‘lov' })
  await expect(detail).toContainText('Karta o‘tkazmasi')
  await expect(detail).toContainText('Dekabr · oylik')
  await detail.getByRole('button', { name: 'Bekor qilish' }).click()
  const confirm = page.getByRole('dialog', { name: 'To‘lovni bekor qilish' })
  await confirm.getByRole('button', { name: 'Pul qaytarildi' }).click()
  await confirm.getByRole('button', { name: 'Bekor qilish' }).click()
  await expect(confirm).toBeHidden()
  expect(api.last('POST', /\/payments\/.+\/reversal$/)?.body).toEqual({ reason: 'Pul qaytarildi' })
  await expect(page.getByText('0 ta to‘lov')).toBeVisible()
  await page.getByRole('button', { name: /1 ta bekor qilingan/ }).click()
  await expect(page).toHaveURL(/f=reversed/)
  await page.getByRole('button', { name: /Dilnoza Rahimova/ }).click()
  await expect(page.getByRole('dialog', { name: 'To‘lov' })).toContainText('Pul qaytarildi')
})

test('the profile link goes to the student and back returns to the same filters', async ({ page }) => {
  await page.goto(`${DEC}&f=card_transfer`)
  await page.getByRole('button', { name: /Dilnoza Rahimova/ }).click()
  await page.getByRole('link', { name: 'Profil' }).click()
  await expect(page).toHaveURL(`/app/students/${uuid(102)}`)
  await page.goBack()
  await expect(page).toHaveURL(/f=card_transfer/)
  await expect(page.getByRole('tab', { name: 'Karta' })).toHaveAttribute('aria-selected', 'true')
})
