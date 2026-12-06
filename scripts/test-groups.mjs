// End-to-end check of the group member read route (GET /groups/:id/members)
// against the deployed api. Before the route exists this must return 404;
// after deploy it must return 200 with a student_id array.
import crypto from 'node:crypto'
const token = process.env.TELEGRAM_BOT_TOKEN
const base = process.env.API_BASE || 'https://bmsbnkipumbnuimtwrro.supabase.co/functions/v1/api'
const origin = 'https://farruhmirisoev.github.io'
const user = JSON.stringify({ id: 777000222, first_name: 'Test2', username: 'test2', language_code: 'en' })
const params = { user, auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAHtest' }
const dcs = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('\n')
const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest()
const hash = crypto.createHmac('sha256', secret).update(dcs).digest('hex')
const initData = Object.keys(params).sort().map(k => `${k}=${encodeURIComponent(params[k])}`).join('&') + '&hash=' + hash

const s = await fetch(`${base}/auth/session`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-telegram-init-data': initData, Origin: origin },
  body: '{}',
})
const session = await s.json()
const coach = session.contexts?.[0]?.id
console.log('SESSION', s.status, 'coach?', !!coach)
const headers = { 'x-telegram-init-data': initData, 'x-app-session': session.token, 'x-coach-id': coach, Origin: origin }

let groups = await (await fetch(`${base}/groups`, { headers })).json()
if (!groups.data?.length) {
  const created = await fetch(`${base}/groups`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test guruhi', description: '' }),
  })
  console.log('CREATE GROUP', created.status)
  groups = await (await fetch(`${base}/groups`, { headers })).json()
}
const group = groups.data[0]
console.log('GROUP', JSON.stringify({ id: group.id, name: group.name, student_count: group.student_count }))
const m = await fetch(`${base}/groups/${group.id}/members`, { headers })
console.log('MEMBERS', m.status)
console.log('BODY', (await m.text()).slice(0, 300))