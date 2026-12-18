#!/usr/bin/env node
// Runs the whole app on this machine: local Supabase (database, auth, realtime,
// edge functions) + the Vite dev server, opened in a normal browser.
//
//   npm run dev:local     start (first run downloads the Docker images)
//   npm run dev:reset     wipe the local database and load supabase/seed.sql again
//   npm run dev:stop      stop the local Supabase containers
//
// Sign-in: the local api runs with a made-up bot token (below). The dev page
// signs Telegram-style initData with the same token for a seeded test user, and
// the api validates it exactly as in production. The hosted api has the real,
// secret token, so nothing here works against it.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const supa = (args, opts = {}) => spawnSync('supabase', args, { cwd: root, encoding: 'utf8', ...opts })
const DEV_BOT_TOKEN = '1234567:local-dev-token-not-a-real-bot'
const WEB_PORT = 5173
const mode = process.argv[2] ?? 'start'

if (mode === 'stop') process.exit(supa(['stop'], { stdio: 'inherit' }).status ?? 1)

if (mode === 'start') {
  const busy = await new Promise(done => {
    const socket = connect(WEB_PORT, 'localhost', () => { socket.destroy(); done(true) })
    socket.on('error', () => done(false))
  })
  if (busy) {
    console.error(`Something is already running on http://localhost:${WEB_PORT} (another dev:local?). Stop it first.`)
    process.exit(1)
  }
}

if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  console.error('Docker is not running. Start OrbStack (or Docker Desktop) and try again.')
  process.exit(1)
}

// Key the local api signs its short-lived database tokens with; the local
// auth server is told to trust it (config.jsonc → signing_keys_path).
const keysPath = join(root, 'supabase', 'signing_keys.json')
if (!existsSync(keysPath)) {
  const key = supa(['gen', 'signing-key', '--algorithm', 'ES256'], { stdio: ['ignore', 'pipe', 'inherit'] })
  if (key.status !== 0) process.exit(1)
  // The CLI prints one JWK; the keys file is a list of them.
  const text = key.stdout.trim()
  writeFileSync(keysPath, text.startsWith('[') ? text : `[${text}]`)
  console.log('Created supabase/signing_keys.json (local only, git-ignored).')
}

if (mode === 'reset') process.exit(supa(['db', 'reset'], { stdio: 'inherit' }).status ?? 1)

console.log('Starting local Supabase…')
if (supa(['start'], { stdio: 'inherit' }).status !== 0) process.exit(1)
// `start` keeps an existing database as it was; add migrations written since.
if (supa(['migration', 'up'], { stdio: 'inherit' }).status !== 0) process.exit(1)
const status = Object.fromEntries(supa(['status', '-o', 'env']).stdout.split('\n')
  .map(line => line.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map(m => [m[1], m[2]]))
const apiUrl = status.API_URL ?? 'http://127.0.0.1:54421'
const anonKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY

const [jwk] = JSON.parse(await import('node:fs').then(fs => fs.readFileSync(keysPath, 'utf8')))
const envFile = join(root, 'supabase', 'functions', '.env.local')
writeFileSync(envFile, [
  '# Written by scripts/dev-local.mjs for the local api. Not real secrets.',
  `TELEGRAM_BOT_TOKEN=${DEV_BOT_TOKEN}`,
  'TELEGRAM_BOT_USERNAME=denotika_local_bot',
  'TELEGRAM_WEBHOOK_SECRET=local-webhook-secret',
  'TELEGRAM_APP_URL=http://localhost:5173/',
  'APP_PEPPER=local-dev-pepper-0123456789abcdef0123456789',
  // WebCrypto refuses a private key whose key_ops also lists "verify".
  `APP_SIGNING_JWK=${JSON.stringify({ ...jwk, key_ops: ['sign'] })}`,
  'REMINDER_WORKER_SECRET=local-worker-secret',
  `APP_ORIGINS=http://localhost:${WEB_PORT},http://127.0.0.1:${WEB_PORT}`,
  '',
].join('\n'))

const children = []
const run = (cmd, args, env = {}) => {
  const child = spawn(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })
  children.push(child)
  child.on('exit', code => { if (code) { console.error(`${cmd} exited (${code})`); shutdown(code) } })
}
const shutdown = code => { for (const c of children) c.kill('SIGINT'); process.exit(code ?? 0) }
process.on('SIGINT', () => shutdown(0))

run('supabase', ['functions', 'serve', '--env-file', envFile, '--no-verify-jwt', '--import-map', 'supabase/functions/deno.json'])
// Values set here win over any .env file, so the hosted project is never used.
run('npm', ['run', 'dev', '--workspace', '@denotika/web', '--', '--port', String(WEB_PORT), '--strictPort', '--open'], {
  BASE_PATH: '/',
  VITE_API_URL: `${apiUrl}/functions/v1/api`,
  VITE_SUPABASE_URL: apiUrl,
  VITE_SUPABASE_ANON_KEY: anonKey,
  VITE_BOT_USERNAME: 'denotika_local_bot',
  VITE_DEV_BOT_TOKEN: DEV_BOT_TOKEN,
})
console.log(`\nApp: http://localhost:${WEB_PORT}   Database UI (Studio): ${status.STUDIO_URL ?? 'http://127.0.0.1:54423'}\n`)
