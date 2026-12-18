import type { Page } from '@playwright/test'
import { expect, test, uuid } from './mock'

async function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    return [...document.querySelectorAll<HTMLElement>('body *')].filter(el => {
      const box = el.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) return false
      for (let p = el.parentElement; p; p = p.parentElement) if (['auto', 'scroll', 'hidden'].includes(getComputedStyle(p).overflowX)) return false
      return box.right > width + 1 || box.left < -1
    }).slice(0, 5).map(el => `${el.tagName} "${(el.textContent ?? '').trim().slice(0, 40)}"`)
  })
}

const ROUTES = ['/app', '/app/students', `/app/students/${uuid(101)}`, `/app/students/${uuid(103)}`, '/app/student-stats', '/app/collections', `/app/collections/${uuid(401)}`, '/app/reminders', '/app/groups', `/app/groups/${uuid(11)}`, '/app/plans', '/app/payments?month=all', '/app/more', '/app/schedule']
// Text only Uzbek uses. The mock's reminder ("Hurmatli ota-ona…") is the coach's own and stays as written.
const UZBEK = /o‘quvchi|to‘lov|so‘m|guruh|davomat|eslatma|yig‘im|qarz|bekor|muddat|saqla|dushanba|yanvar/i

for (const [code, home, language] of [['ru', 'Главная', 'ru'], ['en-US', 'Home', 'en']] as const) {
  test.describe(`Telegram in ${code}`, () => {
    test.use({ telegramLanguage: code, viewport: { width: 320, height: 640 } })
    test('opens in that language without asking', async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('link', { name: home, exact: true })).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('lang', language)
    })
    for (const route of ROUTES) {
      test(`${route} is translated and fits 320 px`, async ({ page }) => {
        await page.goto(route)
        await page.waitForLoadState('networkidle')
        await expect(page.locator('h1, header').first()).toBeVisible()
        expect(await overflow(page)).toEqual([])
        const lines = (await page.locator('body').innerText()).split('\n')
        const labels = await page.locator('[aria-label]').evaluateAll(all => all.map(el => el.getAttribute('aria-label') ?? ''))
        expect([...lines, ...labels].filter(text => UZBEK.test(text) && !text.startsWith('Hurmatli ota-ona'))).toEqual([])
      })
    }
  })
}

test.describe('Telegram in a language we do not speak', () => {
  test.use({ telegramLanguage: 'de', scenario: 'contact_required' })
  test('asks once, before anything else', async ({ page, api }) => {
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'O‘zbekcha' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'English' })).toBeVisible()
    await page.getByRole('button', { name: 'Русский' }).click()
    await expect(page.getByRole('button', { name: 'Поделиться номером' })).toBeVisible()
    expect(api.last('PUT', '/me/language')?.body).toEqual({ language: 'ru' })
    await page.reload()
    await expect(page.getByRole('button', { name: 'Поделиться номером' })).toBeVisible()
  })
})

for (const [code, share] of [['ru', 'Поделиться номером'], ['en', 'Share my number']] as const) {
  test.describe(`first page in ${code}`, () => {
    test.use({ telegramLanguage: code, scenario: 'contact_required', viewport: { width: 320, height: 568 } })
    test('is translated and keeps the button in reach', async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('button', { name: share })).toBeInViewport({ ratio: 1 })
      expect(await overflow(page)).toEqual([])
      expect((await page.locator('body').innerText()).split('\n').filter(text => UZBEK.test(text))).toEqual([])
    })
  })
}

test('coach switches the language in Profil', async ({ page, api }) => {
  await page.goto('/app/more')
  await page.getByRole('button', { name: 'Profilni tahrirlash' }).click()
  await page.getByRole('radio', { name: 'Русский' }).click()
  await page.getByRole('button', { name: 'Saqlash' }).click()
  await expect(page.getByRole('heading', { name: 'Ещё' })).toBeVisible()
  expect(api.last('PUT', '/me/language')?.body).toEqual({ language: 'ru' })
  // The choice beats Telegram's own language (uz here) on the next visit.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Ещё' })).toBeVisible()
})

test('saving the profile without touching the language sends no language', async ({ page, api }) => {
  await page.goto('/app/more')
  await page.getByRole('button', { name: 'Profilni tahrirlash' }).click()
  await page.getByRole('button', { name: 'Saqlash' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(api.last('PUT', '/me/language')).toBeUndefined()
})

test.describe('parent', () => {
  test.use({ scenario: 'parent' })
  test('can switch too', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('radio', { name: 'English' }).click()
    await expect(page.getByRole('heading', { name: 'You are connected' })).toBeVisible()
  })
})
