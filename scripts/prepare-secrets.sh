#!/usr/bin/env bash
# Assembles every Edge Function secret into .env.secrets (gitignored via .env.*).
# Reuses previously generated values so re-runs are stable.
set -euo pipefail
cd "$(dirname "$0")/.."
REF=bmsbnkipumbnuimtwrro
set -a; source .env; set +a
OUT=.env.secrets
if [ -f "$OUT" ]; then set -a; source "$OUT"; set +a; fi

APP_PEPPER="${APP_PEPPER:-$(openssl rand -base64 32)}"
TELEGRAM_WEBHOOK_SECRET="${TELEGRAM_WEBHOOK_SECRET:-$(openssl rand -hex 32)}"
REMINDER_WORKER_SECRET="${REMINDER_WORKER_SECRET:-$(openssl rand -hex 32)}"
if [ -z "${APP_SIGNING_JWK:-}" ]; then
  K=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')
  APP_SIGNING_JWK="{\"kty\":\"oct\",\"k\":\"$K\",\"alg\":\"HS256\"}"
fi

KEYS=$(supabase projects api-keys list --project-ref "$REF" -o json)
pick() { printf '%s' "$KEYS" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const r=JSON.parse(d).find(x=>x.name==='$1');console.log(r.api_key||r.value||r.key)})"; }
ANON=$(pick anon)
SERVICE=$(pick service_role)

cat > "$OUT" <<EOF
SUPABASE_URL=$SUPABASE_URL
SUPABASE_ANON_KEY=$ANON
SUPABASE_SERVICE_ROLE_KEY=$SERVICE
TELEGRAM_BOT_TOKEN=$TELEGRAM_BOT_TOKEN
TELEGRAM_BOT_USERNAME=$TELEGRAM_BOT_USERNAME
TELEGRAM_WEBHOOK_SECRET=$TELEGRAM_WEBHOOK_SECRET
APP_PEPPER=$APP_PEPPER
APP_SIGNING_JWK=$APP_SIGNING_JWK
REMINDER_WORKER_SECRET=$REMINDER_WORKER_SECRET
EOF
echo "wrote $OUT"
