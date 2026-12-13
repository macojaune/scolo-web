#!/bin/bash
# Install an isolated copy. Updating the development checkout must never change
# what is running with the production credential.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
test -r "$HOME/.config/scolo-social.json"
test -r "$HOME/.zernio/config.json"
command -v ffmpeg >/dev/null
base="$HOME/.local/share/scolo-social"
units="$HOME/.config/systemd/user"
mkdir -p "$base" "$units"
release=$(mktemp -d "$base/release.XXXXXXXX")
mkdir -p "$release/scripts"
cp -R scripts/social "$release/scripts/"
cp package.json pnpm-lock.yaml "$release/"
cp "$(command -v node)" "$release/node"
(
  cd "$release"
  corepack pnpm install --ignore-scripts --frozen-lockfile
  PLAYWRIGHT_BROWSERS_PATH="$base/browsers" corepack pnpm exec playwright install --only-shell chromium
  ./node --import tsx --input-type=module -e "await import('./scripts/social/render.mjs'); await import('./scripts/social/delivery.ts')"
)
ln -s "$release" "$release.link"
mv -Tf "$release.link" "$base/current"
install -m 600 scripts/social/scolo-social.{service,timer} "$units/"
systemctl --user daemon-reload
printf 'Installation terminée. Vérifier le service avant activation.\n'
