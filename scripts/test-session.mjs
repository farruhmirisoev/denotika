// Signs a Telegram initData with the bot token and calls the deployed /auth/session.
// Usage: node scripts/test-session.mjs   (reads TELEGRAM_BOT_TOKEN from env/.env)
import crypto from 'node:crypto'
const token = process.env.TELEGRAM_BOT_TOKEN
const base = process.env.API_BASE || 'https://bmsbnkipumbnuimtwrro.supabase.co/functions/v1/api'
const user = JSON.stringify({ id: 777000111, first_name: 'Test', username: 'testuser', language_code: 'en' })
const params = { user, auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAHtest' }
const dcs = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('\n')
const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest()
const hash = crypto.createHmac('sha256', secret).update(dcs).digest('hex')
const initData = Object.keys(params).sort().map(k => `${k}=${encodeURIComponent(params[k])}`).join('&') + '&hash=' + hash
const r = await fetch(`${base}/auth/session`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-telegram-init-data': initData, Origin: 'https://farruhmirisoev.github.io' },
  body: '{}',
})
console.log('STATUS', r.status)
console.log('BODY', await r.text())
