import { expect, test, uuid } from './mock'

const COLLECTION = uuid(401)

test('collection list opens a detail with who paid and who did not', async ({ page, api }) => {
  await page.goto('/app/collections')
  await page.getByRole('link', { name: /Respublika turniri/ }).click()
  await expect(page).toHaveURL(`/app/collections/${COLLECTION}`)
  await expect(page.getByRole('heading', { name: 'Respublika turniri' })).toBeVisible()
  await expect(page.getByText('1 / 2')).toBeVisible()

  const members = page.locator('a[href^="/app/students/"]')
  await expect(members).toHaveCount(2)
  // Unpaid first.
  await expect(members.first()).toContainText('Madina Aliyeva')
  await expect(members.first()).toContainText('ota-ona ulanmagan')
  await page.getByRole('tab', { name: /To‘lagan/ }).click()
  await expect(members).toHaveCount(1)
  await expect(members).toContainText('Dilnoza Rahimova')

  await page.getByRole('button', { name: /To‘lamaganlarga eslatma \(1\)/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'yuborilmadi' })).toContainText('ulanmagan')
  expect(api.last('POST', `/collections/${COLLECTION}/reminders`)?.headers['idempotency-key']).toBeTruthy()
})

test('creating a collection uses a sheet with a single title', async ({ page, api }) => {
  await page.goto('/app/collections')
  await page.getByRole('button', { name: 'Yig‘im qo‘shish' }).click()
  const sheet = page.getByRole('dialog', { name: 'Yangi yig‘im' })
  await expect(sheet).toBeVisible()
  await expect(page.getByText('Yangi yig‘im')).toHaveCount(1)
  await sheet.getByPlaceholder('Respublika turniri').fill('Forma')
  await sheet.getByRole('radio', { name: 'Boshqa' }).click()
  await sheet.getByPlaceholder('200000').fill('150000')
  await sheet.getByRole('button', { name: /Muddat/ }).click()
  await page.getByRole('dialog', { name: 'Muddat' }).locator('.cal-day:not([data-muted="true"])').nth(20).click()
  await sheet.getByRole('button', { name: 'Yaratish' }).click()
  await expect(sheet).toBeHidden()
  expect(api.last('POST', '/collections')?.body).toMatchObject({ title: 'Forma', kind: 'other', amount_minor: '15000000', audience: { type: 'all' } })
})

test('archive a collection, find it under Arxiv and restore it', async ({ page, api }) => {
  await page.goto(`/app/collections/${COLLECTION}`)
  await page.getByRole('button', { name: 'Arxivlash' }).click()
  const confirm = page.getByRole('dialog', { name: 'Yig‘imni arxivlaysizmi?' })
  await expect(confirm).toContainText('1 ta o‘quvchi hali to‘lamagan')
  await confirm.getByRole('button', { name: 'Arxivlash' }).click()
  await expect(confirm).toBeHidden()
  expect(api.last('PATCH', `/collections/${COLLECTION}`)?.body).toEqual({ archived: true })
  await expect(page.getByText('Avtomatik eslatmalar yuborilmaydi.')).toBeVisible()
  await expect(page.getByRole('button', { name: /To‘lamaganlarga eslatma/ })).toHaveCount(0)

  await page.goto('/app/collections')
  await expect(page.getByRole('link', { name: /Respublika turniri/ })).toHaveCount(0)
  await page.getByRole('tab', { name: /Arxiv/ }).click()
  await page.getByRole('link', { name: /Respublika turniri/ }).click()
  await page.getByRole('button', { name: 'Arxivdan qaytarish' }).click()
  await expect.poll(() => api.last('PATCH', `/collections/${COLLECTION}`)?.body).toEqual({ archived: false })
  await expect(page.getByRole('button', { name: 'Arxivlash' })).toBeVisible()
})
