#!/usr/bin/env node
// Superadmin only: permanently deletes one person's account and everything in it
// (groups, students, lessons, payments, photos). There is no undo.
//
//   npm run admin:delete -- 123456789             local database, by Telegram id
//   npm run admin:delete -- +998901234567         …or by phone number
//   npm run admin:delete -- 123456789 --live      the real database
//
// --live reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from the environment
// or from .env (Supabase dashboard → Project settings → API keys). That key can
// read and change everything: keep it out of git and out of chats.
// It always shows what will go and asks you to type the Telegram id first.
import { createClient } from '@supabase/supabase-js'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const BUCKET = 'student-avatars'
const fail = message => { console.error(message); process.exit(1) }

const args = process.argv.slice(2)
const live = args.includes('--live')
const [who, ...extra] = args.filter(arg => arg !== '--live')
if (!who || extra.length || !/^(\+[1-9]\d{7,14}|[1-9]\d{0,15})$/.test(who)) {
  fail('Usage: npm run admin:delete -- <telegram id | +phone> [--live]')
}

let url; let key
if (live) {
  if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'))
  url = process.env.SUPABASE_URL
  key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) fail('--live needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.')
} else {
  const status = spawnSync('supabase', ['status', '-o', 'env'], { cwd: root, encoding: 'utf8' }).stdout ?? ''
  const read = name => status.match(new RegExp(`^${name}="?(.*?)"?$`, 'm'))?.[1]
  url = read('API_URL')
  key = read('SERVICE_ROLE_KEY') ?? read('SECRET_KEY')
  if (!url || !key) fail('The local database is not running. Start it with: npm run dev:local')
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const call = async (name, params) => {
  const { data, error } = await db.rpc(name, params)
  if (error) fail(`${name}: ${error.message}`)
  return data
}

const found = await call('admin_find_account', who.startsWith('+') ? { p_phone: who } : { p_telegram: Number(who) })
if (!found.length) fail('No such account.')
if (found.length > 1) {
  fail(`Several accounts have this phone number. Run it again with a Telegram id:\n${found.map(a => `  ${a.telegram_id}  ${a.first_name}`).join('\n')}`)
}
const [account] = found

console.log(`\n${live ? 'LIVE DATABASE' : 'Local database'}: ${new URL(url).host}`)
console.log(`${account.first_name}, ${account.phone ?? 'no phone'}, Telegram id ${account.telegram_id}`)
for (const coach of account.coaches) {
  console.log(`  Coach "${coach.full_name}"${coach.archived_at ? ' (closed)' : ''}: ${coach.students} students, ${coach.groups} groups, ${coach.lessons} lessons, ${coach.payments} payments`)
}
if (account.children) console.log(`  Parent of ${account.children} student(s). The students stay with their coach.`)
console.log('\nAll of this will be deleted permanently. This cannot be undone.')

const prompt = createInterface({ input: process.stdin, output: process.stdout })
const answer = await prompt.question(`Type ${account.telegram_id} to delete, anything else to cancel: `)
prompt.close()
if (answer.trim() !== account.telegram_id) fail('Cancelled. Nothing was deleted.')

const { coach_ids: coachIds } = await call('admin_delete_account', { p_user: account.user_id, p_telegram: Number(account.telegram_id) })
console.log('Account deleted from the database.')

// Photos: <coach id>/<student id>/<time>.<ext>
const storage = db.storage.from(BUCKET)
async function list(path) {
  const rows = []
  for (;;) {
    const { data, error } = await storage.list(path, { limit: 1000, offset: rows.length })
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}
let removed = 0
for (const coach of coachIds) {
  try {
    const files = []
    for (const student of await list(coach)) {
      for (const file of await list(`${coach}/${student.name}`)) files.push(`${coach}/${student.name}/${file.name}`)
    }
    for (let i = 0; i < files.length; i += 100) {
      const { error } = await storage.remove(files.slice(i, i + 100))
      if (error) throw error
    }
    removed += files.length
  } catch (error) {
    process.exitCode = 1
    console.error(`Photos were not all removed (${error.message}). Delete the folder "${coach}" in Supabase → Storage → ${BUCKET}.`)
  }
}
console.log(`Photos removed: ${removed}.`)
