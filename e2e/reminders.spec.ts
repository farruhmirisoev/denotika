import { expect, test, uuid } from './mock'

test('explains delivery and links to parents who are not connected', async ({ page }) => {
  await page.goto('/app/reminders')
  await expect(page.getByText('1 ta avtomatik eslatma yoqilgan')).toBeVisible()
  await expect(page.getByText('Botga ulangan ota-onalar')).toBeVisible()
  await page.getByRole('link', { name: /3 ta ota-onaga eslatma bormaydi/ }).click()
  await expect(page).toHaveURL('/app/students?filter=unlinked')
  await expect(page.getByRole('tab', { name: /Ulanmagan/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('a[href^="/app/students/"]')).toHaveCount(3)
})

test('rules read as plain language with a live message preview', async ({ page }) => {
  await page.goto('/app/reminders')
  await expect(page.getByText('Muddatdan 2 kun oldin')).toBeVisible()
  // Preview fills placeholders with sample data and the coach's name.
  await expect(page.getByText('Hurmatli ota-ona, Jasur Nazarov uchun 450 000 so‘m')).toBeVisible()
  await expect(page.getByText('{student_name}')).toHaveCount(0)
  // History lives in its own tab; statuses are Uzbek.
  await expect(page.getByText('Yuborildi')).toHaveCount(0)
  await page.getByRole('tab', { name: /Tarix/ }).click()
  await expect(page).toHaveURL('/app/reminders?tab=history')
  await expect(page.getByText('Muddatdan 2 kun oldin')).toHaveCount(0)
  await expect(page.getByText('Yuborildi')).toBeVisible()
  await expect(page.getByText('Ota-ona ulanmagan')).toBeVisible()
  await expect(page.getByText('unlinked', { exact: true })).toHaveCount(0)
})

test('add, edit, toggle and delete a rule', async ({ page, api }) => {
  await page.goto('/app/reminders')
  await page.getByRole('button', { name: 'Eslatma qo‘shish' }).click()
  const sheet = page.getByRole('dialog', { name: 'Yangi eslatma' })
  await sheet.getByRole('radio', { name: 'Muddat kuni' }).click()
  await sheet.getByRole('textbox').fill('Salom! ')
  await sheet.getByRole('button', { name: '+ Qarz summasi' }).click()
  await expect(sheet.getByRole('textbox')).toHaveValue('Salom! {amount_due}')
  await expect(sheet).toContainText('Salom! 450 000')
  await sheet.getByRole('button', { name: 'Qo‘shish', exact: true }).click()
  await expect(sheet).toBeHidden()
  expect(api.last('POST', '/reminder-rules')?.body).toEqual({ days_offset: 0, local_time: '09:00', template: 'Salom! {amount_due}', enabled: true })
  await expect(page.getByText('Muddat kuni', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: /Muddatdan 2 kun oldin eslatmasini tahrirlash/ }).click()
  const edit = page.getByRole('dialog', { name: 'Eslatmani tahrirlash' })
  await edit.getByRole('button', { name: 'Ko‘paytirish' }).click()
  await edit.getByRole('button', { name: 'Saqlash' }).click()
  await expect(edit).toBeHidden()
  expect(api.last('PATCH', `/reminder-rules/${uuid(501)}`)?.body).toMatchObject({ days_offset: -3, local_time: '09:00' })
  await expect(page.getByText('Muddatdan 3 kun oldin')).toBeVisible()

  await page.getByRole('switch').first().click()
  await expect.poll(() => api.last('PATCH', `/reminder-rules/${uuid(501)}`)?.body).toEqual({ enabled: false })

  await page.getByRole('button', { name: /Muddatdan 3 kun oldin eslatmasini tahrirlash/ }).click()
  await page.getByRole('dialog', { name: 'Eslatmani tahrirlash' }).getByRole('button', { name: 'O‘chirish' }).click()
  await page.getByRole('dialog', { name: 'Eslatmani o‘chirish' }).getByRole('button', { name: 'O‘chirish' }).click()
  await expect(page.getByText('Muddatdan 3 kun oldin')).toHaveCount(0)
  expect(api.last('DELETE', `/reminder-rules/${uuid(501)}`)).toBeTruthy()
})

test('bell on Bosh opens the sent history; problems are counted on the tab', async ({ page }) => {
  await page.goto('/app')
  await page.getByRole('link', { name: 'Eslatmalar tarixi' }).click()
  await expect(page).toHaveURL('/app/reminders?tab=history')
  await expect(page.getByRole('tab', { name: /Tarix · \d+ muammo/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Eslatma qo‘shish' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Sozlamalar' }).click()
  await expect(page).toHaveURL('/app/reminders')
  await expect(page.getByRole('button', { name: 'Eslatma qo‘shish' })).toBeVisible()
})
