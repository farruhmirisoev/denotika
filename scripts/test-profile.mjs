// End-to-end check of the onboarding register step (PATCH /profile) against the
// deployed api, using a contact-verified test user. Confirms mintToken/actorDb
// no longer returns SERVER_CONFIGURATION.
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
console.log('SESSION', s.status, 'status=', session.status, 'token?', !!session.token)

const p = await fetch(`${base}/profile`, {
  method: 'PATCH',
  headers: {
    'Content-Type': 'application/json', 'x-telegram-init-data': initData,
    'x-app-session': session.token, Origin: origin,
  },
  body: JSON.stringify({ full_name: 'Test Coach', city: 'Tashkent', sport: 'Football', monthly_price_minor: '500000', timezone: 'Asia/Tashkent' }),
})
console.log('PROFILE', p.status)
console.log('BODY', (await p.text()).slice(0, 300))
