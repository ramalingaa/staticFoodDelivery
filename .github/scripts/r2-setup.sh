#!/usr/bin/env bash
# One Cloudflare API token (Account > Workers R2 Storage > Edit) is all CI needs:
#  - creates the tile bucket if it doesn't exist and turns on its public r2.dev URL
#  - derives S3 credentials from the token (Access Key ID = token id, Secret = SHA-256 of the token)
#  - exports TILE_BASE_URL for the game builds
# Needs env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID. Optional: R2_BUCKET (default hyd3d-tiles), TILE_BASE_URL (skip lookup).
set -euo pipefail
: "${CLOUDFLARE_API_TOKEN:?Add the CLOUDFLARE_API_TOKEN repository secret (see PUBLISHING.md)}"
: "${CLOUDFLARE_ACCOUNT_ID:?Add the CLOUDFLARE_ACCOUNT_ID repository secret (see PUBLISHING.md)}"
BUCKET="${R2_BUCKET:-hyd3d-tiles}"
WRANGLER="npx --yes wrangler@4"
mode="${1:-all}"   # all = bucket + public URL + S3 creds; url = public URL only

if [ "$mode" = "all" ]; then
  $WRANGLER r2 bucket create "$BUCKET" 2>&1 | tail -2 || true
  # token id -> S3 access key id (user-owned or account-owned token)
  TOKEN_ID=$(curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" https://api.cloudflare.com/client/v4/user/tokens/verify 2>/dev/null | jq -r '.result.id // empty' || true)
  if [ -z "$TOKEN_ID" ]; then
    TOKEN_ID=$(curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/tokens/verify" | jq -r '.result.id // empty')
  fi
  [ -n "$TOKEN_ID" ] || { echo "::error::Could not verify the Cloudflare API token"; exit 1; }
  SECRET=$(printf '%s' "$CLOUDFLARE_API_TOKEN" | sha256sum | cut -d' ' -f1)
  echo "::add-mask::$SECRET"
  {
    echo "AWS_ACCESS_KEY_ID=$TOKEN_ID"
    echo "AWS_SECRET_ACCESS_KEY=$SECRET"
    echo "AWS_DEFAULT_REGION=auto"
    echo "R2_ENDPOINT=https://$CLOUDFLARE_ACCOUNT_ID.r2.cloudflarestorage.com"
    echo "R2_BUCKET=$BUCKET"
  } >> "$GITHUB_ENV"
fi

if [ -z "${TILE_BASE_URL:-}" ]; then
  $WRANGLER r2 bucket dev-url enable "$BUCKET" --force 2>&1 | tail -1 || true
  HOST=$($WRANGLER r2 bucket dev-url get "$BUCKET" 2>&1 | grep -oE 'https://pub-[a-z0-9]+\.r2\.dev' | head -1 || true)
  [ -n "$HOST" ] || { echo "::error::Could not get the bucket's public r2.dev URL"; exit 1; }
  TILE_BASE_URL="$HOST/hyd3d/v1/"
fi
echo "TILE_BASE_URL=$TILE_BASE_URL" >> "$GITHUB_ENV"
echo "Tiles are served from: $TILE_BASE_URL" | tee -a "$GITHUB_STEP_SUMMARY"
