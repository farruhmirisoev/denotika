import { classifyTelegramResult, renderTemplate } from './security.ts'
import { localizeTemplate, reminderAmount, reminderDate } from '../../../packages/contracts/src/reminder.ts'
import { supportedLanguage } from '../../../packages/contracts/src/language.ts'
export type Job = { id: string; lease_id: string }
export type Outcome = { status: string; messageId?: number; delay?: number }
export type Prepared = { ready: false; status: string; delay?: number } | { ready: true; chat_id: string; template: string; variables: Record<string, string>; attempt: number; language?: string; coach_language?: string }
export type WorkerPort = {
  claim(signal: AbortSignal): Promise<Job[]>
  prepare(job: Job, signal: AbortSignal): Promise<Prepared>
  finish(job: Job, outcome: Outcome, signal: AbortSignal): Promise<void>
  send(chat: string, text: string, signal: AbortSignal): Promise<unknown>
}
export async function runBatch(port: WorkerPort): Promise<number> {
  const deadline = Date.now() + 19000
  const signal = AbortSignal.timeout(19000)
  const jobs = (await port.claim(signal)).slice(0, 20)
  let completed = 0
  for (const job of jobs) {
    if (Date.now() >= deadline - 1500) break
    const prepared = await port.prepare(job, signal)
    let outcome: Outcome
    if (!prepared.ready) {
      outcome = { status: prepared.status, ...(prepared.delay ? { delay: prepared.delay } : {}) }
    } else {
      let text: string
      try {
        const variables = { ...prepared.variables }
        // Our standard text goes out in the parent's language. A coach's own text is
        // sent as written, with dates in the coach's language to match it.
        const recipient = supportedLanguage(prepared.language) ?? 'uz'
        const localized = localizeTemplate(prepared.template, recipient)
        const language = localized ? recipient : supportedLanguage(prepared.coach_language) ?? 'uz'
        // Human formatting: "1 250 000" and "5-yanvar" rather than raw minor units / ISO dates.
        if (variables.amount_due) variables.amount_due = reminderAmount(variables.amount_due)
        if (variables.due_date) variables.due_date = reminderDate(variables.due_date, language)
        if (variables.lesson_date) variables.lesson_date = reminderDate(variables.lesson_date, language)
        text = renderTemplate(localized ?? prepared.template, variables)
      } catch {
        await port.finish(job, { status: 'failed' }, signal)
        completed++
        continue
      }
      try {
        const timeout = AbortSignal.timeout(Math.max(1, Math.min(5000, deadline - Date.now() - 1000)))
        outcome = classifyTelegramResult(await port.send(prepared.chat_id, text, AbortSignal.any([signal, timeout])))
      } catch { outcome = { status: 'unknown' } }
      if (outcome.status === 'retrying') {
        outcome = prepared.attempt >= 5 ? { status: 'failed' } : { ...outcome, delay: Math.max(outcome.delay ?? 1, Math.min(900, 2 ** prepared.attempt)) }
      }
    }
    // If acknowledgement fails, the persisted sending state recovers as unknown.
    await port.finish(job, outcome, signal)
    completed++
  }
  return completed
}
