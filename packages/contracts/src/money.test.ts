import { describe, expect, it } from 'vitest'
import { balance, monthlyDueDate, parseSom, formatSom, localDate, validateAllocations } from './money'

describe('exact money and recurring obligations', () => {
  it('parses som without floating point and formats large bigint amounts', () => {
    expect(parseSom('250000.15')).toBe('25000015')
    expect(parseSom('90071992547409.99')).toBe('9007199254740999')
    expect(formatSom('25000000')).toBe('250\u00a0000')
    expect(formatSom('12500000005')).toBe('125\u00a0000\u00a0000,05')
    expect(formatSom('-45000000')).toBe('−450\u00a0000')
  })
  it.each(['0', '-1', '1.234', '1e6', 'NaN', '', ' 2', '01'])('rejects invalid amount %s', value => {
    expect(() => parseSom(value)).toThrow()
  })
  it('derives balances including payment reversals', () => {
    expect(balance('50000', [{ amount: '20000', reversed: false }, { amount: '10000', reversed: true }])).toBe('30000')
  })
  it('rejects duplicate allocations and overpayment', () => {
    expect(() => validateAllocations([{ chargeId: 'a', amount: '11' }], { a: '10' })).toThrow()
    expect(() => validateAllocations([{ chargeId: 'a', amount: '1' }, { chargeId: 'a', amount: '1' }], { a: '10' })).toThrow()
    expect(validateAllocations([{ chargeId: 'a', amount: '7' }], { a: '10' })).toBe('7')
  })
  it('clamps month ends without drifting the original anchor', () => {
    expect(monthlyDueDate('2024-01-31', 1)).toBe('2024-02-29')
    expect(monthlyDueDate('2024-01-31', 2)).toBe('2024-03-31')
    expect(monthlyDueDate('2025-12-31', 2)).toBe('2026-02-28')
  })
  it('uses the coach timezone rather than the host timezone', () => {
    expect(localDate('Asia/Tashkent', new Date('2026-12-05T20:00:00Z'))).toBe('2026-12-06')
  })
})
