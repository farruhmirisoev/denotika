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
