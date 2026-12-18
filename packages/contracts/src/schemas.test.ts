import { describe, expect, it } from 'vitest'
import { studentInput, studentPatchInput, collectionInput, paymentInput, profileInput, reminderRuleInput } from './index'
const id = '00000000-0000-4000-8000-000000000001'

describe('shared API boundaries', () => {
  it('requires verified-format phone input and nonblank names', () => {
    expect(studentInput.safeParse({ full_name: ' ', parent_phone: '99890' }).success).toBe(false)
    expect(studentInput.safeParse({ full_name: 'Ali Valiyev', parent_phone: '+998901234567', relationship: 'mother' }).success).toBe(true)
  })
  it('lets a student have no parent phone, but not a wrong one', () => {
    expect(studentInput.safeParse({ full_name: 'Ali Valiyev' }).success).toBe(true)
    expect(studentInput.safeParse({ full_name: 'Ali Valiyev', parent_phone: null }).success).toBe(true)
    expect(studentInput.safeParse({ full_name: 'Ali Valiyev', parent_phone: '998' }).success).toBe(false)
    expect(studentPatchInput.safeParse({ parent_phone: null }).success).toBe(true)
  })
  it('rejects numeric monetary values, negative amounts, unknown properties and duplicate charges', () => {
    expect(paymentInput.safeParse({ method: 'cash', allocations: [{ charge_id: id, amount_minor: 10 }] }).success).toBe(false)
    expect(paymentInput.safeParse({ method: 'cash', allocations: [{ charge_id: id, amount_minor: '10' }], coach_id: id }).success).toBe(false)
    expect(paymentInput.safeParse({ method: 'cash', allocations: [{ charge_id: id, amount_minor: '10' }, { charge_id: id, amount_minor: '10' }] }).success).toBe(false)
    expect(paymentInput.safeParse({ method: 'cash', allocations: [{ charge_id: id, amount_minor: '10' }] }).success).toBe(true)
  })
  it('requires a nonempty explicit event audience and real calendar date', () => {
    const base = { title: 'Toshkent kubogi', kind: 'tournament', amount_minor: '50000', due_date: '2026-12-20' }
    expect(collectionInput.safeParse({ ...base, audience: { type: 'selected', student_ids: [] } }).success).toBe(false)
    expect(collectionInput.safeParse({ ...base, due_date: '2026-02-31', audience: { type: 'all' } }).success).toBe(false)
    expect(collectionInput.safeParse({ ...base, audience: { type: 'all' } }).success).toBe(true)
  })
  it('rejects invalid timezones and unsafe reminder schedules', () => {
    expect(profileInput.safeParse({ full_name: 'Murabbiy', city: 'Toshkent', sport: 'Boks', monthly_price_minor: '25000000', timezone: 'Not/AZone' }).success).toBe(false)
    expect(reminderRuleInput.safeParse({ days_offset: 500, local_time: '28:30', template: 'Pay' }).success).toBe(false)
  })
  it('normalises student Telegram usernames and rejects unknown patch fields', () => {
    expect(studentPatchInput.parse({ telegram: '@ali_boxing' }).telegram).toBe('ali_boxing')
    expect(studentPatchInput.parse({ telegram: 'https://t.me/Ali_Boxing' }).telegram).toBe('Ali_Boxing')
    expect(studentPatchInput.parse({ telegram: null }).telegram).toBeNull()
    expect(studentPatchInput.safeParse({ telegram: '@abc' }).success).toBe(false)
    expect(studentPatchInput.safeParse({ avatar_path: 'x' }).success).toBe(false)
    expect(studentPatchInput.safeParse({ phone: '998' }).success).toBe(false)
  })
})
