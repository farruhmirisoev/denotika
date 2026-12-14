import { expect, localISO, test, uuid } from './mock'

const JASUR = uuid(101), DILNOZA = uuid(102)
const lessonRow = (page: import('@playwright/test').Page) => page.getByRole('button', { name: /U-12, 18:00/ })

test('the Jadval tab lists today’s lesson and opens its attendance', async ({ page, api }) => {
  await page.goto('/app')
  const nav = page.getByRole('navigation', { name: 'Asosiy bo‘limlar' })
  await nav.getByRole('link', { name: 'Jadval' }).click()
  await expect(page).toHaveURL(/\/app\/schedule$/)
  await expect(nav.getByRole('link', { name: 'Jadval' })).toHaveAttribute('aria-current', 'page')
  await expect(lessonRow(page)).toContainText('2 o‘quvchi')

  await lessonRow(page).click()
  // The derived occurrence becomes a lesson on first open.
  expect(api.last('POST', '/lessons/open')?.body).toEqual({ schedule_id: uuid(701), date: localISO() })
  await expect(page).toHaveURL(/\/app\/lessons\//)
  await expect(nav.getByRole('link', { name: 'Jadval' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { name: 'U-12' })).toBeVisible()
})

test('everyone starts as present; one tap marks an absence and saves all marks', async ({ page, api }) => {
  await page.goto('/app/schedule')
  await lessonRow(page).click()
  const jasur = page.getByRole('radiogroup', { name: /Jasur Nazarov/ })
  await expect(jasur.getByRole('radio', { name: 'Keldi' })).toHaveAttribute('aria-checked', 'true')
  await jasur.getByRole('radio', { name: 'Kelmadi' }).click()
  await page.getByRole('button', { name: 'Davomatni saqlash' }).click()
  await expect(page.getByRole('status')).toHaveText('Davomat saqlandi.')
  const marks = (api.last('PUT', /\/lessons\/.+\/attendance$/)?.body?.marks ?? []) as { student_id: string; status: string }[]
  expect(marks).toEqual(expect.arrayContaining([{ student_id: JASUR, status: 'absent' }, { student_id: DILNOZA, status: 'present' }]))
  expect(marks).toHaveLength(2)
  await expect(page.getByRole('button', { name: 'Saqlangan' })).toBeDisabled()

  await page.goBack()
  await expect(lessonRow(page)).toContainText('1 keldi · 1 kelmadi')
})

test('parents get an absence message only when the coach switches it on', async ({ page, api }) => {
  await page.goto('/app/schedule')
  const toggle = page.getByRole('switch', { name: 'Kelmaganlar haqida xabar' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(api.last('PUT', '/profile/absence-notify')?.body).toEqual({ enabled: true })

  await lessonRow(page).click()
  // Dilnoza's parent is linked to the bot.
  await page.getByRole('radiogroup', { name: /Dilnoza Rahimova/ }).getByRole('radio', { name: 'Kelmadi' }).click()
  await page.getByRole('button', { name: 'Davomatni saqlash' }).click()
  await expect(page.getByRole('status')).toHaveText('Davomat saqlandi. 1 ta ota-onaga xabar yuboriladi.')
})

test('Bosh shows today’s next lesson with a shortcut into attendance', async ({ page }) => {
  await page.goto('/app')
  await expect(page.getByText('Bugun · keyingi dars')).toBeVisible()
  await page.getByRole('button', { name: 'Davomatni belgilash' }).click()
  await expect(page).toHaveURL(/\/app\/lessons\//)
  await page.getByRole('button', { name: 'Davomatni saqlash' }).click()
  await expect(page.getByRole('button', { name: 'Saqlangan' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Asosiy bo‘limlar' }).getByRole('link', { name: 'Bosh' }).click()
  await expect(page.getByText('Bugungi davomat belgilandi')).toBeVisible()
})

test('a group gets a weekly schedule from its page', async ({ page, api }) => {
  await page.goto(`/app/groups/${uuid(12)}`)
  await page.getByRole('button', { name: /Jadval qo‘shish/ }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Du', exact: true }).click()
  await sheet.getByRole('button', { name: 'Ch', exact: true }).click()
  await sheet.getByRole('button', { name: 'Jadvalni saqlash' }).click()
  await expect(sheet).toBeHidden()
  expect(api.last('PUT', `/groups/${uuid(12)}/schedule`)?.body).toEqual({ slots: [
    { weekday: 1, starts_at: '18:00', ends_at: '19:30' },
    { weekday: 3, starts_at: '18:00', ends_at: '19:30' },
  ] })
  await expect(page.getByText('Du, Ch · 18:00–19:30')).toBeVisible()
})

test('a lesson can be cancelled with a reason and restored', async ({ page, api }) => {
  await page.goto('/app/schedule')
  await lessonRow(page).click()
  await page.getByRole('button', { name: 'Dars amallari' }).click()
  await page.getByRole('button', { name: 'Darsni bekor qilish' }).click()
  const sheet = page.getByRole('dialog', { name: 'Darsni bekor qilish' })
  await sheet.getByRole('button', { name: 'Zal band' }).click()
  await sheet.getByRole('button', { name: 'Bekor qilish' }).click()
  expect(api.last('PATCH', /\/lessons\/[^/]+$/)?.body).toEqual({ cancelled: true, cancel_reason: 'Zal band' })
  await expect(page.getByText('Dars bekor qilingan')).toBeVisible()
  await expect(page.getByText('Sabab: Zal band')).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: /Jasur Nazarov/ }).getByRole('radio', { name: 'Kelmadi' })).toBeDisabled()

  await page.getByRole('button', { name: 'Darsni tiklash' }).click()
  await expect(page.getByText('Dars bekor qilingan')).toBeHidden()
  await page.goBack()
  await expect(lessonRow(page)).toContainText('2 o‘quvchi')
})

test('future lessons are read-only until their day', async ({ page }) => {
  await page.goto(`/app/schedule?d=${localISO(2)}`)
  await lessonRow(page).click()
  await expect(page.getByText('Davomatni dars kuni belgilash mumkin.')).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: /Jasur Nazarov/ }).getByRole('radio', { name: 'Keldi' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Davomatni saqlash' })).toHaveCount(0)
})

test('an extra lesson can be added for one day', async ({ page, api }) => {
  await page.goto('/app/schedule')
  await page.getByRole('button', { name: 'Qo‘shimcha dars' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Darsni qo‘shish' }).click()
  expect(api.last('POST', '/lessons')?.body).toEqual({ group_id: uuid(11), lesson_date: localISO(), starts_at: '18:00', ends_at: '19:30' })
  await expect(page.getByRole('button', { name: /U-12, 18:00/ })).toHaveCount(2)
  await expect(page.getByText(/qo‘shimcha/)).toBeVisible()
})

test('the student profile shows the month’s attendance', async ({ page }) => {
  await page.goto('/app/schedule')
  await lessonRow(page).click()
  await page.getByRole('radiogroup', { name: /Jasur Nazarov/ }).getByRole('radio', { name: 'Kechikdi' }).click()
  await page.getByRole('button', { name: 'Davomatni saqlash' }).click()
  await expect(page.getByRole('button', { name: 'Saqlangan' })).toBeVisible()

  await page.goto(`/app/students/${JASUR}`)
  await expect(page.getByText('Bu oy davomat')).toBeVisible()
  await expect(page.getByText('1 / 1 dars · 100%')).toBeVisible()
  await page.getByRole('tab', { name: 'Davomat' }).click()
  await expect(page.getByText('Kechikdi').last()).toBeVisible()
  await expect(page.getByText(/U-12 · 18:00/)).toBeVisible()
})
