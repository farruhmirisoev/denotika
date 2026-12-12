import type { QueryClient } from '@tanstack/react-query'

/** Everything that shows a balance or a payment: refresh after money moves. */
export function invalidateMoney(queryClient: QueryClient, coachId: string): void {
  for (const key of ['charges', 'collections', 'collection', 'student', 'payments', 'payment-totals', 'dashboard', 'debtors', 'students']) {
    void queryClient.invalidateQueries({ queryKey: [key, coachId] })
  }
}
