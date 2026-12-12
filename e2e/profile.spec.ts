import { expect, test, uuid } from './mock'

const JASUR = uuid(101)
// 2×2 red PNG: a real decodable image for the photo flow.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64')

test('shows contacts, notes and history tabs', async ({ page, api }) => {
  Object.assign(api.students[0], { phone: '+998935551122', telegram: 'jasur_k', notes: 'Chap qo‘li jarohatlangan' })
  await page.goto(`/app/students/${JASUR}`)
  await expect(page.getByText('+998 93 555 11 22')).toBeVisible()
  await expect(page.getByText('@jasur_k')).toBeVisible()
  await expect(page.getByText('Chap qo‘li jarohatlangan')).toBeVisible()
  await expect(page.getByRole('link', { name: 'O‘quvchiga qo‘ng‘iroq' })).toHaveAttribute('href', 'tel:+998935551122')
  await expect(page.getByRole('link', { name: 'Ota-onaga qo‘ng‘iroq' })).toHaveAttribute('href', 'tel:+998901234567')

  await page.getByRole('radio', { name: 'Hisoblar' }).click()
  await expect(page.getByText('Dekabr · oylik')).toBeVisible()
  await page.getByRole('radio', { name: 'Eslatmalar' }).click()
  await expect(page.getByText('Yuborildi')).toBeVisible()
  expect(api.last('GET', '/reminder-history')?.query.get('student_id')).toBe(JASUR)
})

test('edits the student’s own contacts and notes', async ({ page, api }) => {
  await page.goto(`/app/students/${JASUR}`)
  await page.getByRole('button', { name: 'Tahrirlash' }).click()
  const sheet = page.getByRole('dialog', { name: 'Ma’lumotlarni tahrirlash' })
  await sheet.getByLabel('Telefon').first().fill('93 555 11 22')
  await sheet.getByLabel('Telegram').fill('https://t.me/jasur_k')
  await sheet.getByLabel('Izoh').fill('Seshanba kunlari kechikadi')
  await sheet.getByRole('button', { name: 'Saqlash' }).click()
  await expect(sheet).toBeHidden()
  expect(api.last('PATCH', `/students/${JASUR}`)?.body).toMatchObject({ phone: '+998935551122', telegram: 'jasur_k', notes: 'Seshanba kunlari kechikadi', parent_phone: '+998901234567' })
  await expect(page.getByText('@jasur_k')).toBeVisible()
  await expect(page.getByText('Seshanba kunlari kechikadi')).toBeVisible()
})

test('rejects a malformed Telegram username without calling the API', async ({ page, api }) => {
  await page.goto(`/app/students/${JASUR}`)
  await page.getByRole('button', { name: 'Tahrirlash' }).click()
  const sheet = page.getByRole('dialog', { name: 'Ma’lumotlarni tahrirlash' })
  await sheet.getByLabel('Telegram').fill('@ab')
  await sheet.getByRole('button', { name: 'Saqlash' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Telegram foydalanuvchi nomi noto‘g‘ri')
  expect(api.last('PATCH', `/students/${JASUR}`)).toBeUndefined()
})

test('uploads a resized photo and can remove it', async ({ page, api }) => {
  await page.goto(`/app/students/${JASUR}`)
  await page.getByRole('button', { name: 'Rasmni o‘zgartirish' }).click()
  const sheet = page.getByRole('dialog', { name: 'Rasm' })
  await sheet.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG })
  await expect(sheet).toBeHidden()
  const upload = api.last('PUT', `/students/${JASUR}/avatar`)
  expect(upload?.headers['content-type']).toMatch(/^image\/(webp|jpeg)$/)
  await expect(page.locator('header img')).toHaveCount(1)

  await page.getByRole('button', { name: 'Rasmni o‘zgartirish' }).click()
  await page.getByRole('button', { name: 'Rasmni olib tashlash' }).click()
  await expect(page.getByRole('dialog', { name: 'Rasm' })).toBeHidden()
  expect(api.last('DELETE', `/students/${JASUR}/avatar`)).toBeTruthy()
  await expect(page.locator('header img')).toHaveCount(0)
})

test('archives a student behind a confirmation', async ({ page, api }) => {
  await page.goto(`/app/students/${JASUR}`)
  await page.getByRole('button', { name: 'Tahrirlash' }).click()
  await page.getByRole('button', { name: 'O‘quvchini arxivlash' }).click()
  const confirm = page.getByRole('dialog', { name: 'O‘quvchini arxivlash' })
  await expect(confirm).toContainText('To‘lovlar tarixi saqlanadi')
  await confirm.getByRole('button', { name: 'Arxivlash' }).click()
  await expect(page).toHaveURL('/app/students')
  expect(api.last('POST', `/students/${JASUR}/archive`)).toBeTruthy()
  const rows = page.locator('a[href^="/app/students/"]')
  await expect(rows).toHaveCount(3)
  await page.getByRole('tab', { name: /Arxiv/ }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Jasur Nazarov')
})
