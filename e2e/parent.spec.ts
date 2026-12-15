import { expect, GROUP_U12, localISO, test, uuid } from './mock'

test.use({ scenario: 'parent' })

test('linked parent sees the child read-only, without coach navigation', async ({ page, api }) => {
  await page.goto('/')
  // Parents get their messages in the bot chat; the app only confirms the link.
  await expect(page.getByRole('heading', { name: 'Ulandingiz' })).toBeVisible()
  await expect(page.getByText('Ilovani ochish shart emas', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Hisob va davomatni ko‘rish' }).click()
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

test('parent sees the child’s attendance for the month', async ({ page, api }) => {
  const child = uuid(101)
  const day = (offset: number) => localISO(offset)
  const month = day(0).slice(0, 7)
  // Three marked lessons this month (one late, one absent) and one cancelled.
  const marks: [number, 'present' | 'late' | 'absent', boolean][] = [[0, 'present', false], [-1, 'late', false], [-2, 'absent', false], [-3, 'present', true]]
  marks.filter(([offset]) => day(offset).startsWith(month)).forEach(([offset, status, cancelled], i) => {
    const id = uuid(900 + i)
    api.lessons.push({ id, schedule_id: null, original_date: null, group_id: GROUP_U12, date: day(offset), starts_at: '18:00', ends_at: '19:30', cancelled, cancel_reason: null })
    api.marks.set(id, new Map([[child, status]]))
  })
  const expected = marks.filter(([offset, , cancelled]) => day(offset).startsWith(month) && !cancelled)
  const came = expected.filter(([, status]) => status !== 'absent').length

  await page.goto('/')
  await page.getByRole('button', { name: 'Hisob va davomatni ko‘rish' }).click()
  const block = page.getByRole('region', { name: 'Davomat' })
  await expect(block.getByText(`${came} / ${expected.length} darsga keldi`)).toBeVisible()
  await expect(block.getByText(`${Math.round((came / expected.length) * 100)}%`)).toBeVisible()
  await expect(block.getByRole('listitem')).toHaveCount(expected.length)
  if (expected.some(([, status]) => status === 'absent')) await expect(block.getByText('Kelmadi').last()).toBeVisible()

  // Previous month has nothing marked; next month is not reachable.
  await expect(block.getByRole('button', { name: 'Keyingi oy' })).toBeDisabled()
  await block.getByRole('button', { name: 'Oldingi oy' }).click()
  await expect(block.getByText('Davomat hali yo‘q')).toBeVisible()
  expect(api.requests.some(r => r.path === `/me/students/${child}/attendance`)).toBe(true)
})
