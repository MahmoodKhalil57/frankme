# Publishing FrankMe to Google Play

> Can we publish "by just adding a key to `.env`"? **Partly — and that's not a
> limitation of our tooling, it's how Google designed it.** The `.env`
> service-account key drives every *recurring* release with zero GUI. But a set
> of *one-time* human gates (identity, policy declarations, and — for personal
> accounts — a 12-tester trial) must clear first. No key bypasses them.
>
> Verified against the Play Developer API v3 + Play Console policy (2026); see
> `docs/RESEARCH_BRIEF.md` lineage. Where this guide says "UI-only," it means
> **no API method exists** — a human must do it once.

## TL;DR pipeline

```bash
# one-time, in this environment:
bash scripts/setup-android-sdk.sh      # JDK check + SDK + Gradle wrapper
cp .env.example .env                   # then fill in secrets
bash scripts/make-keystore.sh          # creates the upload keystore + keystore.properties

# every release:
bun run play:build                     # -> android/app/build/outputs/bundle/release/app-release.aab
bun run play:publish                   # uploads + rolls out to FRANKME_TRACK
bun run play:publish --dry-run         # auth + validate, no commit (safe to test)
```

The split is deliberate: **Gradle builds, Bun ships.** AGP has no Bun substitute,
so the AAB is built by `./gradlew bundleRelease`; the upload/release is a thin
Bun script over the official `googleapis` Android Publisher v3 client.

---

## The two credentials (don't confuse them)

| Credential | What it is | Where it lives | What it does |
|---|---|---|---|
| **Service-account key** (JSON) | An OAuth credential for the Play *API* | `.env` → `GOOGLE_PLAY_SERVICE_ACCOUNT_KEY` | Authenticates the **upload** (`edits.*`) |
| **Upload keystore** (`.jks`) | Your **signing** key | `android/frankme-upload.jks` (git-ignored) | **Signs** the AAB before upload |

Play App Signing means Google holds the real *app-signing key* (never
downloadable) and re-signs what users install; your upload key just proves the
upload is yours and is **resettable** if lost. Still — **back up the `.jks` and
its passwords.** The cert is generated with 10000-day validity (must outlive
2033) and every future upload must use the same upload key.

---

## One-time setup

### A. In the browser (operator — cannot be scripted)

1. **Pay the $25 fee** (done — you have an account) and **complete identity
   verification** (KYC). The account cannot publish until approved.
2. **⚡ Biggest timeline lever — register as an _Organization_ (with a D‑U‑N‑S
   number), not a personal account.** An organization account is **exempt from
   the 12‑tester / 14‑day closed-testing gate** (see step 7) — the single
   largest un-automatable blocker. D‑U‑N‑S is free but takes days-to-weeks, so
   **start it now** if you haven't.
3. **Create the app** (name, default language, free/paid).
4. **Setup → API access:** create/link a **Google Cloud service account**,
   enable the *Google Play Android Developer API*, then **invite the service
   account's email under Users & permissions and grant it release access** to
   this app. Download its **JSON key** → put the path in `.env`.
5. **Complete all UI-only declarations** (these *block* release and have **no
   API**): Privacy Policy URL, **Data safety** form, **Content rating** (IARC),
   **Target audience & content**, **Ads** declaration, **App access**.
   - *Keyboard-specific:* IMEs get extra Data-safety scrutiny. FrankMe does all
     transliteration **on-device and transmits nothing**, so declare *no data
     collected / no data shared* — and keep it true.
6. **Make the FIRST release manually** through the Console UI once. After that,
   the API accepts uploads and `play:publish` takes over.
7. **(Personal accounts only) The testing gate:** run a closed test with **≥12
   real, independent testers for ≥14 continuous days**, then *Apply for
   production* and pass a **~7-day review**. Production stays locked until this
   clears. *(Organizations skip this — see step 2.)*

### B. In this environment (scripted)

`bash scripts/setup-android-sdk.sh` does all of:
- verify **JDK 17** (AGP 8.x requires it),
- install Android **cmdline-tools** (handling the mandatory `cmdline-tools/latest/`
  rename — the #1 headless failure), `platform-tools`, `platforms;android-34`,
  `build-tools;34.0.0`, and accept licenses non-interactively,
- bootstrap the **Gradle wrapper**.

`bash scripts/make-keystore.sh` generates the upload keystore and writes the
git-ignored `android/keystore.properties` that Gradle's `signingConfig` reads.

---

## The `.env` contract

| Variable | Purpose | Secret? |
|---|---|---|
| `GOOGLE_PLAY_SERVICE_ACCOUNT_KEY` | Path to the service-account JSON | path no / **file yes** |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64` | Alt: base64 of the JSON (for CI) | **SECRET** |
| `FRANKME_PACKAGE` | App id (`com.frankme.ime`) | no |
| `FRANKME_TRACK` | `internal` \| `alpha` \| `beta` \| `production` | no |
| `FRANKME_ROLLOUT_FRACTION` | Staged rollout `0–1` (empty = full) | no |
| `FRANKME_AAB` | Path to the built `.aab` | no |
| `FRANKME_KEYSTORE` / `_PASSWORD` | Upload keystore + store password | path no / **pw yes** |
| `FRANKME_KEY_ALIAS` / `FRANKME_KEY_PASSWORD` | Key alias + password | **pw SECRET** |

`build.gradle.kts` reads the keystore vars (env-first, falling back to
`keystore.properties`) so the build files contain **zero secrets**.

---

## What `play:publish` does (Android Publisher v3)

Authenticated with scope `https://www.googleapis.com/auth/androidpublisher`:

```
edits.insert(packageName)                       -> editId
edits.bundles.upload(editId, app-release.aab)   -> versionCode
edits.tracks.update(editId, track, {
   releases: [{ versionCodes:[versionCode],
                status: "inProgress" | "completed",   // staged vs full
                userFraction: <FRANKME_ROLLOUT_FRACTION>,
                releaseNotes: [...] }] })
edits.validate(editId)        # --dry-run stops here
edits.commit(editId)          # the release goes live on the track
```

Release notes come from `android/release-notes/en-US.txt` (override with
`FRANKME_RELEASE_NOTES` / `FRANKME_RELEASE_NOTES_LANG`). To **halt** a bad staged
rollout, set the release `status: "halted"`. The script abandons the edit and
prints actionable guidance on the common failures (401 unauthorized → grant the
SA access; 403 / "not published" → do the first manual release; 404 → app/id
mismatch).

---

## Security

- `.env`, `*.jks`, `keystore.properties`, and `*-service-account.json` are all
  git-ignored. Verify with `git status` before any commit.
- Grant the service account **least privilege** — release access to *this app
  only*, ideally limited to the testing tracks until you trust the pipeline.
- Prefer the on-disk key path over base64-in-env on shared machines; if you must
  inline it (CI), store it in the CI secret store, not the repo.
