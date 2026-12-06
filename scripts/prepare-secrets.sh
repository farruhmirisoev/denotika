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
  # ES256 private JWK, minimal fields (jose rejects key_ops/use on import).
  # The matching PUBLIC key must also be imported into Supabase JWT signing keys
  # so PostgREST trusts the minted actor JWTs:
  #   POST /v1/projects/<ref>/config/auth/signing-keys  {algorithm:"ES256",private_jwk:<jwk>}
  APP_SIGNING_JWK=$(supabase gen signing-key --algorithm ES256 2>/dev/null | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(JSON.stringify({kty:j.kty,kid:j.kid,alg:j.alg,crv:j.crv,x:j.x,y:j.y,d:j.d}))})")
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
