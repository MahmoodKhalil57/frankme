#!/usr/bin/env bash
#
# One-time headless Android build toolchain setup (no Android Studio).
# Installs the command-line SDK + a Gradle wrapper so `scripts/build-aab.sh`
# can produce a signed .aab. Idempotent; safe to re-run.
#
#   bash scripts/setup-android-sdk.sh
#
set -euo pipefail

ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/sdk}"
CMDLINE_TOOLS_VERSION="${CMDLINE_TOOLS_VERSION:-11076708}" # bump if Google retires it
GRADLE_VERSION="${GRADLE_VERSION:-8.7}"
PLATFORM="platforms;android-34"
BUILD_TOOLS="build-tools;34.0.0"

echo "→ Android SDK home: $ANDROID_HOME"

# --- JDK 17 ---------------------------------------------------------------
if ! command -v java >/dev/null 2>&1; then
  echo "✗ No JDK found. Install JDK 17 first, e.g.:" >&2
  echo "    sudo apt-get install -y openjdk-17-jdk      # Debian/Ubuntu/WSL" >&2
  exit 1
fi
JAVA_MAJOR="$(java -version 2>&1 | sed -n 's/.*version \"\([0-9]*\).*/\1/p' | head -1)"
echo "→ Java major version: ${JAVA_MAJOR:-unknown}"
[[ "${JAVA_MAJOR:-0}" -ge 17 ]] || echo "  ⚠ JDK 17+ recommended (AGP 8.x requires it)."

# --- Android command-line tools ------------------------------------------
if [[ ! -d "$ANDROID_HOME/cmdline-tools/latest" ]]; then
  echo "→ Installing Android command-line tools ($CMDLINE_TOOLS_VERSION)…"
  tmp="$(mktemp -d)"
  url="https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_VERSION}_latest.zip"
  curl -fsSL "$url" -o "$tmp/cmdline-tools.zip"
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  unzip -q "$tmp/cmdline-tools.zip" -d "$tmp"
  rm -rf "$ANDROID_HOME/cmdline-tools/latest"
  mv "$tmp/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
  rm -rf "$tmp"
fi

export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"

echo "→ Accepting licenses + installing platform/build-tools…"
# `yes | sdkmanager` dies by SIGPIPE (exit 141) once sdkmanager stops reading;
# under pipefail+errexit that would abort the script, so tolerate it explicitly.
yes | sdkmanager --sdk_root="$ANDROID_HOME" --licenses >/dev/null 2>&1 || true
# Licenses are now accepted, so this won't prompt; let real failures surface.
sdkmanager --sdk_root="$ANDROID_HOME" "platform-tools" "$PLATFORM" "$BUILD_TOOLS"

# --- Gradle + wrapper -----------------------------------------------------
if [[ ! -f android/gradlew ]]; then
  echo "→ Bootstrapping the Gradle wrapper ($GRADLE_VERSION)…"
  if ! command -v gradle >/dev/null 2>&1; then
    gtmp="$(mktemp -d)"
    curl -fsSL "https://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip" -o "$gtmp/gradle.zip"
    unzip -q "$gtmp/gradle.zip" -d "$gtmp"
    export PATH="$gtmp/gradle-${GRADLE_VERSION}/bin:$PATH"
  fi
  (cd android && gradle wrapper --gradle-version "$GRADLE_VERSION")
fi

echo "sdk.dir=$ANDROID_HOME" > android/local.properties

cat <<EOF

✓ Toolchain ready.
  Add to your shell profile (or .env) for future sessions:
    export ANDROID_HOME="$ANDROID_HOME"
    export PATH="\$ANDROID_HOME/cmdline-tools/latest/bin:\$ANDROID_HOME/platform-tools:\$PATH"

  Next:  bash scripts/make-keystore.sh   &&   bash scripts/build-aab.sh
EOF
