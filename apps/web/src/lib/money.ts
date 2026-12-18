import { formatSom } from '@denotika/contracts/money'
import { language, t } from './i18n.ts'

/** Short amount for tiles and summaries: 850 000 · 12,5 mln · 1,2 mlrd. */
export function formatSomCompact(minor: string): string {
  const amount = BigInt(minor)
  const negative = amount < 0n
  const som = (negative ? -amount : amount) / 100n
  const sign = negative ? '−' : ''
  const decimal = language() === 'en' ? '.' : ','
  const short = (value: number, unit: string) => `${sign}${(Math.round(value * 10) / 10).toString().replace('.', decimal)} ${unit}`
  if (som >= 1_000_000_000n) return short(Number(som) / 1e9, t('mlrd'))
  if (som >= 1_000_000n) return short(Number(som) / 1e6, t('mln'))
  return `${sign}${formatSom(String(som * 100n))}`
}

/** Hero-number font size that keeps 9–12 digit sums on one line at 320 px. */
export function heroSize(text: string): string {
  if (text.length <= 9) return 'text-[2.3rem]'
  if (text.length <= 11) return 'text-[1.9rem]'
  return 'text-[1.6rem]'
}
