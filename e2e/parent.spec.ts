import { expect, test } from './mock'

test.use({ scenario: 'parent' })

test('linked parent sees the child read-only, without coach navigation', async ({ page, api }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Farzandim' })).toBeVisible()
  await expect(page.getByText('Jasur Nazarov')).toBeVisible()
  await expect(page.getByText('Dekabr · oylik')).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'To‘lov olish' })).toHaveCount(0)

  // A parent never sends a coach context and never touches coach endpoints.
  for (const request of api.requests) {
    expect(request.headers['x-coach-id']).toBeUndefined()
    expect(request.path).not.toMatch(/^\/(students|payments|dashboard)/)
  }
})
