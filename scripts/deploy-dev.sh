#!/usr/bin/env bash
# Build the dev-preview site and (unless --build-only) publish it to the dev GitHub Pages repo.
set -euo pipefail

DEV_REPO="${DEV_REPO:-gilador/tumbleweed-dev}"
DEV_BASE="${DEV_BASE:-/tumbleweed-dev/}"
DEV_CHECKOUT="${DEV_CHECKOUT:-$HOME/dev/personal/tumbleweed-dev}"
# Empty by default: the build then takes the model from model-release.json, as production does.
# Set MODEL_URL only to try a different model file on the dev site.
MODEL_URL="${MODEL_URL:-}"
# Same SSH host alias as this repo's own origin, so the push uses the personal GitHub account.
DEV_REMOTE="${DEV_REMOTE:-git@github-personal:$DEV_REPO.git}"
SITE_URL="https://gilador.github.io/tumbleweed-dev/"

BUILD_ONLY=0
[ "${1:-}" = "--build-only" ] && BUILD_ONLY=1

cd "$(dirname "${BASH_SOURCE[0]}")/.."
CORE_DIR="$PWD"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
SHA="$(git rev-parse --short HEAD)"

echo "==> Building dev site (base $DEV_BASE)"
rm -rf dist-dev
# Empty values exported here win over .env / .env.local (Vite never overrides existing process.env).
export VITE_BASE_PATH="$DEV_BASE" TW_OUT_DIR=dist-dev VITE_FREE_TEXT_MODEL_URL="$MODEL_URL"
export VITE_API_URL=""
# Analytics: VITE_POSTHOG_KEY (and VITE_POSTHOG_HOST) from the environment or packages/core/.env.local, when set.
# VITE_DEV_SITE tags what the dev site sends env "dev" (docs/telemetry.md), and shows the Dev sticker.
export VITE_DEV_SITE=1
# The dev site's own Google OAuth client (origin https://gilador.github.io); a client id is public.
export VITE_GOOGLE_CLIENT_ID="${VITE_GOOGLE_CLIENT_ID:-338618277676-a89jmphubk162oegj13fnpeu58qtdqbo.apps.googleusercontent.com}"
# Cross-origin isolation (multi-threaded model on the processor path) cuts the Google sign-in popup
# off, so it is off unless VITE_COI=1.
export VITE_COI="${VITE_COI:-0}"
pnpm exec tsc
pnpm exec vite build
node scripts/add-landing-page.mjs "$DEV_BASE"

rm -f dist-dev/CNAME
: > dist-dev/.nojekyll
# No client-side routing in the app, so no 404.html copy is needed.
printf 'branch: %s\ncommit: %s\n' "$BRANCH" "$SHA" > dist-dev/dev-build.txt
if [ -n "$(find dist-dev -iname CNAME)" ]; then
  echo "ERROR: a CNAME file is still present in dist-dev; refusing to continue" >&2
  exit 1
fi

if [ "$BUILD_ONLY" = 1 ]; then
  echo "==> Build only: output in $CORE_DIR/dist-dev"
  exit 0
fi

echo "==> Publishing to $DEV_REPO"
if [ ! -e "$DEV_CHECKOUT" ]; then
  git clone "$DEV_REMOTE" "$DEV_CHECKOUT"
fi
ORIGIN="$(git -C "$DEV_CHECKOUT" remote get-url origin 2>/dev/null || true)"
ORIGIN="${ORIGIN%.git}"
case "$ORIGIN" in
  "${DEV_REMOTE%.git}"|  "https://github.com/$DEV_REPO"|"git@github.com:$DEV_REPO"|"ssh://git@github.com/$DEV_REPO") ;;
  *) echo "ERROR: $DEV_CHECKOUT origin ($ORIGIN) is not $DEV_REPO; refusing to publish" >&2; exit 1 ;;
esac

find "$DEV_CHECKOUT" -mindepth 1 -maxdepth 1 ! -name .git ! -name README.md ! -name LICENSE -exec rm -rf {} +
cp -R dist-dev/. "$DEV_CHECKOUT/"
cp scripts/dev-site/README.md "$DEV_CHECKOUT/README.md"
cp LICENSE "$DEV_CHECKOUT/LICENSE"

cd "$DEV_CHECKOUT"
git add -A
if git diff --cached --quiet && git rev-parse --verify HEAD >/dev/null 2>&1; then
  echo "Nothing changed; nothing to commit."
else
  git commit -m "Dev preview: $BRANCH@$SHA"
fi
git push -u origin HEAD:main
echo "==> Done: $SITE_URL"
