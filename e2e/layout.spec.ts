import type { Page } from '@playwright/test'
import { expect, test, uuid } from './mock'

// The smallest phones Telegram supports are 320 px wide. No screen may scroll
// sideways or push content past the right edge at that width.
const routes = [
  '/app',
  '/app/students',
  `/app/students/${uuid(101)}`,
  `/app/students/${uuid(103)}`,
  '/app/collections',
  `/app/collections/${uuid(401)}`,
  '/app/reminders',
  '/app/groups',
  `/app/groups/${uuid(11)}`,
  '/app/plans',
  '/app/payments?month=2026-12',
  '/app/payments?month=all',
  '/app/more',
  '/app/schedule',
  `/app/groups/${uuid(12)}`,
]

async function overflow(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const offenders = [...document.querySelectorAll<HTMLElement>('body *')]
      .filter(el => {
        const box = el.getBoundingClientRect()
        if (box.width === 0 || box.height === 0) return false
        // Horizontal scrollers clip their children on purpose.
        for (let p = el.parentElement; p; p = p.parentElement) {
          const ox = getComputedStyle(p).overflowX
          if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') return false
        }
        return box.right > width + 1 || box.left < -1
      })
      .slice(0, 5)
      .map(el => `${el.tagName.toLowerCase()}.${el.className.toString().slice(0, 60)} → "${(el.textContent ?? '').trim().slice(0, 30)}"`)
    return { scroll: document.documentElement.scrollWidth - width, offenders }
  })
}

test.describe('320 px layout', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  for (const route of routes) {
    test(`no horizontal overflow on ${route}`, async ({ page }) => {
      await page.goto(route)
      await page.waitForLoadState('networkidle')
      await expect(page.locator('h1, header').first()).toBeVisible()
      const result = await overflow(page)
      expect(result.offenders).toEqual([])
      expect(result.scroll).toBeLessThanOrEqual(0)
    })
  }

  test('student edit sheet fits', async ({ page }) => {
    await page.goto(`/app/students/${uuid(103)}`)
    await page.getByRole('button', { name: 'Tahrirlash' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const result = await overflow(page)
    expect(result.offenders).toEqual([])
  })

  test('lesson attendance screen fits', async ({ page }) => {
    await page.goto('/app/schedule')
    await page.getByRole('button', { name: /U-12, 18:00/ }).click()
    await expect(page.getByRole('radiogroup', { name: /Jasur Nazarov/ })).toBeVisible()
    const result = await overflow(page)
    expect(result.offenders).toEqual([])
    expect(result.scroll).toBeLessThanOrEqual(0)
  })

  test('schedule editor sheet fits', async ({ page }) => {
    await page.goto(`/app/groups/${uuid(12)}`)
    await page.getByRole('button', { name: /Jadval qo‘shish/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const result = await overflow(page)
    expect(result.offenders).toEqual([])
  })

  test('payment sheet fits', async ({ page }) => {
    await page.goto(`/app/students/${uuid(103)}`)
    await page.getByRole('button', { name: 'To‘lov olish' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const result = await overflow(page)
    expect(result.offenders).toEqual([])
  })
})
