import { expect, test } from './mock'

test('Statistika rows open the student list already filtered', async ({ page }) => {
  await page.goto('/app/students')
  await page.getByRole('link', { name: 'Statistika' }).click()
  await expect(page).toHaveURL('/app/student-stats')
  await expect(page.getByRole('link', { name: 'O‘g‘il: 2' })).toBeVisible()
  await expect(page.getByRole('link', { name: '12–14: 1' })).toBeVisible()
  await expect(page.getByRole('link', { name: '2 yildan ko‘p: 2' })).toBeVisible()
  await page.getByRole('link', { name: 'Qiz: 2' }).click()
  await expect(page).toHaveURL('/app/students?jins=female')
  const rows = page.locator('a[href^="/app/students/"]')
  await expect(rows).toHaveCount(2)
  await page.getByRole('button', { name: 'Qiz filtrini olib tashlash' }).click()
  await expect(rows).toHaveCount(4)
})

test('filter sheet narrows by age and shows counts', async ({ page }) => {
  await page.goto('/app/students')
  await page.getByRole('button', { name: 'Filtr' }).click()
  const sheet = page.getByRole('dialog', { name: 'Filtr' })
  await sheet.getByRole('button', { name: /^15–17/ }).click()
  await expect(page).toHaveURL(/yosh=15-17/)
  await sheet.getByRole('button', { name: /Ko‘rsatish · 1/ }).click()
  await expect(page.locator('a[href^="/app/students/"]')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Filtr (1)' })).toBeVisible()
})
