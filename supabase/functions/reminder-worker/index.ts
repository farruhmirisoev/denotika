import { adminDb, rpc, type Db } from '../_shared/database.ts'
import { ApiError, env, errorResponse } from '../_shared/http.ts'
import { equalSecret } from '../_shared/security.ts'
import { runBatch, type Job, type Outcome, type Prepared, type WorkerPort } from '../_shared/worker.ts'

function makePort(db: Db): WorkerPort {
  return {
    async claim(): Promise<Job[]> {
      const rows = await rpc<Job[]>(db, 'claim_reminders')
      return Array.isArray(rows) ? rows : []
    },
    async prepare(job): Promise<Prepared> {
      return rpc<Prepared>(db, 'prepare_reminder', { p_id: job.id, p_lease: job.lease_id })
    },
    async finish(job, outcome: Outcome): Promise<void> {
      await rpc(db, 'finish_reminder', {
        p_id: job.id, p_lease: job.lease_id, p_status: outcome.status,
        p_message: outcome.messageId ?? null, p_delay: outcome.delay ?? 1,
      })
    },
    async send(chat, text, signal): Promise<unknown> {
      const response = await fetch(`https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/sendMessage`, {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
      })
      try { return await response.json() } catch { return null }
    },
  }
}

export async function handleWorker(request: Request): Promise<Response> {
  const requestId = crypto.randomUUID()
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  try {
    if (request.method !== 'POST') throw new ApiError('METHOD_NOT_ALLOWED', 405)
    const presented = request.headers.get('x-worker-secret') ?? ''
    if (!presented || !equalSecret(presented, env('REMINDER_WORKER_SECRET'))) throw new ApiError('INVALID_WORKER_SECRET', 401)
    const completed = await runBatch(makePort(adminDb()))
    return new Response(JSON.stringify({ completed }), { headers })
  } catch (error) {
    return errorResponse(error, headers, requestId)
  }
}

if (import.meta.main) Deno.serve(handleWorker)
