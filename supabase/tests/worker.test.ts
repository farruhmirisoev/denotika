import { describe, expect, it } from 'vitest'
import { runBatch, type WorkerPort } from '../functions/_shared/worker.ts'
function harness(ready = true, response: unknown = { ok: true, result: { message_id: 77 } }) {
  const finished: Record<string, unknown>[] = []
  const sent: string[] = []
  const port: WorkerPort = {
    claim: async () => [{ id: 'job', lease_id: 'lease' }],
    prepare: async () => ready ? { ready: true, chat_id: '123', template: '{student_name}: {amount_due} · {due_date}', variables: { student_name: 'Ali', amount_due: '125000005', due_date: '2027-01-05' }, attempt: 1 } : { ready: false, status: 'skipped' },
    finish: async (_job, outcome) => { finished.push(outcome) },
    send: async (_chat, text) => { sent.push(text); if (response instanceof Error) throw response; return response },
  }
  return { port, finished, sent }
}
describe('bounded reminder dispatch', () => {
  it('formats exact money and records Telegram acceptance', async () => {
    const h = harness(); await runBatch(h.port)
    expect(h.sent).toEqual(['Ali: 1 250 000,05 · 5-yanvar'])
    expect(h.finished).toEqual([{ status: 'sent', messageId: 77 }])
  })
  it('renders the absence message with a human date and the lesson time', async () => {
    const h = harness()
    h.port.prepare = async () => ({ ready: true, chat_id: '123', attempt: 1,
      template: 'Assalomu alaykum! {student_name} {lesson_date} kuni soat {lesson_time} dagi «{group_name}» mashg‘ulotiga kelmadi. Hurmat bilan, {coach_name}.',
      variables: { student_name: 'Ali', lesson_date: '2026-12-14', lesson_time: '18:00', group_name: 'U-12', coach_name: 'Sardor' } })
    await runBatch(h.port)
    expect(h.sent).toEqual(['Assalomu alaykum! Ali 14-dekabr kuni soat 18:00 dagi «U-12» mashg‘ulotiga kelmadi. Hurmat bilan, Sardor.'])
  })
  it('sends the standard text in the parent’s language', async () => {
    const h = harness()
    h.port.prepare = async () => ({ ready: true, chat_id: '123', attempt: 1, language: 'ru', coach_language: 'uz',
      template: 'Assalomu alaykum! {student_name} uchun {amount_due} so‘m to‘lov muddati: {due_date}. Hurmat bilan, {coach_name}.',
      variables: { student_name: 'Ali', amount_due: '45000000', due_date: '2026-12-14', coach_name: 'Sardor' } })
    await runBatch(h.port)
    expect(h.sent).toEqual(['Здравствуйте! Ali: оплата 450 000 сум, срок — 14 декабря. С уважением, Sardor.'])
  })
  it('sends a coach’s own text as written, dates in the coach’s language', async () => {
    const h = harness()
    h.port.prepare = async () => ({ ready: true, chat_id: '123', attempt: 1, language: 'en', coach_language: 'ru', template: 'Жду оплату до {due_date}', variables: { due_date: '2026-12-14' } })
    await runBatch(h.port)
    expect(h.sent).toEqual(['Жду оплату до 14 декабря'])
  })
  it('never sends obligations settled before dispatch', async () => {
    const h = harness(false); await runBatch(h.port)
    expect(h.sent).toHaveLength(0); expect(h.finished).toEqual([{ status: 'skipped' }])
  })
  it('records ambiguous timeouts as unknown without retry', async () => {
    const h = harness(true, new Error('timeout')); await runBatch(h.port)
    expect(h.sent).toHaveLength(1); expect(h.finished).toEqual([{ status: 'unknown' }])
  })
  it('honors explicit Telegram rate-limit delay', async () => {
    const h = harness(true, { ok: false, error_code: 429, parameters: { retry_after: 91 } }); await runBatch(h.port)
    expect(h.finished).toEqual([{ status: 'retrying', delay: 91 }])
  })
  it('stops explicit retries after five send attempts', async () => {
    const h = harness(true, { ok: false, error_code: 500 })
    h.port.prepare = async () => ({ ready: true, chat_id: '123', template: 'Reminder', variables: {}, attempt: 5 })
    await runBatch(h.port); expect(h.finished[0].status).toBe('failed')
  })
})
