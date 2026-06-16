#!/usr/bin/env bash
#
# Build the signed release Android App Bundle (.aab) for upload to Play.
# Re-exports the engine data assets first so the keyboard always ships the same
# dictionary as the web demo, then runs Gradle.
#
#   bash scripts/build-aab.sh
#
set -euo pipefail

# Load .env if present (bash, unlike Bun, doesn't auto-load it).
if [[ -f .env ]]; then set -a; . ./.env; set +a; fi

ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/sdk}"
export ANDROID_HOME

if [[ ! -d "$ANDROID_HOME" ]]; then
  echo "✗ Android SDK not found at $ANDROID_HOME — run: bash scripts/setup-android-sdk.sh" >&2
  exit 1
fi
if [[ ! -f android/gradlew ]]; then
  echo "✗ Gradle wrapper missing — run: bash scripts/setup-android-sdk.sh" >&2
  exit 1
fi
if [[ ! -f android/keystore.properties && -z "${FRANKME_KEYSTORE:-}" ]]; then
  echo "✗ No signing keystore configured — run: bash scripts/make-keystore.sh" >&2
  echo "  (or set FRANKME_KEYSTORE* in your environment / .env)" >&2
  exit 1
fi

echo "→ Refreshing engine data assets…"
bun run engine/scripts/export-android-assets.ts

echo "sdk.dir=$ANDROID_HOME" > android/local.properties

echo "→ Building release bundle…"
(cd android && ./gradlew --no-daemon bundleRelease)

AAB="android/app/build/outputs/bundle/release/app-release.aab"
if [[ -f "$AAB" ]]; then
  echo
  echo "✓ Built $AAB ($(du -h "$AAB" | cut -f1))"
  echo "  Publish it with:  bun run play:publish"
else
  echo "✗ Expected bundle not found at $AAB" >&2
  exit 1
fi
