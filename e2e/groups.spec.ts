import { expect, test, uuid } from './mock'

const U12 = uuid(11)

test('group places show on the list, the group page and Bosh', async ({ page }) => {
  await page.goto('/app')
  await expect(page.getByRole('link', { name: 'Bo‘sh o‘rinlar' })).toContainText('U-12 · 1')
  await page.goto('/app/groups')
  await expect(page.getByText('2 / 3 · 1 bo‘sh o‘rin')).toBeVisible()
})

test('warns before a save takes a group past its places, then saves anyway', async ({ page, api }) => {
  await page.goto(`/app/groups/${U12}`)
  await expect(page.getByText('2 / 3 · 1 bo‘sh o‘rin')).toBeVisible()
  await page.getByRole('button', { name: 'Tahrirlash' }).last().click()
  const picker = page.getByRole('dialog', { name: 'A’zolarni tanlang' })
  await picker.getByRole('button', { name: 'Madina Aliyeva' }).click()
  await picker.getByRole('button', { name: 'Bekzod Sobirov' }).click()
  await expect(picker.getByText('4 / 3 · 1 ortiqcha')).toBeVisible()
  await picker.getByRole('button', { name: /Saqlash/ }).click()
  const warn = page.getByRole('dialog', { name: 'Guruh to‘lgan' })
  await expect(warn).toContainText('Guruhda 3 ta o‘rin bor, siz 4 ta o‘quvchi tanladingiz.')
  expect(api.last('PUT', `/groups/${U12}/members`)).toBeUndefined()
  await warn.getByRole('button', { name: 'Baribir saqlash' }).click()
  await expect(warn).toBeHidden()
  expect((api.last('PUT', `/groups/${U12}/members`)?.body as { student_ids: string[] }).student_ids).toHaveLength(4)
  await expect(page.getByText('4 / 3 · 1 ortiqcha')).toBeVisible()
})

test('sets the number of places and the add-student form warns about a full group', async ({ page, api }) => {
  await page.goto(`/app/groups/${U12}`)
  await page.getByLabel('O‘rinlar soni').fill('2')
  await page.getByRole('button', { name: 'Saqlash', exact: true }).click()
  await expect.poll(() => api.last('PATCH', `/groups/${U12}`)?.body).toMatchObject({ capacity: 2 })
  await expect(page.getByText('2 / 2 · to‘lgan')).toBeVisible()

  await page.goto('/app/students')
  await page.getByRole('button', { name: 'O‘quvchi qo‘shish' }).click()
  await page.getByRole('button', { name: 'Guruhsiz' }).click()
  await page.getByRole('option', { name: 'U-12 · to‘lgan' }).click()
  await expect(page.getByText('Guruh to‘lgan (2/2). Baribir qo‘shiladi.')).toBeVisible()
})
