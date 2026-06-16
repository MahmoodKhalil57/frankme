#!/usr/bin/env bash
#
# Generate the FrankMe *upload* keystore (the key you sign AABs with before
# uploading to Play). With Play App Signing, Google holds the real app-signing
# key; this upload key just proves the upload is from you — but you still must
# back it up, because losing it means contacting Google support to reset it.
#
# Reads passwords from the environment (Bun auto-loads .env; otherwise export
# them or source .env first). Usage:
#   bash scripts/make-keystore.sh
#
set -euo pipefail

# Load .env if present (bash, unlike Bun, doesn't auto-load it).
if [[ -f .env ]]; then set -a; . ./.env; set +a; fi

KEYSTORE="${FRANKME_KEYSTORE:-android/frankme-upload.jks}"
ALIAS="${FRANKME_KEY_ALIAS:-frankme-upload}"

# If no real password is set (empty or the .env.example placeholder), generate a
# strong one and persist it to .env so it's saved and reused by the build.
if [[ -z "${FRANKME_KEYSTORE_PASSWORD:-}" || "${FRANKME_KEYSTORE_PASSWORD}" == "change-me" ]]; then
  if ! command -v openssl >/dev/null 2>&1; then
    echo "error: FRANKME_KEYSTORE_PASSWORD not set and openssl unavailable to generate one." >&2
    echo "       Set FRANKME_KEYSTORE_PASSWORD in .env and re-run." >&2
    exit 1
  fi
  GEN="$(openssl rand -hex 24)"
  FRANKME_KEYSTORE_PASSWORD="$GEN"
  FRANKME_KEY_PASSWORD="$GEN"
  if [[ -f .env ]]; then
    sed -i "s|^FRANKME_KEYSTORE_PASSWORD=.*|FRANKME_KEYSTORE_PASSWORD=$GEN|" .env
    sed -i "s|^FRANKME_KEY_PASSWORD=.*|FRANKME_KEY_PASSWORD=$GEN|" .env
  fi
  echo "→ Generated a strong keystore password and saved it to .env"
fi
# Key password defaults to the store password if not set separately.
if [[ -z "${FRANKME_KEY_PASSWORD:-}" || "${FRANKME_KEY_PASSWORD}" == "change-me" ]]; then
  FRANKME_KEY_PASSWORD="$FRANKME_KEYSTORE_PASSWORD"
fi
KEYPASS="$FRANKME_KEY_PASSWORD"

if ! command -v keytool >/dev/null 2>&1; then
  echo "error: keytool not found. Install a JDK (17) first." >&2
  exit 1
fi

if [[ -f "$KEYSTORE" ]]; then
  echo "refusing to overwrite existing keystore: $KEYSTORE" >&2
  echo "(delete it yourself if you really mean to regenerate — this is destructive)" >&2
  exit 1
fi

mkdir -p "$(dirname "$KEYSTORE")"

keytool -genkeypair -v \
  -keystore "$KEYSTORE" \
  -alias "$ALIAS" \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass "$FRANKME_KEYSTORE_PASSWORD" \
  -keypass "$KEYPASS" \
  -dname "CN=FrankMe, OU=Mobile, O=FrankMe, C=EG"

# Mirror the secrets into android/keystore.properties so Gradle picks them up
# without needing the env exported at build time. (git-ignored)
cat > android/keystore.properties <<EOF
storeFile=$(cd "$(dirname "$KEYSTORE")" && pwd)/$(basename "$KEYSTORE")
storePassword=$FRANKME_KEYSTORE_PASSWORD
keyAlias=$ALIAS
keyPassword=$KEYPASS
EOF

echo
echo "✓ Wrote $KEYSTORE (alias: $ALIAS)"
echo "✓ Wrote android/keystore.properties (git-ignored)"
echo "  BACK UP the keystore + passwords somewhere safe and private."
